'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {validSettings}=require('./state.cjs');
function preferences(data){
 const old=data?.settings||{},changes={};
 const pairs={clipboardEnabled:'clipboardCapture',notificationPreviews:'notificationPreviews',openOnHover:'hover'};
 for(const [from,to]of Object.entries(pairs))if(typeof old[from]==='boolean')changes[to]=old[from];
 if(typeof old.city==='string')changes.weatherCity=old.city.slice(0,100);
 if(typeof old.fahrenheit==='boolean')changes.weatherUnits=old.fahrenheit?'f':'c';
 if(['yuta','panda','rika'].includes(old.companion))changes.companion=old.companion;
 if(['notch','pill'].includes(old.shape))changes.shape=old.shape;
 if(typeof old.hotkey==='string'&&require('./hotkey.cjs').validHotkey(old.hotkey))changes.hotkey=old.hotkey;
 if(/^#[a-f0-9]{6}$/i.test(old.customAccent||''))changes.accent=old.customAccent;
 return validSettings(changes);
}
function importLegacyPreferences(source,target,store){
 if(fs.existsSync(store.file))return false;let old;
 try{const file=path.join(source,'state.json');if(fs.statSync(file).size>2e6)return false;old=JSON.parse(fs.readFileSync(file,'utf8'));}catch{return false;}
 store.updateSettings(preferences(old));
 if(old.visibility&&typeof old.visibility==='object')fs.writeFileSync(path.join(target,'visibility.json'),JSON.stringify(old.visibility));
 const pins=(old.favorites||[]).filter(p=>typeof p==='string'&&path.isAbsolute(p)&&/\.(lnk|exe)$/i.test(p)).slice(0,6).map(p=>({id:crypto.createHash('sha256').update(p.toLowerCase()).digest('hex').slice(0,24),path:p,kind:'app',name:path.basename(p).replace(/\.(lnk|exe)$/i,'')}));
 fs.writeFileSync(path.join(target,'quick-apps.json'),JSON.stringify(pins));
 fs.writeFileSync(path.join(target,'legacy-import-pending.json'),JSON.stringify({version:1,at:new Date().toISOString(),pins:pins.length}));
 return true;
}
module.exports={preferences,importLegacyPreferences};
