import assert from 'node:assert/strict';

// A fresh Workspace preview. All notices and phone changes below are fixtures.
export async function verifyInbox(page) {
  const panels=page.getByRole('navigation',{name:'Notch panels'});
  const bell=panels.getByRole('button',{name:'Notifications',exact:true});
  const button=(name)=>page.getByRole('button',{name,exact:true});
  const count=async expected=>{await page.waitForFunction(count=>
    document.querySelector('.wk-bell')?.getAttribute('aria-description')===count+' unread',expected);};
  await count(2);
  await bell.click();
  await button('Unread 2').click();
  await button('Unread notification from Claude Duet, Review is ready').press('Enter');
  const detail=page.getByRole('region',{name:'Notification details'});
  await detail.getByText('The two cover drafts are ready to compare.').waitFor();
  await count(1);
  await detail.getByRole('button',{name:'Notifications'}).press('Escape');
  assert(await page.getByRole('heading',{name:'Notifications',exact:true}).evaluate(el=>el===document.activeElement));
  await button('Read on phone').click();await count(0);
  await page.getByText('You’re all caught up').waitFor();
  await button('Show all').click();
  await button('Read notification from Messages, Maya Chen').click();
  await detail.getByText('Meet at the south entrance? I have our tickets.').waitFor();
  await detail.getByRole('button',{name:'Reply',exact:true}).click();
  await detail.getByLabel('Reply using').selectOption('whatsapp');
  await detail.getByLabel('Reply draft').fill('Fixture reply');
  await detail.getByRole('button',{name:'Copy & open'}).click();
  await page.getByText('App handoff previewed').waitFor();
  await detail.getByRole('button',{name:'Notifications'}).click();
  await button('Read notification from Messages, Verification code').click();
  await detail.getByText(/Your verification code is/).waitFor();
  await detail.getByRole('button',{name:'Copy verification code'}).waitFor();
  await detail.getByRole('button',{name:'Notifications'}).click();
  await button('New sample').click();await count(1);
  await panels.getByRole('button',{name:'Home',exact:true}).click();
  await bell.click();await count(1);
  await button('Mark all read').click();await count(0);
  await button('Unread 0').click();await page.getByText('You’re all caught up').waitFor();
  await button('Show all').click();
  assert.equal(await page.getByRole('list',{name:'All notifications'}).getByRole('listitem').count(),5);
}
