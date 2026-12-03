import { error, getAccessEmail, isAdmin, json } from "../_utils.js";

const ALLOWED_ACTIONS = new Set(["approve", "reject", "delete"]);

export async function onRequestPost({ request, env }) {
    const email = getAccessEmail(request, env);

    if (!isAdmin(email, env)) {
        return error("没有管理权限", 403);
    }

    let body;

    try {
        body = await request.json();
    } catch {
        return error("请求格式不正确", 400);
    }

    const id = String(body.id || "");
    const action = String(body.action || "");

    if (!id) {
        return error("缺少回忆 id", 400);
    }

    if (!ALLOWED_ACTIONS.has(action)) {
        return error("操作不正确", 400);
    }

    if (action === "delete") {
        const row = await env.DB.prepare(
            "SELECT media_key, poster_key FROM memories WHERE id = ?"
        )
            .bind(id)
            .first();

        if (!row) {
            return error("回忆不存在", 404);
        }

        try {
            if (row.media_key) await env.MEDIA.delete(row.media_key);
            if (row.poster_key) await env.MEDIA.delete(row.poster_key);
        } catch {
            // 媒体删除失败也继续删除数据库记录
        }

        await env.DB.prepare("DELETE FROM memories WHERE id = ?").bind(id).run();

        return json({ ok: true });
    }

    const status = action === "approve" ? "approved" : "rejected";

    const result = await env.DB.prepare(
        "UPDATE memories SET status = ? WHERE id = ?"
    )
        .bind(status, id)
        .run();

    if (!result.success) {
        return error("更新失败", 500);
    }

    return json({ ok: true, status });
}
