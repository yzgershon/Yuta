const {parentPort}=require('node:worker_threads');
const {AgentObserver}=require('./agent-observer.cjs');
new AgentObserver(rows=>parentPort.postMessage(rows)).start();

parentPort.on('message',()=>{});
