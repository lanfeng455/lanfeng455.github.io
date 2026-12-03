import { error, getAccessEmail } from "../_utils.js";

function parseRange(rangeHeader, size) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());

    if (!match) return null;

    let start = match[1] === "" ? null : Number(match[1]);
    let end = match[2] === "" ? null : Number(match[2]);

    if (start === null && end === null) return null;

    if (start === null) {
        const suffixLength = Math.min(end, size);
        start = size - suffixLength;
        end = size - 1;
    } else if (end === null || end >= size) {
        end = size - 1;
    }

    if (start < 0 || start > end || start >= size) return null;

    return { start, end, length: end - start + 1 };
}

export async function onRequestGet({ request, env, params }) {
    const email = getAccessEmail(request, env);

    if (!email) {
        return error("请先通过好友验证", 401);
    }

    const key = decodeURIComponent(params.key || "");

    if (!key || key.includes("/") || key.includes("..") || key.length > 120) {
        return error("文件不存在", 404);
    }

    const head = await env.MEDIA.head(key);

    if (!head) {
        return error("文件不存在", 404);
    }

    const headers = {
        "Content-Type": head.httpMetadata?.contentType || "application/octet-stream",
        "Cache-Control": "private, max-age=31536000, immutable",
        "Accept-Ranges": "bytes"
    };

    if (head.httpEtag) {
        headers.ETag = head.httpEtag;
    }

    const rangeHeader = request.headers.get("Range");

    if (rangeHeader) {
        const range = parseRange(rangeHeader, head.size);

        if (!range) {
            return new Response(null, {
                status: 416,
                headers: {
                    "Content-Range": `bytes */${head.size}`
                }
            });
        }

        const object = await env.MEDIA.get(key, {
            range: { offset: range.start, length: range.length }
        });

        if (!object) {
            return error("文件不存在", 404);
        }

        return new Response(object.body, {
            status: 206,
            headers: {
                ...headers,
                "Content-Range": `bytes ${range.start}-${range.end}/${head.size}`,
                "Content-Length": String(range.length)
            }
        });
    }

    const object = await env.MEDIA.get(key);

    if (!object) {
        return error("文件不存在", 404);
    }

    return new Response(object.body, {
        headers: {
            ...headers,
            "Content-Length": String(head.size)
        }
    });
}
