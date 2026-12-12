/* =========================================================
   朋友们的回忆 · 相册 + 时间轴
   私密站从 /api/memories 读取数据；
   GitHub Pages / 本地直接打开时使用 DEMO_MEMORIES。
========================================================= */

const DEMO_MEMORIES = [
    {
        id: "m-2026-06-18",
        author: "阿岚",
        date: "2026-06-18",
        location: "福州 · 旗山",
        message: "毕业那天，宿舍楼下的凤凰花开得有点过分。我们四个穿着睡衣冲下去拍照，最后谁也没赶上食堂的最后一顿饭。",
        media: {
            type: "image",
            src: "assets/memory-01.jpg",
            alt: "毕业那天在宿舍楼下拍的照片"
        }
    },
    {
        id: "m-2026-05-30",
        author: "小满",
        date: "2026-05-30",
        location: "厦门 · 环岛路",
        message: "你第一次带我去看海。风很大，头发乱得不像话，但你笑得很开心。",
        media: {
            type: "image",
            src: "assets/memory-02.jpg",
            alt: "海边被风吹乱的合影"
        }
    },
    {
        id: "m-2026-03-14",
        author: "老周",
        date: "2026-03-14",
        location: "广州 · 大学城",
        message: "凌晨三点的便利店，关东煮只剩最后一串鱼丸。我们把它分成了四份，然后继续回去改 bug。",
        media: {
            type: "video",
            src: "assets/memory-video.mp4",
            poster: "assets/memory-06.jpg",
            alt: "凌晨的便利店和还没熄灯的屏幕"
        }
    },
    {
        id: "m-2025-12-31",
        author: "阿沁",
        date: "2025-12-31",
        location: "福州 · 三坊七巷",
        message: "跨年夜没有烟花，我们在天台上读诗。读到一半楼下有人喊“新年快乐”，于是所有人都笑了。",
        media: {
            type: "image",
            src: "assets/memory-03.jpg",
            alt: "跨年夜天台上的云"
        }
    },
    {
        id: "m-2025-09-07",
        author: "迟夏",
        date: "2025-09-07",
        location: "上海 · 西岸",
        message: "第一次见面是在展览门口。你说我比头像看起来更安静，我说你比想象中更吵。",
        media: {
            type: "image",
            src: "assets/memory-04.jpg",
            alt: "展览门口的旧诗集"
        }
    },
    {
        id: "m-2024-10-20",
        author: "小唐",
        date: "2024-10-20",
        location: "广州 · 南沙",
        message: "那天演示翻车了三次，我们蹲在走廊里笑到直不起腰。后来想想，好像也没有那么糟。",
        media: {
            type: "image",
            src: "assets/memory-05.jpg",
            alt: "实验室走廊里的游戏画面"
        }
    },
    {
        id: "m-2024-06-01",
        author: "阿岚",
        date: "2024-06-01",
        location: "福州 · 旗山",
        message: "",
        media: {
            type: "image",
            src: "assets/memory-07.jpg",
            alt: "儿童节的两只小鸡"
        }
    }
];

let memories = DEMO_MEMORIES.slice();

const state = {
    filter: "all",
    sort: "desc",
    currentItems: [],
    activeId: null,
    detailId: null,
    detailIndex: -1,
    lastFocused: null,
    selectedFile: null,
    previewUrl: null,
    scrollRaf: null
};

const MAX_IMAGE_SIZE = 15 * 1024 * 1024;
const MAX_VIDEO_SIZE = 50 * 1024 * 1024;

let toastTimer = null;

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));


/* ===============================
   Boot
================================ */

document.addEventListener("DOMContentLoaded", init);

async function init() {
    setDefaultDate();
    configureMode();
    bindTopbar();
    bindFilters();
    bindAlbum();
    bindTimeline();
    bindDetail();
    bindSubmitModal();
    bindFileDrop();
    bindGlobalKeys();
    bindScrollSync();
    bindSpotlight();

    await loadAndRender();
}

function isStaticPreview() {
    return (
        new URLSearchParams(location.search).has("demo") ||
        location.protocol === "file:" ||
        location.hostname.endsWith("github.io")
    );
}

