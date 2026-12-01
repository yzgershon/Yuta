const {test}=require('node:test'),assert=require('node:assert/strict');
const {flowWindow}=require('../desktop/flow-window.cjs');
test('Flow meter and reconnect events never repeatedly change native focus',()=>{
 const calls=[];const win={isDestroyed:()=>false,isFocusable:()=>true,setFocusable:v=>calls.push(['focusable',v]),setSkipTaskbar:v=>calls.push(['skip',v]),showInactive:()=>calls.push(['show'])};
 const update=flowWindow();for(let i=0;i<100;i++)update(win,false);assert.deepEqual(calls,[]);
 for(let i=0;i<100;i++)update(win,true);
 for(let i=0;i<100;i++)update(win,false);
 assert.deepEqual(calls,[['focusable',false],['skip',true],['show'],['focusable',true],['skip',true]]);
});
