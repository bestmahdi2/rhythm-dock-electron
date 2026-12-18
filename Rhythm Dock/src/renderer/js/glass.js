"use strict";

window.RhythmGlass = (() => {
    const presets = {
        clear: {name: 'Clear', tint: '#b7d8ed', strength: 70, blur: 4, saturation: 125, rim: 32, depth: 3, shadow: 18},
        frost: {name: 'Frosted', tint: '#dce8f4', strength: 85, blur: 22, saturation: 85, rim: 25, depth: 5, shadow: 22},
        prism: {name: 'Prism', tint: '#7295dc', strength: 74, blur: 9, saturation: 180, rim: 54, depth: 7, shadow: 32},
        ember: {name: 'Ember', tint: '#d48b5e', strength: 78, blur: 14, saturation: 140, rim: 37, depth: 4, shadow: 34},
    };
    const controls = [
        {key: 'strength', label: 'Tint strength', min: 60, max: 100, unit: '%'},
        {key: 'blur', label: 'Blur', min: 0, max: 32, unit: 'px'},
        {key: 'saturation', label: 'Saturation', min: 50, max: 200, unit: '%'},
        {key: 'rim', label: 'Rim light', min: 0, max: 75, unit: '%', edge: true},
        {key: 'depth', label: 'Rim thickness', min: 1, max: 10, unit: 'px', edge: true},
        {key: 'shadow', label: 'Shadow', min: 0, max: 60, unit: '%', edge: true},
    ];

    function normalize(value) {
        const input = value?.custom;
        const custom = {tint: /^#[0-9a-f]{6}$/i.test(input?.tint) ? input.tint : presets.frost.tint};
        for (const {key, min, max} of controls) {
            const number = input?.[key];
            custom[key] = Number.isFinite(number) ? Math.min(max, Math.max(min, Math.round(number))) : presets.frost[key];
        }
        const preset = value?.preset;
        return {enabled: value?.enabled === true, preset: preset === 'custom' || Object.hasOwn(presets, preset) ? preset : 'frost', custom};
    }

    function paint(element, values) {
        element.style.setProperty('--glass-tint', values.tint);
        for (const {key, unit} of controls) element.style.setProperty(`--glass-${key}`, `${values[key]}${unit}`);
    }

    function install(container) {
        let state = normalize();
        const backdrop = document.createElement('div');
        backdrop.className = 'dock-glass';
        backdrop.setAttribute('aria-hidden', 'true');
        container.prepend(backdrop);

        const toggle = document.createElement('label');
        toggle.className = 'settings-switch-row glass-enable';
        toggle.innerHTML = '<input type="checkbox" role="switch" disabled><span class="settings-switch-label">Enable glass effect</span><span class="settings-switch-track" aria-hidden="true"></span>';
        const enabled = toggle.querySelector('input');
        const selected = () => state.preset === 'custom' ? state.custom : presets[state.preset];
        const persist = () => window.api.setStoreValue('glassAppearance', state);

        function apply() {
            paint(container, selected());
            container.classList.toggle('glass-enabled', state.enabled);
            enabled.checked = state.enabled;
        }

        function setEnabled(value) {
            state.enabled = value;
            apply();
            persist();
        }

        enabled.addEventListener('change', () => setEnabled(enabled.checked));
        const ready = window.api.getStoreValue('glassAppearance').then(value => {
            state = normalize(value);
        }).catch(console.warn).then(() => {
            apply();
            enabled.disabled = false;
        });

        function render(host) {
            const editor = document.createElement('div');
            editor.className = 'glass-editor';
            editor.innerHTML = `
                <div class="glass-preview" role="img" aria-label="Live glass material preview">
                    <div class="glass-sample"><span>Rhythm Dock</span></div>
                </div>
                <label class="glass-editor-toggle"><input type="checkbox" name="enabled" disabled> Enable glass effect</label>
                <label class="rd-field">Preset <select name="preset" disabled></select></label>
                <p class="glass-help">Choose a preset or adjust any control to create your own. Your custom glass is saved separately.</p>
                <div class="glass-sections">
                    <section class="glass-section" data-glass-group="material">
                        <h4 class="glass-section-title">Material</h4>
                        <label class="glass-color"><span>Tint color</span><input type="color" name="tint" disabled></label>
                    </section>
                    <section class="glass-section" data-glass-group="edge">
                        <h4 class="glass-section-title">Edge lighting</h4>
                    </section>
                </div>`;
            host.append(editor);

            const live = editor.querySelector('.glass-preview');
            const editorToggle = editor.querySelector('[name="enabled"]');
            const picker = editor.querySelector('select');
            const material = editor.querySelector('[data-glass-group="material"]');
            const edge = editor.querySelector('[data-glass-group="edge"]');
            const tint = editor.querySelector('input[type="color"]');
            for (const [id, preset] of Object.entries(presets)) picker.add(new Option(preset.name, id));
            picker.add(new Option('Custom', 'custom'));

            function edit(key, value) {
                if (state.preset !== 'custom') state.custom = normalize({custom: selected()}).custom;
                state.custom[key] = value;
                state.preset = 'custom';
                picker.value = 'custom';
                paint(live, selected());
                apply();
            }

            const sliders = controls.map(({key, label, min, max, unit, edge: edgeControl}) => {
                const row = document.createElement('label');
                row.className = 'glass-range';
                const caption = document.createElement('span');
                caption.textContent = label;
                const readout = document.createElement('output');
                const input = document.createElement('input');
                input.type = 'range';
                input.min = min;
                input.max = max;
                input.name = key;
                input.disabled = true;
                readout.setAttribute('aria-hidden', 'true');
                const update = () => {
                    readout.textContent = `${input.value}${unit}`;
                    input.setAttribute('aria-valuetext', readout.textContent);
                };
                input.addEventListener('input', () => {
                    update();
                    edit(key, input.valueAsNumber);
                });
                input.addEventListener('change', persist);
                row.append(caption, readout, input);
                (edgeControl ? edge : material).append(row);
                return {key, input, update};
            });

            function sync() {
                const values = selected();
                picker.value = state.preset;
                editorToggle.checked = state.enabled;
                tint.value = values.tint;
                for (const {key, input, update} of sliders) {
                    input.value = values[key];
                    update();
                }
                paint(live, values);
            }

            editorToggle.addEventListener('change', () => setEnabled(editorToggle.checked));
            picker.addEventListener('change', () => {
                state.preset = picker.value;
                sync();
                apply();
                persist();
            });
            tint.addEventListener('input', () => edit('tint', tint.value));
            tint.addEventListener('change', persist);
            ready.then(() => {
                if (!editor.isConnected) return;
                sync();
                picker.disabled = editorToggle.disabled = tint.disabled = false;
                for (const {input} of sliders) input.disabled = false;
            });
        }

        return {toggle, render};
    }

    return {install};
})();
