'use strict';
class HoverIntent {
 constructor(){this.reset();}
 reset(){this.anchor=null;this.fired=false;}
 update({inside,x,y,now=Date.now(),delay=450}){
  if(!inside){this.reset();return false;}
  if(this.fired)return false;
  if(!this.anchor||Math.hypot(x-this.anchor.x,y-this.anchor.y)>6){this.anchor={x,y,since:now};return false;}
  if(now-this.anchor.since<delay)return false;
  this.fired=true;return true;
 }
}
module.exports={HoverIntent};
