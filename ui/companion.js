export const companions={
 panda:{name:'Panda',kind:'Soft & curious',description:'A little plush panda with rounded paws, warm cheeks, and an appetite for your files.',mouthY:.45},
 rika:{name:'Rika',kind:'Playfully protective',description:'A cute Rika-inspired spirit. A sculpted ivory crown, tiny hands, and a big toothy grin that makes the file bite its signature.',mouthY:.49},
 yuta:{name:'Yuta',kind:'Quietly charming',description:'Yuta Okkotsu in chibi form, with tousled black hair and his white jacket. Shy at rest, delighted when a file arrives.',mouthY:.48}
};
export function mascot(type='yuta',mood='idle',extra=''){
 if(!companions[type])type='yuta';
 return `<span class="mascot sprite ${extra}" data-character="${type}" data-mood="${mood}" role="img" aria-label="${companions[type].name}, ${mood}" style="--sprite:url('assets/companions/${type}-v2.png')"><span class="pet-body" aria-hidden="true">${['idle','anticipate','eating','happy'].map(pose=>`<span class="pet-pose pose-${pose}"${pose==='eating'?` style="--cheek-filter:url(#cheeks-${type})"`:''}></span>`).join('')}</span></span>`;
}

// Deform only the cheeks and lower lip of the chewing pose. Hair, jacket and
// feet stay registered. The generated PNGs are unchanged.
export function initCompanionMotion(isGentle){
 const ns='http://www.w3.org/2000/svg',defs=document.createElementNS(ns,'svg');
 defs.setAttribute('aria-hidden','true');defs.classList.add('companion-filter-defs');
 const maps={panda:{x:36,y:47,rx:11,ry:9,jaw:51},rika:{x:35,y:49,rx:12,ry:9,jaw:54},yuta:{x:38,y:47,rx:8,ry:7,jaw:51}};
 defs.innerHTML='<defs>'+Object.entries(maps).map(([id,m])=>{
  const map=`<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><defs><radialGradient id="l"><stop stop-color="#ed8080"/><stop offset="1" stop-color="#808080"/></radialGradient><radialGradient id="r"><stop stop-color="#138080"/><stop offset="1" stop-color="#808080"/></radialGradient><radialGradient id="j"><stop stop-color="#805580"/><stop offset="1" stop-color="#808080"/></radialGradient></defs><path fill="#808080" d="M0 0h100v100H0z"/><ellipse cx="${m.x}" cy="${m.y}" rx="${m.rx}" ry="${m.ry}" fill="url(#l)"/><ellipse cx="${100-m.x}" cy="${m.y}" rx="${m.rx}" ry="${m.ry}" fill="url(#r)"/><ellipse cx="50" cy="${m.jaw}" rx="8" ry="5" fill="url(#j)"/></svg>`;
  return `<filter id="cheeks-${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feImage href="data:image/svg+xml,${encodeURIComponent(map)}" x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="cheek-map"/><feDisplacementMap in="SourceGraphic" in2="cheek-map" xChannelSelector="R" yChannelSelector="G" scale="0"/></filter>`;
 }).join('')+'</defs>';
 document.body.append(defs);
 const systems=Object.fromEntries(Object.keys(companions).map(id=>[id,{node:defs.querySelector(`#cheeks-${id} feDisplacementMap`),start:0,strength:0,active:false}]));
 let frame=0;
 function scan(records=[]){
  for(const [id,system] of Object.entries(systems)){
   const visible=[...document.querySelectorAll(`.sprite[data-character="${id}"][data-mood="eating"]`)].filter(el=>el.checkVisibility());
   const retrigger=records.some(r=>r.type==='attributes'&&r.target.matches?.(`.sprite[data-character="${id}"][data-mood="eating"]`));
   if(isGentle()||document.hidden||!visible.length){system.active=false;system.node.setAttribute('scale','0');continue;}
   if(!system.active||retrigger){system.start=performance.now();system.active=true;}
   system.strength=Math.min(5,Math.max(...visible.map(el=>el.offsetWidth))*.023);
  }
  if(!frame&&Object.values(systems).some(s=>s.active))frame=requestAnimationFrame(tick);
 }
 function tick(now){
  frame=0;let running=false;
  for(const system of Object.values(systems)){
   if(!system.active)continue;
   const t=Math.max(0,now-system.start);
   if(t>=1320||isGentle()||document.hidden){system.active=false;system.node.setAttribute('scale','0');continue;}
   const beat=Math.floor(t/440),phase=(t%440)/440;
   const pulse=(1-Math.cos(phase*Math.PI*2))/2;
   system.node.setAttribute('scale',(system.strength*pulse*[.85,1,.62][beat]).toFixed(3));running=true;
  }
  if(running)frame=requestAnimationFrame(tick);
 }
 const observer=new MutationObserver(records=>scan(records));
 observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['data-mood','open']});
 document.addEventListener('visibilitychange',()=>scan());
 document.querySelector('#reduced')?.addEventListener('change',()=>scan());
 scan();
}