function configureMode() {
    const note = $("#form-note");
    const successText = $("#submit-success-text");

    if (note) {
        note.textContent = isStaticPreview()
            ? "当前为静态预览，表单不会真正上传文件。接入 Cloudflare 后即可真实投稿。"
            : "提交后会先进入待审核状态，通过后才会出现在相册里。";
    }

    if (successText) {
        successText.textContent = isStaticPreview()
            ? "静态预览：接入 Cloudflare 后，内容会先审核，再出现在相册里。"
            : "已经进入待审核状态，通过后会出现在相册里。";
    }
}

async function loadAndRender() {
    if (isStaticPreview()) {
        memories = DEMO_MEMORIES.slice();
        updateStats();
        renderAll();
        return;
    }

    setStatsPlaceholder();
    showLoading();

    const result = await loadMemories();

    if (!result || result.error) {
        showLoadError(result?.status);
        return;
    }

    memories = result.items;
    updateStats();
    renderAll();
}

async function loadMemories() {
    try {
        const response = await fetch("/api/memories", {
            headers: { Accept: "application/json" },
            credentials: "same-origin"
        });

        if (!response.ok) {
            return { error: true, status: response.status };
        }

        const data = await response.json();

        if (!Array.isArray(data.items)) {
            return { error: true, status: response.status };
        }

        return { items: data.items.map(normalizeMemory) };
    } catch {
        return { error: true, status: 0 };
    }
}

function normalizeMemory(item) {
    if (item.media) return item;

    return {
        id: item.id,
        author: item.author,
        date: item.takenAt,
        location: "",
        message: item.message || "",
        media: {
            type: item.mediaType,
            src: item.mediaUrl,
            poster: item.posterUrl || undefined,
            alt: `${item.author}的回忆`
        }
    };
}


/* ===============================
   Data
================================ */

function getVisibleMemories() {
    const items = state.filter === "all"
        ? memories.slice()
        : memories.filter(memory => memory.media.type === state.filter);

    items.sort((a, b) => {
        const result = a.date.localeCompare(b.date);
        return state.sort === "desc" ? -result : result;
    });

    return items;
}


/* ===============================
   Render
================================ */

function renderAll() {
    const items = getVisibleMemories();
    state.currentItems = items;

    if (!items.some(memory => memory.id === state.activeId)) {
        state.activeId = items[0]?.id || null;
    }

    renderAlbum(items);
    renderTimeline(items);
    updateCounts(items);

    const status = $("#album-status");
    if (status) status.hidden = true;

    requestAnimationFrame(updateActiveFromScroll);
}

function renderAlbum(items) {
    const grid = $("#album-grid");
    const empty = $("#album-empty");
    const status = $("#album-status");

    if (!grid || !empty) return;

    grid.innerHTML = "";
    if (status) status.hidden = true;

    if (!items.length) {
        grid.hidden = true;
        empty.hidden = false;
        empty.innerHTML = state.filter === "all"
            ? `<p>还没有回忆。</p><button class="btn btn--ghost" type="button" data-open-submit>写下第一段回忆</button>`
            : `<p>没有符合条件的回忆。</p><button class="btn btn--ghost" type="button" id="album-reset">查看全部</button>`;
        return;
    }

    grid.hidden = false;
    empty.hidden = true;

    const fragment = document.createDocumentFragment();

    items.forEach((memory, index) => {
        const isVideo = memory.media.type === "video";
        const thumb = isVideo ? memory.media.poster : memory.media.src;

        const tile = document.createElement("button");
        tile.type = "button";
        tile.className = "album-tile";
        tile.dataset.id = memory.id;
        tile.dataset.type = memory.media.type;
        tile.style.animationDelay = `${Math.min(index * 28, 210)}ms`;
        tile.setAttribute(
            "aria-label",
            `查看 ${formatDate(memory.date)} 的回忆`
        );
        tile.title = memory.message || "";

        tile.innerHTML = `
            <span class="album-tile__frame">
                ${thumb
                    ? `<img
                            src="${escapeAttr(thumb)}"
                            alt="${escapeAttr(memory.media.alt || `${memory.author}的回忆`)}"
                            loading="lazy"
                            decoding="async"
                        >`
                    : `<span class="album-tile__fallback" aria-hidden="true">▶</span>`}
                ${isVideo ? `<span class="album-tile__type">VIDEO</span><span class="album-tile__play" aria-hidden="true">▶</span>` : ""}
            </span>

            <span class="album-tile__plaque">
                ${memory.message ? `<span class="album-tile__caption">${escapeHtml(memory.message)}</span>` : ""}
                <span class="album-tile__meta">
                    <span class="album-tile__date">${formatDate(memory.date)}</span>
                </span>
            </span>
        `;

        fragment.appendChild(tile);
    });

    const addTile = document.createElement("button");
    addTile.type = "button";
    addTile.className = "album-tile album-tile--add";
    addTile.setAttribute("data-open-submit", "");
    addTile.style.animationDelay = `${Math.min(items.length * 28, 210)}ms`;
    addTile.innerHTML = `
        <span class="album-tile__frame album-tile__frame--add">
            <span class="album-tile__plus" aria-hidden="true">+</span>
        </span>
        <span class="album-tile__plaque">
            <span class="album-tile__caption">写下我的回忆</span>
            <span class="album-tile__meta"><span>点击投稿</span></span>
        </span>
    `;
    fragment.appendChild(addTile);

    grid.appendChild(fragment);
}

