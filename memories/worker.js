/* =========================================================
   Workers Static Assets 入口
   把 /api/* 转给原来的 Pages Functions；
   其他路径交给 env.ASSETS 提供静态文件。
========================================================= */

import { error } from "./functions/api/_utils.js";
import { onRequestGet as getMemories } from "./functions/api/memories.js";
import { onRequestPost as submitMemory } from "./functions/api/submit.js";
import { onRequestGet as getWhoami } from "./functions/api/whoami.js";
import { onRequestGet as getMedia } from "./functions/api/media/[key].js";
import { onRequestGet as listAdmin } from "./functions/api/admin/list.js";
import { onRequestPost as moderateAdmin } from "./functions/api/admin/moderate.js";

export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        const path = url.pathname;

        if (path === "/api/memories" && request.method === "GET") {
            return getMemories({ request, env, ctx, params: {} });
        }

        if (path === "/api/submit" && request.method === "POST") {
            return submitMemory({ request, env, ctx, params: {} });
        }

        if (path === "/api/whoami" && request.method === "GET") {
            return getWhoami({ request, env, ctx, params: {} });
        }

        if (path.startsWith("/api/media/") && request.method === "GET") {
            return getMedia({
                request,
                env,
                ctx,
                params: {
                    key: decodeURIComponent(path.slice("/api/media/".length))
                }
            });
        }

        if (path === "/api/admin/list" && request.method === "GET") {
            return listAdmin({ request, env, ctx, params: {} });
        }

        if (path === "/api/admin/moderate" && request.method === "POST") {
            return moderateAdmin({ request, env, ctx, params: {} });
        }

        if (path.startsWith("/api/")) {
            return error("接口不存在", 404);
        }

        return env.ASSETS.fetch(request);
    }
};
