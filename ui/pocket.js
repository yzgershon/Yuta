import {escapeHtml as esc,bytes} from './core.js';
import {companions,mascot,initCompanionMotion} from './companion.js';

export function createPocket({call,native,getSettings,saveSettings,render,navigate,icon,ib,button,toast}){
 let items=[],phase='idle',busy=false,visible=false,timer=0,revision=0,lastName='';
 const selected=()=>companions[getSettings().companion]?getSettings().companion:'yuta';
 const refresh=()=>{if(visible)render();};
 function mood(value){phase=value;refresh();}
 function accepted(next){
  if(!next)return;items=next;revision++;lastName=items[0]?.name||'';
  clearTimeout(timer);mood(visible&&!matchMedia('(prefers-reduced-motion: reduce)').matches?'eating':'happy');
  timer=setTimeout(()=>mood('happy'),1320);
 }
 async function add(files){
  if(busy)return;if(files&&(!files.length||files.length>16))throw new Error('Add up to 16 files at a time.');
  busy=true;mood('anticipate');
  try{const next=files?await call('pocketDrop',{},files):await call('pocketPick');if(next)accepted(next);else mood('idle');}
  catch(error){mood('idle');throw error;}finally{busy=false;refresh();}
 }
 function view(){
  const name=companions[selected()].name;
  return `<div class="pocket-layout"><section class="pocket-well" id="pocket-drop" aria-label="File drop area" data-phase="${phase}">
   <div class="pocket-character">${mascot(selected(),phase==='idle'?'idle':phase)}${phase==='eating'?`<span class="pocket-morsel" aria-hidden="true">${icon('file')}</span>`:''}</div>
   <h2>${phase==='eating'?'Keeping it close…':phase==='happy'?'In your pocket':`Drop a file for ${name}`}</h2>
   <p>${phase==='eating'||phase==='happy'?esc(lastName):'A place for files you need next.'}</p>
   ${button('pocketPick',busy?'Adding…':'Add files','plus','primary',busy?'disabled':'')}
   <small>Originals stay where they are.</small>
  </section><section class="pocket-shelf" aria-labelledby="pocket-title"><div class="home-section-heading"><h2 id="pocket-title">File pocket <small>${items.length} / 40</small></h2>${ib('navigate','Choose your companion','sliders-horizontal','data-tab="Settings"')}</div>
   <div class="pocket-list" tabindex="0" role="region" aria-label="Saved files">${items.length?items.map(item=>`<article class="pocket-item" data-key="pocket-${esc(item.id)}">
    <span class="pocket-file-icon">${icon(['PNG','JPG','JPEG','WEBP','BMP'].includes(item.extension)?'image':'file')}</span>
    <div class="pocket-item-text"><strong title="${esc(item.name)}">${esc(item.name)}</strong><small>${item.available?`${esc(item.extension||'File')} · ${bytes(item.size)}`:'Moved or unavailable'}</small></div>
    <div class="pocket-item-actions">${ib('pocketOpen','Open '+esc(item.name),'arrow-up-right',`data-id="${esc(item.id)}" ${item.available?'':'disabled'}`)}${ib('pocketPaste','Paste '+esc(item.name),'clipboard-text',`data-id="${esc(item.id)}" ${item.available?'':'disabled'}`)}${ib('pocketReveal','Show '+esc(item.name)+' in folder','folder',`data-id="${esc(item.id)}" ${item.available?'':'disabled'}`)}${ib('pocketRemove','Remove '+esc(item.name)+' from pocket','x',`data-id="${esc(item.id)}"`)}</div>
   </article>`).join(''):`<div class="pocket-empty">${icon('folder')}<strong>Ready when you are.</strong><p>Drop files here, or choose Add files.<br>Then open, paste, or find them in a folder.</p></div>`}</div>
   <p class="pocket-footnote">Saved on this PC · Removing a reference keeps the original file.</p>
  </section></div>`;
 }
 function settings(){return `<div class="companion-setting"><span><strong>Your companion</strong><small>Yuta by default. Choose who keeps your files close.</small></span><div class="companion-options" role="group" aria-label="Companion">${['yuta','panda','rika'].map(id=>`<button data-action="companionSelect" data-companion="${id}" aria-pressed="${selected()===id}" aria-label="${companions[id].name}">${mascot(id)}<span>${companions[id].name}</span><small ${id==='yuta'?'':'style="visibility:hidden" aria-hidden="true"'}>Default</small></button>`).join('')}</div></div>`;}
 async function action(a,b){
  if(a==='companionSelect'){
   const id=b.dataset.companion;if(!companions[id])return true;
   await saveSettings({companion:id});render();return true;
  }
  if(a==='pocketPick'){await add();return true;}
  if(!['pocketOpen','pocketPaste','pocketReveal','pocketRemove'].includes(a))return false;
  if(b.disabled)return true;b.disabled=true;
  try{const result=await call(a,{id:b.dataset.id});if(a==='pocketRemove'){items=result;revision++;refresh();}}finally{if(b.isConnected)b.disabled=false;}
  return true;
 }
 let pendingLoad;
 function load(){if(pendingLoad)return pendingLoad;const version=revision;pendingLoad=call('pocket').then(next=>{if(version===revision){items=next||[];refresh();}}).finally(()=>pendingLoad=null);return pendingLoad;}
 function setVisible(value){visible=value;if(!value){clearTimeout(timer);phase='idle';}}
 const root=document.querySelector('#yuta');
 root.addEventListener('dragover',event=>{if([...event.dataTransfer.types].includes('Files')){event.preventDefault();event.dataTransfer.dropEffect='copy';document.querySelector('#pocket-drop')?.classList.add('drag-over');}});
 root.addEventListener('dragleave',event=>{if(!root.contains(event.relatedTarget))document.querySelector('#pocket-drop')?.classList.remove('drag-over');});
 root.addEventListener('drop',async event=>{
  if(![...event.dataTransfer.types].includes('Files'))return;event.preventDefault();
  const files=[...event.dataTransfer.files];document.querySelector('#pocket-drop')?.classList.remove('drag-over');
  try{await navigate('Pocket');await add(files);}catch(error){toast(error.message,true);}
 });
 initCompanionMotion(()=>matchMedia('(prefers-reduced-motion: reduce)').matches||!visible);
 return {view,settings,action,load,setVisible,accepted};
}