function renderTimeline(items) {
    const list = $("#timeline-list");
    if (!list) return;

    list.innerHTML = "";

    if (!items.length) return;

    const groups = new Map();

    items.forEach(memory => {
        const year = memory.date.slice(0, 4);

        if (!groups.has(year)) {
            groups.set(year, []);
        }

        groups.get(year).push(memory);
    });

    const fragment = document.createDocumentFragment();

    groups.forEach((entries, year) => {
        const yearElement = document.createElement("div");
        yearElement.className = "timeline-year";
        yearElement.textContent = year;
        fragment.appendChild(yearElement);

        entries.forEach(memory => {
            const isVideo = memory.media.type === "video";
            const thumb = isVideo ? memory.media.poster : memory.media.src;

            const item = document.createElement("button");
            item.type = "button";
            item.className = "timeline-item";
            item.dataset.id = memory.id;
            item.setAttribute(
                "aria-label",
                `查看 ${formatDate(memory.date)} 的回忆`
            );

            if (memory.id === state.activeId) {
                item.classList.add("is-active");
            }

            item.innerHTML = `
                <span class="timeline-item__text">
                    <span class="timeline-item__date" data-year="${year}">${formatMonthDay(memory.date)}</span>
                    ${memory.message ? `<span class="timeline-item__caption">${escapeHtml(memory.message)}</span>` : ""}
                </span>
                ${thumb
                    ? `<img class="timeline-item__thumb" src="${escapeAttr(thumb)}" alt="" loading="lazy" decoding="async">`
                    : `<span class="timeline-item__thumb timeline-item__thumb--fallback" aria-hidden="true">▶</span>`}
            `;

            fragment.appendChild(item);
        });
    });

    list.appendChild(fragment);
}

function updateCounts(items) {
    const units = {
        all: "段回忆",
        image: "张照片",
        video: "段视频"
    };

    const albumCount = $("#album-count");
    const timelineCount = $("#timeline-count");

    if (albumCount) {
        albumCount.textContent = `${items.length} ${units[state.filter] || "段回忆"}`;
    }

    if (timelineCount) {
        timelineCount.textContent = String(items.length);
    }
}

function updateStats() {
    const count = $("#stat-count");
    if (count) count.textContent = String(memories.length);
}

function setStatsPlaceholder() {
    const count = $("#stat-count");
    if (count) count.textContent = "—";
}

function showLoading() {
    const status = $("#album-status");
    const grid = $("#album-grid");
    const empty = $("#album-empty");
    const albumCount = $("#album-count");
    const timelineCount = $("#timeline-count");

    if (status) {
        status.hidden = false;
        status.innerHTML = "<p>正在加载回忆…</p>";
    }

    if (grid) grid.hidden = true;
    if (empty) empty.hidden = true;
    if (albumCount) albumCount.textContent = "…";
    if (timelineCount) timelineCount.textContent = "…";
}

