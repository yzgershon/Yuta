export const formats = ['PDF','PNG','JPEG','WebP'] as const;
export type FileFormat = typeof formats[number];
export const extensions = {PDF:'pdf',PNG:'png',JPEG:'jpg',WebP:'webp'} as const;
const mimes = {PDF:'application/pdf',PNG:'image/png',JPEG:'image/jpeg',WebP:'image/webp'};
export type ConversionInput = {id:string;name:string;file?:File};
export function inputKind(name:string,type='') {
  if (/\.(png|jpe?g|webp)$/i.test(name)||/^image\/(png|jpeg|webp)$/.test(type)) return 'image';
  if (/\.(txt|md|csv)$/i.test(name)||/^text\/(plain|markdown|csv)$/.test(type)) return 'text';
  return null;
}
function encodeImage(canvas:HTMLCanvasElement,mime:string) {
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?.type===mime?resolve(blob):reject(Error('This image format could not be encoded.')),mime,.92));
}
type Page={jpg:Blob;width:number;height:number};
async function writePdf(pages:Page[]) {
  const chunks:BlobPart[]=[],offsets=[0],encoder=new TextEncoder();let length=0;
  function append(value:string|Blob){const part=typeof value==='string'?encoder.encode(value):value;chunks.push(part);length+=part instanceof Blob?part.size:part.byteLength;}
  function object(id:number,parts:(string|Blob)[]){offsets[id]=length;append(id+' 0 obj\n');parts.forEach(append);append('\nendobj\n');}
  append('%PDF-1.4\n');object(1,['<< /Type /Catalog /Pages 2 0 R >>']);
  object(2,[`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_,i)=>(3+i*3)+' 0 R').join(' ')}] >>`]);
  pages.forEach(({jpg,width,height},i)=>{
    const id=3+i*3,scale=792/Math.max(width,height),w=(width*scale).toFixed(2),h=(height*scale).toFixed(2);
    const draw=`q ${w} 0 0 ${h} 0 0 cm /Photo Do Q\n`;
    object(id,[`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Photo ${id+1} 0 R >> >> /Contents ${id+2} 0 R >>`]);
    object(id+1,[`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.size} >>\nstream\n`,jpg,'\nendstream']);
    object(id+2,[`<< /Length ${encoder.encode(draw).length} >>\nstream\n${draw}endstream`]);
  });
  const xref=length;append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  offsets.slice(1).forEach(n=>append(String(n).padStart(10,'0')+' 00000 n \n'));
  append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);return new Blob(chunks,{type:mimes.PDF});
}
async function textPdf(file:File) {
  if(file.size>128*1024)throw Error('Text conversion supports up to 128 KB per file.');
  const canvas=document.createElement('canvas');canvas.width=1122;canvas.height=1586;
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('The converter is unavailable.');
  ctx.font='24px "Segoe UI", sans-serif';const pages:Page[]=[],margin=75,available=canvas.width-2*margin;let y=0;
  function begin(){ctx!.fillStyle='white';ctx!.fillRect(0,0,canvas.width,canvas.height);ctx!.fillStyle='#181920';y=margin+24;}
  async function flush(){if(pages.length>=80)throw Error('Split this text into documents of up to 80 pages.');pages.push({jpg:await encodeImage(canvas,mimes.JPEG),width:canvas.width,height:canvas.height});begin();}
  async function line(text:string){if(y>canvas.height-margin)await flush();ctx!.fillText(text,margin,y);y+=34;}
  begin();
  const decoder=new TextDecoder('utf-8',{fatal:true});let text:string;
  try{text=decoder.decode(await file.arrayBuffer());}catch{throw Error('Save the text as UTF-8 before converting.');}
  const paragraphs=text.replace(/\r\n?/g,'\n').replace(/\t/g,'    ').split('\n');
  for(const paragraph of paragraphs){
    let current='';
    for(const token of paragraph.match(/\S+|\s+/gu)||[]){
      if(ctx.measureText(current+token).width<=available){current+=token;continue;}
      if(current){await line(current);current='';}
      if(ctx.measureText(token).width<=available){current=token;continue;}
      for(const glyph of token){if(ctx.measureText(current+glyph).width>available){await line(current);current='';}current+=glyph;}
    }
    await line(current);
  }
  await flush();return writePdf(pages);
}
export async function convertFile(file:File,format:FileFormat) {
  const kind=inputKind(file.name,file.type);
  if(kind==='text'&&format==='PDF')return textPdf(file);
  if(kind!=='image')throw Error('Choose a JPEG, PNG or WebP image, or a text file for PDF.');
  if(file.size>32*1024*1024)throw Error('Choose an image smaller than 32 MB.');
  const image=await createImageBitmap(file);
  try{
    if(!image.width||image.width*image.height>32_000_000)throw Error('This image exceeds the 32-megapixel conversion limit.');
    const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
    const ctx=canvas.getContext('2d');if(!ctx)throw Error('The converter is unavailable.');
    if(format==='PDF'||format==='JPEG'){ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);}
    ctx.drawImage(image,0,0);
    if(format==='PDF')return writePdf([{jpg:await encodeImage(canvas,mimes.JPEG),width:canvas.width,height:canvas.height}]);
    return encodeImage(canvas,mimes[format]);
  } finally{image.close();}
}
