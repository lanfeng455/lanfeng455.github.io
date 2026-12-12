import { getAccessEmail, isAdmin, json } from "./_utils.js";

/**
 * 诊断用：返回当前 Access 登录邮箱，以及它是否被识别为管理员。
 * 不会返回 ADMIN_EMAIL 的具体值，只返回是否已配置。
 */
export async function onRequestGet({ request, env }) {
    const email = getAccessEmail(request, env);

    return json({
        email: email || null,
        isAdmin: isAdmin(email, env),
        adminConfigured: Boolean(env.ADMIN_EMAIL || env.ADMIN_EMAILS)
    });
}
