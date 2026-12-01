'use strict';
function flowWindow(){
 let window=null,locked=false;
 return (next,active)=>{
  if(!next||next.isDestroyed())return;
  if(window!==next){window=next;locked=!next.isFocusable();}
  if(locked===active)return;
  next.setFocusable(!active);
  // On Windows setFocusable may also change taskbar visibility.
  next.setSkipTaskbar(true);
  locked=active;
  if(active)next.showInactive();
 };
}
module.exports={flowWindow};
