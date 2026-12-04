'use strict';

window.RhythmToasts = (() => {
    const stack = document.getElementById('toast-stack');
    const announcement = document.getElementById('toast-announcement');
    const visible = new Map();
    const icons = {info: 'info', success: 'check', error: 'warning'};

    function show(message, {key, tone = 'info', icon, duration = 2600, announce = true} = {}) {
        if (!message) return;
        const text = String(message);
        const id = key || tone + ':' + text;
        let item = visible.get(id);
        if (!item) {
            if (visible.size >= 3) {
                const oldest = [...visible.values()].find(entry => !entry.node.contains(document.activeElement));
                if (!oldest) return;
                oldest.dismiss();
            }
            const node = document.createElement('div');
            node.className = 'app-toast';
            const mark = document.createElement('span');
            mark.className = 'app-toast-icon';
            const label = document.createElement('p');
            label.dir = 'auto';
            const close = document.createElement('button');
            close.type = 'button';
            window.DockIcons.iconButton(close, 'close', 'Dismiss notification');
            node.append(mark, label, close);
            const dismiss = () => {
                clearTimeout(item.timer);
                visible.delete(id);
                if (announcement.textContent === label.textContent) announcement.textContent = '';
                node.remove();
            };
            const pause = () => {
                if (!item.timer) return;
                clearTimeout(item.timer);
                item.timer = undefined;
                item.remaining = Math.max(0, item.deadline - performance.now());
            };
            close.addEventListener('click', dismiss);
            node.addEventListener('pointerenter', pause);
            node.addEventListener('pointerleave', () => resume(item));
            node.addEventListener('focusin', pause);
            node.addEventListener('focusout', () => queueMicrotask(() => resume(item)));
            item = {node, mark, label, dismiss};
            visible.set(id, item);
            stack.append(node);
        }

        clearTimeout(item.timer);
        item.timer = undefined;
        item.remaining = duration;
        item.node.dataset.tone = tone;
        item.label.textContent = text;
        const glyph = icon || icons[tone] || icons.info;
        if (item.mark.firstElementChild?.dataset.icon !== glyph) window.DockIcons.set(item.mark, glyph);
        if (announce && announcement.textContent !== text) announcement.textContent = text;
        resume(item);
    }

    function resume(item) {
        if (!item.node.isConnected || item.timer || item.node.matches(':hover, :focus-within')) return;
        item.deadline = performance.now() + item.remaining;
        item.timer = setTimeout(item.dismiss, item.remaining);
    }

    return {show};
})();
