const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),ts=require('typescript'),vm=require('node:vm');
const code=ts.transpileModule(fs.readFileSync(require.resolve('../src/voice-gate.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
const box={exports:{}};vm.runInNewContext(code,box);const {VoiceGate}=box.exports;
test('Voice following waits through silence and ignores short clicks',()=>{const gate=new VoiceGate();assert.equal(gate.update(0,0),false);assert.equal(gate.update(.8,100),false);assert.equal(gate.update(0,150),false);assert.equal(gate.update(.1,500),false);});
test('Speech resumes after attack and pauses after the release, without restart drift',()=>{const gate=new VoiceGate();assert.equal(gate.update(.4,100),false);assert.equal(gate.update(.4,170),true);assert.equal(gate.update(.2,220),true);assert.equal(gate.update(0,500),true);assert.equal(gate.update(0,650),false);gate.reset();assert.equal(gate.update(0,700),false);assert.equal(gate.update(.5,750),false);assert.equal(gate.update(.5,820),true);});
