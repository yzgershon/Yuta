'use strict';
const clamp=(n,a,b)=>Math.min(Math.max(n,a),b);
function chooseDisplay(displays,primary,settings){return displays.find(d=>String(d.id)===String(settings.displayId))||primary||displays[0];}
function placement(display,settings){
 const d=display.bounds,s=settings.scale||1,side=['left','right'].includes(settings.position),bar=settings.shape==='bar';
 // The top glow uses the existing transparent window, never a second
 // click target. Preserve the original offset of corner-aligned notches.
 const panelWidth=Math.min(d.width,Math.max(900,Math.ceil(735*s)));
 const rail=bar||settings.shape==='notch'&&settings.sensory!==false;
 const width=side?Math.min(d.width,Math.max(460,Math.ceil(420*s))):rail?d.width:panelWidth;
 const height=side?d.height:Math.min(d.height,Math.max(600,Math.ceil(500*s)));
 const offset=clamp(Number(settings.edgeOffset??.5),0,1);
 let anchor=side?d.y+d.height*offset:d.x+d.width*offset;
 if(settings.position==='top-left')anchor=d.x+Math.min(d.width*.5,Math.max(110*s,(bar?d.width:panelWidth)*.5));
 if(settings.position==='top-right')anchor=d.x+d.width-Math.min(d.width*.5,Math.max(110*s,(bar?d.width:panelWidth)*.5));
 const x=side?(settings.position==='left'?d.x:d.x+d.width-width):clamp(Math.round(anchor-width/2),d.x,d.x+d.width-width);
 const y=side?d.y:d.y;
 return {window:{x:Math.round(x),y:Math.round(y),width:Math.round(width),height:Math.round(height)},layout:{displayId:String(display.id),displayWidth:d.width,displayHeight:d.height,anchor:side?clamp(anchor-y,100*s,height-100*s):anchor-x,side,edge:settings.position||'top'}};
}
function inRect(point,r,pad=0){return point.x>=r.x-pad&&point.x<=r.x+r.width+pad&&point.y>=r.y-pad&&point.y<=r.y+r.height+pad;}
function triggerRect(display,settings,layout,{windowBounds,bounds}={}){
 const d=display.bounds,side=layout.side,scale=clamp(Number(settings.scale)||1,.5,2);
 const edge=bounds?.edgeRect,valid=edge&&['x','y','width','height'].every(k=>Number.isFinite(edge[k]))&&edge.width>0&&edge.height>0;
 const closed=bounds?.hoverOpen===true&&bounds.width>0&&bounds.height>0;
 const origin=windowBounds||placement(display,settings).window;
 if(side){
  const height=Math.min(d.height,valid?edge.height:closed?bounds.height:180*scale),width=Math.min(d.width,valid?Math.min(edge.width,8*scale):8*scale);
  const y=valid?origin.y+edge.y:closed?origin.y+bounds.y:origin.y+layout.anchor-height/2;
  return{x:settings.position==='left'?d.x:d.x+d.width-width,y:clamp(y,d.y,d.y+d.height-height),width,height};
 }
 const width=Math.min(d.width,valid?edge.width:closed?bounds.width:195*scale),height=Math.min(d.height,valid?Math.min(edge.height,4*scale):4*scale);
 const x=valid?origin.x+edge.x:closed?origin.x+bounds.x:origin.x+layout.anchor-width/2;
 return{x:clamp(x,d.x,d.x+d.width-width),y:d.y,width,height};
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
