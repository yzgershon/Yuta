const {test} = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {MirrorHost} = require('../desktop/mirror-host.cjs');

function windowFixture() {
  const w = new EventEmitter();
  w.webContents = new EventEmitter();
  w.isDestroyed = () => false;
  w.isMinimized = () => false;
  w.getContentBounds = () => ({width:800,height:600});
  return w;
}

test('detaching and docking preserve the session and ignore old viewport callbacks',async () => {
  const island = windowFixture(), widget = windowFixture();
  let bounds, stops=0;
  const parents=[];
  const host = new MirrorHost({
    start:async ({host})=>parents.push(host),
    attach:target=>parents.push(target),
    setBounds:rect=>{bounds=rect;},
    stop:()=>{stops++;}
  });
  const notchRect={x:45,y:60,width:250,height:156,visible:true};
  const widgetRect={x:10,y:50,width:300,height:500,visible:true};
  host.present(island,true);
  host.viewport(island,notchRect);
  await host.start(island,'device');
  assert.deepEqual(bounds,notchRect);

  host.present(widget,true);
  host.viewport(widget,widgetRect);
  host.move(widget);
  host.present(island,false);
  host.viewport(island,{x:0,y:0,width:0,height:0});
  assert.deepEqual(bounds,widgetRect);
  assert.equal(stops,0);

  host.move(island);
  assert.equal(bounds.visible,false);
  widget.emit('closed');
  host.present(island,true);
  host.viewport(island,notchRect);
  assert.deepEqual(bounds,notchRect);
  assert.deepEqual(parents,[island,widget,island]);
  assert.equal(stops,0);
  host.present(island,false);
  assert.equal(stops,1);
});

test('invalid or off-window dimensions hide the native child; renderer exit releases its session',async () => {
  let rect, stopped=0;
  const host=new MirrorHost({start:async()=>{},setBounds:value=>rect=value,stop:()=>{stopped++;}});
  const w=windowFixture();
  await assert.rejects(host.start(w,'device'),/Open Phone mirror/);
  host.present(w,true);
  await host.start(w,'device');
  host.viewport(w,{x:50,y:50,width:300,height:200});
  assert.equal(rect.visible,true);
  for (const width of [1000,-3,NaN,Infinity]) {
    host.viewport(w,{x:50,y:50,width,height:200});
    assert.equal(rect.visible,false);
  }
  w.webContents.emit('render-process-gone');
  w.emit('closed');
  assert.equal(stopped,1);
});

test('web zoom checks the native viewport in window units',async () => {
  const w = windowFixture();
  w.webContents.getZoomFactor = () => 1.5;
  let bounds;
  const host = new MirrorHost({start:async()=>{}, stop:async()=>{}, setBounds:r=>{bounds=r;}});
  host.present(w,true);
  await host.start(w,'phone');
  host.viewport(w,{x:200,y:100,width:400,height:160,visible:true});
  assert.equal(bounds.visible,false);
  host.viewport(w,{x:100,y:100,width:400,height:160,visible:true});
  assert.equal(bounds.visible,true);
  w.webContents.getZoomFactor = () => .8;
  host.viewport(w,{x:30,y:100,width:920,height:160,visible:true});
  assert.equal(bounds.visible,true);
});
