const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {appOriginHandler}=require('../desktop/app-origin.cjs');
test('app host preserves the Darch origin and serves only bundled files',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'yuta-origin-'));await fs.writeFile(path.join(dir,'index.html'),'local bundle');let forwarded=0;const handle=appOriginHandler(dir,()=>{forwarded++;return new Response('remote');});
 const page=await handle(new Request('https://yuta.local/'));assert.equal(await page.text(),'local bundle');assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
 for(const url of ['https://yuta.local/%2e%2e%2fsecret.html','https://yuta.local/%5csecret.html','https://yuta.local/secret.exe','https://yuta.local/%00.html'])assert.ok((await handle(new Request(url))).status>=400);
 assert.equal((await handle(new Request('https://yuta.local/',{method:'POST'}))).status,405);assert.equal(await(await handle(new Request('https://darch-sepia.vercel.app/yuta'))).text(),'remote');assert.equal(forwarded,1);
});
