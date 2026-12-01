'use strict';
const fs=require('node:fs'),path=require('node:path');
function siteHost(value){try{if(typeof value!=='string'||value.length>8192||/\s/.test(value))return null;const u=new URL(value.includes('://')?value:'https://'+value);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)return null;const h=u.hostname.toLowerCase().replace(/^www\./,'').replace(/\.$/,'');return h.includes('.')||h==='localhost'||h.startsWith('[')?h:null;}catch{return null;}}
const matchesSite=(host,rule)=>host===rule||host?.endsWith('.'+rule);
class Visibility{
 constructor(directory){this.file=path.join(directory,'visibility.json');this.data={apps:[],sites:[],snoozedUntil:0};try{const d=JSON.parse(fs.readFileSync(this.file,'utf8'));this.data={apps:(d.apps||[]).filter(a=>typeof a.path==='string'&&path.isAbsolute(a.path)&&typeof a.name==='string').slice(0,100),sites:[...new Set((d.sites||[]).map(siteHost).filter(Boolean))].slice(0,100),snoozedUntil:Number.isFinite(d.snoozedUntil)?d.snoozedUntil:0};}catch{}}
 save(){fs.mkdirSync(path.dirname(this.file),{recursive:true});fs.writeFileSync(this.file+'.tmp',JSON.stringify(this.data));fs.renameSync(this.file+'.tmp',this.file);}
 suppressed(appPath,site,now=Date.now()){return this.data.snoozedUntil>now||this.data.apps.some(a=>a.path.toLowerCase()===appPath?.toLowerCase())||!!site&&this.data.sites.some(rule=>matchesSite(site,rule));}
 addApp(appPath,name){if(!path.isAbsolute(appPath)||!name)throw new Error('The app is unavailable');if(!this.data.apps.some(a=>a.path.toLowerCase()===appPath.toLowerCase()))this.data.apps.push({path:appPath,name:name.slice(0,100)});this.save();}
 addSite(value){const host=siteHost(value);if(!host)throw new Error('The website is unavailable');if(!this.data.sites.includes(host))this.data.sites.push(host);this.save();}
 removeApp(appPath){this.data.apps=this.data.apps.filter(a=>a.path!==appPath);this.save();}
 removeSite(site){this.data.sites=this.data.sites.filter(s=>s!==site);this.save();}
 snooze(now=Date.now()){this.data.snoozedUntil=now+3600000;this.save();}
 resume(){this.data.snoozedUntil=0;this.save();}
}
module.exports={Visibility,siteHost,matchesSite};
