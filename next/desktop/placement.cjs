'use strict';
const clamp=(n,a,b)=>Math.min(Math.max(n,a),b);
function chooseDisplay(displays,primary,settings){return displays.find(d=>String(d.id)===String(settings.displayId))||primary||displays[0];}
function placement(display,settings){
 const d=display.bounds,s=settings.scale||1,side=['left','right'].includes(settings.position),bar=settings.shape==='bar';
 const width=side?Math.min(d.width,Math.max(460,Math.ceil(420*s))):bar?d.width:Math.min(d.width,Math.max(900,Math.ceil(735*s)));
 const height=side?d.height:Math.min(d.height,Math.max(600,Math.ceil(500*s)));
 const offset=clamp(Number(settings.edgeOffset??.5),0,1);
 let anchor=side?d.y+d.height*offset:d.x+d.width*offset;
 if(settings.position==='top-left')anchor=d.x+Math.min(d.width*.5,Math.max(110*s,width*.5));
 if(settings.position==='top-right')anchor=d.x+d.width-Math.min(d.width*.5,Math.max(110*s,width*.5));
 const x=side?(settings.position==='left'?d.x:d.x+d.width-width):clamp(Math.round(anchor-width/2),d.x,d.x+d.width-width);
 const y=side?d.y:d.y;
 return {window:{x:Math.round(x),y:Math.round(y),width:Math.round(width),height:Math.round(height)},layout:{displayId:String(display.id),displayWidth:d.width,displayHeight:d.height,anchor:side?clamp(anchor-y,100*s,height-100*s):anchor-x,side,edge:settings.position||'top'}};
}
function inRect(point,r,pad=0){return point.x>=r.x-pad&&point.x<=r.x+r.width+pad&&point.y>=r.y-pad&&point.y<=r.y+r.height+pad;}
function triggerRect(display,settings,layout){
 const d=display.bounds;const side=layout.side;
 if(side)return{x:settings.position==='left'?d.x:d.x+d.width-32,y:d.y+d.height*.25,width:32,height:d.height*.5};
 const w=settings.position==='top'?384:320;
 return{x:clamp(d.x+d.width*(settings.edgeOffset??.5)-w/2,d.x,d.x+d.width-w),y:d.y,width:w,height:settings.shape==='bar'?12:28};
}
function shouldSuppress(settings,window,display,active=false){
 if(active)return false;if(!window?.visible||window.minimized)return false;
 const r=window.rect,d=display.bounds;if(!r||r.x>=d.x+d.width||r.y>=d.y+d.height||r.x+r.width<=d.x||r.y+r.height<=d.y)return false;
 const fullscreen=r.x<=d.x+2&&r.y<=d.y+2&&r.x+r.width>=d.x+d.width-2&&r.y+r.height>=d.y+d.height-2&&!window.caption;
 return !!((settings.hideFullscreen&&fullscreen)||(settings.hideMaximized&&window.maximized));
}
function shouldAvoid(settings,window,display,anchor){
 if(settings.smartAvoidance===false||!settings.position?.startsWith('top')||!window?.visible||window.minimized||!['chrome.exe','msedge.exe','gatedspace.exe','gatedspace-dev.exe'].includes(window.process))return false;
 const r=window.rect,d=display.bounds;if(!r)return false;
 // Only the top app chrome beneath the actual notch. A side-by-side browser
 // or a window below the display edge must never cause unrelated flattening.
 return r.y<=d.y+4&&r.y+64>d.y&&anchor>=r.x+20&&anchor<=r.x+r.width-20;
}
module.exports={chooseDisplay,placement,inRect,triggerRect,shouldSuppress,shouldAvoid};