function showLoadError(httpStatus) {
    const statusBox = $("#album-status");
    const grid = $("#album-grid");
    const empty = $("#album-empty");
    const albumCount = $("#album-count");
    const timelineCount = $("#timeline-count");

    const messages = {
        401: "登录状态失效，或接口没有经过 Cloudflare Access。请刷新页面；如果仍然出现，请检查 Worker 的 Access 设置。",
        403: "当前邮箱没有访问权限。请确认你的邮箱在 Access 策略里。",
        404: "接口地址不存在，请检查 Worker 是否部署成功。",
        500: "后端连接失败。请检查 Worker 的 DB / MEDIA 绑定和 D1 表。",
        0: "无法连接服务器，请稍后重试。"
    };

    const message = messages[httpStatus] || `加载失败（HTTP ${httpStatus || "未知"}）。`;

    if (statusBox) {
        statusBox.hidden = false;
        statusBox.innerHTML = `
            <p>${escapeHtml(message)}</p>
            <button class="btn btn--ghost" type="button" id="album-retry">重试</button>
        `;
    }

    if (grid) grid.hidden = true;
    if (empty) empty.hidden = true;
    if (albumCount) albumCount.textContent = "—";
    if (timelineCount) timelineCount.textContent = "—";
}


/* ===============================
   Album interactions
================================ */

function bindAlbum() {
    const section = $(".album-section");
    if (!section) return;

    section.addEventListener("click", event => {
        if (event.target.closest("[data-open-submit]")) {
            openSubmitModal();
            return;
        }

        if (event.target.closest("#album-reset")) {
            resetFilter();
            return;
        }

        if (event.target.closest("#album-retry")) {
            loadAndRender();
            return;
        }

        const tile = event.target.closest(".album-tile[data-id]");

        if (tile) {
            openDetail(tile.dataset.id);
        }
    });
}

function resetFilter() {
    state.filter = "all";

    $$(".filter").forEach(item => {
        item.classList.toggle("is-active", item.dataset.filter === "all");
    });

    renderAll();
}

function bindTimeline() {
    const list = $("#timeline-list");
    if (!list) return;

    list.addEventListener("click", event => {
        const item = event.target.closest(".timeline-item");

        if (item) {
            openDetail(item.dataset.id);
        }
    });
}

function setActiveTimeline(id) {
    state.activeId = id;

    $$(".timeline-item").forEach(item => {
        item.classList.toggle("is-active", item.dataset.id === id);
    });

    if (!window.matchMedia("(max-width: 900px)").matches) return;

    const item = $$(".timeline-item").find(element => element.dataset.id === id);
    const strip = $("#timeline-list");

    if (!item || !strip || strip.scrollWidth <= strip.clientWidth) return;

    strip.scrollTo({
        left: item.offsetLeft - strip.clientWidth / 2 + item.offsetWidth / 2,
        behavior: "smooth"
    });
}


/* ===============================
   Scroll sync
================================ */

function bindScrollSync() {
    window.addEventListener("scroll", requestScrollSync, { passive: true });
    window.addEventListener("resize", requestScrollSync, { passive: true });
}

function bindSpotlight() {
    const spotlight = $(".spotlight");
    if (!spotlight) return;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (window.matchMedia("(pointer: coarse)").matches) return;

    let frame = null;

    window.addEventListener("pointermove", event => {
        const x = event.clientX;
        const y = event.clientY;

        if (frame) return;

        frame = requestAnimationFrame(() => {
            frame = null;
            spotlight.style.setProperty("--spot-x", `${x}px`);
            spotlight.style.setProperty("--spot-y", `${y}px`);
        });
    }, { passive: true });
}

function requestScrollSync() {
    if (state.scrollRaf) return;

    state.scrollRaf = requestAnimationFrame(() => {
        state.scrollRaf = null;

        if ($("#detail")?.classList.contains("is-open")) return;

        updateActiveFromScroll();
    });
}

function updateActiveFromScroll() {
    const tiles = $$(".album-tile[data-id]");
    if (!tiles.length) return;

    const target = window.innerHeight * 0.35;
    let best = null;
    let bestDistance = Infinity;

    tiles.forEach(tile => {
        const rect = tile.getBoundingClientRect();

        if (rect.bottom < 0 || rect.top > window.innerHeight) return;

        const center = rect.top + rect.height / 2;
        const distance = Math.abs(center - target);

        if (distance < bestDistance) {
            bestDistance = distance;
            best = tile;
        }
    });

    if (best && best.dataset.id !== state.activeId) {
        setActiveTimeline(best.dataset.id);
    }
}


