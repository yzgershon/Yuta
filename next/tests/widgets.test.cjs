'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Widgets,safeBounds,WIDGET_PROFILES}=require('../desktop/widgets.cjs');
function fixture(t){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'yuta-widgets-'));
 let area={x:0,y:0,width:1280,height:720};const routes=[],events=[],docked=[];
 class Window extends EventEmitter{
  constructor(options){super();this.bounds={x:options.x,y:options.y,width:options.width,height:options.height};this.min=[options.minWidth,options.minHeight];this.pinned=options.alwaysOnTop;this.webContents={send:(...args)=>events.push(args)};}
  getBounds(){return {...this.bounds};}isDestroyed(){return !!this.destroyed;}isAlwaysOnTop(){return this.pinned;}setAlwaysOnTop(value){this.pinned=value;}
  setMinimumSize(width,height){this.min=[width,height];if(this.bounds.width<width||this.bounds.height<height)this.setBounds({...this.bounds,width:Math.max(width,this.bounds.width),height:Math.max(height,this.bounds.height)});}
  setBounds(value){this.bounds={...value};this.emit('resize');this.emit('move');}setTitle(value){this.title=value;}setContentProtection(value){this.protected=value;}
  show(){this.shown=true;}showInactive(){this.shown=true;}focus(){this.focused=true;}isVisible(){return !!this.shown;}getOpacity(){return 1;}getNativeWindowHandle(){return Buffer.from('fixture');}
  close(){this.emit('close');this.destroy();}destroy(){this.destroyed=true;this.emit('closed');}
 }
 const manager=new Widgets({directory,options:value=>value,secure:()=>{},route:async(w,route)=>routes.push(route),settings:()=>({teleHideFromCapture:true}),onDock:view=>docked.push(view),electron:{BrowserWindow:Window,screen:{getDisplayMatching:()=>({workArea:area}),getPrimaryDisplay:()=>({workArea:area})}}});
 t.after(()=>{manager.close();fs.rmSync(directory,{recursive:true,force:true});});
 return {manager,routes,events,docked,area:value=>{area=value;}};
}
test('each widget uses its own default size and minimum, bounded by the available display',()=>{
 for(const [view,profile] of Object.entries(WIDGET_PROFILES)){
  const bounds=safeBounds(null,{x:0,y:0,width:1280,height:720},view);
  assert.deepEqual([bounds.width,bounds.height],profile.size,view);
  const small=safeBounds({x:999,y:-40,width:1,height:1},{x:10,y:20,width:240,height:180},view);
  assert.deepEqual(small,{x:10,y:20,width:240,height:180},view);
 }
});
test('navigation saves source resizing and restores destination bounds, title, pin and minimum',async t=>{
 const {manager,events}=fixture(t),window=await manager.open('now');
 await manager.command('widget.resize',{width:510,height:410},window.webContents);
 await manager.command('widget.pin',{},window.webContents);
 await manager.command('widget.navigate',{view:'network'},window.webContents);
 assert.deepEqual([window.bounds.width,window.bounds.height],[320,220]);assert.deepEqual(window.min,[280,190]);
 await manager.command('widget.resize',{width:360,height:250},window.webContents);
 await manager.command('widget.pin',{},window.webContents);
 await manager.command('widget.navigate',{view:'now'},window.webContents);
 assert.deepEqual([window.bounds.width,window.bounds.height],[510,410]);assert.equal(window.pinned,false);assert.match(window.title,/Now widget/);
 await manager.command('widget.navigate',{view:'network'},window.webContents);
 assert.deepEqual([window.bounds.width,window.bounds.height],[360,250]);assert.equal(window.pinned,true);assert.match(window.title,/Network widget/);
 assert.deepEqual(events.at(-1),['notch:ui',{type:'widgetView',value:'network'}]);
});
test('pending resize debounce cannot overwrite another view and display clamping preserves preferred bounds',async t=>{
 const f=fixture(t),window=await f.manager.open('lyrics');
 window.setBounds({x:80,y:60,width:600,height:580});
 await f.manager.command('widget.navigate',{view:'network'},window.webContents);
 assert.equal(f.manager.saved.lyrics.width,600);assert.equal(f.manager.saved.network.width,320);
 await f.manager.command('widget.navigate',{view:'lyrics'},window.webContents);
 f.area({x:0,y:0,width:400,height:300});f.manager.displaysChanged();f.manager.save(window);
 assert.equal(window.bounds.width,400);assert.equal(window.bounds.height,300);assert.equal(f.manager.saved.lyrics.width,600);assert.equal(f.manager.saved.lyrics.height,580);
 f.area({x:0,y:0,width:1280,height:720});f.manager.displaysChanged();assert.equal(window.bounds.width,600);assert.equal(window.bounds.height,580);
});
test('opening or navigating to an existing widget focuses it without duplicate windows',async t=>{
 const {manager}=fixture(t),now=await manager.open('now'),music=await manager.open('media');
 assert.equal(await manager.open('media'),music);
 music.focused=false;await manager.command('widget.navigate',{view:'media'},now.webContents);
 assert.equal(music.focused,true);assert.equal(now.widgetView,'now');assert.equal(manager.windows().length,2);
});
test('widget navigation keeps ownership, mirror isolation, capture protection and docking intact',async t=>{
 const {manager,docked}=fixture(t),window=await manager.open('focus');
 await assert.rejects(manager.command('widget.resize',{width:300,height:300},{}),/belongs to a widget/);
 await assert.rejects(manager.command('widget.navigate',{view:'unknown'},window.webContents),/supported widget/);
 await assert.rejects(manager.command('widget.navigate',{view:'mirror'},window.webContents),/Phone mirror from Tools/);
 await manager.command('widget.navigate',{view:'teleprompter'},window.webContents);assert.equal(window.protected,true);
 await manager.command('widget.navigate',{view:'checklist'},window.webContents);assert.equal(window.protected,false);
 await manager.command('widget.dock',{},window.webContents);assert.deepEqual(docked,['checklist']);assert.equal(manager.windows().length,0);
});
test('automatic orientation sizing works until a user chooses the view size and preserves that preference',async t=>{
 const {manager}=fixture(t),window=await manager.open('mirror');
 let result=await manager.command('widget.resize',{width:700,height:400,automatic:true},window.webContents);
 assert.equal(result.applied,true);assert.deepEqual([window.bounds.width,window.bounds.height],[700,400]);assert.equal(manager.saved.mirror.userResized,false);
 await manager.command('widget.resize',{width:620,height:440},window.webContents);
 result=await manager.command('widget.resize',{width:400,height:640,automatic:true},window.webContents);
 assert.deepEqual(result,{applied:false,userSized:true});assert.deepEqual([window.bounds.width,window.bounds.height],[620,440]);
 window.close();const reopened=await manager.open('mirror');assert.equal(reopened.widgetUserResized,true);
 assert.equal((await manager.command('widget.resize',{width:700,height:400,automatic:true},reopened.webContents)).applied,false);
});

