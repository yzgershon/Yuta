import assert from 'node:assert/strict';

export async function verifyNotificationActions(browser,base){
  const page=await browser.newPage({viewport:{width:375,height:700},reducedMotion:'reduce'});
  try{
    // Record the demo write in this browser context. Leave the machine clipboard alone.
    await page.addInitScript(()=>{
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
        writeText:async value=>{window.__lastDemoCopy=value;}
      }});
    });
    await page.goto(base);
    await page.getByRole('link',{name:'Notification actions'}).click();
    const sample=name=>page.getByRole('complementary',{name:'Sample notifications'}).getByRole('button',{name});
    const button=name=>page.getByRole('button',{name,exact:true});
    const code=button('Copy code 048216');
    await code.click();
    assert.equal(await page.evaluate(()=>window.__lastDemoCopy),'048216');
    await button('Copied 048216').waitFor();
    await button('Replay').click();
    await page.evaluate(()=>{
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{throw Error('Denied')}}});
      document.execCommand=()=>false;
    });
    await code.click();
    assert.equal(await page.getByLabel('Copy selected code').inputValue(),'048216');
    assert.equal(await page.getByLabel('Copy selected code').evaluate(el=>el.selectionEnd-el.selectionStart),6);
    await button('Open Northline in Messages').click();
    await page.getByRole('region',{name:'Messages destination preview'}).waitFor();
    await button('Back to notification').click();
    // Two separate provider threads, keyboard and pointer send, and cancel without losing a draft.
    for(const [name,sender,app,text] of [[/Text message Messages/,'Maya Chen','Messages','Save me a seat!'],[/WhatsApp message/,'Leo Park','WhatsApp','On my way.']]){
      await sample(name).click();await button('Reply').click();
      const editor=page.getByRole('textbox',{name:'Reply to '+sender});
      assert(await editor.evaluate(el=>el===document.activeElement));
      await editor.fill('   ');assert(await button('Send preview reply').isDisabled());
      await editor.fill(text);await editor.press('Escape');
      assert(await button('Reply').evaluate(el=>el===document.activeElement));
      await button('Reply').click();assert.equal(await editor.inputValue(),text);
      if(app==='Messages')await editor.press('Enter');else {await editor.press('Shift+Enter');await editor.press('End');await editor.press('!');await button('Send preview reply').click();}
      await button('View chat').click();
      const thread=page.getByRole('log',{name:'Conversation with '+sender});
      await thread.getByText(text,{exact:app==='Messages'}).waitFor();
      assert.equal(await thread.getByText(app==='Messages'?'On my way.':'Save me a seat!',{exact:true}).count(),0);
      await button('Back to notification').press('Escape');
      await button('Open '+sender+' in '+app).click();
      await page.getByRole('region',{name:app+' destination preview'}).waitFor();
    }
    await sample(/Important email/).click();await button('Open email in Gmail').click();
    const mail=page.getByRole('region',{name:'Gmail destination preview'});
    await mail.getByRole('heading',{name:'Friday’s final proofs'}).waitFor();
    await mail.getByText('nina@example.com').waitFor();
    await button('Back to notification').click();await button('Open important email').click();await mail.waitFor();
    await button('Back to notification').click();await button('Dismiss').click();
    await button('Replay dismissed notification').click();await button('Open important email').waitFor();
    for(const width of [320,375,768,1100]){
      await page.setViewportSize({width,height:740});await sample(/Verification code/).click();
      const fits=await page.evaluate(()=>{
        const stage=document.querySelector('.na-screen').getBoundingClientRect(),btn=document.querySelector('.na-code').getBoundingClientRect();
        return document.documentElement.scrollWidth<=innerWidth&&btn.left>=stage.left&&btn.right<=stage.right;
      });
      assert(fits,'Copy action fits at '+width+'px');
    }
    await page.getByRole('link',{name:'Back to Motion studio'}).click();
    await page.getByRole('region',{name:'Event library'}).waitFor();
  }finally{await page.close();}
}
