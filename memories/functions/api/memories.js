import { error, getAccessEmail, json } from "./_utils.js";

export async function onRequestGet({ request, env }) {
    const email = getAccessEmail(request, env);

    if (!email) {
        return error("请先通过好友验证", 401);
    }

    if (!env.DB) {
        return error("D1 binding DB 未配置，请在 Worker 的 Bindings 里添加 DB", 500);
    }

    try {
        const { results } = await env.DB.prepare(
            `SELECT id, author, message, media_key, poster_key, media_type, taken_at, created_at
             FROM memories
             WHERE status = 'approved'
             ORDER BY taken_at DESC, created_at DESC`
        ).all();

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
                takenAt: row.taken_at,
                createdAt: row.created_at
            }))
        });
    } catch (err) {
        console.error("GET /api/memories failed", err);

        if (String(err?.message || "").includes("no such table")) {
            return error("D1 表 memories 不存在，请在 memories-db 执行 schema.sql", 500);
        }

        return error("读取回忆失败", 500);
    }
}
