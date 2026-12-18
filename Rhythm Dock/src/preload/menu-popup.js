'use strict';

const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('menuPopupApi', {
    onRender: callback => ipcRenderer.on('menu-popup-render', (_event, payload) => callback(payload)),
    ready: renderId => ipcRenderer.send('menu-popup-ready', renderId),
    select: index => ipcRenderer.send('menu-popup-select', index),
    close: () => ipcRenderer.send('menu-popup-hide'),
});
