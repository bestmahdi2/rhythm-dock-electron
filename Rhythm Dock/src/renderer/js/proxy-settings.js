'use strict';

const PROXY_MODES = {
    system: {name: 'System proxy', hint: 'Follow your operating system’s proxy rules, including automatic configuration.'},
    direct: {name: 'Direct connection', hint: 'Connect without a proxy.'},
    http: {name: 'Custom HTTP proxy', hint: 'Use an HTTP proxy with optional authentication.'},
    socks5: {name: 'Custom SOCKS5 proxy', hint: 'Use a SOCKS5 proxy with optional authentication.'},
};

window.RhythmProxy = {
    async install(container) {
        const form = document.createElement('form');
        form.className = 'proxy-settings-form';
        form.noValidate = true;
        form.innerHTML = `
            <div class="proxy-active">
                <span>Active connection</span>
                <strong id="proxy-active-mode">Loading…</strong>
            </div>
            <label>Connection mode
                <select name="mode" aria-describedby="proxy-mode-hint">
                    <option value="system">System proxy</option>
                    <option value="direct">Direct connection</option>
                    <option value="http">Custom HTTP proxy</option>
                    <option value="socks5">Custom SOCKS5 proxy</option>
                </select>
            </label>
            <p id="proxy-mode-hint" class="settings-hint"></p>
            <fieldset class="proxy-address" hidden>
                <legend>Proxy address</legend>
                <div class="proxy-address-fields">
                    <label>Host or IP address
                        <input name="host" placeholder="proxy.example.com" autocomplete="off" spellcheck="false">
                    </label>
                    <label>Port
                        <input name="port" type="number" min="1" max="65535" inputmode="numeric">
                    </label>
                </div>
            </fieldset>
            <fieldset class="proxy-credentials" hidden>
                <legend>Authentication <small>(optional)</small></legend>
                <label>Username<input name="username" autocomplete="off" spellcheck="false"></label>
                <label>Password<input name="password" type="password" autocomplete="new-password"></label>
                <p id="proxy-password-hint" class="settings-hint" hidden>A saved password will be used unless you replace or remove it.</p>
                <label class="settings-check rd-switch-field proxy-clear">
                    <span>Remove saved password</span>
                    <span class="rd-switch">
                        <input name="clearPassword" type="checkbox">
                        <span class="rd-switch-slider" aria-hidden="true"></span>
                    </span>
                </label>
            </fieldset>
            <div class="proxy-actions">
                <button type="submit" class="settings-button primary">Apply proxy</button>
                <button type="button" class="settings-button" id="proxy-test">Test connection</button>
            </div>
            <p id="proxy-feedback" class="settings-hint" role="status"></p>
            <p class="settings-hint">The test contacts www.gstatic.com in a separate connection. Applying changes disconnects the current room. External download tools use their own proxy configuration.</p>`;
        container.append(form);

        const fields = form.elements;
        const status = form.querySelector('#proxy-feedback');
        const active = form.querySelector('#proxy-active-mode');
        const apply = form.querySelector('[type="submit"]');
        const test = form.querySelector('#proxy-test');
        const groups = [...form.querySelectorAll('fieldset')];
        const description = form.querySelector('#proxy-mode-hint');
        const passwordHint = form.querySelector('#proxy-password-hint');
        const keys = ['mode', 'host', 'port', 'username'];
        let saved;
        let busy = false;

        const isCustom = () => fields.mode.value === 'http' || fields.mode.value === 'socks5';
        const sameProxy = () => saved && keys.every(key => {
            const value = key === 'username' ? fields[key].value : fields[key].value.trim();
            const previous = String(saved[key] ?? '');
            return key === 'host' ? value.toLowerCase().replace(/^\\[|\\]$/g, '') === previous.toLowerCase() :
                key === 'port' ? Number(value) === Number(previous) : value === previous;
        });
        const canUseSaved = () => Boolean(saved?.hasPassword && sameProxy());
        const update = () => {
            const custom = isCustom();
            const hasSaved = canUseSaved();
            for (const group of groups) {
                group.hidden = !custom;
                group.disabled = !custom || busy;
            }
            fields.mode.disabled = busy || !saved;
            test.disabled = apply.disabled = busy || !saved;
            fields.clearPassword.closest('label').hidden = !hasSaved;
            if (!hasSaved) fields.clearPassword.checked = false;
            passwordHint.hidden = !hasSaved || fields.clearPassword.checked || Boolean(fields.password.value);
            fields.password.disabled = fields.clearPassword.checked;
            fields.port.placeholder = fields.mode.value === 'http' ? '8080' : '1080';
            description.textContent = PROXY_MODES[fields.mode.value].hint;
        };
        const showActive = () => {
            if (!saved.active || !Object.hasOwn(PROXY_MODES, saved.mode)) {
                active.textContent = 'Online requests blocked';
                return;
            }
            active.textContent = PROXY_MODES[saved.mode].name +
                (saved.host ? ' · ' + (saved.host.includes(':') ? '[' + saved.host + ']' : saved.host) + ':' + saved.port : '');
        };
        const showStatus = (message, state = '') => {
            status.textContent = message;
            status.dataset.state = state;
        };

        form.addEventListener('input', event => {
            const input = event.target;
            if (keys.includes(input.name)) fields.password.value = '';
            if (input === fields.clearPassword && input.checked) fields.password.value = '';
            fields.host.removeAttribute('aria-invalid');
            fields.port.removeAttribute('aria-invalid');
            showStatus('');
            update();
        });
        fields.mode.addEventListener('change', update);
        fields.clearPassword.addEventListener('change', update);
        update();
        try {
            saved = await window.api.getProxy();
            for (const key of keys) fields[key].value = saved[key] ?? '';
            if (!fields.mode.value) fields.mode.value = 'system';
            showActive();
        } catch {
            active.textContent = 'Could not load active settings';
            showStatus('Reopen the app to reload the network settings.', 'error');
        }
        update();

        const submit = async testing => {
            if (busy || !saved) return;
            if (isCustom()) {
                const port = Number(fields.port.value);
                const invalid = !fields.host.value.trim() ? [fields.host, 'Enter a proxy hostname or IP address.'] :
                    !Number.isInteger(port) || port < 1 || port > 65535 ? [fields.port, 'Enter a port from 1 to 65535.'] : null;
                if (invalid) {
                    const [field, message] = invalid;
                    field.setAttribute('aria-invalid', 'true');
                    field.focus();
                    showStatus(message, 'error');
                    return;
                }
            }
            const value = Object.fromEntries(new FormData(form));
            value.keepPassword = canUseSaved() && !fields.password.value && !fields.clearPassword.checked;
            if (fields.clearPassword.checked) value.password = '';
            busy = true;
            update();
            showStatus(testing ? 'Testing connection…' : 'Applying proxy…');
            try {
                const result = await (testing ? window.api.testProxy(value) : window.api.setProxy(value));
                if (!result.ok) throw new Error(result.error);
                if (testing) {
                    const route = result.usesProxy ? 'Proxy route' : 'Direct route';
                    showStatus('Connection successful · ' + route + ' · ' + result.elapsedMs + ' ms.', 'success');
                } else {
                    saved = result.value;
                    for (const key of keys) fields[key].value = saved[key] ?? '';
                    fields.password.value = '';
                    fields.clearPassword.checked = false;
                    showActive();
                    showStatus('Proxy settings applied.', 'success');
                }
            } catch (error) {
                showStatus(error.message, 'error');
            } finally {
                busy = false;
                update();
            }
        };
        form.addEventListener('submit', event => {
            event.preventDefault();
            submit(false);
        });
        test.addEventListener('click', () => submit(true));
    }
};