test('a ready phone widget compacts independently, then restores the unchanged live dimensions',async t=>{
 const {manager}=fixture(t),window=await manager.open('mirror');
 await manager.command('widget.resize',{width:700,height:400,automatic:true},window.webContents);
 await manager.command('widget.resize',{width:700,height:220,automatic:true,mirrorState:'setup'},window.webContents);
 assert.deepEqual([window.bounds.width,window.bounds.height],[700,220]);assert.equal(window.widgetUserResized,false);
 assert.deepEqual(manager.saved.mirror.mirrorLiveSize,{width:700,height:400});
 await manager.command('widget.resize',{width:700,height:335,automatic:true,mirrorState:'setup'},window.webContents);
 assert.deepEqual(manager.saved.mirror.mirrorLiveSize,{width:700,height:400},'opening Wi-Fi setup does not replace the live preference');
 const late=await manager.command('widget.resize',{width:330,height:300,automatic:true},window.webContents);
 assert.deepEqual(late,{applied:false,setupSized:true},'late live fits cannot overwrite compact setup');
 await manager.command('widget.resize',{width:700,height:220,automatic:true,mirrorState:'live'},window.webContents);
 assert.deepEqual([window.bounds.width,window.bounds.height],[700,400]);
 assert.equal(window.widgetMirrorSetup,false);
 const unchanged=await manager.command('widget.resize',{width:320,height:220,automatic:true,mirrorState:'live'},window.webContents);
 assert.deepEqual(unchanged,{applied:false});assert.deepEqual([window.bounds.width,window.bounds.height],[700,400]);
});

test('closing a compact widget persists its previous video size across a new manager and later session',async t=>{
 const f=fixture(t),window=await f.manager.open('mirror');
 await f.manager.command('widget.resize',{width:400,height:220,automatic:true,mirrorState:'setup'},window.webContents);
 window.close();
 // Re-read disk to distinguish persistence from a window-local field.
 f.manager.saved=JSON.parse(fs.readFileSync(f.manager.file,'utf8'));
 const reopened=await f.manager.open('mirror');assert.equal(reopened.bounds.height,220);assert.equal(reopened.widgetMirrorSetup,true);
 await f.manager.command('widget.resize',{width:400,height:220,automatic:true,mirrorState:'live'},reopened.webContents);
 assert.deepEqual([reopened.bounds.width,reopened.bounds.height],[400,640]);
});

test('manual resizing stays authoritative in both compact and live phone states',async t=>{
 const {manager}=fixture(t),window=await manager.open('mirror');
 await manager.command('widget.resize',{width:400,height:220,automatic:true,mirrorState:'setup'},window.webContents);
 await manager.command('widget.resize',{width:450,height:300},window.webContents);
 for(const mirrorState of ['setup','live']){
  const result=await manager.command('widget.resize',{width:400,height:220,automatic:true,mirrorState},window.webContents);
  assert.deepEqual(result,{applied:false,userSized:true});assert.deepEqual([window.bounds.width,window.bounds.height],[450,300]);
 }
});
