'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {frameUrl}=require('../desktop/darch.cjs');
test('Darch workspace tickets stay on the exact original HTTPS embed route',()=>{const ticket='dt.'+'a'.repeat(32)+'.'+'b'.repeat(43),valid='https://darch-sepia.vercel.app/yuta#'+ticket;assert.equal(frameUrl(valid),valid);for(const u of ['http://darch-sepia.vercel.app/yuta#'+ticket,'https://example.com/yuta#'+ticket,'https://darch-sepia.vercel.app/other#'+ticket,'https://darch-sepia.vercel.app/yuta?target=external#'+ticket,'https://darch-sepia.vercel.app/yuta#bad'])assert.throws(()=>frameUrl(u));});
