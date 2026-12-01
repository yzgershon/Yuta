'use strict';
function validHotkey(value){
 if(typeof value!=='string'||value.length>70)return false;
 const parts=value.split('+'),key=parts.pop();
 return parts.length>0&&parts.length<=3&&new Set(parts).size===parts.length&&parts.every(p=>['Alt','Control','Shift','Super'].includes(p))&&parts.some(p=>p!=='Shift')&&/^(Space|Enter|Tab|Escape|[A-Z0-9]|F([1-9]|1[0-9]|2[0-4]))$/.test(key)&&value!=='Control+Space';
}
class Hotkey {
 constructor(registry,open){this.registry=registry;this.open=open;this.current='';}
 set(value){if(!validHotkey(value))throw new Error('Choose a key with Alt, Ctrl or Windows. Ctrl + Space belongs to Flow.');if(value===this.current)return;if(!this.registry.register(value,this.open))throw new Error('That shortcut is already in use. Choose another combination.');const previous=this.current;this.current=value;if(previous)this.registry.unregister(previous);}
 close(){if(this.current)this.registry.unregister(this.current);this.current='';}
}
module.exports={Hotkey,validHotkey};
