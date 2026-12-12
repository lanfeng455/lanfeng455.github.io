/* =========================================================
   Cloudflare Pages Functions · 公共工具
   ========================================================= */

const JSON_HEADERS = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
};

export function json(data, status = 200, headers = {}) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { ...JSON_HEADERS, ...headers }
    });
}

export function error(message, status = 400) {
    return json({ error: message }, status);
}

/**
 * 读取 Cloudflare Access 已认证的邮箱。
 *
 * 站点本身由 Access 保护，请求到达 Function 前已经过 Access 校验。
 * 这里优先读 Access 注入的 header，其次解码 JWT payload。
 * 本地开发时（ENVIRONMENT=development）允许用 DEV_EMAIL 兜底。
 */
export function getAccessEmail(request, env) {
    const headerEmail =
        request.headers.get("cf-access-authenticated-user-email") ||
        request.headers.get("cf-access-user-email");

    if (headerEmail) {
        return headerEmail.trim().toLowerCase();
    }

    const jwt = request.headers.get("cf-access-jwt-assertion");

    if (jwt) {
        try {
            const payload = jwt.split(".")[1];
            const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
            const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
            const decoded = JSON.parse(atob(padded));

            if (decoded.email) {
                return String(decoded.email).trim().toLowerCase();
            }
        } catch {
            // ignore malformed token
        }
    }

    if (env.ENVIRONMENT === "development" && env.DEV_EMAIL) {
        return String(env.DEV_EMAIL).trim().toLowerCase();
    }

    return null;
}

/**
 * 管理员邮箱支持多个，用英文/中文逗号、分号或空白分隔。
 * 例如：ADMIN_EMAIL=owner@163.com,backup@qq.com
 * 也兼容只填一个邮箱的旧配置。
 */
export function isAdmin(email, env) {
    if (!email) return false;

    const configured = [env.ADMIN_EMAIL, env.ADMIN_EMAILS]
        .filter(Boolean)
        .join(",")
        .trim();

    if (!configured) return false;

    const admins = configured
        .split(/[,;，\s]+/)
        .map(value => value.trim().toLowerCase())
        .filter(Boolean);

    return admins.includes(email.trim().toLowerCase());
}

export function getClientIp(request) {
    return (
        request.headers.get("cf-connecting-ip") ||
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
        "unknown"
    );
}

export async function sha256Hex(value) {
    const data = new TextEncoder().encode(String(value));
    const digest = await crypto.subtle.digest("SHA-256", data);

    return [...new Uint8Array(digest)]
        .map(byte => byte.toString(16).padStart(2, "0"))
        .join("");
}

export function isFile(value) {
    return Boolean(
        value &&
        typeof value === "object" &&
        typeof value.arrayBuffer === "function" &&
        typeof value.stream === "function"
    );
}

export function sanitizeText(value, maxLength) {
    return String(value ?? "")
        .replace(/\r\n/g, "\n")
        .trim()
        .slice(0, maxLength);
}

export function sanitizeSingleLine(value, maxLength) {
    return sanitizeText(value, maxLength).replace(/\s+/g, " ");
}

export function isValidDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

    const date = new Date(`${value}T00:00:00Z`);

    return (
        !Number.isNaN(date.getTime()) &&
        date.toISOString().slice(0, 10) === value
    );
}

const MIME_EXTENSIONS = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov"
};

export function extensionForMime(mime) {
    return MIME_EXTENSIONS[mime] || null;
}

export function isAllowedMime(mime) {
    return Boolean(MIME_EXTENSIONS[mime]);
}

export function isVideoMime(mime) {
    return typeof mime === "string" && mime.startsWith("video/");
}

/**
 * 读文件头判断真实类型，不能只信 Content-Type。
 */
export async function detectMime(file, declaredType = "") {
    const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());

    const ascii = (start, end) => {
        let value = "";
        for (let index = start; index < end; index += 1) {
            value += String.fromCharCode(bytes[index]);
        }
        return value;
    };

    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
        return "image/jpeg";
    }

    if (bytes[0] === 0x89 && ascii(1, 4) === "PNG") {
        return "image/png";
    }

    if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") {
        return "image/webp";
    }

    if (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a") {
        return "image/gif";
    }

    if (ascii(4, 8) === "ftyp") {
        return declaredType === "video/quicktime" ? "video/quicktime" : "video/mp4";
    }

    if (
        bytes[0] === 0x1a &&
        bytes[1] === 0x45 &&
        bytes[2] === 0xdf &&
        bytes[3] === 0xa3
    ) {
        return "video/webm";
    }

    return null;
}

export function nowIso() {
    return new Date().toISOString();
}
