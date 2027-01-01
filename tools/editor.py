#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
本地文章编辑器
--------------
启动一个只监听本机的网页服务，在浏览器里像在线百科一样编辑 articles/*.md：
- 左侧切换文章、新建文章、浏览 / 点击插入图片库里的图片
- 中间编辑 Markdown，支持工具栏、拖拽 / 粘贴图片（自动保存到 pages/articles/images/ 并插入引用）
- 右侧实时预览（与最终页面同一套渲染逻辑）
- 顶部「保存」写回 Markdown，「保存并生成」同步生成 pages/articles/*.html 与 pages/essays.html

用法：
    python tools/editor.py
    python tools/editor.py --port 9000 --no-open

依赖：与 build_articles.py 相同（Python 3 + markdown）
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import importlib
import json
import re
import sys
import threading
import time
import urllib.parse
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

TOOLS_DIR = Path(__file__).resolve().parent
ROOT = TOOLS_DIR.parent
sys.path.insert(0, str(TOOLS_DIR))

import build_articles as builder  # noqa: E402

BUILD_ARTICLES_PATH = TOOLS_DIR / "build_articles.py"
_builder_mtime: float | None = None


def refresh_builder() -> None:
    """build_articles.py 被修改后自动重新加载，避免编辑器进程里缓存旧渲染逻辑。"""
    global builder, _builder_mtime
    try:
        mtime = BUILD_ARTICLES_PATH.stat().st_mtime
    except OSError:
        return
    if _builder_mtime is None:
        _builder_mtime = mtime
        return
    if mtime != _builder_mtime:
        builder = importlib.reload(builder)
        _builder_mtime = mtime


ARTICLES_DIR = ROOT / "articles"
IMAGES_DIR = ROOT / "pages" / "articles" / "images"
PAGES_DIR = ROOT / "pages"
EDITOR_DIR = TOOLS_DIR / "editor"

ALLOWED_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg", ".avif"}
MAX_UPLOAD_BYTES = 50 * 1024 * 1024
WRITE_LOCK = threading.Lock()

CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".avif": "image/avif",
    ".bmp": "image/bmp",
    ".ico": "image/x-icon",
}


# --------------------------------------------------------------------------
# 数据读写
# --------------------------------------------------------------------------

def _to_int(value, default: int = 0) -> int:
    try:
        return int(str(value).strip())
    except (TypeError, ValueError):
        return default


def article_path(article_id: str) -> Path:
    if not article_id or not re.fullmatch(r"[\w-]+", article_id):
        raise builder.BuildError("非法的文章标识")
    path = ARTICLES_DIR / f"{article_id}.md"
    if not path.exists():
        raise builder.BuildError(f"找不到文章：articles/{article_id}.md")
    return path


def article_summary(md_path: Path) -> dict:
    raw = md_path.read_text(encoding="utf-8")
    try:
        meta, _ = builder.parse_front_matter(raw)
    except builder.BuildError:
        meta = {}
    slug = meta.get("slug") or md_path.stem
    stat = md_path.stat()
    return {
        "id": md_path.stem,
        "slug": slug,
        "title": meta.get("title") or md_path.stem,
        "date": meta.get("date") or "",
        "issue": meta.get("issue") or "",
        "order": _to_int(meta.get("order")),
        "listed": (meta.get("listed") or "true").lower() != "false",
        "built": (builder.OUT_DIR / f"{slug}.html").exists(),
        "mtime": stat.st_mtime,
    }


def list_articles() -> list[dict]:
    items = [
        article_summary(p)
        for p in sorted(ARTICLES_DIR.glob("*.md"))
        if not p.name.startswith("_")
    ]
    items.sort(key=lambda x: (x["date"], x["order"], x["mtime"]), reverse=True)
    return items


def next_article_defaults(articles: list[dict]) -> dict:
    latest_meta: dict[str, str] = {}
    for item in articles:
        try:
            raw = (ARTICLES_DIR / f"{item['id']}.md").read_text(encoding="utf-8")
            latest_meta, _ = builder.parse_front_matter(raw)
        except (OSError, builder.BuildError):
            latest_meta = {}
        break

    max_number = 0
    max_order = 0
    max_issue = 0
    for p in ARTICLES_DIR.glob("*.md"):
        if p.name.startswith("_"):
            continue
        m = re.match(r"^article_game_design_(\d+)$", p.stem)
        if m:
            max_number = max(max_number, int(m.group(1)))
        try:
            meta, _ = builder.parse_front_matter(p.read_text(encoding="utf-8"))
        except (OSError, builder.BuildError):
            continue
        max_order = max(max_order, _to_int(meta.get("order")))
        issue_match = re.match(r"^(\d+)", meta.get("issue") or "")
        if issue_match:
            max_issue = max(max_issue, int(issue_match.group(1)))

    return {
        "slug": f"article_game_design_{max_number + 1}",
        "date": dt.date.today().strftime("%Y.%m"),
        "issue": f"{max_issue + 1:02d}",
        "order": max_order + 1,
        "category": latest_meta.get("category") or "读书笔记",
        "kicker": latest_meta.get("kicker") or "GAME DESIGN NOTES",
        "book": latest_meta.get("book") or "",
        "book_author": latest_meta.get("book_author") or "",
        "chapter": latest_meta.get("chapter") or "",
        "deck": "",
    }


def yaml_value(value: str, force_quote: bool = False) -> str:
    value = str(value)
    if value == "":
        return '""'
    needs_quote = (
        force_quote
        or value != value.strip()
        or value[0] in "-?:,[]{}#&*!|>'\"%@`"
        or (value[0].isdigit() and not value.isdigit())
        or ": " in value
        or " #" in value
        or value.endswith(":")
    )
    if needs_quote:
        escaped = value.replace("\\", "\\\\").replace('"', '\\"')
        return f'"{escaped}"'
    return value


def apply_front_matter(raw: str, updates: dict[str, str], force_quote: set[str]) -> str:
    text = raw.replace("\r\n", "\n").replace("\r", "\n")
    if not text.startswith("---\n"):
        raise builder.BuildError("模板缺少 front matter（--- 开头）")
    end = text.find("\n---", 4)
    if end == -1:
        raise builder.BuildError("模板 front matter 没有闭合的 ---")
    block = text[4:end]
    tail = text[end + 4:]

    remaining = dict(updates)
    out_lines: list[str] = []
    for line in block.split("\n"):
        m = re.match(r"^([A-Za-z_][\w-]*)\s*:(.*)$", line)
        if m and m.group(1) in remaining:
            key = m.group(1)
            value = remaining.pop(key)
            out_lines.append(f"{key}: {yaml_value(value, key in force_quote)}")
        else:
            out_lines.append(line)
    for key, value in remaining.items():
        out_lines.append(f"{key}: {yaml_value(value, key in force_quote)}")

    return "---\n" + "\n".join(out_lines) + "\n---" + tail


def create_article(payload: dict) -> dict:
    title = str(payload.get("title") or "").strip()
    if not title:
        raise builder.BuildError("请填写文章标题")

    slug = str(payload.get("slug") or "").strip()
    if not slug:
        slug = next_article_defaults(list_articles())["slug"]
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]*", slug):
        raise builder.BuildError("slug 只能包含小写字母、数字、下划线和连字符，且以字母或数字开头")

    with WRITE_LOCK:
        target = ARTICLES_DIR / f"{slug}.md"
        if target.exists():
            raise builder.BuildError(f"已存在同名文件 articles/{slug}.md，请换一个 slug")

        template_path = ARTICLES_DIR / "_template.md"
        if template_path.exists():
            raw = template_path.read_text(encoding="utf-8")
        else:
            raw = "---\ntitle: {{title}}\nslug: {{slug}}\ndate: {{date}}\n---\n\n## 概述\n"

        today = dt.date.today().strftime("%Y.%m")
        raw = raw.replace("{{slug}}", slug).replace("{{title}}", title).replace("{{date}}", today)

        date = str(payload.get("date") or today).strip() or today
        updates = {
            "title": title,
            "slug": slug,
            "date": date,
            "deck": str(payload.get("deck") or "").strip(),
            "category": str(payload.get("category") or "").strip(),
            "kicker": str(payload.get("kicker") or "").strip(),
            "book": str(payload.get("book") or "").strip(),
            "book_author": str(payload.get("book_author") or "").strip(),
            "chapter": str(payload.get("chapter") or "").strip(),
            "issue": str(payload.get("issue") or "").strip(),
            "order": str(_to_int(payload.get("order"))),
            "listed": "true",
        }
        raw = apply_front_matter(raw, updates, force_quote={"date", "issue"})
        target.write_text(raw, encoding="utf-8")

    return {"id": slug, "slug": slug, "title": title}


def load_article(article_id: str) -> dict:
    path = article_path(article_id)
    content = path.read_text(encoding="utf-8")
    meta, _ = builder.parse_front_matter(content)
    return {
        "id": article_id,
        "content": content,
        "meta": {
            "slug": meta.get("slug") or article_id,
            "title": meta.get("title") or article_id,
            "date": meta.get("date") or "",
            "issue": meta.get("issue") or "",
            "order": _to_int(meta.get("order")),
        },
    }


def save_article(article_id: str, content: str) -> dict:
    path = article_path(article_id)
    if not content.strip():
        raise builder.BuildError("内容为空，未保存")
    meta, _ = builder.parse_front_matter(content)
    if not meta:
        raise builder.BuildError("正文开头需要保留 --- front matter ---")
    with WRITE_LOCK:
        path.write_text(content, encoding="utf-8")
    slug = meta.get("slug") or article_id
    return {
        "id": article_id,
        "slug": slug,
        "title": meta.get("list_title") or meta.get("title") or article_id,
        "date": meta.get("date") or "",
        "issue": meta.get("issue") or "",
        "order": _to_int(meta.get("order")),
        "listed": (meta.get("listed") or "true").lower() != "false",
        "built": (builder.OUT_DIR / f"{slug}.html").exists(),
    }


def build_one(article_id: str) -> dict:
    path = article_path(article_id)
    with WRITE_LOCK:
        item = builder.build_article(path)
        builder.update_essays_index(builder.collect_article_meta())
    return {
        "id": article_id,
        "slug": item["slug"],
        "title": item["title"],
        "output": f"pages/articles/{item['slug']}.html",
    }


def sanitize_image_name(original: str) -> str:
    name = Path(original or "image.png").name
    suffix = Path(name).suffix.lower()
    if suffix not in ALLOWED_IMAGE_EXTS:
        raise builder.BuildError("只支持图片文件：" + "、".join(sorted(ALLOWED_IMAGE_EXTS)))
    stem = re.sub(r"[^\w-]+", "", Path(name).stem).strip("_-") or "image"
    return stem + suffix


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def save_image(original: str, data: bytes) -> tuple[str, bool]:
    """保存图片；内容相同的已有图片会直接复用，返回 (文件名, 是否复用)。"""
    if not data:
        raise builder.BuildError("上传的文件为空")
    if len(data) > MAX_UPLOAD_BYTES:
        raise builder.BuildError("图片太大（上限 50 MB）")
    name = sanitize_image_name(original)
    stem, suffix = Path(name).stem, Path(name).suffix
    data_digest = hashlib.sha256(data).hexdigest()

    with WRITE_LOCK:
        IMAGES_DIR.mkdir(parents=True, exist_ok=True)

        # 内容查重：即使文件名不同，同一张图片也直接复用已有文件，不再复制一份
        for existing in sorted(IMAGES_DIR.iterdir()):
            if not existing.is_file() or existing.suffix.lower() not in ALLOWED_IMAGE_EXTS:
                continue
            try:
                if existing.stat().st_size != len(data):
                    continue
                if _sha256_file(existing) != data_digest:
                    continue
            except OSError:
                continue

            safe_name = sanitize_image_name(existing.name)
            if safe_name != existing.name:
                target = IMAGES_DIR / safe_name
                if not target.exists():
                    existing.rename(target)
                    return safe_name, True
                try:
                    if (
                        target.is_file()
                        and target.stat().st_size == len(data)
                        and _sha256_file(target) == data_digest
                    ):
                        return target.name, True
                except OSError:
                    pass
            return existing.name, True

        candidate = name
        index = 2
        while (IMAGES_DIR / candidate).exists():
            candidate = f"{stem}-{index}{suffix}"
            index += 1
        (IMAGES_DIR / candidate).write_bytes(data)
    return candidate, False


def list_images() -> list[dict]:
    if not IMAGES_DIR.exists():
        return []
    images = []
    for p in IMAGES_DIR.iterdir():
        if not p.is_file() or p.suffix.lower() not in ALLOWED_IMAGE_EXTS:
            continue
        stat = p.stat()
        images.append({"name": p.name, "size": stat.st_size, "mtime": stat.st_mtime})
    images.sort(key=lambda x: x["mtime"], reverse=True)
    return images


def render_preview(content: str, slug: str) -> str:
    page, _ = builder.render_article_html(content, slug or "preview")
    # 让 reading.css 与 images/ 相对路径指向真实目录
    if "<head>" in page:
        page = page.replace("<head>", '<head>\n  <base href="/site/pages/articles/">', 1)
    return page


# --------------------------------------------------------------------------
# HTTP 服务
# --------------------------------------------------------------------------

class EditorHandler(BaseHTTPRequestHandler):
    server_version = "ArticleEditor/1.0"

    # ---------- 基础响应 ----------

    def log_message(self, fmt: str, *args) -> None:  # 静音默认访问日志
        return

    def _send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict:
        length = _to_int(self.headers.get("Content-Length"))
        if length <= 0:
            return {}
        if length > MAX_UPLOAD_BYTES:
            raise builder.BuildError("请求体过大")
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise builder.BuildError("请求不是合法的 JSON")
        if not isinstance(data, dict):
            raise builder.BuildError("请求格式不对")
        return data

    def _serve_file(self, path: Path) -> None:
        data = path.read_bytes()
        content_type = CONTENT_TYPES.get(path.suffix.lower())
        if not content_type:
            import mimetypes
            content_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _resolve_under(self, base: Path, rel: str) -> Path | None:
        rel = urllib.parse.unquote(rel).lstrip("/\\")
        try:
            target = (base / rel).resolve()
            target.relative_to(base.resolve())
        except (ValueError, OSError):
            return None
        return target if target.is_file() else None

    def _resolve_site(self, rel: str) -> Path | None:
        rel = urllib.parse.unquote(rel).lstrip("/\\")
        try:
            target = (ROOT / rel).resolve()
            target.relative_to(PAGES_DIR.resolve())
        except (ValueError, OSError):
            return None
        return target if target.is_file() else None

    # ---------- GET ----------

    def do_GET(self) -> None:
        try:
            refresh_builder()
            parsed = urllib.parse.urlsplit(self.path)
            path = parsed.path
            query = urllib.parse.parse_qs(parsed.query)

            if path in ("/", "/index.html"):
                target = EDITOR_DIR / "index.html"
                if not target.exists():
                    self._send_json(500, {"ok": False, "error": "找不到 tools/editor/index.html"})
                    return
                self._serve_file(target)
                return

            if path.startswith("/assets/"):
                target = self._resolve_under(EDITOR_DIR, path[len("/assets/"):])
                if not target:
                    self._send_json(404, {"ok": False, "error": "静态文件不存在"})
                    return
                self._serve_file(target)
                return

            if path.startswith("/site/"):
                target = self._resolve_site(path[len("/site/"):])
                if not target:
                    self._send_json(404, {"ok": False, "error": "页面文件不存在"})
                    return
                self._serve_file(target)
                return

            if path == "/api/articles":
                articles = list_articles()
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "articles": articles,
                        "defaults": next_article_defaults(articles),
                    },
                )
                return

            if path == "/api/article":
                article_id = (query.get("id") or [""])[0]
                self._send_json(200, {"ok": True, **load_article(article_id)})
                return

            if path == "/api/images":
                self._send_json(200, {"ok": True, "images": list_images()})
                return

            self._send_json(404, {"ok": False, "error": "接口不存在"})
        except builder.BuildError as exc:
            self._send_json(400, {"ok": False, "error": str(exc)})
        except Exception as exc:  # noqa: BLE001
            self._send_json(500, {"ok": False, "error": f"服务器错误：{exc}"})

    # ---------- POST ----------

    def do_POST(self) -> None:
        try:
            refresh_builder()
            parsed = urllib.parse.urlsplit(self.path)
            path = parsed.path
            query = urllib.parse.parse_qs(parsed.query)

            if path == "/api/article":
                payload = self._read_json()
                result = save_article(str(payload.get("id") or ""), str(payload.get("content") or ""))
                self._send_json(200, {"ok": True, **result})
                return

            if path == "/api/new":
                payload = self._read_json()
                result = create_article(payload)
                self._send_json(200, {"ok": True, **result})
                return

            if path == "/api/upload":
                length = _to_int(self.headers.get("Content-Length"))
                if length <= 0:
                    raise builder.BuildError("没有收到图片数据")
                if length > MAX_UPLOAD_BYTES:
                    raise builder.BuildError("图片太大（上限 50 MB）")
                name = (query.get("name") or ["image.png"])[0]
                data = self.rfile.read(length)
                saved, reused = save_image(name, data)
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "name": saved,
                        "path": f"images/{saved}",
                        "caption": Path(saved).stem,
                        "reused": reused,
                    },
                )
                return

            if path == "/api/preview":
                payload = self._read_json()
                content = str(payload.get("content") or "")
                slug = str(payload.get("slug") or "preview")
                try:
                    html_text = render_preview(content, slug)
                    self._send_json(200, {"ok": True, "html": html_text})
                except builder.BuildError as exc:
                    self._send_json(200, {"ok": False, "error": str(exc)})
                return

            if path == "/api/build":
                payload = self._read_json()
                article_id = str(payload.get("id") or "")
                result = build_one(article_id)
                self._send_json(200, {"ok": True, **result})
                return

            self._send_json(404, {"ok": False, "error": "接口不存在"})
        except builder.BuildError as exc:
            self._send_json(400, {"ok": False, "error": str(exc)})
        except Exception as exc:  # noqa: BLE001
            self._send_json(500, {"ok": False, "error": f"服务器错误：{exc}"})


class EditorServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def main() -> int:
    parser = argparse.ArgumentParser(description="启动本地文章编辑器（浏览器可视化编辑 articles/*.md）")
    parser.add_argument("--host", default="127.0.0.1", help="监听地址（默认 127.0.0.1，仅本机可访问）")
    parser.add_argument("--port", type=int, default=8765, help="端口（默认 8765）")
    parser.add_argument("--no-open", action="store_true", help="启动后不自动打开浏览器")
    args = parser.parse_args()

    if not (EDITOR_DIR / "index.html").exists():
        print("找不到 tools/editor/index.html，前端文件缺失。")
        return 1

    try:
        server = EditorServer((args.host, args.port), EditorHandler)
    except OSError as exc:
        print(f"端口 {args.port} 启动失败：{exc}")
        print("可以换一个端口，例如：python tools/editor.py --port 9000")
        return 1

    url = f"http://{args.host}:{args.port}/"
    print(f"文章编辑器已启动：{url}")
    print("编辑后点「保存并生成」即可更新文章页面与目录；按 Ctrl+C 停止服务。")
    sys.stdout.flush()

    if not args.no_open:
        def open_browser() -> None:
            time.sleep(0.5)
            try:
                webbrowser.open(url)
            except Exception:  # noqa: BLE001
                pass

        threading.Thread(target=open_browser, daemon=True).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止。")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
