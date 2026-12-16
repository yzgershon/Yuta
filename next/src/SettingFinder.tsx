import React,{useEffect,useRef,useState} from 'react';
import {Search,X,ChevronRight} from 'lucide-react';

type Match={page:string;title:string;words:string};
const sections:Record<string,Record<string,string>>={
  General:{
    'Display':'shape style performance battery saver clock date time format text size weight notch scale pill bar',
    'Placement':'monitor display position offset move',
    'Flow':'dictation voice speech microphone',
    'Notifications':'notifications do not disturb dnd permission preview messages replies phone',
    'Closed notch':'battery percentage downloads files count visualizer wave music camera indicators privacy',
    'Shortcuts':'keys keyboard hotkey open clipboard alt space',
    'Behaviour':'hover delay browser tabs hide maximize fullscreen position scroll volume brightness feedback startup sign-in',
    'Quit Yuta':'exit close application',
  },
  Appearance:{
    'Sensory feedback':'light lights halo glow effects audio animation theme background',
    'Colour':'color accent expanded resting',
    'Shape & material':'glass corners shape cards dark edge glow material',
  },
  Power:{
    'Keep working with the lid closed':'battery plugged sleep laptop',
    'Keep awake':'timeout hours sleep timer',
  },
  Companion:{'Your companion':'character pet yuta files'},
  Darch:{'Your Darch account':'sign in connect school classes assignments grades','Sections':'tabs visible'},
  Agents:{'Agent sessions':'claude codex gatedspace input approvals activity'},
  Tools:{
    'Show in the notch':'tabs widgets reorder hide show home now playing music notifications stats focus',
    'Phone mirror':'mirror android wifi stream video',
    'Smart Morph':'transition animation music pulse track change speed battery power',
    'Screen tools':'light warmth privacy cloak frost',
    'System stats':'hide cpu memory network battery storage uptime',
    'Capture privacy':'record teleprompter share screenshots',
    'Clipboard':'history capture saved pinned',
    'Weather':'city temperature units location forecast',
  },
  About:{'About Yuta':'version'},
};
const entries:Match[]=Object.entries(sections).flatMap(([page,groups])=>
  Object.entries(groups).map(([title,keywords])=>({page,title,words:[title,page,keywords].join(' ').toLowerCase()})));

export function SettingFinder({navigate}:{navigate:(page:string)=>void}){
 const [query,setQuery]=useState('');
 const [selected,setSelected]=useState(0);
 const input=useRef<HTMLInputElement>(null);
 const search=query.toLowerCase().trim().split(/\s+/);
 const matches=query.trim()?entries.filter(row=>search.every(word=>row.words.includes(word))):[];
 const reset=()=>{setQuery('');setSelected(0);};
 const choose=(entry:Match)=>{
   const shell=input.current?.closest('.settings-shell');
   reset();navigate(entry.page);
   requestAnimationFrame(()=>{
     if(!shell)return;
     const title=Array.from(shell.querySelectorAll<HTMLElement>('.setting-group>h3,.power-card h2,.settings-main h1'))
      .find(node=>node.textContent===entry.title||entry.title==='Keep awake'&&node.textContent?.includes('awake')||entry.title==='Quit Yuta'&&node.textContent==='Application');
     const section=title?.closest<HTMLElement>('section')||shell.querySelector<HTMLElement>('.settings-content');
     if(!section)return;
     if(!title)section.scrollTop=0;
     else section.scrollIntoView({block:'start'});
     const control=section.querySelector<HTMLElement>('input:not(:disabled),button:not(:disabled),select:not(:disabled),textarea:not(:disabled)');
     control?.focus({preventScroll:true});
     if(title&&!matchMedia('(prefers-reduced-motion:reduce)').matches)
       title.animate([{color:'#fff'},{color:'#bdaaff'},{color:'#fff'}],{duration:1100});
   });
 };
 useEffect(()=>{
   const find=(e:KeyboardEvent)=>{
     if(e.ctrlKey&&e.key.toLowerCase()==='f'){e.preventDefault();input.current?.focus();input.current?.select();}
   };
   window.addEventListener('keydown',find);return()=>window.removeEventListener('keydown',find);
 },[]);
 useEffect(()=>{
   input.current?.parentElement?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'});
 },[selected,query]);
 return <div className="settings-find" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))reset();}}>
   <Search size={14} aria-hidden/>
   <input type="search" role="combobox" aria-label="Find a setting" ref={input} value={query}
     autoComplete="off" placeholder="Find a setting" aria-controls="setting-results" aria-expanded={!!query.trim()}
     aria-activedescendant={matches.length?'setting-entry-'+selected:undefined}
     onChange={e=>{setQuery(e.target.value);setSelected(0);}}
     onKeyDown={e=>{
       if(e.key==='Escape'&&query){e.preventDefault();e.stopPropagation();reset();return;}
       if(!matches.length)return;
       if(e.key==='Enter'){e.preventDefault();choose(matches[selected]);}
       if(e.key==='ArrowDown'||e.key==='ArrowUp'){
         e.preventDefault();setSelected(i=>(i+(e.key==='ArrowDown'?1:-1)+matches.length)%matches.length);
       }
     }}/>
   {query?<button type="button" aria-label="Clear search" onMouseDown={e=>e.preventDefault()} onClick={()=>{reset();input.current?.focus();}}><X size={13}/></button>:<kbd>Ctrl F</kbd>}
   {query.trim()&&<div className="settings-results scroll" id="setting-results" role="listbox" aria-label="Matching settings">
     {matches.map((entry,i)=><button key={entry.title} type="button" role="option" id={'setting-entry-'+i} tabIndex={-1}
       aria-selected={selected===i} onMouseDown={e=>e.preventDefault()} onClick={()=>choose(entry)}>
       <span><b>{entry.title}</b><small>{entry.page}</small></span><ChevronRight size={13}/>
     </button>)}
     {!matches.length&&<p role="status">No matching settings</p>}
   </div>}
 </div>;
}
