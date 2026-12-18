'use strict';

const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('menuPopupApi', {
    onRender: callback => ipcRenderer.on('menu-popup-render', (_event, payload) => callback(payload)),
    select: index => ipcRenderer.send('menu-popup-select', index),
    close: () => ipcRenderer.send('menu-popup-hide'),
});
