const assert=require('node:assert/strict');

async function checkStats(page){
 const layout=await page.locator('.stats-panel').evaluate(panel=>{
  const rect=el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};
  return {panel:rect(panel),footer:rect(panel.querySelector('.task-manager')),cards:[...panel.querySelectorAll('.stat-card')].map(card=>({box:rect(card),children:[...card.children].map(rect)}))};
 });
 assert.equal(layout.cards.length,6);
 for(const card of layout.cards){
  assert.ok(card.box.bottom<=layout.footer.y-7, 'Stats tiles must clear the footer');
  for(const child of card.children){assert.ok(child.bottom<=card.box.bottom-3,'Stats content must stay inside its tile');assert.ok(child.right<=card.box.right+1,'Stats text must not exceed tile width');}
 }
 assert.ok(layout.footer.bottom<=layout.panel.bottom+1,'Stats footer must remain inside its panel');
 return layout;
}
async function checkControls(page){
 const layout=await page.locator('.controls').evaluate(panel=>{
  const rect=el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height};};
  return {tiles:[...panel.querySelectorAll('.control-tiles>button')].map(rect),bars:[...panel.querySelectorAll('.control-fill')].map(el=>({box:rect(el),input:rect(el.querySelector('input'))}))};
 });
 assert.equal(layout.tiles.length,3);assert.equal(layout.bars.length,2);
 for(const tile of layout.tiles)assert.ok(Math.abs(tile.height-46)<1,'Control tile height');
 for(const bar of layout.bars){assert.ok(Math.abs(bar.box.height-44)<1,'Control fill height');assert.ok(Math.abs(bar.input.width-bar.box.width)<1&&Math.abs(bar.input.height-bar.box.height)<1,'Entire fill bar must be interactive');}
 return layout;
}
module.exports={checkStats,checkControls};
