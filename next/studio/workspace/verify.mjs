import assert from 'node:assert/strict';
import {verifyInbox} from './verify-inbox.mjs';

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
    const file=page.locator('.yf-file').filter({hasText:'Field notes.txt'});
    await file.dragTo(button('Convert Blue Ridge.jpg to PDF'));
    const pdf=page.getByRole('link',{name:'Save Field notes.pdf'});
    assert.equal(await pdf.evaluate(async a=>(await (await fetch(a.href)).text()).slice(0,8)),'%PDF-1.4');
    await button('Explorer').click();await button('Pair windows').click();await button('Pair with Design exports').click();
    await button('Copy selected file here').click();
    await page.locator('.yf-pane').last().getByText('Field notes.txt',{exact:true}).waitFor();
    await open('Agent sessions');await button('Filter sessions needing input').click();
    await page.getByRole('button',{name:/Open Wallpaper picker/}).click();
    await button('Fit entire image').click();await page.getByText('Answered in preview').waitFor();
    await open('Tools');await page.getByRole('button',{name:/Clean paste/}).click();
    const original=page.getByRole('textbox',{name:'Original',exact:true}),cleaned=page.getByRole('textbox',{name:'Cleaned',exact:true});
    await original.fill('   Send   this\nhttps://example.com/a?utm_campaign=new&id=12 ');
    await page.getByLabel('Join lines').check();
    assert.equal(await cleaned.inputValue(),'Send this https://example.com/a?id=12');
    await button('All tools').click();await page.getByRole('button',{name:/Color inspector/}).click();
    await button('RGB').click();await page.getByText('172, 156, 232',{exact:true}).waitFor();
    await button('All tools').click();await page.getByRole('button',{name:/Stay awake/}).click();
    await button('2 hours').click();await button('Start preview timer').click();await button('End session').click();
    await button('All tools').click();await button('Teleprompter').click();await button('Next line').click();
    assert.equal(await page.locator('blockquote').innerText(),'Look toward the camera.');
    await button('All tools').click();await button('Screen light').click();await page.locator('.wk-light-demo').waitFor();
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
