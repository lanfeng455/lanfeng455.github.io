/* ========================================
   澜莓凤梨酥 · v8
   子页面返回主页：cover 反向过渡
   ======================================== */

(function () {
    const stage = document.getElementById('stage');
    const panels = document.querySelectorAll('.panel');
    const overlay = document.getElementById('overlay');
    const overlayPanel = overlay.querySelector('.overlay-panel');

    const colorMap = {
        about: 'var(--c-about)',
        work:  'var(--c-work)',
        essay: 'var(--c-essay)',
    };

    /* ========== 子页面返回主页：overlay 同色滑出 ========== */
    const fromBg = sessionStorage.getItem('fromSubPage');
    if (fromBg) {
        sessionStorage.removeItem('fromSubPage');
        // overlay 初始就盖住全屏，背景是主页色，等待滑出
        overlay.style.display = 'block';
        overlay.classList.add('enter');  // transform: translateX(0) 盖住
        overlayPanel.style.background = fromBg;
        overlayPanel.style.transition = 'none';  // 先关过渡保证静止

        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                overlayPanel.style.transition = '';   // 恢复 transition
                // 反向滑出：translateX(0) → translateX(-100%) 向左出去
                overlayPanel.style.transform = 'translateX(-100%)';
                setTimeout(() => {
                    overlay.style.display = 'none';
                    overlayPanel.style.transition = '';
                    overlayPanel.style.transform = '';
                    overlay.classList.remove('enter');
                }, 650);
            });
        });
    }

    panels.forEach(panel => {
        panel.addEventListener('click', (e) => {
            // 不拦截「查看更多」
            if (e.target.closest('.detail-more')) return;

            const id = panel.dataset.panel;

            // 再次点击已选中的 → 恢复初始
            if (stage.dataset.active === id) {
                delete stage.dataset.active;
                return;
            }

            // 设置选中
            stage.dataset.active = id;
        });
    });

    // 点击空白区域 → 恢复初始
    document.addEventListener('click', (e) => {
        if (e.target.closest('.panel')) return;
        if (e.target.closest('.avatar-wrap')) return;
        delete stage.dataset.active;
    });

    // ESC → 恢复初始
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') delete stage.dataset.active;
    });

    // 「查看更多」→ overlay 全屏过渡
    document.querySelectorAll('.detail-more').forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            const href = link.getAttribute('href');
            const panel = link.closest('.panel');
            const id = panel.dataset.panel;

            // 只改背景色，不动 transform（transform 纯 CSS class 控制）
            overlay.style.display = 'block';
            overlayPanel.style.background = colorMap[id];
            overlay.classList.remove('enter');

            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    overlay.classList.add('enter');
                });
            });

            setTimeout(() => {
                // 清理 inline style，保持状态干净
                overlayPanel.style.transition = '';
                overlayPanel.style.transform = '';
                window.location.href = href;
            }, 650);
        });
    });
})();
