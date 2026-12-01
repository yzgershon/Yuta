const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),vm=require('node:vm');
const box={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(require.resolve('../src/darch-clock.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,box);
test('Darch countdown follows server time and never restarts expired or paused sessions',()=>{
 const state={status:'connected',clockOffset:2000,snapshot:{focus:{session:{status:'running',endsAt:65000}}}};
 assert.equal(box.exports.darchClock(state,3000),60);assert.equal(box.exports.darchClock(state,63000),null);
 state.snapshot.focus.session.status='paused';assert.equal(box.exports.darchClock(state,3000),null);
 state.snapshot.focus.session.status='running';state.status='offline';assert.equal(box.exports.darchClock(state,13000),50);
 state.status='unlinked';assert.equal(box.exports.darchClock(state,13000),null);assert.equal(box.exports.darchClock(undefined,13000),null);
});
