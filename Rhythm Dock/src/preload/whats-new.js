'use strict';

const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('whatsNewApi', {
    onRender: callback => ipcRenderer.on('whats-new-render', (_event, payload) => callback(payload)),
    close: () => ipcRenderer.send('whats-new-close'),
    setAutoOpen: enabled => ipcRenderer.invoke('whats-new-set-auto-open', Boolean(enabled)),
});
