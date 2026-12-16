const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');const {QuickApps}=require('../desktop/quick-apps.cjs');

test('shortcut resource DLL does not replace the application icon',async t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'yuta-icons-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const link=path.join(dir,'App.lnk'),target=path.join(dir,'App.exe'),dll=path.join(dir,'icons.dll'),ico=path.join(dir,'custom.ico');for(const p of [link,target,dll,ico])fs.writeFileSync(p,'');let icon=dll;const paths=[];const opts={directory:dir,app:{getFileIcon:async p=>{paths.push(p);return{toDataURL:()=>p};}},shell:{readShortcutLink:()=>({target,icon})}};await new QuickApps(opts).image(link);icon=ico;await new QuickApps(opts).image(link);assert.deepEqual(paths,[target,ico]);});
test('Quick Launch validates six slots and restores apps, folders and safe websites',async t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'notch-apps-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const calls=[];const options={directory:dir,app:{getFileIcon:async()=>({toDataURL:()=>''})},shell:{openExternal:async url=>calls.push(url),openPath:async file=>{calls.push(file);return'';}},dialog:{showOpenDialog:async()=>({canceled:false,filePaths:[dir]})}};const q=new QuickApps(options);await q.website(0,'https://example.com/work');await q.folder(1);await assert.rejects(q.website(2,'file:///C:/secret'));await assert.rejects(q.website(2,'javascript:alert(1)'));await assert.rejects(q.website(2,'https://user:password@example.com'));await assert.rejects(q.website(6,'https://example.com'));const restored=new QuickApps(options);assert.equal((await restored.publish()).length,6);await restored.open(0);await restored.open(1);assert.deepEqual(calls,['https://example.com/work',dir]);await restored.remove(0);await assert.rejects(restored.open(0));});

test('local icon files use their own pixels, cache the result and fall back on decode failure',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'yuta-quick-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const link=path.join(dir,'App.lnk'),ico=path.join(dir,'icon.ico');
  fs.writeFileSync(ico,'fixture');
  let calls=0;
  const opts={directory:dir,shell:{readShortcutLink:()=>({icon:ico})},
    nativeImage:{createFromPath(source){assert.equal(source,ico);calls++;
      return {isEmpty:()=>false,getSize:()=>({width:512}),resize:({width})=>({toDataURL:()=>'icon-'+width})};
    }},app:{getFileIcon:async()=>({toDataURL:()=>'fallback'})}};
  const q=new QuickApps(opts);
  assert.equal(await q.image(link),'icon-64');
  assert.equal(await q.image(link),'icon-64');
  assert.equal(calls,1);
  opts.nativeImage.createFromPath=()=>({isEmpty:()=>true});
  assert.equal(await new QuickApps(opts).image(link),'fallback');
});
