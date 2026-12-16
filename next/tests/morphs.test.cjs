'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Morphs}=require('../desktop/morphs.cjs');
test('device notices skip startup, include newly discovered connections and retain real zero battery',()=>{let now=1000;const m=new Morphs(()=>({}),()=>{},{now:()=>now});m.observe('bluetooth',{devices:[{id:'a',name:'Headphones',connected:true,battery:40}]});assert.equal(m.state,null);m.observe('bluetooth',{devices:[{id:'a',name:'Headphones',connected:true,battery:40},{id:'b',name:'Earbuds',connected:true,battery:0}]});assert.equal(m.state.title,'Earbuds');assert.equal(m.state.battery,0);const expires=m.state.expires;now+=100;m.observe('bluetooth',{devices:[{id:'b',name:'Earbuds',connected:true,battery:12}]});assert.equal(m.state.battery,12);assert.equal(m.state.expires,expires);});
test('missing device battery is never invented and unchanged connections do not replay',()=>{const m=new Morphs(()=>({}),()=>{});m.observe('bluetooth',{devices:[]});m.observe('bluetooth',{devices:[{id:'a',name:'Mouse',connected:true,battery:null}]});assert.equal(m.state.battery,null);const id=m.state.id;m.observe('bluetooth',{devices:[{id:'a',name:'Mouse',connected:true,battery:null}]});assert.equal(m.state.id,id);m.observe('bluetooth',{devices:[{id:'a',name:'Mouse',connected:false,battery:null}]});assert.equal(m.state.connected,false);});
test('charging transitions and low battery produce bounded previews',()=>{let now=1000;const m=new Morphs(()=>({}),()=>{},{now:()=>now});m.observe('stats',{battery:70,charging:false});assert.equal(m.state,null);m.observe('stats',{battery:70,charging:true});assert.equal(m.state.title,'Charging');assert.equal(m.state.value,70);assert.equal(m.state.expires,now+3500);m.observe('stats',{battery:70,charging:false});m.observe('stats',{battery:19,charging:false});assert.equal(m.state.kind,'batteryCritical');});

test('music announces first playback, resume and a different recording without repeating on ticks',()=>{
  let now=3500;
  const seen=[],m=new Morphs(()=>({}),data=>seen.push(data),{now:()=>now});
  const first={source:'Spotify',title:'The River',artist:'Alice',playing:true};
  m.observe('media',first);
  assert.equal(m.state.kind,'music');
  assert.equal(m.state.expires,8300);
  now+=300;
  m.observe('media',{...first,position:10,artwork:'late image'});
  assert.equal(seen.length,1);
  m.observe('media',{...first,playing:false});
  m.observe('media',first);
  assert.equal(seen.length,2);
  m.observe('media',{...first,artist:'Bob'});
  m.observe('media',{...first,artist:'Bob',source:'Another player'});
  assert.equal(seen.length,4);
  m.observe('media',null);
  assert.equal(m.state,null);
  m.observe('media',first);
  assert.equal(m.state.title,'The River');
});
test('music leaves manual mode, disabled announcements and unrelated device notices alone',()=>{
  for(const settings of [{smartMorph:false},{morphActivation:'manual'},{morphMusic:false}]){
    const m=new Morphs(()=>settings,()=>{});
    m.observe('media',{title:'The River',playing:true});
    assert.equal(m.state,null);
  }
  const m=new Morphs(()=>({}),()=>{});
  m.push('device',{title:'Headphones'});
  m.observe('media',null);
  assert.equal(m.state.kind,'device');
});
