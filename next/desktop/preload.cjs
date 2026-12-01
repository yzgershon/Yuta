const {contextBridge,ipcRenderer,webUtils}=require('electron');
contextBridge.exposeInMainWorld('notch',{
 addDroppedFiles:files=>ipcRenderer.invoke('notch:command','shelf.drop',{paths:files.map(file=>webUtils.getPathForFile(file)).filter(Boolean)}),
 getState:()=>ipcRenderer.invoke('notch:getState'),
 command:(name,args)=>ipcRenderer.invoke('notch:command',name,args),
 subscribeLevels:listener=>{const fn=(_event,levels,voice)=>listener(levels,voice);ipcRenderer.on('notch:levels',fn);return()=>ipcRenderer.removeListener('notch:levels',fn);},
 subscribe:listener=>{const fn=(_event,state)=>listener(state);ipcRenderer.on('notch:state',fn);return()=>ipcRenderer.removeListener('notch:state',fn);},
 onUi:listener=>{const fn=(_event,event)=>listener(event);ipcRenderer.on('notch:ui',fn);return()=>ipcRenderer.removeListener('notch:ui',fn);}
});
