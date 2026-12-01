'use strict';
// Keep the underlying app across transient Windows flyouts. Desktop (Win+D) explicitly clears it.
function createForegroundReader(koffi,screen){
 const user32=koffi.load('user32.dll');
 const rectType=koffi.struct('NotchWindowRect',{left:'int32',top:'int32',right:'int32',bottom:'int32'});
 const foreground=user32.func('uintptr_t __stdcall GetForegroundWindow()');
 const ancestor=user32.func('uintptr_t __stdcall GetAncestor(uintptr_t,uint32)');
 const rectangle=user32.func('bool __stdcall GetWindowRect(uintptr_t,_Out_ NotchWindowRect*)');
 const valid=user32.func('bool __stdcall IsWindow(uintptr_t)');
 const visible=user32.func('bool __stdcall IsWindowVisible(uintptr_t)');
 const minimized=user32.func('bool __stdcall IsIconic(uintptr_t)');
 const maximized=user32.func('bool __stdcall IsZoomed(uintptr_t)');
 const style=user32.func('intptr_t __stdcall GetWindowLongPtrW(uintptr_t,int32)');
 const className=user32.func('int32 __stdcall GetClassNameW(uintptr_t,void*,int32)');
 const processId=user32.func('uint32 __stdcall GetWindowThreadProcessId(uintptr_t,void*)');
 const kernel=koffi.load('kernel32.dll'),openProcess=kernel.func('uintptr_t __stdcall OpenProcess(uint32,bool,uint32)'),closeHandle=kernel.func('bool __stdcall CloseHandle(uintptr_t)'),processPath=kernel.func('bool __stdcall QueryFullProcessImageNameW(uintptr_t,uint32,void*,void*)');
 const processes=new Map();
 function processName(hwnd){const id=Buffer.alloc(4);processId(hwnd,id);const pid=id.readUInt32LE();const cached=processes.get(pid);if(cached&&Date.now()-cached.at<10000)return cached.name;const handle=openProcess(0x1000,false,pid);let result='',file='';if(handle)try{const bytes=Buffer.alloc(2048),length=Buffer.alloc(4);length.writeUInt32LE(1024);if(processPath(handle,0,bytes,length)){file=bytes.toString('utf16le',0,length.readUInt32LE()*2);result=require('node:path').basename(file).toLowerCase();}}finally{closeHandle(handle);}if(processes.size>64)processes.clear();processes.set(pid,{name:result,path:file,at:Date.now()});return result;}
 function fileName(hwnd){processName(hwnd);const id=Buffer.alloc(4);processId(hwnd,id);return processes.get(id.readUInt32LE())?.path||'';}
 let meaningful=0n;let isTransient=false;
 function name(hwnd){const bytes=Buffer.alloc(512);const length=className(hwnd,bytes,256);return bytes.toString('utf16le',0,length*2);}
 const transient=/^(Shell_TrayWnd|Shell_SecondaryTrayWnd|Windows\.UI\.Core\.CoreWindow|XamlExplorerHostIslandWindow|Xaml_WindowedPopupClass|ControlCenterWindow|NotifyIconOverflowWindow|#32768|tooltips_class32)$/i;
 function details(hwnd){
  if(!hwnd||!valid(hwnd))return null;const r={};if(!rectangle(hwnd,r))return null;
  // Win32 returns physical pixels for this per-monitor-aware process; Electron uses DIPs.
  const dip=screen.screenToDipRect(null,{x:r.left,y:r.top,width:r.right-r.left,height:r.bottom-r.top});
  const bits=BigInt(style(hwnd,-16));
  return{handle:hwnd,process:processName(hwnd),path:fileName(hwnd),transient:isTransient,visible:visible(hwnd),minimized:minimized(hwnd),maximized:maximized(hwnd),caption:(bits&0x00c00000n)!==0n,rect:dip};
 }
 return{read(owned=[]){
  const current=BigInt(foreground());isTransient=owned.includes(current);
  if(current&&!owned.includes(current)){
   const kind=name(current),root=BigInt(ancestor(current,3))||current;
   if(owned.includes(root))isTransient=true;
   else if(kind==='Progman'||kind==='WorkerW')meaningful=0n;
   else if(!transient.test(kind)&&!(BigInt(style(current,-20))&0x80n)&&!['shellexperiencehost.exe','startmenuexperiencehost.exe','searchhost.exe','textinputhost.exe','credentialuibroker.exe'].includes(processName(current)))meaningful=root;else isTransient=true;
  }
  return details(meaningful);
 }};
}
module.exports={createForegroundReader};
