#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
文章构建脚本
------------
把 articles/*.md 生成为 pages/articles/*.html，并同步更新 pages/essays.html 中的文章列表。

用法：
    python tools/build_articles.py                  # 构建全部文章
    python tools/build_articles.py article_xxx      # 只构建某篇
    python tools/build_articles.py --new my_slug --title "文章标题"
                                                    # 从模板新建一篇文章

依赖：Python 3 + markdown（pip install markdown）
"""

from __future__ import annotations

import argparse
import datetime as dt
import html
import re
import sys
import urllib.parse
from pathlib import Path
from string import Template

try:
    import markdown
except ImportError:
    print("缺少依赖 markdown，请先执行：pip install markdown")
    sys.exit(1)


ROOT = Path(__file__).resolve().parent.parent
ARTICLES_DIR = ROOT / "articles"
OUT_DIR = ROOT / "pages" / "articles"
ESSAYS_HTML = ROOT / "pages" / "essays.html"

DIRECTIVE_RE = re.compile(r"^:::\s*([A-Za-z][\w-]*)(?:\s+(.*))?\s*$")
END_RE = re.compile(r"^:::\s*$")
HEADING_RE = re.compile(
    r'<h([23])[^>]*\bid="([^"]+)"[^>]*>(.*?)</h\1>', re.S | re.I
)
STANDALONE_IMG_RE = re.compile(r"<p>\s*(<img\b[^>]*?>)\s*</p>", re.S | re.I)
IMG_ATTR_RE = re.compile(r'([\w:-]+)\s*=\s*"([^"]*)"')


class BuildError(Exception):
    pass


# --------------------------------------------------------------------------
# 基础工具
# --------------------------------------------------------------------------

def slugify_cjk(value: str, separator: str, unicode: bool = False) -> str:
    """保留中文的标题锚点生成器。"""
    value = value.strip().lower()
    value = re.sub(r"[^\w\u4e00-\u9fff-]+", separator, value, flags=re.UNICODE)
    value = re.sub(re.escape(separator) + r"+", separator, value)
    value = value.strip(separator)
    return value or "section"


def inline_text(text: str) -> str:
    """处理标题 / 图注里的简单加粗。"""
    escaped = html.escape(text, quote=False)
    return re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", escaped)


def parse_front_matter(raw: str) -> tuple[dict[str, str], str]:
    raw = raw.replace("\r\n", "\n").replace("\r", "\n")
    if not raw.startswith("---\n"):
        return {}, raw

    end = raw.find("\n---", 4)
    if end == -1:
        raise BuildError("Front matter 没有找到结束的 ---")

    block = raw[4:end]
    body = raw[end + 4:]
    if body.startswith("\n"):
        body = body[1:]

    data: dict[str, str] = {}
    for line_no, line in enumerate(block.splitlines(), start=2):
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if ":" not in stripped:
            print(f"  [warn] front matter 第 {line_no} 行格式不对：{line}")
            continue
        key, value = stripped.split(":", 1)
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        data[key.strip()] = value

    return data, body


def make_markdown() -> markdown.Markdown:
    return markdown.Markdown(
        extensions=["extra", "sane_lists", "toc"],
        extension_configs={
            "toc": {
                "slugify": slugify_cjk,
                "permalink": False,
                "anchorlink": False,
            }
        },
    )


def md_to_html(text: str) -> str:
    return make_markdown().convert(text).strip()


def get_image_size(path: Path) -> tuple[int, int] | None:
    """读取图片宽高（支持 PNG / JPEG / GIF / WebP，不依赖 Pillow）。"""
    try:
        with path.open("rb") as f:
            head = f.read(32)
            if head.startswith(b"\x89PNG\r\n\x1a\n") and len(head) >= 24:
                return (
                    int.from_bytes(head[16:20], "big"),
                    int.from_bytes(head[20:24], "big"),
                )
            if head[:6] in (b"GIF87a", b"GIF89a") and len(head) >= 10:
                return (
                    int.from_bytes(head[6:8], "little"),
                    int.from_bytes(head[8:10], "little"),
                )
            if head[:4] == b"RIFF" and len(head) >= 12 and head[8:12] == b"WEBP":
                f.seek(12)
                chunk = f.read(18)
                if len(chunk) >= 18 and chunk[:4] == b"VP8X":
                    return (
                        1 + int.from_bytes(chunk[12:15], "little"),
                        1 + int.from_bytes(chunk[15:18], "little"),
                    )
                if len(chunk) >= 18 and chunk[:4] == b"VP8 ":
                    data = chunk[8:]
                    if data[3:6] == b"\x9d\x01\x2a":
                        width = int.from_bytes(data[6:8], "little") & 0x3FFF
                        height = int.from_bytes(data[8:10], "little") & 0x3FFF
                        return (width, height)
                return None
            if head[:2] == b"\xff\xd8":
                f.seek(2)
                while True:
                    byte = f.read(1)
                    if not byte:
                        break
                    if byte != b"\xff":
                        continue
                    marker = f.read(1)
                    while marker == b"\xff":
                        marker = f.read(1)
                    if not marker:
                        break
                    code = marker[0]
                    if code in (0xD8, 0xD9, 0x01) or 0xD0 <= code <= 0xD7:
                        continue
                    if code == 0xDA:
                        break
                    length_bytes = f.read(2)
                    if len(length_bytes) < 2:
                        break
                    seg_len = int.from_bytes(length_bytes, "big")
                    if seg_len < 2:
                        break
                    if code in (
                        0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7,
                        0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF,
                    ):
                        data = f.read(5)
                        if len(data) < 5:
                            break
                        height = int.from_bytes(data[1:3], "big")
                        width = int.from_bytes(data[3:5], "big")
                        return (width, height)
                    f.seek(seg_len - 2, 1)
            return None
    except OSError:
        return None


def is_scrollable_image(src: str) -> bool:
    """判断本地图片是否需要图内滚动（宽高比小于 4:3 的竖图 / 偏方形图片）。"""
    if not src or src.startswith("data:") or re.match(r"^(?:[a-z][a-z0-9+.-]*:)?//", src, re.I):
        return False
    clean = html.unescape(src).split("#", 1)[0].split("?", 1)[0]
    clean = urllib.parse.unquote(clean)
    try:
        base = OUT_DIR.resolve()
        path = (OUT_DIR / clean).resolve()
        path.relative_to(base)
    except (OSError, ValueError):
        return False
    size = get_image_size(path)
    if not size or size[0] <= 0 or size[1] <= 0:
        return False
    width, height = size
    # 宽高比 < 4/3：竖图、正方形以及偏方形图片，直接裁成 16:9 会损失过多内容
    return width * 3 < height * 4


def convert_standalone_images(html_text: str) -> str:
    """把独占一段的 ![]() 图片转换成带硬阴影和说明文字的 figure。"""

    def repl(match: re.Match[str]) -> str:
        img_html = match.group(1)
        attrs = dict(IMG_ATTR_RE.findall(img_html))
        src = attrs.get("src", "")
        alt = attrs.get("alt", "")
        title = attrs.get("title", "")
        caption = alt or title

        plain_alt = re.sub(r"\*\*(.+?)\*\*", r"\1", caption)
        alt_attr = html.escape(plain_alt, quote=True)
        figure_class = "article-figure is-scrollable" if is_scrollable_image(src) else "article-figure"

        parts = [
            f'<figure class="{figure_class}">',
            '  <div class="article-figure-frame">',
            f'    <img src="{html.escape(src, quote=True)}" alt="{alt_attr}" loading="lazy">',
            '  </div>',
        ]
        if caption:
            parts.append(f"  <figcaption>{inline_text(caption)}</figcaption>")
        parts.append("</figure>")
        return "\n".join(parts)

    return STANDALONE_IMG_RE.sub(repl, html_text)


# --------------------------------------------------------------------------
# 自定义块：:::note / :::case / :::quote
# --------------------------------------------------------------------------

def extract_directives(
    text: str,
) -> list[tuple[str, str, str]]:
    """
    把一段文本切成 md 片段和自定义块。
    返回列表元素：
      ("md", "", 文本)
      ("block", name, arg, inner)
    """
    lines = text.splitlines()
    segments: list[tuple] = []
    buf: list[str] = []
    i = 0

    def flush_md() -> None:
        if buf:
            segments.append(("md", "\n".join(buf)))
            buf.clear()

    while i < len(lines):
        stripped = lines[i].strip()

        # 容错：顶层多余的 ::: 行直接忽略，避免出现在正文里
        if END_RE.match(stripped):
            i += 1
            continue

        m = DIRECTIVE_RE.match(stripped)
        if not m:
            buf.append(lines[i])
            i += 1
            continue

        flush_md()
        name = m.group(1).lower()
        arg = (m.group(2) or "").strip()

        depth = 1
        inner: list[str] = []
        j = i + 1
        while j < len(lines):
            s = lines[j].strip()
            if DIRECTIVE_RE.match(s):
                depth += 1
                inner.append(lines[j])
            elif END_RE.match(s):
                depth -= 1
                if depth == 0:
                    break
                inner.append(lines[j])
            else:
                inner.append(lines[j])
            j += 1

        if depth != 0:
            raise BuildError(f"::: {name} 块没有闭合（缺少单独的 ::: 行）")

        segments.append(("block", name, arg, "\n".join(inner)))
        i = j + 1

    flush_md()
    return segments


def render_fragment(text: str) -> str:
    parts: list[str] = []

    for segment in extract_directives(text):
        if segment[0] == "md":
            fragment = md_to_html(segment[1])
            parts.append(convert_standalone_images(fragment))
        else:
            _, name, arg, inner = segment
            parts.append(render_block(name, arg, inner))

    return "\n".join(p for p in parts if p.strip())


def render_block(name: str, arg: str, inner: str) -> str:
    inner_html = render_fragment(inner)

    if name == "note":
        m = re.match(r"^(\d+)\s*(.*)$", arg)
        if m:
            number, title = m.group(1), m.group(2).strip()
        else:
            number, title = "", arg
        number_html = (
            f'  <div class="note-number">{html.escape(number)}</div>\n'
            if number
            else ""
        )
        title_html = f"    <h3>{inline_text(title)}</h3>\n" if title else ""
        return (
            '<div class="note-item">\n'
            f"{number_html}"
            '  <div class="note-content">\n'
            f"{title_html}"
            f"{inner_html}\n"
            "  </div>\n"
            "</div>"
        )

    if name == "case":
        title_html = f"  <h4>{inline_text(arg)}</h4>\n" if arg else ""
        return (
            '<div class="case-card">\n'
            f"{title_html}"
            f"{inner_html}\n"
            "</div>"
        )

    if name == "quote":
        return f"<blockquote>\n{inner_html}\n</blockquote>"

    raise BuildError(f"未知的块类型 :::{name}（可用：note / case / quote）")


# --------------------------------------------------------------------------
# 页面模板
# --------------------------------------------------------------------------

PAGE_TEMPLATE = Template("""<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="theme-color" content="#f4efe4">
  <title>${page_title}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:opsz,wght@14..32,300..700&family=Noto+Serif+SC:wght@300;400;500;600;700;900&family=Cormorant+Garamond:ital,wght@0,400;0,500;0,600;1,400;1,600&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="reading.css?v=3">
</head>
<body class="article-page">

  <div class="reading-progress" aria-hidden="true"><span id="readingProgress"></span></div>

  <header class="article-topbar">
    <div class="article-topbar-inner">
      <a href="../essays.html" class="article-back">← 文学馆</a>
      <span class="article-topbar-brand">澜莓凤梨酥 · 写作存档</span>
      <span class="article-topbar-meta">${topbar_meta}</span>
    </div>
  </header>

  <main class="article-shell">

    <header class="article-masthead">
      <div class="masthead-kicker">
        <span class="kicker-tag">${category}</span>
        <span class="kicker-rule"></span>
        <span class="kicker-meta">${kicker_meta}</span>
      </div>

      <h1 class="article-headline">${title}</h1>

      ${deck_html}

      <div class="article-byline">
        ${byline_html}
      </div>
    </header>

    <div class="article-grid">

      <article class="article-body">
${body_html}

        <footer class="article-footer">
          <p class="article-signature">${signature}</p>
          <a href="../essays.html" class="article-back-bottom">← 回到文学馆</a>
        </footer>
      </article>

      <aside class="article-sidebar">
${sidebar_html}
      </aside>

    </div>
  </main>

  <script>
    (function () {
      var bar = document.getElementById('readingProgress');
      if (!bar) return;
      function update() {
        var root = document.documentElement;
        var max = root.scrollHeight - root.clientHeight;
        var progress = max > 0 ? (root.scrollTop / max) * 100 : 0;
        bar.style.width = progress + '%';
      }
      update();
      window.addEventListener('scroll', update, { passive: true });
      window.addEventListener('resize', update);
    })();
  </script>

</body>
</html>
""")


def build_toc(body_html: str) -> str:
    headings = HEADING_RE.findall(body_html)
    if not headings:
        return ""
    items = []
    for _level, anchor, raw_title in headings:
        title = html.escape(re.sub(r"<[^>]+>", "", raw_title), quote=False).strip()
        items.append(
            f'          <li><a href="#{html.escape(anchor, quote=True)}">{title}</a></li>'
        )
    return (
        '        <div class="toc-box">\n'
        '          <div class="toc-label">目录 / INDEX</div>\n'
        '          <ul class="toc-list">\n'
        + "\n".join(items)
        + "\n          </ul>\n"
        "        </div>"
    )


def render_article_html(raw: str, default_slug: str = "article") -> tuple[str, dict]:
    """把 Markdown 原文渲染成完整文章页 HTML，并返回用于列表排序的元信息。"""
    meta, body = parse_front_matter(raw)

    title = meta.get("title") or default_slug
    slug = meta.get("slug") or default_slug
    category = meta.get("category") or "文章"
    kicker = meta.get("kicker") or "GAME DESIGN NOTES"
    author = meta.get("author") or "澜莓凤梨酥"
    date = meta.get("date") or ""
    issue = meta.get("issue") or ""
    deck = meta.get("deck") or ""
    book = meta.get("book") or ""
    book_author = meta.get("book_author") or ""
    chapter = meta.get("chapter") or ""
    portrait = meta.get("portrait") or ""
    portrait_caption = meta.get("portrait_caption") or ""
    signature = meta.get("signature") or "—— 澜莓凤梨酥 编写 ——"

    body_html = render_fragment(body)

    # 顶部与标题区
    topbar_meta = kicker + (f" · NO. {issue}" if issue else "")
    kicker_meta = kicker + (f" · NO. {issue}" if issue else "")
    deck_html = f'<p class="article-deck">{html.escape(deck, quote=False)}</p>' if deck else ""

    byline_parts = [f"<span><b>文</b> {html.escape(author)}</span>"]
    if book:
        book_text = f"《{html.escape(book)}》"
        if book_author:
            book_text += f" · {html.escape(book_author)}"
        byline_parts.append(f"<span><b>书</b> {book_text}</span>")
    if chapter:
        byline_parts.append(f"<span><b>章</b> {html.escape(chapter)}</span>")
    if date:
        byline_parts.append(f"<span><b>日期</b> {html.escape(date)}</span>")
    byline_html = "\n        ".join(byline_parts)

    # 侧栏
    sidebar_parts: list[str] = []
    if issue:
        sidebar_parts.append(
            '        <div class="issue-stamp">\n'
            f'          <span class="issue-label">{html.escape(category)}</span>\n'
            f'          <strong class="issue-no">No. {html.escape(issue)}</strong>\n'
            f'          <span class="issue-date">{html.escape(date)}</span>\n'
            "        </div>"
        )
    if portrait:
        alt = html.escape(meta.get("portrait_alt") or "文章配图", quote=True)
        caption_html = (
            f'\n          <figcaption class="portrait-caption">{html.escape(portrait_caption)}</figcaption>'
            if portrait_caption
            else ""
        )
        sidebar_parts.append(
            '        <figure class="portrait-card">\n'
            f'          <img src="{html.escape(portrait, quote=True)}" alt="{alt}" loading="lazy">{caption_html}\n'
            "        </figure>"
        )
    toc_html = build_toc(body_html)
    if toc_html:
        sidebar_parts.append(toc_html)

    page = PAGE_TEMPLATE.substitute(
        page_title=f"{title} · 澜莓凤梨酥",
        topbar_meta=html.escape(topbar_meta),
        category=html.escape(category),
        kicker_meta=html.escape(kicker_meta),
        title=html.escape(title),
        deck_html=deck_html,
        byline_html=byline_html,
        body_html=body_html,
        signature=html.escape(signature),
        sidebar_html="\n\n".join(sidebar_parts),
    )

    info = {
        "slug": slug,
        "title": meta.get("list_title") or title,
        "date": date,
        "order": int(meta.get("order") or 0),
        "listed": (meta.get("listed") or "true").lower() != "false",
    }
    return page, info


def build_article(md_path: Path) -> dict:
    raw = md_path.read_text(encoding="utf-8")
    page, info = render_article_html(raw, md_path.stem)
    slug = info["slug"]

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = OUT_DIR / f"{slug}.html"
    out_path.write_text(page, encoding="utf-8")

    return {**info, "source": md_path.name, "output": out_path}


# --------------------------------------------------------------------------
# 更新 essays.html
# --------------------------------------------------------------------------

ARTICLES_START = "<!-- AUTO:ARTICLES:START -->"
ARTICLES_END = "<!-- AUTO:ARTICLES:END -->"


def update_essays_index(articles: list[dict]) -> None:
    if not ESSAYS_HTML.exists():
        print("  [warn] 找不到 pages/essays.html，跳过列表更新")
        return

    content = ESSAYS_HTML.read_text(encoding="utf-8")
    if ARTICLES_START not in content or ARTICLES_END not in content:
        print("  [warn] essays.html 中未找到 AUTO:ARTICLES 标记，跳过列表更新")
        return

    listed = [a for a in articles if a["listed"]]
    listed.sort(key=lambda a: (a["date"], a["order"]), reverse=True)

    items = []
    for index, article in enumerate(listed):
        newest = index == 0
        li_class = "essay-item is-newest" if newest else "essay-item"
        tag_html = '\n                        <span class="essay-tag">NEW</span>' if newest else ""
        items.append(
            f'                <li class="{li_class}">{tag_html}\n'
            f'                    <a href="articles/{html.escape(article["slug"], quote=True)}.html" class="essay-link">\n'
            '                        <span class="essay-bullet">◇</span>\n'
            f'                        <span class="essay-title">{html.escape(article["title"])}</span>\n'
            "                    </a>\n"
            "                </li>"
        )

    block = f"{ARTICLES_START}\n" + "\n".join(items) + f"\n                {ARTICLES_END}"
    pattern = re.compile(
        re.escape(ARTICLES_START) + r".*?" + re.escape(ARTICLES_END), re.S
    )
    content = pattern.sub(lambda _m: block, content, count=1)

    # 更新「游戏评论」栏目计数
    count_pattern = re.compile(
        r'(<span[^>]*id="game-essay-count"[^>]*>)(\d+)(</span>.*?<ul class="essay-list">)(.*?)(</ul>)',
        re.S,
    )

    def count_repl(match: re.Match[str]) -> str:
        total = len(re.findall(r"<li\b", match.group(4)))
        return f"{match.group(1)}{total}{match.group(3)}{match.group(4)}{match.group(5)}"

    content = count_pattern.sub(count_repl, content, count=1)
    ESSAYS_HTML.write_text(content, encoding="utf-8")


def collect_article_meta() -> list[dict]:
    """读取 articles/ 下所有文章的元信息，供列表排序使用。"""
    all_meta: list[dict] = []
    for p in sorted(ARTICLES_DIR.glob("*.md")):
        if p.name.startswith("_"):
            continue
        meta, _ = parse_front_matter(p.read_text(encoding="utf-8"))
        all_meta.append(
            {
                "id": p.stem,
                "slug": meta.get("slug") or p.stem,
                "title": meta.get("list_title") or meta.get("title") or p.stem,
                "date": meta.get("date") or "",
                "order": int(meta.get("order") or 0),
                "listed": (meta.get("listed") or "true").lower() != "false",
            }
        )
    return all_meta


# --------------------------------------------------------------------------
# CLI
# --------------------------------------------------------------------------

def create_new_article(slug: str, title: str) -> Path:
    target = ARTICLES_DIR / f"{slug}.md"
    if target.exists():
        raise BuildError(f"文件已存在：{target}")

    template_path = ARTICLES_DIR / "_template.md"
    if template_path.exists():
        raw = template_path.read_text(encoding="utf-8")
    else:
        raw = "---\ntitle: {{title}}\nslug: {{slug}}\ndate: {{date}}\n---\n\n## 正文\n"

    today = dt.date.today().strftime("%Y.%m")
    raw = raw.replace("{{slug}}", slug).replace("{{title}}", title).replace("{{date}}", today)
    target.write_text(raw, encoding="utf-8")
    return target


def main() -> int:
    parser = argparse.ArgumentParser(description="把 articles/*.md 生成为 pages/articles/*.html")
    parser.add_argument("slugs", nargs="*", help="只构建指定 slug；留空则构建全部")
    parser.add_argument("--new", metavar="SLUG", help="从模板新建一篇 Markdown 文章")
    parser.add_argument("--title", default="新文章标题", help="配合 --new 使用的文章标题")
    parser.add_argument("--no-index", action="store_true", help="不更新 essays.html 列表")
    args = parser.parse_args()

    try:
        if args.new:
            path = create_new_article(args.new, args.title)
            print(f"已创建：{path}")
            print("编辑完成后运行：python tools/build_articles.py")
            return 0

        if args.slugs:
            sources = [ARTICLES_DIR / f"{slug}.md" for slug in args.slugs]
            missing = [str(p) for p in sources if not p.exists()]
            if missing:
                raise BuildError("找不到源文件：" + ", ".join(missing))
        else:
            sources = sorted(
                p for p in ARTICLES_DIR.glob("*.md") if not p.name.startswith("_")
            )

        if not sources:
            print("articles/ 下没有可构建的 .md 文件")
            return 0

        built: list[dict] = []
        for src in sources:
            print(f"构建 {src.name} ...")
            built.append(build_article(src))

        for item in built:
            print(f"  -> {item['output'].relative_to(ROOT)}")

        if not args.no_index:
            # 只更新单篇时，也读取全部 meta，避免列表漏掉其他文章
            update_essays_index(collect_article_meta())
            print("已更新 pages/essays.html 列表")

        return 0
    except BuildError as exc:
        print(f"[错误] {exc}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