/* ===============================
   Filters / sort
================================ */

function bindFilters() {
    $$(".filter").forEach(button => {
        button.addEventListener("click", () => {
            state.filter = button.dataset.filter || "all";

            $$(".filter").forEach(item => {
                item.classList.toggle("is-active", item === button);
            });

            renderAll();
        });
    });

    const sortToggle = $("#sort-toggle");

    if (sortToggle) {
        sortToggle.addEventListener("click", () => {
            state.sort = state.sort === "desc" ? "asc" : "desc";

            sortToggle.classList.toggle("is-asc", state.sort === "asc");
            sortToggle.setAttribute(
                "aria-label",
                state.sort === "desc" ? "排序：最新在前" : "排序：从早到晚"
            );
            sortToggle.innerHTML = `${state.sort === "desc" ? "最新在前" : "从早到晚"} <span aria-hidden="true">↓</span>`;

            renderAll();
        });
    }

}


/* ===============================
   Detail modal
================================ */

function bindDetail() {
    $("#detail-close")?.addEventListener("click", closeDetail);
    $("#detail-prev")?.addEventListener("click", () => stepDetail(-1));
    $("#detail-next")?.addEventListener("click", () => stepDetail(1));
    $(".detail__backdrop")?.addEventListener("click", closeDetail);
}

function openDetail(id) {
    const detail = $("#detail");
    if (!detail) return;

    const index = state.currentItems.findIndex(memory => memory.id === id);
    if (index === -1) return;

    state.detailId = id;
    state.detailIndex = index;
    state.lastFocused = document.activeElement;

    renderDetail();

    detail.classList.add("is-open");
    detail.setAttribute("aria-hidden", "false");
    syncBodyLock();
    setActiveTimeline(id);

    $("#detail-close")?.focus();
}

function renderDetail() {
    const memory = state.currentItems[state.detailIndex];
    if (!memory) return;

    const media = $("#detail-media");
    if (!media) return;

    media.innerHTML = "";

    if (memory.media.type === "video") {
        const video = document.createElement("video");
        video.src = memory.media.src;
        if (memory.media.poster) video.poster = memory.media.poster;
        video.controls = true;
        video.autoplay = true;
        video.playsInline = true;
        video.setAttribute("aria-label", memory.media.alt || "回忆视频");
        media.appendChild(video);
    } else {
        const image = document.createElement("img");
        image.src = memory.media.src;
        image.alt = memory.media.alt || `${memory.author}的回忆`;
        media.appendChild(image);
    }

    const author = $("#detail-author");
    const message = $("#detail-message");
    const location = $("#detail-location");
    const date = $("#detail-date");
    const counter = $("#detail-counter");
    const detail = $("#detail");

    if (author) author.textContent = memory.author;

    if (message) {
        message.textContent = memory.message || "";
        message.hidden = !memory.message;
    }

    $(".detail__body")?.classList.toggle("is-textless", !memory.message);

    if (location) location.textContent = memory.location || "";

    if (date) {
        date.textContent = formatDate(memory.date);
        date.setAttribute("datetime", memory.date);
    }

    if (counter) {
        counter.textContent = `${state.detailIndex + 1} / ${state.currentItems.length}`;
    }

    detail?.classList.toggle("is-single", state.currentItems.length <= 1);
}

function stepDetail(direction) {
    const total = state.currentItems.length;
    if (total <= 1) return;

    state.detailIndex = (state.detailIndex + direction + total) % total;
    state.detailId = state.currentItems[state.detailIndex].id;

    renderDetail();
    setActiveTimeline(state.detailId);
}

function closeDetail() {
    const detail = $("#detail");
    if (!detail) return;

    detail.classList.remove("is-open");
    detail.setAttribute("aria-hidden", "true");
    syncBodyLock();

    const media = $("#detail-media");
    const video = $("video", media);

    if (video) {
        video.pause();
        video.removeAttribute("src");
        video.load();
    }

    if (media) media.innerHTML = "";

    state.detailId = null;
    state.detailIndex = -1;

    if (state.lastFocused && typeof state.lastFocused.focus === "function") {
        state.lastFocused.focus();
    }

    requestAnimationFrame(updateActiveFromScroll);
}


