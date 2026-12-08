'use strict';
// Ephemeral previews only: no notification contents are written to disk.
const {providerOf,verificationCode}=require('./notification-actions.cjs');
class NotificationPreviews{
 constructor(onUpdate,now=Date.now){this.onUpdate=onUpdate;this.now=now;this.queue=[];this.active=null;this.seen=new Map();this.allowed=false;}
 enable(allowed){this.allowed=!!allowed;if(!this.allowed){this.queue=[];this.active=null;this.nextAt=0;this.onUpdate(null);}}
 accept(item){
  const now=this.now();
  if(!this.allowed||!item||typeof item.id!=='string'||!Number.isFinite(item.createdAt)||now-item.createdAt>20000||item.createdAt>now+2000)return;
  const clean=(value,n)=>String(value||'').replace(/[\r\n\t]+/g,' ').replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,n);
  const provider=providerOf(item);
  const notice={id:item.id,provider,chooseChat:!provider&&/^Microsoft\.YourPhone_8wekyb3d8bbwe$/i.test(item.packageFamily||''),code:verificationCode(item.title,item.body),
    app:clean(item.app,60),title:clean(item.title,240),body:clean(item.body,2400),createdAt:item.createdAt,
    icon:typeof item.icon==='string'&&/^data:image\/(?:png|jpeg);base64,[a-z0-9+/=]+$/i.test(item.icon)&&item.icon.length<350000?item.icon:null};
  if(this.seen.has(item.id)){
    if(this.active?.id===item.id){this.active={...this.active,...notice};this.onUpdate(this.active);}
    else {const queued=this.queue.find(q=>q.id===item.id);if(queued)Object.assign(queued,notice);}
    return;
  }
  this.seen.set(item.id,now);if(this.seen.size>512)this.seen.delete(this.seen.keys().next().value);
  this.queue.push(notice);this.queue=this.queue.slice(-3);
 }
 tick(available){const now=this.now();this.queue=this.queue.filter(x=>now-x.createdAt<=20000);if(!this.allowed||available===false||available==='suppress'){this.queue=[];this.nextAt=0;if(this.active){this.active=null;this.onUpdate(null);}return;}
  // Brief foreground work defers a fresh preview; explicit hiding and Windows
  // policy discard it. Its five-second reading time starts only when visible.
  if(available==='wait'){if(this.active){const remaining=this.active.expires-now;if(remaining>0&&now-this.active.createdAt<=20000)this.queue.unshift({...this.active,remaining});this.queue=this.queue.slice(0,3);this.active=null;this.onUpdate(null);}return;}
  if(this.active&&this.active.expires<=now){this.active=null;this.onUpdate(null);this.nextAt=now+500;}
  if(!this.active&&now>=(this.nextAt||0)&&this.queue.length){const item=this.queue.shift();this.active={...item,expires:now+Math.min(5000,item.remaining??5000)};this.onUpdate(this.active);}}
 dismiss(id){if(this.active?.id===id){this.active=null;this.nextAt=this.now()+500;this.onUpdate(null);}}
}
function notificationDisposition({access,hardSuppressed=false,fullWindow=false,flowActive=false,surfaceAvailable=true}){
 if(access?.previewAllowed===false||access?.enabled===false||access&&access.status!=='allowed'||hardSuppressed||fullWindow)return 'suppress';
 return flowActive||!surfaceAvailable?'wait':'show';
}
function notificationPeeking(notification,access,now=Date.now()){
 return !!notification&&notification.expires>now&&notificationDisposition({access})==='show';
}
module.exports={NotificationPreviews,notificationDisposition,notificationPeeking};
