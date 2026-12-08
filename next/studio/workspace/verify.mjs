import assert from 'node:assert/strict';
import {verifyInbox} from './verify-inbox.mjs';
import {verifyFiles,verifyNarrowWedges} from './verify-files.mjs';

export async function verifyWorkspace(browser,base){
  const page=await browser.newPage({viewport:{width:920,height:700}});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  try{
    await page.goto(base);
    await page.getByRole('link',{name:'Workspace preview'}).click();
    const sections=page.getByRole('region',{name:'Workspace sections'});
    const open=name=>sections.getByRole('button',{name,exact:true}).click();
    const button=name=>page.getByRole('button',{name,exact:true});
    await verifyInbox(page);
    await open('Files');
    await verifyFiles(page);
    await verifyNarrowWedges(page);
    await page.setViewportSize({width:920,height:700});
    await open('Agent sessions');await button('Filter sessions needing input').click();
    await page.getByRole('button',{name:/Wallpaper picker.*Claude/}).click();
    await button('Fit entire image').click();await button('Send answer').click();
    await page.getByText('Using “Fit entire image” for the wallpaper preview.').waitFor();
    await button('Changed files').click();await page.getByRole('button',{name:/Wallpaper\.tsx/}).click();
    await page.getByText('Sample change in Wallpaper.tsx',{exact:false}).waitFor();
    await open('Tools');
    const tools=page.getByRole('region',{name:'Tools preview'}),lid=tools.getByRole('switch',{name:'Keep on with lid closed'});
    assert.equal(await tools.getByRole('heading',{level:3}).count(),2);
    assert.equal(await lid.getAttribute('aria-checked'),'false');
    await lid.click();await tools.getByText(/Battery · Do nothing.*AC · Do nothing/).waitFor();
    await lid.click();await tools.getByText(/Battery · Sleep.*AC · Hibernate/).waitFor();
    for(const name of ['1 hour','2 hours','3 hours','4 hours']){
      await button(name).click();assert.equal(await button(name).getAttribute('aria-pressed'),'true');
    }
    await button('Start keep-awake session').click();await tools.getByText(/^Until /).waitFor();
    await button('End session').click();await button('Start keep-awake session').waitFor();
    await open('Weather');await button('7 days').click();await page.getByRole('button',{name:/Thursday, Rain/}).click();
    await page.getByText('75% rain').waitFor();await button('Switch to degrees Celsius').click();
    assert.equal(await button('Weather shortcut').innerText(),'6°');
    const bell=page.getByRole('navigation',{name:'Notch panels'}).getByRole('button',{name:'Notifications'});
    assert.equal(await page.locator('.wk-utilities button').first().getAttribute('aria-label'),'Settings');
    await button('Settings').click();await button('Quit Yuta').click();await button('Reopen preview').click();
    assert.equal(await bell.innerText(),'');
    for(const width of [320,375,768,1100]){
      await page.setViewportSize({width,height:680});
      for(const name of ['Files','Weather','Agent sessions','Tools','Notifications']){
        await open(name);
        assert(await page.evaluate(()=>{
          const nav=document.querySelector('.wk-utilities').getBoundingClientRect(),tabs=document.querySelector('.wk-tab-rail').getBoundingClientRect();
          return document.documentElement.scrollWidth<=innerWidth&&(nav.right<=tabs.left+1||nav.bottom<=tabs.top+1);
        }),name+' header and page fit '+width);
      }
    }
    await page.getByRole('link',{name:'Notification actions'}).click();
    await button('Copy code 048216').waitFor();await page.getByRole('link',{name:'Workspace preview'}).click();
    assert.deepEqual(errors,[]);
  }finally{await page.close();}
}