/* ===============================
   Submit modal
================================ */

function bindSubmitModal() {
    const modal = $("#submit-modal");
    if (!modal) return;

    $("#open-submit")?.addEventListener("click", openSubmitModal);
    $("#open-submit-top")?.addEventListener("click", openSubmitModal);

    $$("[data-open-submit]").forEach(button => {
        button.addEventListener("click", openSubmitModal);
    });

    $$("[data-close-submit]").forEach(button => {
        button.addEventListener("click", closeSubmitModal);
    });

    $("#success-close")?.addEventListener("click", () => {
        closeSubmitModal();
        scrollToAlbum();
    });

    $("#submit-form")?.addEventListener("submit", handleSubmit);
}

function openSubmitModal() {
    const modal = $("#submit-modal");
    if (!modal) return;

    state.lastFocused = document.activeElement;

    showSubmitForm();

    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    syncBodyLock();

    window.setTimeout(() => {
        $('input[name="author"]', modal)?.focus();
    }, 120);
}

function closeSubmitModal() {
    const modal = $("#submit-modal");
    if (!modal) return;

    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    syncBodyLock();

    window.setTimeout(() => {
        if (!modal.classList.contains("is-open")) {
            resetSubmitForm();
        }
    }, 360);

    if (state.lastFocused && typeof state.lastFocused.focus === "function") {
        state.lastFocused.focus();
    }
}

function showSubmitForm() {
    const head = $("#submit-head");
    const form = $("#submit-form");
    const note = $("#form-note");
    const actions = $("#form-actions");
    const success = $("#submit-success");

    if (head) head.hidden = false;
    if (form) form.hidden = false;
    if (note) note.hidden = false;
    if (actions) actions.hidden = false;
    if (success) success.hidden = true;
}

function showSubmitSuccess() {
    const head = $("#submit-head");
    const form = $("#submit-form");
    const note = $("#form-note");
    const actions = $("#form-actions");
    const success = $("#submit-success");

    if (head) head.hidden = true;
    if (form) form.hidden = true;
    if (note) note.hidden = true;
    if (actions) actions.hidden = true;
    if (success) success.hidden = false;
}

function resetSubmitForm() {
    const form = $("#submit-form");
    if (!form) return;

    form.reset();
    setDefaultDate();
    clearSelectedFile();
    setSubmitting(false);
    showSubmitForm();
}

function setSubmitting(busy) {
    const button = $("#submit-button");
    if (!button) return;

    button.disabled = Boolean(busy);
    button.innerHTML = busy
        ? "提交中…"
        : '提交回忆 <span aria-hidden="true">→</span>';
}

async function handleSubmit(event) {
    event.preventDefault();

    const form = event.currentTarget;
    const author = form.elements.author.value.trim();
    const date = form.elements.date.value;
    const message = form.elements.message.value.trim();
    const consent = form.elements.consent.checked;

    if (!author) {
        showToast("先留下一个昵称吧");
        form.elements.author.focus();
        return;
    }

    if (!date) {
        showToast("选一个回忆发生的日期吧");
        form.elements.date.focus();
        return;
    }

    if (!state.selectedFile) {
        showToast("再选一张照片或一段视频吧");
        $("#dropzone")?.focus();
        return;
    }

    if (!consent) {
        showToast("请确认这段回忆可以分享");
        form.elements.consent.focus();
        return;
    }

    if (isStaticPreview()) {
        showSubmitSuccess();
        showToast("已收到（静态预览，不会真正保存）");
        return;
    }

    setSubmitting(true);

    try {
        const preparedFile = await prepareUploadFile(state.selectedFile);
        const poster = preparedFile.type.startsWith("video/")
            ? await createVideoPoster(preparedFile)
            : null;

        const body = new FormData();
        body.append("author", author);
        body.append("date", date);
        body.append("message", message);
        body.append("file", preparedFile, preparedFile.name || "memory");

        if (poster) {
            body.append("poster", poster, poster.name);
        }

        const response = await fetch("/api/submit", {
            method: "POST",
            body
        });

        if (!response.ok) {
            let errorMessage = "提交失败，请稍后再试";

            try {
                const data = await response.json();
                if (data.error) errorMessage = data.error;
            } catch {
                // ignore invalid error body
            }

            throw new Error(errorMessage);
        }

        showSubmitSuccess();
        showToast("已提交，等待审核");
    } catch (error) {
        showToast(error.message || "提交失败，请稍后再试");
    } finally {
        setSubmitting(false);
    }
}

