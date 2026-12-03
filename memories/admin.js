/* =========================================================
   回忆录管理
========================================================= */

const STATUS_LABELS = {
    pending: "待审核",
    approved: "已通过",
    rejected: "已拒绝"
};

const state = {
    status: "pending",
    loading: false
};

let toastTimer = null;

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));


/* ===============================
   Boot
================================ */

document.addEventListener("DOMContentLoaded", init);

function init() {
    bindTabs();
    bindList();
    bindStatus();
    load();
}


/* ===============================
   Load
================================ */

async function load() {
    if (state.loading) return;

    state.loading = true;
    showStatus("正在加载…");

    try {
        const response = await fetch(
            `/api/admin/list?status=${encodeURIComponent(state.status)}`,
            { headers: { Accept: "application/json" } }
        );

        if (!response.ok) {
            if (response.status === 401 || response.status === 403) {
                throw new Error("没有管理权限。请确认已用站长邮箱通过 Cloudflare Access 登录。");
            }
            throw new Error("加载失败，请稍后再试。");
        }

        const data = await response.json();
        renderList(Array.isArray(data.items) ? data.items : []);
    } catch (error) {
        showStatus(errorMessage(error, "加载失败，请稍后再试。"), true);
    } finally {
        state.loading = false;
    }
}


/* ===============================
   Render
================================ */

function renderList(items) {
    const list = $("#admin-list");
    if (!list) return;

    list.innerHTML = "";

    if (!items.length) {
        showStatus(`没有${STATUS_LABELS[state.status] || ""}的回忆。`);
        return;
    }

    hideStatus();

    const fragment = document.createDocumentFragment();

    items.forEach(item => {
        const isVideo = item.mediaType === "video";
        const thumbnail = isVideo ? item.posterUrl : item.mediaUrl;
        const mediaUrl = item.mediaUrl;
        const statusLabel = STATUS_LABELS[item.status] || item.status;
        const actions = buildActions(item);

        const card = document.createElement("article");
        card.className = "admin-card";
        card.innerHTML = `
            <a class="admin-card__media" href="${escapeAttr(mediaUrl)}" target="_blank" rel="noreferrer" title="查看原文件">
                ${thumbnail
                    ? `<img src="${escapeAttr(thumbnail)}" alt="" loading="lazy" decoding="async">`
                    : `<div class="admin-card__media-fallback" aria-hidden="true">▶</div>`}
                ${isVideo ? `<span class="admin-card__video-badge">VIDEO</span>` : ""}
            </a>

            <div class="admin-card__body">
                <div class="admin-card__meta">
                    <span class="admin-card__author">${escapeHtml(item.author)}</span>
                    <span class="admin-card__date">${escapeHtml(formatDate(item.takenAt))}</span>
                    <span class="admin-card__status admin-card__status--${escapeAttr(item.status)}">${escapeHtml(statusLabel)}</span>
                    <span class="admin-card__date">${escapeHtml(item.mime)} · ${escapeHtml(formatBytes(item.size))}</span>
                </div>

                ${item.message
                    ? `<p class="admin-card__message">${escapeHtml(item.message)}</p>`
                    : `<p class="admin-card__empty-message">没有填写文字</p>`}

                <div class="admin-card__actions">
                    ${actions}
                </div>
            </div>
        `;

        fragment.appendChild(card);
    });

    list.appendChild(fragment);
}

function buildActions(item) {
    const buttons = [];
    const id = escapeAttr(item.id);

    if (item.status !== "approved") {
        buttons.push(`<button class="btn btn--primary" type="button" data-id="${id}" data-action="approve">通过</button>`);
    }

    if (item.status !== "rejected") {
        buttons.push(`<button class="btn btn--ghost" type="button" data-id="${id}" data-action="reject">${item.status === "approved" ? "下架" : "拒绝"}</button>`);
    }

    buttons.push(`<button class="btn btn--ghost" type="button" data-id="${id}" data-action="delete">删除</button>`);

    return buttons.join("");
}


/* ===============================
   Actions
================================ */

function bindTabs() {
    $$(".admin-tabs .filter").forEach(button => {
        button.addEventListener("click", () => {
            state.status = button.dataset.status || "pending";

            $$(".admin-tabs .filter").forEach(item => {
                item.classList.toggle("is-active", item === button);
            });

            load();
        });
    });
}

function bindList() {
    const list = $("#admin-list");
    if (!list) return;

    list.addEventListener("click", async event => {
        const button = event.target.closest("[data-action]");
        if (!button) return;

        const id = button.dataset.id;
        const action = button.dataset.action;

        if (action === "delete" && !window.confirm("确定删除这段回忆？删除后不可恢复。")) {
            return;
        }

        button.disabled = true;

        try {
            await moderate(id, action);
        } catch (error) {
            button.disabled = false;
            showToast(errorMessage(error, "操作失败，请稍后再试。"));
        }
    });
}

function errorMessage(error, fallback) {
    if (error instanceof TypeError) {
        return "无法连接服务器，请稍后重试。";
    }

    return error?.message || fallback;
}

function bindStatus() {
    const status = $("#admin-status");
    if (!status) return;

    status.addEventListener("click", event => {
        if (event.target.closest("#admin-retry")) {
            load();
        }
    });
}

async function moderate(id, action) {
    const response = await fetch("/api/admin/moderate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, action })
    });

    if (!response.ok) {
        let message = "操作失败，请稍后再试。";

        try {
            const data = await response.json();
            if (data.error) message = data.error;
        } catch {
            // ignore
        }

        throw new Error(message);
    }

    showToast(
        action === "approve"
            ? "已通过"
            : action === "reject"
                ? "已下架"
                : "已删除"
    );

    await load();
}


/* ===============================
   Status
================================ */

function showStatus(message, retry = false) {
    const status = $("#admin-status");
    const list = $("#admin-list");

    if (!status || !list) return;

    status.hidden = false;
    status.innerHTML = `
        <p>${escapeHtml(message)}</p>
        ${retry ? `<button class="btn btn--ghost" type="button" id="admin-retry">重试</button>` : ""}
    `;
    list.hidden = true;
}

function hideStatus() {
    const status = $("#admin-status");
    const list = $("#admin-list");

    if (status) status.hidden = true;
    if (list) list.hidden = false;
}


/* ===============================
   Helpers
================================ */

function formatDate(value) {
    if (!value) return "";
    const [year, month, day] = String(value).split("-");
    return `${year}.${month}.${day}`;
}

function formatBytes(bytes) {
    if (!bytes) return "0 B";

    const units = ["B", "KB", "MB", "GB"];
    const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);

    return `${(bytes / Math.pow(1024, index)).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function escapeHtml(value) {
    const map = {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    };

    return String(value ?? "").replace(/[&<>"']/g, character => map[character]);
}

function escapeAttr(value) {
    return escapeHtml(value);
}

function showToast(message) {
    const toast = $("#toast");
    if (!toast) return;

    toast.textContent = message;
    toast.classList.add("is-visible");

    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
        toast.classList.remove("is-visible");
    }, 3200);
}
