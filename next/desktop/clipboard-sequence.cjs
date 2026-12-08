'use strict';
// Never fetch or encode an unchanged Windows clipboard. A failed read remains
// retryable; a clipboard change during an async read is picked up next time.
function clipboardSequence(getSequence){
 let completed=null,busy=false;
 return async consume=>{
  if(busy)return false;
  const sequence=getSequence();
  if(sequence!==0&&sequence===completed)return false;
  busy=true;
  try{await consume();completed=sequence;return true;}finally{busy=false;}
 };
}
async function readPublicClipboard({sequence,isPrivate,read}) {
 const before=sequence();
 if(isPrivate())return null;
 const entry=await read();
 return before===sequence()&&!isPrivate()?entry:null;
}
module.exports={clipboardSequence,readPublicClipboard};