/**
 * 图片在上传前压缩成 WebP，顺便去掉 EXIF；
 * 动图 GIF 和视频保持原文件。
 */
async function prepareUploadFile(file) {
    if (!file.type.startsWith("image/") || file.type === "image/gif") {
        return file;
    }

    try {
        const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
        const maxSide = 2000;
        const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
        const width = Math.max(1, Math.round(bitmap.width * scale));
        const height = Math.max(1, Math.round(bitmap.height * scale));

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;

        const context = canvas.getContext("2d");
        if (!context) {
            bitmap.close?.();
            return file;
        }

        context.drawImage(bitmap, 0, 0, width, height);
        bitmap.close?.();

        const blob = await new Promise(resolve => {
            canvas.toBlob(resolve, "image/webp", 0.82);
        });

        if (!blob || blob.size >= file.size) {
            return file;
        }

        const baseName = file.name.replace(/\.[^.]+$/, "") || "memory";
        const type = blob.type || "image/webp";
        const extension = type === "image/png" ? "png" : type === "image/jpeg" ? "jpg" : "webp";

        return new File([blob], `${baseName}.${extension}`, { type });
    } catch {
        return file;
    }
}

/**
 * 从视频第一帧附近截一张封面图。
 */
function createVideoPoster(file) {
    return new Promise(resolve => {
        const url = URL.createObjectURL(file);
        const video = document.createElement("video");
        let settled = false;

        video.preload = "metadata";
        video.muted = true;
        video.playsInline = true;
        video.src = url;

        const finish = result => {
            if (settled) return;
            settled = true;

            URL.revokeObjectURL(url);
            video.pause();
            video.removeAttribute("src");
            resolve(result);
        };

        const capture = () => {
            try {
                const maxSide = 1280;
                const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
                const canvas = document.createElement("canvas");
                canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
                canvas.height = Math.max(1, Math.round(video.videoHeight * scale));

                const context = canvas.getContext("2d");
                if (!context) return finish(null);

                context.drawImage(video, 0, 0, canvas.width, canvas.height);

                canvas.toBlob(blob => {
                    if (!blob) return finish(null);
                    finish(new File([blob], "poster.jpg", { type: "image/jpeg" }));
                }, "image/jpeg", 0.8);
            } catch {
                finish(null);
            }
        };

        video.addEventListener("loadeddata", () => {
            try {
                const target = Math.min(0.15, Math.max(0.01, (video.duration || 1) / 10));
                video.currentTime = target;
            } catch {
                capture();
            }
        }, { once: true });

        video.addEventListener("seeked", capture, { once: true });
        video.addEventListener("error", () => finish(null), { once: true });

        window.setTimeout(() => finish(null), 4000);
    });
}


/* ===============================
   File drop / preview
================================ */

function bindFileDrop() {
    const dropzone = $("#dropzone");
    const fileInput = $("#file-input");

    if (!dropzone || !fileInput) return;

    dropzone.addEventListener("click", event => {
        if (event.target.closest("#remove-file")) return;
        fileInput.click();
    });

    dropzone.addEventListener("keydown", event => {
        if (event.target.closest("#remove-file")) return;

        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            fileInput.click();
        }
    });

    fileInput.addEventListener("change", () => {
        const file = fileInput.files?.[0];
        if (file) setSelectedFile(file);
        fileInput.value = "";
    });

    ["dragenter", "dragover"].forEach(type => {
        dropzone.addEventListener(type, event => {
            event.preventDefault();
            dropzone.classList.add("is-dragover");
        });
    });

    ["dragleave", "dragend"].forEach(type => {
        dropzone.addEventListener(type, event => {
            event.preventDefault();
            dropzone.classList.remove("is-dragover");
        });
    });

    dropzone.addEventListener("drop", event => {
        event.preventDefault();
        dropzone.classList.remove("is-dragover");

        const file = event.dataTransfer?.files?.[0];
        if (file) setSelectedFile(file);
    });

    $("#remove-file")?.addEventListener("click", event => {
        event.stopPropagation();
        clearSelectedFile();
    });
}

