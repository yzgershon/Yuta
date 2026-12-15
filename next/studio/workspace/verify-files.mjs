import assert from 'node:assert/strict';

export async function verifyFiles(page){
  const button=name=>page.getByRole('button',{name,exact:true});
  const zone=page.getByRole('region',{name:'Files',exact:true});
  const wheel=page.getByRole('region',{name:'File converter',exact:true});
  assert.equal(await wheel.count(),0);
  await button('Convert Blue Ridge.jpg').press('Enter');
  await button('Convert Blue Ridge.jpg to PDF').waitFor();
  assert(await button('Convert Blue Ridge.jpg to PDF').evaluate(el=>el===document.activeElement));
  await page.keyboard.press('Escape');assert.equal(await wheel.count(),0);
  assert(await button('Convert Blue Ridge.jpg').evaluate(el=>el===document.activeElement));
  const row=zone.locator('.yf-file').filter({hasText:'Field notes.txt'}),r=await row.boundingBox(),z=await zone.boundingBox();
  const startX=r.x+22,startY=r.y+r.height/2;
  await page.mouse.move(startX,startY);await page.mouse.down();
  await page.mouse.move(startX+12,startY,{steps:4});
  assert.equal(await wheel.count(),0,'Dragging within the list keeps the wheel hidden');
  await page.mouse.move(z.x+z.width*.79,startY,{steps:16});
  const pdf=button('Convert Field notes.txt to PDF');await pdf.waitFor();
  assert(await button('Convert Field notes.txt to PNG').isDisabled());
  const target=await pdf.boundingBox();
  await page.mouse.move(target.x+target.width/2,target.y+target.height*.4,{steps:8});await page.mouse.up();
  const save=page.getByRole('link',{name:'Save Field notes.pdf'});await save.waitFor();
  assert.equal(await save.evaluate(async a=>(await(await fetch(a.href)).text()).slice(0,8)),'%PDF-1.4');
  assert.equal(await wheel.count(),0,'A completed drop dismisses the wheel');
  await button('Explorer').click();await button('Pair windows').click();await button('Pair with Design exports').click();
  await button('Copy selected file here').click();await page.locator('.yf-pane').last().getByText('Field notes.txt',{exact:true}).waitFor();
}

export async function verifyNarrowWedges(page){
  await page.setViewportSize({width:320,height:720});
  const zone=page.getByRole('region',{name:'Files',exact:true});
  await zone.getByRole('button',{name:'Downloads',exact:true}).click();
  for(const [format,extension] of [['PDF','pdf'],['PNG','png'],['JPEG','jpg'],['WebP','webp']]){
    const r=await zone.locator('.yf-file').filter({hasText:'Blue Ridge.jpg'}).boundingBox(),z=await zone.boundingBox();
    const y=r.y+r.height/2;
    await page.mouse.move(r.x+18,y);await page.mouse.down();
    await page.mouse.move(z.x+z.width*.83,y,{steps:14});
    const target=zone.locator('[data-format="'+format+'"]');await target.waitFor();
    const disc=await zone.locator('.yfw-disc').boundingBox(),w=await target.boundingBox();
    await page.mouse.move(disc.x+disc.width*.63,disc.y+disc.height*.5,{steps:8});
    await page.mouse.move(w.x+w.width*.5,w.y+w.height*.5,{steps:8});await page.mouse.up();
    await page.getByRole('link',{name:'Save Blue Ridge.'+extension}).waitFor();
    assert.equal(await zone.getByRole('region',{name:'File converter'}).count(),0);
  }
}
