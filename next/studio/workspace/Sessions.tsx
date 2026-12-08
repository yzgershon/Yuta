import React, {useCallback, useState} from 'react';
import {AgentPanel} from '../../src/agent-browser';
import type {AgentRequest, AgentSession} from '../../src/agents';
import type {Command} from '../../src/contract';

const fixtures = [
  {id:'wallpaper', title:'Wallpaper picker', provider:'claude', status:'waiting', ago:0, summary:'Which fit should the wallpaper preview use?', files:['Wallpaper.tsx']},
  {id:'clipboard', title:'Clipboard search', provider:'codex', status:'working', ago:1, summary:'Checking how quickly a saved clip appears as you type.', files:['Clipboard.tsx','search.test.ts']},
  {id:'shortcuts', title:'Keyboard shortcuts', provider:'claude', status:'complete', ago:8, summary:'Added three shortcuts and checked them in the command menu.', files:['shortcuts.ts','Commands.tsx','shortcuts.test.ts']},
  {id:'theme', title:'Theme settings', provider:'codex', status:'complete', ago:12, summary:'Fixed the accent swatches so the selected color stays visible.', files:['Appearance.tsx','appearance.css']}
];
const question: AgentRequest = {
  id:'studio-fit', sessionId:'wallpaper', provider:'claude', kind:'question', tool:'', detail:'',
  alwaysLabel:null, expires:Number.MAX_SAFE_INTEGER, source:'gatedspace',
  questions:[{id:'fit',header:'Wallpaper fit',question:fixtures[0].summary,multiSelect:false,
    options:['Fill screen','Fit entire image'].map(label=>({label,description:''}))}]
};

export function Sessions() {
  const [sessions,setSessions]=useState<AgentSession[]>(()=>fixtures.map(({ago,files,...s})=>({
    ...s, sessionId:s.id, updatedAt:Date.now()-ago*60000, cwd:'Studio/'+s.id, model:'',
    steps:[], step:'', connection:'gatedspace', tokens:null, limits:null
  })));
  const [answered,setAnswered]=useState(false),[destination,setDestination]=useState('');
  const run=useCallback(async(command:Command, args?:unknown)=>{
    const input=args as {id:string;kind?:string;answersById?:Record<string,string>};
    if(command==='agents.respond'&&input.id===question.id&&input.answersById?.fit){
      const choice=input.answersById.fit;
      setSessions(previous=>previous.map(s=>s.id==='wallpaper'?{...s,status:'working',summary:'Using “'+choice+'” for the wallpaper preview.',updatedAt:Date.now()}:s));
      setAnswered(true);
    }else if(command==='agents.changes'){
      const files=fixtures.find(s=>s.id===input.id)?.files||[];
      return {data:files.map(file=>({id:file,file,added:1,removed:0,binary:false}))};
    }else if(command==='agents.diff'){
      return {data:'Sample change in '+input.id+'\n+ Updated the preview.'};
    }else if(command==='agents.open'){
      setDestination(input.kind==='folder'?'Folder selected in preview':'Editor selected in preview');
    }
    return {ok:true};
  },[]);
  return <div className="wk-session-demo">
    <AgentPanel state={{settings:{gatedspaceEnabled:true},agents:{observing:true,providers:{},error:'',gatedspace:{status:'connected',message:''},sessions,requests:answered?[]:[question]}}} run={run}/>
    {destination&&<small role="status">{destination}</small>}
  </div>;
}
