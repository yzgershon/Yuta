'use strict';
// Electron 44+ uses asynchronous ClipboardItems, including images.
function clipboardApi({clipboard,ClipboardItem,nativeImage}){
 return {
  async read(){const entries=await clipboard.read();for(const entry of entries){if(entry.types.includes('text/plain')){const blob=await entry.getType('text/plain');if(blob.size>800_000)continue;const text=await blob.text();if(text.trim())return {image:nativeImage.createEmpty(),text};}}for(const entry of entries){if(entry.types.includes('image/png')){const blob=await entry.getType('image/png');if(blob.size>12_000_000)return null;const png=Buffer.from(await blob.arrayBuffer()),image=nativeImage.createFromBuffer(png);if(!image.isEmpty())return {image,png,text:''};}}return null;},
  writeText:text=>clipboard.writeText(text),
  writeImage:image=>clipboard.write([new ClipboardItem({'image/png':new Blob([image.toPNG()],{type:'image/png'})})])
 };
}
module.exports={clipboardApi};
