'use strict';
class HoverIntent {
 constructor(){this.reset();}
 reset(){this.anchor=null;this.fired=false;this.region=null;}
 update({inside,x,y,now=Date.now(),delay=450,region=null}){
  if(!inside){this.reset();return false;}
  if(region!==this.region){this.reset();this.region=region;}
  if(this.fired)return false;
  if(!this.anchor||Math.hypot(x-this.anchor.x,y-this.anchor.y)>6){this.anchor={x,y,since:now};return false;}
  if(now-this.anchor.since<delay)return false;
  this.fired=true;return true;
 }
}
module.exports={HoverIntent};