function setSelectedFile(file) {
    const isImage = file.type.startsWith("image/");
    const isVideo = file.type.startsWith("video/");

    if (!isImage && !isVideo) {
        showToast("请选择图片或视频文件");
        return;
    }

    const limit = isVideo ? MAX_VIDEO_SIZE : MAX_IMAGE_SIZE;

    if (file.size > limit) {
        showToast(`${isVideo ? "视频" : "图片"}太大了，请控制在 ${isVideo ? "50" : "15"} MB 以内`);
        return;
    }

    clearSelectedFile();

    state.selectedFile = file;
    state.previewUrl = URL.createObjectURL(file);

    const image = $("#preview-image");
    const video = $("#preview-video");

    if (isImage) {
        image.src = state.previewUrl;
        image.hidden = false;
        video.hidden = true;
        video.pause();
        video.removeAttribute("src");
    } else {
        video.src = state.previewUrl;
        video.hidden = false;
        image.hidden = true;
        image.removeAttribute("src");
    }

    $("#preview-name").textContent = `${file.name} · ${formatBytes(file.size)}`;
    $("#dropzone-empty").hidden = true;
    $("#dropzone-preview").hidden = false;
}

function clearSelectedFile() {
    state.selectedFile = null;

    if (state.previewUrl) {
        URL.revokeObjectURL(state.previewUrl);
        state.previewUrl = null;
    }

    const image = $("#preview-image");
    const video = $("#preview-video");
    const empty = $("#dropzone-empty");
    const preview = $("#dropzone-preview");

    if (image) {
        image.hidden = true;
        image.removeAttribute("src");
    }

    if (video) {
        video.hidden = true;
        video.pause();
        video.removeAttribute("src");
    }

    if (empty) empty.hidden = false;
    if (preview) preview.hidden = true;
    if ($("#preview-name")) $("#preview-name").textContent = "";
}


/* ===============================
   Global keys / body lock
================================ */

function bindGlobalKeys() {
    document.addEventListener("keydown", event => {
        const detail = $("#detail");
        const submitModal = $("#submit-modal");

        if (detail?.classList.contains("is-open")) {
            if (event.key === "Escape") closeDetail();
            if (event.key === "ArrowLeft") {
                event.preventDefault();
                stepDetail(-1);
            }
            if (event.key === "ArrowRight") {
                event.preventDefault();
                stepDetail(1);
            }
            trapFocus(detail, event);
            return;
        }

        if (submitModal?.classList.contains("is-open")) {
            if (event.key === "Escape") closeSubmitModal();
            trapFocus(submitModal, event);
        }
    });
}

function syncBodyLock() {
    const shouldLock =
        $("#detail")?.classList.contains("is-open") ||
        $("#submit-modal")?.classList.contains("is-open");

    document.body.classList.toggle("is-locked", Boolean(shouldLock));
}

function trapFocus(container, event) {
    if (event.key !== "Tab") return;

    const focusable = $$(
        'button, [href], input, textarea, select, [tabindex]:not([tabindex="-1"])',
        container
    ).filter(element => !element.disabled && element.getClientRects().length > 0);

    if (!focusable.length) return;

    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
    }
}


/* ===============================
   Topbar
================================ */

function bindTopbar() {
    const topbar = $("#topbar");
    if (!topbar) return;

    function update() {
        topbar.classList.toggle("is-scrolled", window.scrollY > 24);
    }

    window.addEventListener("scroll", update, { passive: true });
    update();
}


/* ===============================
   Helpers
================================ */

function setDefaultDate() {
    const input = $('input[name="date"]');
    if (input && !input.value) input.value = todayISO();
}

function todayISO() {
    const date = new Date();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${date.getFullYear()}-${month}-${day}`;
}

function formatDate(isoDate) {
    const [year, month, day] = isoDate.split("-");
    return `${year}.${month}.${day}`;
}

function formatMonthDay(isoDate) {
    const [, month, day] = isoDate.split("-");
    return `${month}.${day}`;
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

function scrollToAlbum() {
    const album = $(".album-section");
    if (!album) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    album.scrollIntoView({
        behavior: reducedMotion ? "auto" : "smooth",
        block: "start"
    });
}
