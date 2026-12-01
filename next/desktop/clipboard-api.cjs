'use strict';
// Electron 44+ uses asynchronous ClipboardItems, including images.
function clipboardApi({clipboard,ClipboardItem,nativeImage}){
 return {
  async read(){const entries=await clipboard.read();for(const entry of entries){if(entry.types.includes('image/png')){const blob=await entry.getType('image/png');if(blob.size>12_000_000)return null;const image=nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer()));if(!image.isEmpty())return {image,text:''};}}for(const entry of entries){if(entry.types.includes('text/plain')){const blob=await entry.getType('text/plain');if(blob.size>800_000)return null;return {image:nativeImage.createEmpty(),text:await blob.text()};}}return null;},
  writeText:text=>clipboard.writeText(text),
  writeImage:image=>clipboard.write([new ClipboardItem({'image/png':new Blob([image.toPNG()],{type:'image/png'})})])
 };
}
module.exports={clipboardApi};
