'use strict';
function validHotkey(value){
 if(typeof value!=='string'||value.length>70)return false;
 const parts=value.split('+'),key=parts.pop();
 return parts.length>0&&parts.length<=3&&new Set(parts).size===parts.length&&parts.every(p=>['Alt','Control','Shift','Super'].includes(p))&&parts.some(p=>p!=='Shift')&&/^(Space|Enter|Tab|Escape|[A-Z0-9]|F([1-9]|1[0-9]|2[0-4]))$/.test(key)&&value!=='Control+Space';
}
function hotkeyId(value){
 if(typeof value!=='string'||value.length>100)return '';
 const aliases={ctrl:'Control',control:'Control',alt:'Alt',shift:'Shift',super:'Super',win:'Super',windows:'Super',meta:'Super'},parts=value.split('+').map(part=>part.trim()),key=parts.pop();
 const modifiers=parts.map(part=>aliases[part.toLowerCase()]);
 if(!key||modifiers.some(part=>!part))return '';
 return [...['Control','Alt','Shift','Super'].filter(part=>modifiers.includes(part)),key.toUpperCase()].join('+');
}
const SHORTCUT_DEFAULTS={hotkey:'Alt+Space',clipboardHotkey:'Alt+Shift+V'};
class ShortcutManager {
 constructor(registry,actions,{reserved=()=>[]}={}){this.registry=registry;this.actions=actions;this.reserved=reserved;this.values={};this.registered=new Map();this.suspended=false;}
 callback(id){return()=>{if(this.suspended)return;const name=Object.keys(this.values).find(key=>this.values[key]&&hotkeyId(this.values[key])===id);if(name)this.actions[name]();};}
 reservations(){return [{value:'Control+Space',name:'Flow'},{value:'Control+Alt+H',name:'Hide Notch'},...this.reserved()];}
 validate(values){
  const used=new Map();
  for(const [name,value]of Object.entries(values)){
   if(!Object.hasOwn(this.actions,name))throw new Error('Unknown shortcut');
   if(value===''&&name==='clipboardHotkey')continue;
   if(!validHotkey(value))throw new Error('Choose a key with Alt, Ctrl or Windows. Ctrl + Space belongs to Flow.');
   const id=hotkeyId(value),reserved=this.reservations().find(row=>hotkeyId(row.value)===id);
   if(reserved)throw new Error(`That shortcut belongs to ${reserved.name}. Choose another combination.`);
   if(used.has(id))throw new Error('Open Yuta and Open clipboard need different shortcuts.');
   used.set(id,name);
  }
 }
 set(changes,commit=()=>{}){
  const next={...this.values,...changes};this.validate(next);
  const needed=new Map(Object.entries(next).filter(([,value])=>value).map(([name,value])=>[hotkeyId(value),{name,value}])),added=[];
  try{
   for(const [id,{value}]of needed){
    if(this.registered.has(id))continue;
    if(!this.registry.register(value,this.callback(id)))throw new Error('That shortcut is already in use by Windows or another app. Choose another combination.');
    added.push([id,value]);
   }
   commit();
  }catch(error){for(const [,value]of added)this.registry.unregister(value);throw error;}
  this.values=next;this.suspended=false;
  for(const [id,value]of added)this.registered.set(id,value);
  for(const [id,value]of this.registered)if(!needed.has(id)){this.registry.unregister(value);this.registered.delete(id);}
 }
 suspend(){if(this.suspended)return;this.suspended=true;for(const value of this.registered.values())this.registry.unregister(value);this.registered.clear();}
 resume(){
  if(!this.suspended)return[];
  const failures=this.releaseReserved();this.suspended=false;
  // Restore independently: one key taken by another app during recording must
  // not prevent the unaffected shortcut from becoming available again.
  for(const [name,value]of Object.entries(this.values)){
   if(!value)continue;const id=hotkeyId(value);
   try{if(!this.registry.register(value,this.callback(id)))throw new Error('That shortcut is already in use by Windows or another app. Choose another combination.');this.registered.set(id,value);}
   catch(error){failures.push([name,error.message]);}
  }
  return failures;
 }
 releaseReserved(){
  const released=[];
  for(const [name,value]of Object.entries(this.values)){
   if(!value)continue;
   const id=hotkeyId(value),reservation=this.reservations().find(row=>hotkeyId(row.value)===id);if(!reservation)continue;
   const registered=this.registered.get(id);if(registered)this.registry.unregister(registered);
   this.registered.delete(id);delete this.values[name];released.push([name,`That shortcut belongs to ${reservation.name}. Choose another combination.`]);
  }
  return released;
 }
 close(){for(const value of this.registered.values())this.registry.unregister(value);this.registered.clear();this.values={};this.suspended=false;}
}
class Hotkey {
 constructor(registry,open){this.registry=registry;this.open=open;this.current='';}
 set(value){if(!validHotkey(value))throw new Error('Choose a key with Alt, Ctrl or Windows. Ctrl + Space belongs to Flow.');if(value===this.current)return;if(!this.registry.register(value,this.open))throw new Error('That shortcut is already in use. Choose another combination.');const previous=this.current;this.current=value;if(previous)this.registry.unregister(previous);}
 close(){if(this.current)this.registry.unregister(this.current);this.current='';}
}
module.exports={Hotkey,validHotkey,hotkeyId,ShortcutManager,SHORTCUT_DEFAULTS};
