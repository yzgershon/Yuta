'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {AgentNotices} = require('../desktop/agent-notices.cjs');
const {GatedSpace} = require('../desktop/gatedspace.cjs');

test('concurrent questions and completions each receive reading time after the surface is free',()=>{
  let time=1000000, displayed;
  const queue=new AgentNotices(value=>displayed=value,()=>time);
  const questions=['one','two'].map(id=>({id,expires:time+110000}));
  queue.requests(questions);queue.requests(questions);
  const done={id:'session',sessionId:'thread',provider:'codex',summary:'Export completed.'};
  queue.complete(done);queue.complete({...done});
  time+=16000;queue.tick('wait');assert.equal(displayed,undefined);
  queue.tick('show');assert.equal(displayed.id,'one');
  time+=3500;queue.tick('wait');assert.equal(displayed,null);
  time+=2000;queue.tick('show');assert.equal(displayed.expires-time,5500);
  queue.requests(questions.slice(1));queue.tick('show');assert.equal(displayed.id,'two');
  queue.dismiss('one');assert.equal(displayed.id,'two');
  time+=9100;queue.tick('show');assert.equal(displayed.id,'session');
  time+=6600;queue.tick('show');assert.equal(displayed,null);
  queue.requests([{id:'three',expires:time+60000}]);queue.tick('suppress');queue.tick('show');
  assert.equal(displayed,null);
});

test('identical summaries from different known turns survive hook and bridge deduplication',()=>{
  const queue=new AgentNotices(()=>{},()=>1000);
  const same={id:'session',sessionId:'thread',provider:'codex',summary:'Done'};
  queue.complete(same);queue.complete({...same,completionKey:'turn-a'});
  queue.complete({...same,completionKey:'turn-b'});queue.complete(same);
  assert.equal(queue.queue.length,2);
});

test('fast consecutive completed turns trigger exactly once and the initial history never announces',async()=>{
  const live={key:'pane-1245',provider:'codex',sessionId:'thread',title:'Workspace'};
  const view={sessionId:'thread',messages:[{kind:'user',id:'a',text:'Fixture'},{kind:'assistant',id:'b',text:'Initial summary'}],questions:[]};
  const completions=[];
  const service=new GatedSpace({onUpdate:()=>{},onNotice:row=>completions.push(row),discoverOrigins:async()=>['http://127.0.0.1:9100'],readToken:async()=>'fixture',requestLocal:async(_origin,route,token)=>!token?{status:401,data:{error:'unauthorized'}}:{status:200,data:route.endsWith('/sessions')?{sessions:[live]}:view}});
  try{
    await service.start();assert.equal(completions.length,0);
    view.messages.push({kind:'user',id:'c',text:'Another task'},{kind:'assistant',id:'d',text:'New summary'});
    clearTimeout(service.timer);await service.poll();assert.equal(completions.length,1);
    clearTimeout(service.timer);await service.poll();assert.equal(completions.length,1);
    view.messages.push({kind:'notice',id:'e',text:'Turn interrupted'});
    clearTimeout(service.timer);await service.poll();assert.equal(completions.length,1);
  }finally{service.stop();}
});

test('answer keys distinguish repeated prompt wording; a changed request cannot inherit the draft or send',async()=>{
  const live={key:'pane-1234',provider:'codex',sessionId:'thread',title:'Workspace'};
  const question={id:'decision',questions:[{id:'first',question:'Choose',options:['A','B']},{id:'second',question:'Choose',options:[]}]};
  const data={sessionId:live.sessionId,messages:[],questions:[question]},sent=[];
  const service=new GatedSpace({onUpdate:()=>{},discoverOrigins:async()=>['http://127.0.0.1:9000'],readToken:async()=>'fixture',requestLocal:async(_origin,route,token,body)=>{
    if(!token)return {status:401,data:{error:'unauthorized'}};
    if(body){sent.push(body);return {status:200,data:{ok:true}};}
    return {status:200,data:route.endsWith('/sessions')?{sessions:[live]}:data};
  }});
  try{
    await service.start();const oldId=service.snapshot().requests[0].id;
    question.questions[0].options=['C','D'];clearTimeout(service.timer);await service.poll();
    const newId=service.snapshot().requests[0].id;assert.notEqual(oldId,newId);
    await assert.rejects(service.respond({id:oldId,choice:'answer',answersById:{0:'A',1:'Text'}}));assert.equal(sent.length,0);
    await service.respond({id:newId,choice:'answer',answersById:{0:'D',1:'Free text'}});
    assert.deepEqual(sent,[{id:'decision',allow:true,answers:{first:'D',second:'Free text'}}]);
    clearTimeout(service.timer);await service.poll();assert.equal(service.snapshot().requests.length,0);
    await assert.rejects(service.respond({id:newId,choice:'answer',answersById:{0:'D',1:'Free text'}}));
    data.questions=[{id:'permission',title:'Allow fixture operation?'}];
    clearTimeout(service.timer);await service.poll();const permissionId=service.snapshot().requests[0].id;
    await assert.rejects(service.respond({id:permissionId,choice:'answer',answersById:{0:'yes'}}));
    assert.equal(sent.length,1,'A question answer cannot grant a permission request');
  }finally{service.stop();}
});
