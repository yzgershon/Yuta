// Real native engine read-only probe: disables hotkeys and never starts the microphone.
const path=require('node:path'),fs=require('node:fs'),{spawn}=require('node:child_process');const assert=require('node:assert/strict');const {FlowBridge}=require('../desktop/flow.cjs');
(async()=>{
 const root=path.resolve(__dirname,'..'),arch=process.argv[2]||process.arch,file=process.argv[3]?path.resolve(process.argv[3]):path.join(root,'artifacts/payload',`win-${arch}`,'flow','GatedVoice.exe');
 const child=spawn(file,['--notch-host','--no-hotkeys','--notch-parent',String(process.pid)],{windowsHide:true,stdio:'ignore'});let exit=null;child.on('exit',code=>exit=code);
 const flow=new FlowBridge(root,()=>{},{retryMs:200});flow.start({launch:false});const started=Date.now();
 try{
  while(!flow.state.ready){if(exit!==null)throw new Error(`Engine exited with ${exit}; another Flow may be running`);if(flow.state.error&&flow.state.phase==='unavailable')throw new Error(flow.state.error);if(Date.now()-started>90000)throw new Error('Flow model startup timed out');await new Promise(r=>setTimeout(r,150));}
  const status=await flow.command('status');assert.equal(status.phase,'idle');assert.equal(status.level,0);assert.equal(status.text,'');assert.equal(status.hosted,true);
  const receipt={at:new Date().toISOString(),architecture:arch,executable:file,sha256:require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex'),startupMs:Date.now()-started,ready:status.ready,phase:status.phase,level:status.level,protocol:status.protocol,microphoneStarted:false,hotkeysRegistered:false};fs.mkdirSync(path.join(root,'artifacts/verification'),{recursive:true});fs.writeFileSync(path.join(root,`artifacts/verification/flow-${arch}-read.json`),JSON.stringify(receipt,null,2));console.log(JSON.stringify(receipt));
 }finally{if(flow.state.connected)await flow.command('quitHosted').catch(()=>{});await flow.close();await new Promise(r=>setTimeout(r,500));if(child.exitCode===null)child.kill();}
})().catch(e=>{console.error(e.message);process.exit(1);});
