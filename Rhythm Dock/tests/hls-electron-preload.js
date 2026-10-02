'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('api',{roadmap:(operation,value)=>ipcRenderer.invoke('hls-fixture',operation,value)});
