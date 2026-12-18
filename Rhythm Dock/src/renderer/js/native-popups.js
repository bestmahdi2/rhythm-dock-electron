"use strict";

window.DockPopups = (() => {
    let busy = false;
    const locked = () => Boolean(document.querySelector('#container.locked'));
    async function popup(trigger, items, point) {
        if (busy || locked() || !items.length) return null;
        busy = true;
        const rect = trigger.getBoundingClientRect();
        trigger.setAttribute('aria-expanded', 'true');
        try {
            return await window.api.showNativePopup({x: point?.x ?? rect.left, y: point?.y ?? rect.bottom, items});
        } catch (error) {
            console.warn('Could not open native popup', error);
            return null;
        } finally {
            busy = false;
            trigger.setAttribute('aria-expanded', 'false');
        }
    }
    const picker = document.createElement('div');
    picker.id = 'select-picker';
    picker.className = 'select-picker';
    picker.setAttribute('popover', 'manual');
    picker.setAttribute('role', 'listbox');
    document.body.append(picker);
    let anchor = null;
    let search = '';
    let lastKeyAt = 0;

    let floatingSelect = false;
    let floatingSelectToken = 0;
    let lastClosedAnchor = null;
    let lastClosedAt = 0;

    function captureTheme() {
        const styles = getComputedStyle(document.documentElement);
        const keys = [
            '--bg-solid', '--surface-2', '--surface-3', '--line', '--line-strong',
            '--text', '--text-2', '--text-3', '--accent', '--accent-soft', '--on-accent', '--danger',
        ];
        const theme = {};
        for (const key of keys) {
            const value = styles.getPropertyValue(key).trim();
            if (value) theme[key] = value;
        }
        return theme;
    }

    function closePicker(restoreFocus = false) {
        floatingSelectToken++;
        if (floatingSelect) {
            floatingSelect = false;
            window.api?.hideMenuPopup?.();
        }
        if (!anchor) return;
        const control = anchor;
        anchor = null;
        search = '';
        lastKeyAt = 0;
        if (picker.matches(':popover-open')) picker.hidePopover();
        control.setAttribute('aria-expanded', 'false');
        if (restoreFocus && control.isConnected) control.focus({preventScroll: true});
    }

    function positionPicker() {
        const rect = anchor.getBoundingClientRect();
        const edge = 8;
        const gap = 5;
        const width = Math.min(innerWidth - edge * 2, Math.max(rect.width, 176));
        picker.style.width = `${width}px`;
        picker.style.maxHeight = '';
        const start = picker.dir === 'rtl' ? rect.right - width : rect.left;
        const below = innerHeight - edge - rect.bottom - gap;
        const above = rect.top - edge - gap;
        const flip = below < Math.min(picker.scrollHeight, 280) && above > below;
        picker.style.maxHeight = `${Math.max(40, Math.min(300, flip ? above : below))}px`;
        picker.style.left = `${Math.max(edge, Math.min(start, innerWidth - edge - width))}px`;
        picker.style.top = flip ? 'auto' : `${rect.bottom + gap}px`;
        picker.style.bottom = flip ? `${innerHeight - rect.top + gap}px` : 'auto';
    }

    function select(control) {
        if (anchor === control) {
            closePicker(true);
            return;
        }
        closePicker();
        picker.replaceChildren();
        const selectOption = option => {
            if (locked() || !control.isConnected || control.disabled || option.disabled ||
                option.closest('optgroup')?.disabled || !control.contains(option)) {
                closePicker(true);
                return;
            }
            closePicker(true);
            if (control.selectedIndex === option.index) return;
            control.selectedIndex = option.index;
            control.dispatchEvent(new Event('input', {bubbles: true}));
            control.dispatchEvent(new Event('change', {bubbles: true}));
        };
        const floatingItems = [];
        const floatingOptions = [];
        for (const child of control.children) {
            if (child.hidden) continue;
            const group = child.tagName === 'OPTGROUP' ? document.createElement('div') : picker;
            if (group !== picker) {
                group.setAttribute('role', 'group');
                group.setAttribute('aria-label', child.label);
                const label = document.createElement('div');
                label.className = 'select-picker-label';
                label.textContent = child.label;
                label.setAttribute('aria-hidden', 'true');
                group.append(label);
                picker.append(group);
                floatingItems.push({type: 'label', label: child.label});
            }
            for (const option of child.tagName === 'OPTION' ? [child] : child.children) {
                if (option.hidden || getComputedStyle(option).display === 'none') continue;
                const disabled = option.disabled || (child.disabled && group !== picker);
                const button = document.createElement('button');
                button.type = 'button';
                button.tabIndex = -1;
                button.setAttribute('role', 'option');
                button.setAttribute('aria-selected', String(option.selected));
                button.disabled = disabled;
                button.textContent = option.label;
                button.addEventListener('click', () => selectOption(option));
                group.append(button);
                const idx = floatingOptions.length;
                floatingOptions.push(option);
                floatingItems.push({
                    type: 'item',
                    index: idx,
                    label: option.label,
                    role: 'option',
                    checked: Boolean(option.selected),
                    disabled: Boolean(disabled),
                });
            }
        }
        const enabled = picker.querySelector('button:not(:disabled)');
        if (!enabled) return;
        anchor = control;
        picker.dir = getComputedStyle(control).direction;
        picker.setAttribute('aria-label', control.getAttribute('aria-label') ||
            control.labels?.[0]?.textContent.trim() || 'Options');
        // Keep the popup within its dialog's focus scope when a dialog owns the select.
        (control.closest('dialog') || document.body).append(picker);
        control.setAttribute('aria-controls', picker.id);
        control.setAttribute('aria-expanded', 'true');
        picker.style.visibility = 'hidden';
        picker.showPopover();

        const rect = control.getBoundingClientRect();
        const edge = 8;
        const gap = 5;
        const naturalWidth = Math.max(rect.width, 200);
        picker.style.width = `${Math.min(innerWidth - edge * 2, naturalWidth)}px`;
        picker.style.maxHeight = '';
        const naturalHeight = picker.scrollHeight + 12;
        const below = innerHeight - edge - rect.bottom - gap;
        const above = rect.top - edge - gap;
        const fitsInside = naturalHeight <= Math.max(below, above)
            && naturalWidth <= (innerWidth - edge * 2);

        if (!fitsInside && typeof window.api?.showMenuPopup === 'function') {
            picker.hidePopover();
            picker.style.visibility = '';
            floatingSelect = true;
            const token = ++floatingSelectToken;
            window.api.showMenuPopup({
                anchor: rect.toJSON(),
                items: floatingItems,
                width: Math.ceil(naturalWidth),
                height: Math.ceil(Math.min(naturalHeight, 440)),
                kind: 'select',
                dir: picker.dir,
                align: picker.dir === 'rtl' ? 'end' : 'start',
                theme: captureTheme(),
            }).then(selectedIndex => {
                if (token !== floatingSelectToken) return;
                floatingSelect = false;
                if (Number.isInteger(selectedIndex) && floatingOptions[selectedIndex]) {
                    selectOption(floatingOptions[selectedIndex]);
                } else {
                    lastClosedAnchor = control;
                    lastClosedAt = Date.now();
                    closePicker(true);
                }
            }).catch(() => {
                if (token !== floatingSelectToken) return;
                floatingSelect = false;
                closePicker(true);
            });
            return;
        }

        positionPicker();
        picker.style.visibility = '';
        const initial = picker.querySelector('[aria-selected="true"]:not(:disabled)') || enabled;
        initial.focus({preventScroll: true});
        const row = initial.getBoundingClientRect();
        const bounds = picker.getBoundingClientRect();
        if (row.bottom > bounds.bottom) picker.scrollTop += row.bottom - bounds.bottom + 5;
    }

    function canOpen(control) {
        return control && !locked() && !control.disabled && !control.multiple && control.size <= 1;
    }

    document.addEventListener('pointerdown', event => {
        if (picker.contains(event.target) || event.button !== 0) return;
        const control = event.target.closest?.('select');
        if (!canOpen(control)) {
            closePicker();
            return;
        }
        event.preventDefault();
        closeAllMenus();
        if (control === lastClosedAnchor && (Date.now() - lastClosedAt) < 350) {
            lastClosedAnchor = null;
            lastClosedAt = 0;
            closePicker();
            return;
        }
        lastClosedAnchor = null;
        lastClosedAt = 0;
        control.focus({preventScroll: true});
        select(control);
    }, true);

    document.addEventListener('keydown', event => {
        const control = event.target.closest?.('select');
        if (canOpen(control) && ([' ', 'Enter', 'F4'].includes(event.key) ||
            (event.altKey && ['ArrowDown', 'ArrowUp'].includes(event.key)))) {
            event.preventDefault();
            event.stopPropagation();
            closeAllMenus();
            select(control);
            return;
        }
        if (!anchor || !picker.contains(event.target)) return;
        if (event.key === 'Tab') {
            closePicker(true);
            return;
        }
        if (event.key === 'Enter' || event.key === ' ') {
            event.stopPropagation();
            return;
        }
        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
            event.preventDefault();
            event.stopPropagation();
            const now = performance.now();
            const key = event.key.toLocaleLowerCase();
            const recent = now - lastKeyAt < 650 ? search : '';
            search = recent === key ? key : recent + key;
            lastKeyAt = now;
            const options = [...picker.querySelectorAll('button:not(:disabled)')];
            const start = options.indexOf(document.activeElement) + (search.length === 1 ? 1 : 0);
            [...options.slice(start), ...options.slice(0, start)].find(option =>
                option.textContent.toLocaleLowerCase().startsWith(search))?.focus();
            return;
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Escape', 'F4'].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Escape' || event.key === 'F4') {
            closePicker(true);
            return;
        }
        const options = [...picker.querySelectorAll('button:not(:disabled)')];
        const index = options.indexOf(document.activeElement);
        const next = {Home: 0, End: options.length - 1, ArrowDown: index + 1, ArrowUp: index - 1}[event.key];
        options[Math.max(0, Math.min(options.length - 1, next))]?.focus();
    }, true);
    document.addEventListener('focusin', event => {
        if (anchor && event.target !== anchor && !picker.contains(event.target)) closePicker();
    });
    document.addEventListener('scroll', event => {
        if (anchor && !picker.contains(event.target)) closePicker();
    }, true);
    document.addEventListener('close', event => {
        if (anchor && event.target.contains(anchor)) closePicker();
    }, true);
    window.addEventListener('resize', () => closePicker(true));
    window.addEventListener('blur', () => {
        // Opening a floating select sub-window intentionally focuses that child
        // window and blurs the main window; the child window handles its own blur.
        if (!floatingSelect) closePicker(true);
    });
    return {popup};
})();
