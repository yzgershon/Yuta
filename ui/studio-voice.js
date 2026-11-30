import {escapeHtml as esc} from './core.js';

export function createVoice({call,on,render,icon,button,ib,toast}){
 let visible=false,phase='idle',available=false,shortcut=false,text='',error='',started=0,timeout,generation=0;
 function view(){return `<div class="studio-voice" data-state="${phase}"><div class="studio-widget-heading"><h2>Voice</h2><span class="voice-local">On-device · Flow</span></div><div class="voice-orb" aria-hidden="true">${icon('microphone')}</div>${phase==='done'?`<label class="sr-only" for="voice-transcript">Your transcript</label><textarea id="voice-transcript" maxlength="100000">${esc(text)}</textarea>`:`<div class="voice-copy"><h3>${phase==='listening'?'Listening…':phase==='starting'?'Warming up…':phase==='finishing'?'Finishing your words…':'Speak your next thought.'}</h3><p>${available?'Your words stay on this computer.':'Uses the local Flow engine included with GatedSpace.'}</p></div>`}<div class="voice-levels" aria-hidden="true">${Array.from({length:36},(_,i)=>`<i style="--i:${i}"></i>`).join('')}</div><div class="voice-actions">${phase==='done'?button('voicePaste','Insert into your app','clipboard-text','primary')+button('voiceReset','New dictation','plus','subtle'):button('voiceToggle',phase==='listening'?'Finish & insert':phase==='starting'||phase==='finishing'?'Working…':'Start dictation',phase==='listening'?'check':'microphone','primary',!available||['starting','finishing'].includes(phase)?'disabled':'')}${['listening','starting','finishing'].includes(phase)?ib('voiceCancel','Cancel dictation','x'):''}</div><p class="studio-privacy" role="status">${esc(error||(shortcut?'Ctrl + Space · start or finish':'Use Start dictation. Ctrl + Space is unavailable or used by another app.'))}</p></div>`;}
 async function toggle(){
  if(['starting','finishing'].includes(phase))return;
  error='';const request=++generation;
  if(phase==='listening'){
   clearTimeout(timeout);phase='finishing';render();
   try{const result=await call('dictationStop');if(request!==generation||!visible)return;text=result.text||'';phase='done';render();if(text.trim())await paste();else{error='No speech was detected. Try again.';render();}}catch(e){if(request!==generation)return;phase='idle';error=e.message;render();}
  }else{
   phase='starting';render();
   try{await call('dictationStart');if(request!==generation||!visible)return;phase='listening';started=performance.now();timeout=setTimeout(()=>toggle(),180000);render();}catch(e){if(request!==generation)return;phase='idle';error=e.message;render();}
  }
 }
 async function paste(){text=document.querySelector('#voice-transcript')?.value??text;try{await call('dictationPaste',{text});}catch(e){error=e.message;render();}}
 async function action(a){if(a==='voiceToggle'){await toggle();return true;}if(a==='voicePaste'){await paste();return true;}if(a==='voiceCancel'){generation++;clearTimeout(timeout);phase='idle';render();await call('dictationCancel');return true;}if(a==='voiceReset'){generation++;phase='idle';text='';error='';render();return true;}return false;}
 async function load(){const value=await call('dictationStatus');available=!!value.available;shortcut=!!value.shortcut;if(visible)render();}
 function setVisible(value){if(visible===value)return;visible=value;if(!value&&['listening','starting','finishing'].includes(phase)){generation++;clearTimeout(timeout);phase='idle';call('dictationCancel').catch(()=>{});}}
 on('voiceShortcut',()=>{visible=true;toggle().catch(e=>toast(e.message,true));});
 on('voiceActivity',data=>{if(!visible||phase!=='listening')return;const bars=document.querySelectorAll('.voice-levels i'),t=(performance.now()-started)/1000;bars.forEach((bar,i)=>{const center=Math.sin((i+1)/(bars.length+1)*Math.PI);const level=Math.min(.95,Math.max(0,(data.level||0)*8));bar.style.height=`${3+24*level*center*(.35+.65*Math.abs(Math.sin(t*11+i*1.7)))}px`;});});
 return {view,action,load,setVisible};
}
