'use strict';
// Real Windows awake request only. No lid, idle timeout or power-plan writes.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
if(!process.versions.electron){
 const child=require('node:child_process').spawn(require('electron'),[__filename],{windowsHide:true,stdio:'inherit'});child.on('exit',code=>process.exitCode=code??1);
}else{
 const {app,powerSaveBlocker}=require('electron');app.disableHardwareAcceleration();
 app.whenReady().then(async()=>{
  const {PowerControls}=require('../desktop/power.cjs'),{createPowerNative}=require('../desktop/power-native.cjs');
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'yuta-native-awake-')),native=createPowerNative(),beforePlan=native.active(),before={ac:native.read(beforePlan,'lid','ac'),dc:native.read(beforePlan,'lid','dc')};
  let writes=0;const adapter={...native,write(){writes++;throw new Error('Verification never writes a Windows power setting');},apply(){throw new Error('Verification never applies a Windows power plan');}};
  const power=new PowerControls({directory,native:adapter,blocker:powerSaveBlocker});let result;
  try{
   power.startAwake(1);const id=power.block;assert.equal(powerSaveBlocker.isStarted(id),true);assert.equal(power.state.awake.minutes,1);
   await new Promise(resolve=>setTimeout(resolve,2000));power.stopAwake();assert.equal(powerSaveBlocker.isStarted(id),false);assert.equal(power.state.awake,null);
   const afterPlan=native.active(),after={ac:native.read(beforePlan,'lid','ac'),dc:native.read(beforePlan,'lid','dc')};assert.equal(afterPlan,beforePlan);assert.deepEqual(after,before);assert.equal(writes,0);
   result={at:new Date().toISOString(),arch:process.arch,evidence:'Real Windows SetThreadExecutionState pulse and Electron prevent-app-suspension request; one-minute duration ended after two seconds',started:true,ended:true,blockerReleased:true,lidBefore:before,lidAfter:after,powerPlanUnchanged:true,powerWrites:writes,manualLidClosureTested:false,longDurationHardwareTested:false};
  }finally{power.close();fs.rmSync(directory,{recursive:true,force:true});}
  const output=path.resolve(__dirname,'../artifacts/verification/power-native.json');fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(result,null,2));console.log(JSON.stringify(result));app.quit();
 }).catch(error=>{console.error(error);app.exit(1);});
}
