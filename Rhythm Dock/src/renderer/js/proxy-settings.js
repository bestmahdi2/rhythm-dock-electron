'use strict';
window.RhythmProxy = {
    async install(container) {
        const form = document.createElement('form');
        form.className = 'proxy-settings-form';
        form.innerHTML = `
            <label>Connection<select name="mode">
                <option value="system">Use system proxy</option>
                <option value="direct">No proxy</option>
                <option value="http">Custom HTTP proxy</option>
                <option value="socks5">Custom SOCKS5 proxy</option>
            </select></label>
            <fieldset><label>Host<input name="host" placeholder="proxy.example.com" autocomplete="off"></label>
            <label>Port<input name="port" type="number" min="1" max="65535" placeholder="1080"></label>
            <label>Username (optional)<input name="username" autocomplete="off"></label>
            <label>Password (optional)<input name="password" type="password" autocomplete="new-password"></label>
            <label>Remove saved password<input name="clearPassword" type="checkbox"></label></fieldset>
            <p class="settings-hint">Applies to online services, streams and room connections. Applying disconnects the current room; join again to reconnect.</p>
            <button type="submit" class="settings-button">Apply proxy</button>
            <p class="settings-hint" role="status" aria-live="polite"></p>`;
        container.append(form);
        const fields = form.elements;
        const status = form.querySelector('[role="status"]');
        const button = form.querySelector('button');
        let hasPassword = false;
        let passwordEdited = false;
        const update = () => {
            const custom = ['http', 'socks5'].includes(fields.mode.value);
            form.querySelector('fieldset').disabled = !custom;
            fields.host.required = fields.port.required = custom;
        };
        fields.mode.addEventListener('change', update);
        fields.password.addEventListener('input', () => { passwordEdited = true; });
        button.disabled = true;
        try {
            const config = await window.api.getProxy();
            for (const key of ['mode', 'host', 'port', 'username']) fields[key].value = config[key] || (key === 'mode' ? 'system' : '');
            hasPassword = config.hasPassword;
            fields.password.placeholder = hasPassword ? 'Saved password (type to replace)' : '';
            button.disabled = false;
        } catch (_) { status.textContent = 'Could not load proxy settings.'; }
        update();
        form.addEventListener('submit', async event => {
            event.preventDefault();
            button.disabled = true;
            status.textContent = 'Applying…';
            try {
                const value = Object.fromEntries(new FormData(form));
                value.keepPassword = hasPassword && !passwordEdited && !fields.clearPassword.checked;
                const result = await window.api.setProxy(value);
                if (!result.ok) throw new Error(result.error);
                hasPassword = result.value.hasPassword;
                passwordEdited = false;
                fields.password.value = '';
                fields.clearPassword.checked = false;
                fields.password.placeholder = hasPassword ? 'Saved password (type to replace)' : '';
                status.textContent = 'Proxy settings applied.';
            } catch (error) { status.textContent = error.message; }
            finally { button.disabled = false; }
        });
    }
};
