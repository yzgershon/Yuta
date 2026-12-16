const {test}=require('node:test');const assert=require('node:assert/strict');const {chooseDisplay,placement,shouldSuppress,inRect}=require('../desktop/placement.cjs');
const primary={id:1,bounds:{x:0,y:0,width:1365,height:910}},other={id:2,bounds:{x:-1920,y:-200,width:1920,height:1080}};
test('every edge and scale stays inside negative-coordinate and small displays',()=>{
 for(const d of[primary,other,{id:3,bounds:{x:0,y:0,width:640,height:480}}])for(const scale of[.7,1,1.3])for(const position of['top','top-left','top-right','left','right'])for(const shape of['notch','pill','bar'])for(const edgeOffset of[0,.5,1]){
  const {window:r}=placement(d,{scale,position,shape,edgeOffset});assert.ok(r.x>=d.bounds.x&&r.y>=d.bounds.y);assert.ok(r.x+r.width<=d.bounds.x+d.bounds.width&&r.y+r.height<=d.bounds.y+d.bounds.height);
 }
 assert.equal(chooseDisplay([primary,other],primary,{displayId:'2'}),other);assert.equal(chooseDisplay([primary],primary,{displayId:'2'}),primary);
});
test('suppression uses selected display and preserves explicit transient activity',()=>{
 const full={visible:true,minimized:false,maximized:false,caption:false,rect:primary.bounds};
 assert.equal(shouldSuppress({hideFullscreen:true},full,primary),true);
 assert.equal(shouldSuppress({hideFullscreen:true},full,primary,true),false);
 assert.equal(shouldSuppress({hideFullscreen:true},full,other),false);
 assert.equal(shouldSuppress({hideFullscreen:true},{...full,caption:true},primary),false);
 assert.equal(shouldSuppress({hideMaximized:true},{...full,maximized:true,caption:true},primary),true);
 assert.equal(shouldSuppress({hideMaximized:true},{...full,minimized:true,maximized:true},primary),false);
 assert.equal(inRect({x:9,y:10},{x:10,y:10,width:20,height:20},4),true);
});
test('smart avoidance follows app chrome under the notch, not unrelated windows or monitors',()=>{
 const {shouldAvoid}=require('../desktop/placement.cjs'),s={smartAvoidance:true,position:'top'},w={visible:true,minimized:false,process:'chrome.exe',rect:{x:0,y:-8,width:1365,height:870}};
 assert.equal(shouldAvoid(s,w,primary,682),true);assert.equal(shouldAvoid(s,{...w,process:'gatedspace.exe'},primary,682),true);
 assert.equal(shouldAvoid(s,{...w,process:'notepad.exe'},primary,682),false);assert.equal(shouldAvoid(s,{...w,minimized:true},primary,682),false);
 assert.equal(shouldAvoid(s,{...w,rect:{x:0,y:80,width:800,height:600}},primary,682),false);assert.equal(shouldAvoid(s,w,other,-960),false);
 assert.equal(shouldAvoid({...s,smartAvoidance:false},w,primary,682),false);assert.equal(shouldAvoid({...s,position:'left'},w,primary,682),false);
});

test('top-edge light spans the display while the screen-space notch anchor stays put',()=>{
  for(const display of [primary,other])for(const position of ['top','top-left','top-right']){
    const options={shape:'notch',scale:.9,edgeOffset:.5,position};
    const lit=placement(display,{...options,sensory:true});
    const dark=placement(display,{...options,sensory:false});
    assert.equal(lit.window.width,display.bounds.width);
    assert.equal(lit.window.x,display.bounds.x);
    assert.equal(lit.layout.anchor+lit.window.x,dark.layout.anchor+dark.window.x);
    assert.ok(dark.window.width<lit.window.width);
    assert.equal(placement(display,{...options,shape:'pill',sensory:true}).window.width,dark.window.width);
  }
});
