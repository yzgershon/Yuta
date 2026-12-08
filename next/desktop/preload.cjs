const {contextBridge,ipcRenderer,webUtils}=require('electron');
contextBridge.exposeInMainWorld('notch',{
 files:(name,args)=>ipcRenderer.invoke('notch:files',name,args),
 readConversion:id=>ipcRenderer.invoke('notch:read-conversion',id),
 saveConversion:(meta,bytes)=>ipcRenderer.invoke('notch:save-conversion',meta,bytes),
 addDroppedFiles:async files=>{const paths=files.map(file=>webUtils.getPathForFile(file));if(!paths.length||paths.some(p=>!p))return{ok:false,error:'Only files on disk can be kept. Save this attachment or image first.'};return ipcRenderer.invoke('notch:command','shelf.drop',{paths});},
 getState:()=>ipcRenderer.invoke('notch:getState'),
 command:(name,args)=>ipcRenderer.invoke('notch:command',name,args),
 subscribeLevels:listener=>{const fn=(_event,levels,voice)=>listener(levels,voice);ipcRenderer.on('notch:levels',fn);return()=>ipcRenderer.removeListener('notch:levels',fn);},
 subscribe:listener=>{const fn=(_event,state)=>listener(state);ipcRenderer.on('notch:state',fn);return()=>ipcRenderer.removeListener('notch:state',fn);},
 onUi:listener=>{const fn=(_event,event)=>listener(event);ipcRenderer.on('notch:ui',fn);return()=>ipcRenderer.removeListener('notch:ui',fn);}
});
