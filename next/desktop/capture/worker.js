'use strict';
let recorder,streams=[],context,frame,writer=Promise.resolve(),failed=false,starting=true,stopRequested=false;
function cleanup(){cancelAnimationFrame(frame);for(const stream of streams)for(const track of stream.getTracks())track.stop();streams=[];void context?.close();}
async function fail(error){if(failed)return;failed=true;cleanup();await window.capture.status({type:'error',message:error.message||String(error)});}
window.capture.onStop(()=>{stopRequested=true;if(recorder&&recorder.state!=='inactive')recorder.stop();else if(!starting){cleanup();void window.capture.status({type:'stopped'});}});
(async()=>{
 const options=await window.capture.config();const screen=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:30},audio:options.systemAudio});streams.push(screen);let videoTrack=screen.getVideoTracks()[0];videoTrack.contentHint='detail';
 if(options.region){
  const video=document.createElement('video');video.srcObject=screen;video.muted=true;await video.play();const region=options.region;const sx=video.videoWidth/options.displayWidth,sy=video.videoHeight/options.displayHeight;
  const canvas=document.createElement('canvas');canvas.width=Math.round(region.width*sx);canvas.height=Math.round(region.height*sy);const ctx=canvas.getContext('2d',{alpha:false});
  const draw=()=>{ctx.drawImage(video,region.x*sx,region.y*sy,region.width*sx,region.height*sy,0,0,canvas.width,canvas.height);frame=requestAnimationFrame(draw);};draw();const cropped=canvas.captureStream(30);streams.push(cropped);videoTrack=cropped.getVideoTracks()[0];
 }
 const audioTracks=[];let microphone;if(options.microphone){microphone=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});streams.push(microphone);}
 for(const stream of[screen,microphone].filter(Boolean))audioTracks.push(...stream.getAudioTracks());
 let recording;
 if(audioTracks.length){context=new AudioContext();const output=context.createMediaStreamDestination();for(const track of audioTracks)context.createMediaStreamSource(new MediaStream([track])).connect(output);await context.resume();recording=new MediaStream([videoTrack,...output.stream.getAudioTracks()]);}else recording=new MediaStream([videoTrack]);
 const mime=['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'].find(type=>MediaRecorder.isTypeSupported(type));
 recorder=new MediaRecorder(recording,{mimeType:mime,videoBitsPerSecond:6000000,audioBitsPerSecond:128000});
 let pending=0;recorder.ondataavailable=e=>{if(!e.data.size||failed)return;pending++;if(pending>6&&recorder.state==='recording')recorder.pause();writer=writer.then(async()=>{await window.capture.chunk(await e.data.arrayBuffer());pending--;if(pending<2&&recorder.state==='paused'&&!stopRequested)recorder.resume();}).catch(fail);};
 recorder.onerror=e=>void fail(e.error||new Error('Recording failed'));recorder.onstop=async()=>{cleanup();await writer;if(!failed)await window.capture.status({type:'stopped'});};
 screen.getVideoTracks()[0].addEventListener('ended',()=>{if(recorder.state!=='inactive')recorder.stop();});
 recorder.start(1000);starting=false;await window.capture.status({type:'started'});if(stopRequested&&recorder.state!=='inactive')recorder.stop();
})().catch(fail);
