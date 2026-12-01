'use strict';
// Windows power-setting APIs; no resident shell or elevated helper.
// https://learn.microsoft.com/windows/win32/api/powrprof/nf-powrprof-powerreadacvalueindex
const IDS={buttons:'4f971e89-eebd-4455-a8de-9e59040e7347',lid:'5ca83367-6e45-459f-a27b-476b1d01c936'};
function guid(value){if(typeof value!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value))throw new Error('Invalid power identifier');const b=Buffer.from(value.replaceAll('-',''),'hex');b.subarray(0,4).reverse();b.subarray(4,6).reverse();b.subarray(6,8).reverse();return b;}
function createPowerNative(koffi=require('koffi')){
 const lib=koffi.load('powrprof.dll'),kernel=koffi.load('kernel32.dll');
 const active=lib.func('uint32 __stdcall PowerGetActiveScheme(void*, _Out_ void**)'),free=kernel.func('void* __stdcall LocalFree(void*)');
 const set=lib.func('uint32 __stdcall PowerSetActiveScheme(void*,void*)');
 const resetIdle=kernel.func('uint32 __stdcall SetThreadExecutionState(uint32)');
 const read={ac:lib.func('uint32 __stdcall PowerReadACValueIndex(void*,void*,void*,void*,void*)'),dc:lib.func('uint32 __stdcall PowerReadDCValueIndex(void*,void*,void*,void*,void*)')};
 const write={ac:lib.func('uint32 __stdcall PowerWriteACValueIndex(void*,void*,void*,void*,uint32)'),dc:lib.func('uint32 __stdcall PowerWriteDCValueIndex(void*,void*,void*,void*,uint32)')};
 const check=code=>{if(code)throw new Error(code===5?'Windows policy prevents this power change. Open Windows power settings to manage it.':`Windows could not change the power setting (${code}).`);};
 const planBuffer=plan=>{if(typeof plan!=='string'||!/^[a-f0-9]{32}$/i.test(plan))throw new Error('Invalid saved power plan');return Buffer.from(plan,'hex');};
 const validate=(key,mode)=>{if(key!=='lid'||!['ac','dc'].includes(mode))throw new Error('Invalid lid setting');};
 const group=guid(IDS.buttons),setting=guid(IDS.lid);
 return {active(){const p=[null];check(active(null,p));if(!p[0])throw new Error('Windows did not return an active power plan');try{return Buffer.from(koffi.decode(p[0],'uint8_t',16)).toString('hex');}finally{free(p[0]);}},
  read(plan,key,mode){validate(key,mode);const out=Buffer.alloc(4);check(read[mode](null,planBuffer(plan),group,setting,out));return out.readUInt32LE();},
  write(plan,key,mode,value){validate(key,mode);if(!Number.isInteger(value)||value<0||value>3)throw new Error('Invalid lid action');check(write[mode](null,planBuffer(plan),group,setting,value));},
  apply(plan){if(this.active()===plan)check(set(null,planBuffer(plan)));},
  // One-shot SYSTEM_REQUIRED resets the idle timer without changing the plan.
  // It neither simulates input nor prevents an explicit user-requested sleep.
  pulse(){if(!resetIdle(1))throw new Error('Windows could not keep this session awake.');}
 };
}
module.exports={createPowerNative,guid};
