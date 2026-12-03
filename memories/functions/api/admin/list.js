import { error, getAccessEmail, isAdmin, json } from "../_utils.js";

const ALLOWED_STATUS = new Set(["all", "pending", "approved", "rejected"]);

export async function onRequestGet({ request, env }) {
    const email = getAccessEmail(request, env);

    if (!isAdmin(email, env)) {
        return error("没有管理权限", 403);
    }

    const url = new URL(request.url);
    const status = url.searchParams.get("status") || "pending";

    if (!ALLOWED_STATUS.has(status)) {
        return error("状态不正确", 400);
    }

    const baseSql = `SELECT id, author, message, media_key, poster_key, media_type,
                            mime, size, taken_at, created_at, status
                     FROM memories`;

    const statement = status === "all"
        ? env.DB.prepare(`${baseSql} ORDER BY created_at DESC LIMIT 200`)
        : env.DB.prepare(`${baseSql} WHERE status = ? ORDER BY created_at DESC LIMIT 200`);

    const { results } = status === "all"
        ? await statement.all()
        : await statement.bind(status).all();

    return json({
        items: (results || []).map(row => ({
            id: row.id,
            author: row.author,
            message: row.message || "",
            mediaType: row.media_type,
            mediaUrl: `/api/media/${encodeURIComponent(row.media_key)}`,
            posterUrl: row.poster_key
                ? `/api/media/${encodeURIComponent(row.poster_key)}`
                : null,
            mime: row.mime,
            size: row.size,
            takenAt: row.taken_at,
            createdAt: row.created_at,
            status: row.status
        }))
    });
}
