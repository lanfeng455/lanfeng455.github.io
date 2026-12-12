import {
    detectMime,
    error,
    extensionForMime,
    getAccessEmail,
    getClientIp,
    isAdmin,
    isAllowedMime,
    isFile,
    isValidDate,
    isVideoMime,
    json,
    nowIso,
    sanitizeSingleLine,
    sanitizeText,
    sha256Hex
} from "./_utils.js";

const MAX_IMAGE_SIZE = 15 * 1024 * 1024;
const MAX_VIDEO_SIZE = 50 * 1024 * 1024;
const MAX_POSTER_SIZE = 2 * 1024 * 1024;
const MAX_SUBMISSIONS_PER_DAY = 10;

export async function onRequestPost({ request, env }) {
    const email = getAccessEmail(request, env);

    if (!email) {
        return error("请先通过好友验证", 401);
    }

    const admin = isAdmin(email, env);

    let form;

    try {
        form = await request.formData();
    } catch {
        return error("请使用表单上传文件", 400);
    }

    const author = sanitizeSingleLine(form.get("author"), 24);
    const date = String(form.get("date") || "");
    const message = sanitizeText(form.get("message"), 500);
    const file = form.get("file");
    const poster = form.get("poster");

    if (!author) {
        return error("请填写昵称", 400);
    }

    if (!isValidDate(date)) {
        return error("请选择正确的日期", 400);
    }

    if (!isFile(file)) {
        return error("请选择照片或视频", 400);
    }

    const mime = await detectMime(file, file.type);

    if (!mime || !isAllowedMime(mime)) {
        return error("只支持 JPG、PNG、WebP、GIF、MP4、WebM、MOV", 400);
    }

    const isVideo = isVideoMime(mime);
    const maxSize = isVideo ? MAX_VIDEO_SIZE : MAX_IMAGE_SIZE;

    if (file.size > maxSize) {
        return error(`文件不能超过 ${isVideo ? "50" : "15"} MB`, 413);
    }

    const emailHash = await sha256Hex(`email:${email}`);
    const ipHash = await sha256Hex(`ip:${getClientIp(request)}`);

    // 管理员不受每日投稿次数限制；文件大小限制仍然生效。
    if (!admin) {
        const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

        const recent = await env.DB.prepare(
            "SELECT COUNT(*) AS count FROM memories WHERE email_hash = ? AND created_at > ?"
        )
            .bind(emailHash, oneDayAgo)
            .first();

        if (Number(recent?.count || 0) >= MAX_SUBMISSIONS_PER_DAY) {
            return error("今天投稿次数已达上限，请明天再来", 429);
        }
    }

    const id = crypto.randomUUID();
    const extension = extensionForMime(mime) || "bin";
    const mediaKey = `${id}.${extension}`;
    let posterKey = null;
    let posterMime = null;

    if (isVideo && isFile(poster) && poster.size > 0) {
        if (poster.size > MAX_POSTER_SIZE) {
            return error("视频封面过大", 413);
        }

        posterMime = await detectMime(poster, poster.type);

        if (!posterMime || !posterMime.startsWith("image/")) {
            return error("视频封面格式不正确", 400);
        }

        const posterExtension = extensionForMime(posterMime) || "jpg";
        posterKey = `${id}-poster.${posterExtension}`;
    }

    try {
        await env.MEDIA.put(mediaKey, file.stream(), {
            httpMetadata: {
                contentType: mime,
                cacheControl: "private, max-age=31536000, immutable"
            }
        });

        if (posterKey) {
            await env.MEDIA.put(posterKey, poster.stream(), {
                httpMetadata: {
                    contentType: posterMime,
                    cacheControl: "private, max-age=31536000, immutable"
                }
            });
        }

        await env.DB.prepare(
            `INSERT INTO memories
                (id, author, message, media_key, poster_key, media_type, mime, size,
                 taken_at, created_at, status, email_hash, ip_hash)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
        )
            .bind(
                id,
                author,
                message,
                mediaKey,
                posterKey,
                isVideo ? "video" : "image",
                mime,
                file.size,
                date,
                nowIso(),
                emailHash,
                ipHash
            )
            .run();

        return json({ ok: true, id }, 201);
    } catch {
        try {
            await env.MEDIA.delete(mediaKey);
        } catch {
            // ignore cleanup error
        }

        if (posterKey) {
            try {
                await env.MEDIA.delete(posterKey);
            } catch {
                // ignore cleanup error
            }
        }

        return error("投稿失败，请稍后再试", 500);
    }
}
