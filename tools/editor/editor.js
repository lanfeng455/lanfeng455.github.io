(function () {
  'use strict';

  function $(selector) {
    return document.querySelector(selector);
  }

  var els = {
    docTitle: $('#docTitle'),
    docFile: $('#docFile'),
    saveState: $('#saveState'),
    saveStateText: $('#saveStateText'),
    btnSave: $('#btnSaveTop'),
    btnBuild: $('#btnBuildTop'),
    btnView: $('#btnView'),
    btnNew: $('#btnNew'),
    articleList: $('#articleList'),
    btnPickImage: $('#btnPickImage'),
    btnRefreshImages: $('#btnRefreshImages'),
    imageGrid: $('#imageGrid'),
    editorPane: $('#editorPane'),
    editor: $('#editor'),
    charCount: $('#charCount'),
    previewFrame: $('#previewFrame'),
    previewStatus: $('#previewStatus'),
    newModal: $('#newModal'),
    newForm: $('#newForm'),
    newFormError: $('#newFormError'),
    btnCloseModal: $('#btnCloseModal'),
    btnCancelModal: $('#btnCancelModal'),
    btnCreate: $('#btnCreate'),
    filePicker: $('#filePicker'),
    toast: $('#toast')
  };

  var state = {
    articles: [],
    images: [],
    imagesSignature: '',
    defaults: null,
    currentId: null,
    currentSlug: null,
    dirty: false,
    busy: false,
    previewTimer: null,
    previewSeq: 0,
    toastTimer: null
  };

  var NEW_FIELDS = [
    'title', 'slug', 'deck', 'date', 'book', 'book_author',
    'chapter', 'category', 'issue', 'order', 'kicker'
  ];

  /* ---------- 基础工具 ---------- */

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  async function api(url, options) {
    var res;
    try {
      res = await fetch(url, options);
    } catch (err) {
      throw new Error('无法连接本地服务，请确认 python tools/editor.py 仍在运行');
    }
    var data = null;
    try {
      data = await res.json();
    } catch (err) {
      data = null;
    }
    if (!res.ok || !data || data.ok === false) {
      throw new Error((data && data.error) || ('请求失败（HTTP ' + res.status + '）'));
    }
    return data;
  }

  function postJSON(url, payload) {
    return api(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
  }

  function toast(message, isError) {
    els.toast.textContent = message;
    els.toast.classList.toggle('error', !!isError);
    els.toast.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () {
      els.toast.classList.remove('show');
    }, isError ? 4200 : 2400);
  }

  /* ---------- 顶栏 / 状态 ---------- */

  function setDirty(dirty) {
    state.dirty = dirty;
    renderSaveState();
  }

  function renderSaveState() {
    els.saveState.classList.toggle('dirty', state.dirty);
    if (!state.currentId) {
      els.saveStateText.textContent = '未选择';
    } else {
      els.saveStateText.textContent = state.dirty ? '未保存' : '已保存';
    }
  }

  function updateCharCount() {
    els.charCount.textContent = els.editor.value.length + ' 字符';
  }

  function updateDocHeader() {
    els.editor.readOnly = !state.currentId;
    if (!state.currentId) {
      els.docTitle.textContent = '选择或新建一篇文章';
      els.docFile.textContent = '';
    } else {
      var item = findArticle(state.currentId);
      els.docTitle.textContent = (item && item.title) || state.currentId;
      els.docFile.textContent = state.currentId + '.md';
    }
    renderSaveState();
    updateCharCount();
    updateViewLink();
  }

  function updateViewLink() {
    if (!state.currentId) {
      els.btnView.hidden = true;
      return;
    }
    var item = findArticle(state.currentId);
    var slug = state.currentSlug || (item && item.slug) || state.currentId;
    if (!item || !item.built) {
      els.btnView.hidden = true;
      return;
    }
    els.btnView.href = '/site/pages/articles/' + encodeURIComponent(slug) + '.html';
    els.btnView.hidden = false;
  }

  function findArticle(id) {
    for (var i = 0; i < state.articles.length; i++) {
      if (state.articles[i].id === id) return state.articles[i];
    }
    return null;
  }

  function setBusy(busy) {
    state.busy = busy;
    els.btnSave.disabled = busy;
    els.btnBuild.disabled = busy;
    els.btnNew.disabled = busy;
    els.btnBuild.textContent = busy ? '处理中…' : '保存并生成';
  }

  /* ---------- 文章列表 ---------- */

  function renderArticleList() {
    if (!state.articles.length) {
      els.articleList.innerHTML = '<li class="list-empty">还没有文章，点击「新建」开始</li>';
      return;
    }
    els.articleList.innerHTML = state.articles.map(function (a) {
      var active = a.id === state.currentId ? ' active' : '';
      var bits = [];
      if (a.date) bits.push(a.date);
      if (a.issue) bits.push('No.' + a.issue);
      bits.push(a.built ? '已生成' : '未生成');
      return '<li>' +
        '<button type="button" class="article-item' + active + '" data-id="' + esc(a.id) + '">' +
          '<span class="a-title">' + esc(a.title || a.id) + '</span>' +
          '<span class="a-meta">' + esc(bits.join(' · ')) + '</span>' +
        '</button>' +
        '</li>';
    }).join('');
  }

  async function refreshArticles() {
    var data = await api('/api/articles');
    state.articles = data.articles || [];
    state.defaults = data.defaults || null;
    renderArticleList();
    updateDocHeader();
  }

  async function openArticle(id, skipConfirm) {
    if (!skipConfirm && state.dirty && !window.confirm('当前文章还有未保存的修改，确定要切换吗？')) {
      return;
    }
    var data = await api('/api/article?id=' + encodeURIComponent(id));
    state.currentId = data.id;
    state.currentSlug = (data.meta && data.meta.slug) || data.id;
    els.editor.value = data.content || '';
    setDirty(false);
    try {
      localStorage.setItem('article-editor:last', id);
    } catch (err) {
      /* ignore */
    }
    renderArticleList();
    updateDocHeader();
    els.editor.scrollTop = 0;
    schedulePreview(0);
  }

  /* ---------- 图片库 ---------- */

  async function refreshImages(force) {
    var data = await api('/api/images');
    var images = data.images || [];
    var signature = images.map(function (img) {
      return img.name + ':' + img.size + ':' + img.mtime;
    }).join('|');
    if (!force && signature === state.imagesSignature) return;
    state.imagesSignature = signature;
    state.images = images;
    renderImageGrid();
  }

  function renderImageGrid() {
    if (!state.images.length) {
      els.imageGrid.innerHTML = '<p class="img-empty">还没有图片</p>';
      return;
    }
    els.imageGrid.innerHTML = state.images.map(function (img) {
      var url = '/site/pages/articles/images/' + encodeURIComponent(img.name);
      return '<button type="button" class="img-thumb" data-name="' + esc(img.name) + '" title="' + esc(img.name) + '">' +
        '<img src="' + url + '" alt="' + esc(img.name) + '" loading="lazy">' +
        '<span class="img-name">' + esc(img.name) + '</span>' +
        '</button>';
    }).join('');
  }

  /* ---------- 编辑器插入工具 ---------- */

  function fireInput() {
    els.editor.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function insertBlock(payload, selectText) {
    var value = els.editor.value;
    var start = els.editor.selectionStart;
    var end = els.editor.selectionEnd;
    var before = value.slice(0, start);
    var after = value.slice(end);

    var prefix = '';
    if (before && !before.endsWith('\n\n')) {
      prefix = before.endsWith('\n') ? '\n' : '\n\n';
    }
    var suffix = '';
    if (after && !after.startsWith('\n\n')) {
      suffix = after.startsWith('\n') ? '\n' : '\n\n';
    }

    els.editor.setRangeText(prefix + payload + suffix, start, end, 'end');
    var base = start + prefix.length;
    els.editor.focus();
    if (selectText) {
      var idx = payload.indexOf(selectText);
      if (idx !== -1) {
        els.editor.selectionStart = base + idx;
        els.editor.selectionEnd = base + idx + selectText.length;
      } else {
        els.editor.selectionStart = els.editor.selectionEnd = base + payload.length;
      }
    } else {
      els.editor.selectionStart = els.editor.selectionEnd = base + payload.length;
    }
    fireInput();
  }

  function wrapSelection(before, after, placeholder) {
    var start = els.editor.selectionStart;
    var end = els.editor.selectionEnd;
    var selected = els.editor.value.slice(start, end);
    var inner = selected || placeholder;
    els.editor.setRangeText(before + inner + after, start, end, 'end');
    els.editor.focus();
    els.editor.selectionStart = start + before.length;
    els.editor.selectionEnd = start + before.length + inner.length;
    fireInput();
  }

  function toggleQuote() {
    var value = els.editor.value;
    var start = value.lastIndexOf('\n', els.editor.selectionStart - 1) + 1;
    var end = value.indexOf('\n', els.editor.selectionEnd);
    if (end === -1) end = value.length;

    var lines = value.slice(start, end).split('\n');
    var allQuoted = lines.every(function (line) {
      return line.trim() === '' || line.indexOf('> ') === 0;
    });
    var next = lines.map(function (line) {
      if (line.trim() === '') return line;
      return allQuoted ? line.replace(/^> ?/, '') : '> ' + line;
    }).join('\n');

    els.editor.setRangeText(next, start, end, 'end');
    els.editor.focus();
    fireInput();
  }

  function markdownImagePath(name) {
    return 'images/' + String(name)
      .replace(/\s/g, '%20')
      .replace(/\(/g, '%28')
      .replace(/\)/g, '%29');
  }

  function insertImageRef(path, caption, collapseEnd) {
    var safeCaption = String(caption || '').replace(/[\[\]]/g, '');
    var payload = '![' + safeCaption + '](' + path + ')';
    insertBlock(payload, collapseEnd ? null : safeCaption);
  }

  function nextNoteNumber() {
    var matches = els.editor.value.match(/^:::\s*note\b/gm) || [];
    var n = matches.length + 1;
    return n < 10 ? '0' + n : String(n);
  }

  function handleAction(action) {
    if (!state.currentId) {
      toast('请先新建或选择一篇文章', true);
      return;
    }
    switch (action) {
      case 'h2':
        insertBlock('## 小标题', '小标题');
        break;
      case 'bold':
        wrapSelection('**', '**', '加粗文字');
        break;
      case 'quote':
        toggleQuote();
        break;
      case 'hr':
        insertBlock('---');
        break;
      case 'note':
        insertBlock(':::note ' + nextNoteNumber() + ' 标题\n内容\n:::', '标题');
        break;
      case 'case':
        insertBlock(':::case 案例标题\n案例正文\n:::', '案例标题');
        break;
      case 'image':
        els.filePicker.click();
        break;
      default:
        break;
    }
  }

  /* ---------- 图片上传 ---------- */

  function isImageFile(file) {
    return (file.type && file.type.indexOf('image/') === 0) ||
      /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(file.name || '');
  }

  function uniqueImageName(file, index, total) {
    var name = file.name || 'image.png';
    if (/^image\.(png|jpe?g|gif|webp|bmp)$/i.test(name)) {
      var now = new Date();
      function pad(n) { return String(n).padStart(2, '0'); }
      var stamp = String(now.getFullYear()) + pad(now.getMonth() + 1) + pad(now.getDate()) +
        '-' + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds());
      var ext = (name.split('.').pop() || 'png').toLowerCase();
      return '截图-' + stamp + (total > 1 ? '-' + (index + 1) : '') + '.' + ext;
    }
    return name;
  }

  async function handleFiles(fileList) {
    if (!state.currentId) {
      toast('请先新建或选择一篇文章', true);
      return;
    }
    var files = Array.from(fileList || []);
    var images = files.filter(isImageFile);
    if (!images.length) {
      toast('没有可上传的图片文件', true);
      return;
    }

    var inserted = 0;
    var reused = 0;
    for (var i = 0; i < images.length; i++) {
      var original = images[i];
      var renamed = uniqueImageName(original, i, images.length);
      var uploadFile = renamed === original.name
        ? original
        : new File([original], renamed, { type: original.type || 'image/png' });

      toast('正在上传 ' + (i + 1) + '/' + images.length + '：' + uploadFile.name);
      try {
        var data = await api('/api/upload?name=' + encodeURIComponent(uploadFile.name), {
          method: 'POST',
          headers: { 'Content-Type': uploadFile.type || 'application/octet-stream' },
          body: uploadFile
        });
        insertImageRef(markdownImagePath(data.name), data.caption, i < images.length - 1);
        inserted++;
        if (data.reused) reused++;
      } catch (err) {
        toast('上传失败：' + err.message, true);
        break;
      }
    }

    if (inserted) {
      await refreshImages(true);
      schedulePreview(80);
      if (reused === inserted) {
        toast('图片已在图片库中，直接复用已有引用');
      } else if (reused) {
        toast('已上传并插入 ' + inserted + ' 张图片（其中 ' + reused + ' 张复用已有图片）');
      } else {
        toast('已上传并插入 ' + inserted + ' 张图片');
      }
    }
  }

  /* ---------- 实时预览 ---------- */

  function schedulePreview(delay) {
    clearTimeout(state.previewTimer);
    state.previewTimer = setTimeout(renderPreview, typeof delay === 'number' ? delay : 320);
  }

  function emptyPreviewHtml(text) {
    return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><style>' +
      'html,body{height:100%;margin:0}body{display:flex;align-items:center;justify-content:center;' +
      'padding:24px;box-sizing:border-box;background:#f4efe4;color:#7c7365;' +
      'font:14px/1.8 "Noto Serif SC","Songti SC","SimSun",serif;letter-spacing:.08em;text-align:center}' +
      '</style></head><body>' + esc(text) + '</body></html>';
  }

  function errorPreviewHtml(message) {
    return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><style>' +
      'html,body{margin:0;padding:24px;background:#f4efe4;color:#1d1b18;' +
      'font:13px/1.7 Consolas,monospace}' +
      'h1{font:700 15px/1.5 sans-serif;color:#a33425;margin:0 0 12px}' +
      'pre{white-space:pre-wrap;word-break:break-word;margin:0;padding:14px;' +
      'background:#fbf7ee;border-left:4px solid #a33425}' +
      '</style></head><body><h1>渲染出错（检查一下 ::: 是否闭合、front matter 是否正确）</h1>' +
      '<pre>' + esc(message) + '</pre></body></html>';
  }

  async function renderPreview() {
    if (!state.currentId) {
      els.previewFrame.srcdoc = emptyPreviewHtml('选择左侧文章，或点击「新建」开始写作');
      els.previewStatus.textContent = '等待编辑';
      els.previewStatus.className = 'preview-status';
      return;
    }

    var seq = ++state.previewSeq;
    els.previewStatus.textContent = '渲染中…';
    els.previewStatus.className = 'preview-status';
    try {
      var data = await postJSON('/api/preview', {
        content: els.editor.value,
        slug: state.currentSlug || state.currentId || 'preview'
      });
      if (seq !== state.previewSeq) return;
      els.previewFrame.srcdoc = data.html;
      els.previewStatus.textContent = '已同步';
      els.previewStatus.className = 'preview-status ok';
    } catch (err) {
      if (seq !== state.previewSeq) return;
      els.previewFrame.srcdoc = errorPreviewHtml(err.message || String(err));
      els.previewStatus.textContent = '渲染错误';
      els.previewStatus.className = 'preview-status err';
    }
  }

  /* ---------- 保存 / 生成 ---------- */

  async function saveArticle(options) {
    if (!state.currentId) throw new Error('请先新建或选择一篇文章');
    var opts = options || {};
    var data = await postJSON('/api/article', {
      id: state.currentId,
      content: els.editor.value
    });
    state.currentSlug = data.slug || state.currentSlug;
    state.dirty = false;

    var item = findArticle(state.currentId);
    if (item) {
      item.title = data.title || item.title;
      item.slug = state.currentSlug;
      item.date = data.date || item.date;
      item.issue = data.issue || item.issue;
      item.order = data.order;
      item.listed = data.listed;
      item.built = data.built;
    }
    renderArticleList();
    updateDocHeader();
    if (!opts.silent) toast('已保存 articles/' + state.currentId + '.md');
    return data;
  }

  async function saveAndBuild() {
    if (!state.currentId) throw new Error('请先新建或选择一篇文章');
    await saveArticle({ silent: true });
    els.previewStatus.textContent = '正在生成页面…';
    els.previewStatus.className = 'preview-status';

    var data = await postJSON('/api/build', { id: state.currentId });
    state.currentSlug = data.slug || state.currentSlug;
    var item = findArticle(state.currentId);
    if (item) {
      item.built = true;
      item.slug = state.currentSlug;
    }
    renderArticleList();
    updateDocHeader();
    els.previewStatus.textContent = '页面已生成';
    els.previewStatus.className = 'preview-status ok';
    toast('已生成 ' + data.output + '，并更新目录');
    return data;
  }

  async function runBusy(task) {
    if (state.busy) return;
    setBusy(true);
    try {
      await task();
    } catch (err) {
      toast(err.message || String(err), true);
    } finally {
      setBusy(false);
    }
  }

  /* ---------- 新建文章 ---------- */

  function openNewModal() {
    var d = state.defaults || {};
    NEW_FIELDS.forEach(function (name) {
      var input = els.newForm.elements[name];
      if (!input) return;
      var value = name === 'title' ? '' : (d[name] != null ? d[name] : '');
      input.value = value;
    });
    els.newFormError.textContent = '';
    els.newFormError.hidden = true;
    els.newModal.hidden = false;
    setTimeout(function () {
      if (els.newForm.elements.title) els.newForm.elements.title.focus();
    }, 30);
  }

  function closeNewModal() {
    els.newModal.hidden = true;
  }

  async function submitNewForm(event) {
    event.preventDefault();
    var payload = {};
    NEW_FIELDS.forEach(function (name) {
      var input = els.newForm.elements[name];
      payload[name] = input ? input.value.trim() : '';
    });
    if (!payload.title) {
      els.newFormError.textContent = '请填写文章标题';
      els.newFormError.hidden = false;
      if (els.newForm.elements.title) els.newForm.elements.title.focus();
      return;
    }

    els.btnCreate.disabled = true;
    try {
      var data = await postJSON('/api/new', payload);
      closeNewModal();
      await refreshArticles();
      await openArticle(data.id, true);
      toast('已创建 articles/' + data.id + '.md');
    } catch (err) {
      els.newFormError.textContent = err.message || String(err);
      els.newFormError.hidden = false;
    } finally {
      els.btnCreate.disabled = false;
    }
  }

  /* ---------- 事件绑定 ---------- */

  function bindEvents() {
    els.editor.addEventListener('input', function () {
      setDirty(true);
      updateCharCount();
      schedulePreview(320);
    });

    els.articleList.addEventListener('click', function (e) {
      var btn = e.target.closest('.article-item');
      if (!btn) return;
      openArticle(btn.dataset.id).catch(function (err) {
        toast(err.message || String(err), true);
      });
    });

    var toolbar = els.editorPane.querySelector('.toolbar');
    toolbar.addEventListener('mousedown', function (e) {
      if (e.target.closest('.tool-btn')) e.preventDefault();
    });
    toolbar.addEventListener('click', function (e) {
      var btn = e.target.closest('.tool-btn');
      if (btn) handleAction(btn.dataset.action);
    });

    els.btnSave.addEventListener('click', function () {
      runBusy(function () { return saveArticle(); });
    });
    els.btnBuild.addEventListener('click', function () {
      runBusy(saveAndBuild);
    });

    els.btnNew.addEventListener('click', openNewModal);
    els.btnCloseModal.addEventListener('click', closeNewModal);
    els.btnCancelModal.addEventListener('click', closeNewModal);
    els.newModal.addEventListener('click', function (e) {
      if (e.target === els.newModal) closeNewModal();
    });
    els.newForm.addEventListener('submit', submitNewForm);

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !els.newModal.hidden) {
        closeNewModal();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        runBusy(saveAndBuild);
      }
    });

    els.btnPickImage.addEventListener('click', function () {
      if (!state.currentId) {
        toast('请先新建或选择一篇文章', true);
        return;
      }
      els.filePicker.click();
    });
    els.filePicker.addEventListener('change', function () {
      var files = Array.from(els.filePicker.files || []);
      els.filePicker.value = '';
      if (files.length) handleFiles(files);
    });

    els.imageGrid.addEventListener('click', function (e) {
      var btn = e.target.closest('.img-thumb');
      if (!btn) return;
      if (!state.currentId) {
        toast('请先新建或选择一篇文章', true);
        return;
      }
      var name = btn.dataset.name;
      var caption = name.replace(/\.[^.]+$/, '');
      insertImageRef(markdownImagePath(name), caption, false);
      schedulePreview(80);
      toast('已插入图片引用：' + name);
    });

    els.btnRefreshImages.addEventListener('click', function () {
      refreshImages(true)
        .then(function () { toast('图片库已刷新'); })
        .catch(function (err) { toast(err.message || String(err), true); });
    });

    // 图片库自动刷新：直接往文件夹里放图片后也能很快出现
    setInterval(function () {
      if (document.visibilityState === 'visible' && !state.busy) {
        refreshImages().catch(function () {});
      }
    }, 2000);
    window.addEventListener('focus', function () {
      refreshImages().catch(function () {});
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') {
        refreshImages().catch(function () {});
      }
    });

    // 拖拽图片到编辑区
    var dragDepth = 0;
    function hasFiles(e) {
      return e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') !== -1;
    }
    els.editorPane.addEventListener('dragenter', function (e) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth++;
      els.editorPane.classList.add('dragging');
    });
    els.editorPane.addEventListener('dragover', function (e) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    els.editorPane.addEventListener('dragleave', function (e) {
      if (!els.editorPane.classList.contains('dragging')) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) els.editorPane.classList.remove('dragging');
    });
    els.editorPane.addEventListener('drop', function (e) {
      if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
      e.preventDefault();
      dragDepth = 0;
      els.editorPane.classList.remove('dragging');
      handleFiles(e.dataTransfer.files);
    });

    window.addEventListener('dragover', function (e) {
      if (hasFiles(e)) e.preventDefault();
    });
    window.addEventListener('drop', function (e) {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        e.preventDefault();
      }
    });

    // 粘贴截图
    els.editor.addEventListener('paste', function (e) {
      var clipboard = e.clipboardData;
      if (!clipboard) return;
      var files = Array.from(clipboard.files || []).filter(isImageFile);
      if (files.length) {
        e.preventDefault();
        handleFiles(files);
      }
    });

    window.addEventListener('beforeunload', function (e) {
      if (state.dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    });

    // 预览里的链接只做展示，点击不跳转
    els.previewFrame.addEventListener('load', function () {
      try {
        var doc = els.previewFrame.contentDocument;
        if (!doc) return;
        doc.addEventListener('click', function (e) {
          var link = e.target && e.target.closest ? e.target.closest('a') : null;
          if (link) e.preventDefault();
        });
      } catch (err) {
        /* ignore */
      }
    });
  }

  /* ---------- 启动 ---------- */

  async function init() {
    bindEvents();
    els.previewFrame.srcdoc = emptyPreviewHtml('正在加载…');
    try {
      await refreshArticles();
      await refreshImages();
      var last = null;
      try {
        last = localStorage.getItem('article-editor:last');
      } catch (err) {
        last = null;
      }
      var candidate = findArticle(last) || state.articles[0];
      if (candidate) {
        await openArticle(candidate.id, true);
      } else {
        updateDocHeader();
        renderPreview();
      }
    } catch (err) {
      toast(err.message || String(err), true);
      els.previewFrame.srcdoc = errorPreviewHtml(err.message || String(err));
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
