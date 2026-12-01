'use strict';
// Lyrics services for the listening room (MU-03/MU-04).
// Provider: LRCLIB (https://lrclib.net/docs), a public, keyless, documented API. Line timings come from a
// record's syncedLyrics (LRC). Word timings come only from what the source supplies: the record's Lyricsfile
// when LRCLIB flags hasWordSync, or inline enhanced-LRC word tags. Nothing here estimates or invents timings.
const fs=require('node:fs');
const path=require('node:path');

const APP_VERSION='0.5.0';
const USER_AGENT=`Yuta v${APP_VERSION} (https://github.com/yzgershon/Yuta)`;
const BASE_URL='https://lrclib.net';
const PROVIDER='LRCLIB';
const REQUEST_GAP_MS=300;          // docs: sequential requests with a 200-500 ms gap
const REQUEST_TIMEOUT_MS=10000;
const MAX_RESPONSE_CHARS=4_000_000;
const MAX_REQUESTS_PER_LOOKUP=5;
const CACHE_LIMIT=300;
const DAY=86_400_000;
const CACHE_TTL={synced:30*DAY,plain:14*DAY,instrumental:30*DAY,none:DAY};
const RETRY_STEPS=[15_000,30_000,60_000,120_000,300_000];
const DURATION_TOLERANCE_S=3;
const OFFSET_LIMIT_MS=10_000;
const MAX_LINES=3000;

// ---------------------------------------------------------------------------------------------------------
// Media preference settings. Root merges these into desktop/state.cjs (see MEDIA-IMPLEMENTATION.md).
const LYRIC_STYLES=['classic','pop','blur','neon','lens','fisheye','chat','code','branches','stars','ball','warp','poster','echo','pulse','rain'];
const VISUALIZER_STYLES=['waves','bars','ring','mirror','particles','off'];
const MEDIA_SETTINGS=Object.freeze({
  defaults:Object.freeze({lyricStyle:'classic',lyricLayout:'split',lyricBackground:'artwork',visualizerStyle:'waves',lyricOffset:0,bluetoothDelay:180,roomEdgeLight:'off'}),
  enums:Object.freeze({lyricStyle:LYRIC_STYLES,lyricLayout:['split','focus'],lyricBackground:['artwork','dark'],visualizerStyle:VISUALIZER_STYLES,roomEdgeLight:['off','beat','flow','sweep','breathe','still']}),
  numbers:Object.freeze({lyricOffset:[-5000,5000],bluetoothDelay:[0,1000]}),
});
function isMediaSetting(key){return Object.prototype.hasOwnProperty.call(MEDIA_SETTINGS.defaults,key);}
function validMediaSetting(key,value){
  if(MEDIA_SETTINGS.enums[key]){if(!MEDIA_SETTINGS.enums[key].includes(value))throw new Error(`Invalid ${key}`);return value;}
  if(MEDIA_SETTINGS.numbers[key]){if(!Number.isFinite(value))throw new Error(`Invalid ${key}`);const [lo,hi]=MEDIA_SETTINGS.numbers[key];return Math.round(Math.max(lo,Math.min(hi,value)));}
  throw new Error(`Unknown setting: ${key}`);
}

// ---------------------------------------------------------------------------------------------------------
// Text normalisation and matching.
function fold(value){
  return String(value??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    .replace(/&/g,' and ').replace(/['\u2019`]/g,'').replace(/[^\p{L}\p{N}\p{M}]+/gu,' ').trim();
}
const NOISE=/\b(official|music video|video|lyrics?|lyric video|audio|visuali[sz]er|hd|hq|4k|mv|m\/v|remaster(?:ed)?|explicit|clean|radio edit|single version|album version|mono|stereo|bonus track|feat\.?|ft\.?|featuring|prod\.?)\b/i;
const SUFFIX=/\b(remaster(?:ed)?|version|edit|mix|live|mono|stereo|bonus|demo|acoustic|feat\.?|ft\.?|from|official|lyrics?|video|audio)\b|\b(19|20)\d{2}\b/i;
function cleanTitle(title){
  const original=String(title??'').trim();
  let t=original.replace(/\s*[([{]([^)\]}]*)[)\]}]/g,(match,inner)=>NOISE.test(inner)||/^\s*with\s/i.test(inner)?'':match);
  t=t.replace(/\s+[-\u2013\u2014]\s+([^-\u2013\u2014]*)$/,(match,tail)=>SUFFIX.test(tail)?'':match);
  t=t.replace(/\s+(feat\.?|ft\.?|featuring)\s+.*$/i,'').replace(/\s*\|\s*.*$/,'');
  return t.trim()||original;
}
function cleanArtist(artist){return String(artist??'').replace(/\s*-\s*topic$/i,'').replace(/\s*vevo$/i,'').replace(/\s*official$/i,'').trim();}
function bigrams(s){const out=[];for(let i=0;i<s.length-1;i++)out.push(s.slice(i,i+2));return out;}
function similarity(a,b){
  const x=fold(a),y=fold(b);if(!x||!y)return 0;if(x===y)return 1;
  const cx=x.replace(/ /g,''),cy=y.replace(/ /g,'');if(cx===cy)return 1;
  const tx=x.split(' '),ty=y.split(' ');const set=new Set(ty);let common=0;for(const t of tx)if(set.has(t))common++;
  const tokens=2*common/(tx.length+ty.length);
  const bx=bigrams(cx),by=bigrams(cy);let shared=0;const pool=new Map();for(const g of by)pool.set(g,(pool.get(g)||0)+1);
  for(const g of bx){const n=pool.get(g);if(n){shared++;pool.set(g,n-1);}}
  const chars=bx.length+by.length?2*shared/(bx.length+by.length):0;
  return Math.max(tokens,chars);
}
function splitArtists(value){return String(value??'').split(/\s*(?:,|;|\/|&|\+|\s(?:feat\.?|ft\.?|featuring|and|x|vs\.?|with)\s)\s*/i).map(s=>s.trim()).filter(Boolean);}
function artistSimilarity(a,b){
  let best=similarity(a,b);
  const fa=fold(a),fb=fold(b);if(fa&&fb&&(fa.includes(fb)||fb.includes(fa)))best=Math.max(best,.9);
  for(const x of splitArtists(a))for(const y of splitArtists(b))best=Math.max(best,similarity(x,y));
  return best;
}
const BROWSER=/(chrome|msedge|edge|firefox|brave|opera|vivaldi|arc)/i;
function trackKey(artist,title,album){return [fold(artist),fold(cleanTitle(title)),fold(album)].join('|');}
// Turns the native media session into a lookup query. Returns null when nothing identifiable is playing.
function trackFromMedia(media){
  if(!media||typeof media!=='object'||typeof media.title!=='string')return null;
  const rawTitle=media.title.trim();if(!rawTitle)return null;
  const artist=cleanArtist(media.artist);const album=typeof media.album==='string'?media.album.trim():'';
  const duration=Number.isFinite(media.duration)&&media.duration>0&&media.duration<=3600?media.duration:0;
  const browser=BROWSER.test(String(media.source??''));
  const dash=rawTitle.match(/^(.+?)\s+[-\u2013\u2014]\s+(.+)$/);
  const alt=dash&&(browser||!artist)?{artist:cleanArtist(dash[1]),title:cleanTitle(dash[2])}:null;
  return {key:trackKey(artist,rawTitle,album),title:cleanTitle(rawTitle),rawTitle,artist,album,duration,alt,source:String(media.source??'')};
}
function lyricsKind(record){
  if(record.instrumental===true)return 'instrumental';
  if(record.hasWordSync===true&&typeof record.lyricsfile==='string'&&record.lyricsfile)return 'word';
  if(typeof record.syncedLyrics==='string'&&record.syncedLyrics.trim())return 'synced';
  if(typeof record.plainLyrics==='string'&&record.plainLyrics.trim())return 'plain';
  return 'empty';
}
const KIND_BONUS={word:.6,synced:.5,instrumental:.3,plain:.1};
// Scores one LRCLIB record against a query, or returns null when it is not the same recording.
function scoreRecord(query,record){
  if(!record||typeof record!=='object')return null;
  const kind=lyricsKind(record);if(kind==='empty')return null;
  const title=similarity(cleanTitle(query.title),cleanTitle(record.trackName??record.name));
  const artist=query.artist?artistSimilarity(query.artist,record.artistName):null;
  const timed=query.duration>0&&Number.isFinite(record.duration)&&record.duration>0;
  const diff=timed?Math.abs(record.duration-query.duration):null;
  if(timed&&diff>DURATION_TOLERANCE_S)return null;
  if(artist===null&&!timed)return null;
  const strict=!timed||artist===null;
  if(title<(strict?.9:.8))return null;
  if(artist!==null&&artist<(strict?.75:.6))return null;
  const score=title*2+(artist??.5)+(timed?.5*(1-diff/(DURATION_TOLERANCE_S+1)):0)+KIND_BONUS[kind];
  return {score,kind,title,artist,durationDiff:diff};
}

// ---------------------------------------------------------------------------------------------------------
// LRC (line sync, plus enhanced-LRC word tags when the source supplies them).
function tagToMs(min,sec,frac){
  const s=Number(sec);if(s>=60)return null;
  const f=frac?Math.round(Number('0.'+frac)*1000):0;
  return (Number(min)*60+s)*1000+f;
}
function parseLrc(input){
  if(typeof input!=='string'||!input.trim())return [];
  let offset=0;const out=[];
  for(const raw of input.replace(/\r\n?/g,'\n').split('\n')){
    const line=raw.trim();if(!line)continue;
    const off=line.match(/^\[offset:\s*([+-]?\d+)\s*\]$/i);if(off){offset=Number(off[1]);continue;}
    const times=[];let rest=line;let m;
    while((m=rest.match(/^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/))){const t=tagToMs(m[1],m[2],m[3]);if(t!==null)times.push(t);rest=rest.slice(m[0].length);}
    if(!times.length)continue; // metadata such as [ar:...] or unrelated text
    let words;
    if(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/.test(rest)){
      words=[];
      for(const w of rest.matchAll(/<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>([^<]*)/g)){const t=tagToMs(w[1],w[2],w[3]);if(t!==null&&w[4].trim())words.push({timeMs:t,text:w[4]});}
      rest=rest.replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g,'');
    }
    const text=rest.replace(/\s+/g,' ').trim();
    for(const t of times){
      const entry={timeMs:Math.max(0,t-offset),text};
      if(words&&words.length&&times.length===1)entry.words=words.map(w=>({timeMs:Math.max(0,w.timeMs-offset),text:w.text}));
      out.push(entry);
    }
    if(out.length>MAX_LINES)break;
  }
  return out.sort((a,b)=>a.timeMs-b.timeMs);
}

// ---------------------------------------------------------------------------------------------------------
// Safe parser for the block-YAML subset used by Lyricsfile 1.0 documents (as LRCLIB serialises them).
// Supports block mappings/sequences, plain/single/double-quoted scalars, literal and folded block scalars and
// simple flow collections. Anchors, aliases, tags and merge keys are rejected. Size, depth and node counts
// are bounded. It never evaluates anything.
class YamlError extends Error{}
function parseYaml(text,{maxChars=1_500_000,maxDepth=24,maxNodes=250_000}={}){
  if(typeof text!=='string')throw new YamlError('Lyricsfile is not text');
  if(text.length>maxChars)throw new YamlError('Lyricsfile is too large');
  const L=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split('\n').map((raw,no)=>{
    const lead=raw.match(/^[ \t]*/)[0];
    if(lead.includes('\t')&&raw.trim())throw new YamlError(`Tab indentation on line ${no+1}`);
    return {raw,no,indent:lead.length,content:raw.slice(lead.length).replace(/[ \t]+$/,'')};
  });
  let pos=0,nodes=0;
  while(pos<L.length&&(L[pos].content===''||L[pos].content.startsWith('#')||L[pos].content.startsWith('%')))pos++;
  if(pos<L.length&&/^---(\s|$)/.test(L[pos].content)){
    const after=L[pos].content.slice(3).trim();
    if(after&&!after.startsWith('#'))throw new YamlError('Content after the document marker is not supported');
    pos++;
  }
  const end=L.findIndex((l,i)=>i>=pos&&l.indent===0&&/^(\.\.\.|---)(\s|$)/.test(l.content));
  if(end>=0)L.length=end;
  const count=()=>{if(++nodes>maxNodes)throw new YamlError('Lyricsfile has too many entries');};
  const at=l=>`line ${l.no+1}`;
  const next=()=>{while(pos<L.length){const l=L[pos];if(l.content===''||l.content.startsWith('#')){pos++;continue;}return l;}return null;};
  const isSeq=c=>c==='-'||c.startsWith('- ');
  function splitKey(content){
    let m;
    if(content[0]==="'"){m=content.match(/^'((?:[^']|'')*)'\s*:(?:\s+|$)/);return m?{key:m[1].replace(/''/g,"'"),rest:content.slice(m[0].length)}:null;}
    if(content[0]==='"'){m=content.match(/^"((?:[^"\\]|\\.)*)"\s*:(?:\s+|$)/);return m?{key:unescapeDouble(m[1]),rest:content.slice(m[0].length)}:null;}
    if(/^[\[\]{},#&*!|>%@`?]/.test(content))return null;
    m=content.match(/^([^#]*?)\s*:(?:\s+|$)/);
    return m&&m[1]?{key:m[1].trim(),rest:content.slice(m[0].length)}:null;
  }
  function parseNode(indent,depth){
    if(depth>maxDepth)throw new YamlError('Lyricsfile is nested too deeply');
    const l=next();if(!l||l.indent<indent)return null;
    if(isSeq(l.content))return parseSeq(l.indent,depth);
    if(splitKey(l.content))return parseMap(l.indent,depth);
    pos++;return scalar(l.content,l.indent-1);
  }
  function parseSeq(indent,depth){
    if(depth>maxDepth)throw new YamlError('Lyricsfile is nested too deeply');
    const out=[];count();
    for(;;){
      const l=next();
      if(!l||l.indent<indent)break;
      if(l.indent>indent)throw new YamlError(`Unexpected indentation on ${at(l)}`);
      if(!isSeq(l.content))break;
      count();
      const rest=l.content==='-'?'':l.content.slice(1).replace(/^ +/,'');
      const column=l.indent+l.content.length-rest.length;
      if(!rest||rest.startsWith('#')){pos++;const c=next();out.push(c&&c.indent>indent?parseNode(c.indent,depth+1):null);continue;}
      if(isSeq(rest)||splitKey(rest)){L[pos]={raw:l.raw,no:l.no,indent:column,content:rest};out.push(parseNode(column,depth+1));continue;}
      pos++;out.push(scalar(rest,indent));
    }
    return out;
  }
  function parseMap(indent,depth){
    if(depth>maxDepth)throw new YamlError('Lyricsfile is nested too deeply');
    const out={};count();
    for(;;){
      const l=next();
      if(!l||l.indent<indent)break;
      if(l.indent>indent)throw new YamlError(`Unexpected indentation on ${at(l)}`);
      if(isSeq(l.content))break;
      const kv=splitKey(l.content);if(!kv)throw new YamlError(`Expected a key on ${at(l)}`);
      if(kv.key==='<<'||kv.key==='__proto__'||kv.key==='constructor'||kv.key==='prototype')throw new YamlError(`Unsupported key on ${at(l)}`);
      if(Object.prototype.hasOwnProperty.call(out,kv.key))throw new YamlError(`Duplicate key on ${at(l)}`);
      count();pos++;
      if(!kv.rest||kv.rest.startsWith('#')){
        const c=next();
        if(c&&c.indent>indent)out[kv.key]=parseNode(c.indent,depth+1);
        else if(c&&c.indent===indent&&isSeq(c.content))out[kv.key]=parseSeq(indent,depth+1);
        else out[kv.key]=null;
      }else out[kv.key]=scalar(kv.rest,indent);
    }
    return out;
  }
  function scalar(rest,parentIndent){
    const block=rest.match(/^([|>])([+-]?)([1-9]?)([+-]?)\s*(?:#.*)?$/);
    if(block)return blockScalar(block[1],block[2]||block[4],block[3]?Number(block[3]):0,parentIndent);
    if(rest[0]==="'"||rest[0]==='"')return quoted(rest,parentIndent);
    if(rest[0]==='['||rest[0]==='{')return flow(rest);
    if(/^[&*!]/.test(rest))throw new YamlError('Anchors, aliases and tags are not supported');
    const parts=[rest.replace(/\s+#.*$/,'')];
    while(pos<L.length){
      const l=L[pos];if(l.content===''||l.content.startsWith('#')||l.indent<=parentIndent)break;
      if(splitKey(l.content)||isSeq(l.content))throw new YamlError(`Unexpected indentation on ${at(l)}`);
      parts.push(l.content.replace(/\s+#.*$/,''));pos++;
    }
    return plain(parts.join(' ').trim());
  }
  function quoted(first,parentIndent){
    const q=first[0];let buf=first;
    for(;;){
      let close=-1;
      for(let i=1;i<buf.length;i++){
        if(q==="'"&&buf[i]==="'"){if(buf[i+1]==="'"){i++;continue;}close=i;break;}
        if(q==='"'){if(buf[i]==='\\'){i++;continue;}if(buf[i]==='"'){close=i;break;}}
      }
      if(close>=0){
        const tail=buf.slice(close+1).trim();
        if(tail&&!tail.startsWith('#'))throw new YamlError('Unexpected text after a quoted value');
        const body=foldFlow(buf.slice(1,close));
        return q==="'"?body.replace(/''/g,"'"):unescapeDouble(body);
      }
      const l=L[pos];
      if(!l||(l.content!==''&&l.indent<=parentIndent))throw new YamlError('Unterminated quoted value');
      buf+='\n'+l.content;pos++;
      if(buf.length>maxChars)throw new YamlError('Lyricsfile is too large');
    }
  }
  function blockScalar(style,chomp,explicit,parentIndent){
    const lines=[];let blockIndent=explicit?Math.max(0,parentIndent)+explicit:0;
    while(pos<L.length){
      const l=L[pos];
      if(l.content===''){lines.push('');pos++;continue;}
      if(!blockIndent){if(l.indent<=parentIndent)break;blockIndent=l.indent;}
      if(l.indent<blockIndent)break;
      lines.push(l.raw.slice(blockIndent).replace(/[ \t]+$/,''));pos++;
    }
    let last=lines.length;while(last>0&&lines[last-1]==='')last--;
    const body=lines.slice(0,last);const trailing=lines.length-last;
    if(!body.length)return chomp==='+'?'\n'.repeat(trailing):'';
    let text;
    if(style==='|')text=body.join('\n');
    else{text='';for(let i=0;i<body.length;i++){const s=body[i];if(i===0){text=s;continue;}const prev=body[i-1];text+=(s===''||prev===''||/^\s/.test(s)||/^\s/.test(prev))?'\n'+s:' '+s;}text=text.replace(/\n\n/g,'\n');}
    if(chomp==='-')return text;
    if(chomp==='+')return text+'\n'.repeat(trailing+1);
    return text+'\n';
  }
  function flow(rest){
    const value=rest.replace(/\s+#.*$/,'').trim();
    const open=value[0],close=open==='['?']':'}';
    if(value[value.length-1]!==close)throw new YamlError('Multi-line flow collections are not supported');
    const inner=value.slice(1,-1).trim();
    if(/[\[\]{}]/.test(inner))throw new YamlError('Nested flow collections are not supported');
    const items=inner?inner.split(',').map(s=>s.trim()).filter(Boolean):[];
    count();
    const one=s=>s[0]==="'"||s[0]==='"'?quotedInline(s):plain(s);
    if(open==='[')return items.map(one);
    const out={};
    for(const item of items){const m=item.match(/^([^:]+?)\s*:\s*(.*)$/);if(!m)throw new YamlError('Invalid flow mapping');const key=String(one(m[1]));if(['__proto__','constructor','prototype','<<'].includes(key))throw new YamlError('Unsupported key');out[key]=one(m[2]);}
    return out;
  }
  function quotedInline(s){const q=s[0];if(s[s.length-1]!==q||s.length<2)throw new YamlError('Invalid quoted value');const body=s.slice(1,-1);return q==="'"?body.replace(/''/g,"'"):unescapeDouble(body);}
  const first=next();if(!first)return null;
  const value=isSeq(first.content)?parseSeq(first.indent,1):splitKey(first.content)?parseMap(first.indent,1):(pos++,scalar(first.content,-1));
  const extra=next();if(extra)throw new YamlError(`Unexpected content on ${at(extra)}`);
  return value;
}
function foldFlow(s){return s.includes('\n')?s.replace(/[ \t]*\n[ \t]*/g,'\n').replace(/\n+/g,m=>m.length===1?' ':'\n'.repeat(m.length-1)):s;}
function unescapeDouble(s){
  const map={'0':'\0',a:'\x07',b:'\b',t:'\t','\t':'\t',n:'\n',v:'\v',f:'\f',r:'\r',e:'\x1b',' ':' ','"':'"','/':'/','\\':'\\',N:'\u0085',_:'\u00a0',L:'\u2028',P:'\u2029'};
  return s.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|.)/g,(m,e)=>{
    if(e.length>1){const cp=parseInt(e.slice(1),16);return cp<=0x10ffff?String.fromCodePoint(cp):'';}
    if(e in map)return map[e];
    throw new YamlError('Invalid escape in a quoted value');
  });
}
function plain(s){
  if(s===''||s==='~'||/^null$/i.test(s))return null;
  if(/^(true|false)$/i.test(s))return s.toLowerCase()==='true';
  if(/^[-+]?\d+$/.test(s)){const n=Number(s);return Number.isSafeInteger(n)?n:s;}
  if(/^[-+]?(\d+\.\d*|\.\d+)([eE][-+]?\d+)?$/.test(s)||/^[-+]?\d+[eE][-+]?\d+$/.test(s))return Number(s);
  return s;
}

// Lyricsfile 1.0 → timed lines. Lines without a start time are skipped rather than guessed.
function finiteMs(value){return typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=86_400_000?Math.round(value):null;}
function textOf(value){return value===null||value===undefined?'':String(value);}
function linesFromLyricsfile(doc){
  if(!doc||typeof doc!=='object'||Array.isArray(doc))throw new YamlError('Lyricsfile is not a mapping');
  if(!(doc.version==='1.0'||doc.version===1))throw new YamlError('Unsupported Lyricsfile version');
  const meta=doc.metadata&&typeof doc.metadata==='object'&&!Array.isArray(doc.metadata)?doc.metadata:{};
  if(doc.lines!==undefined&&doc.lines!==null&&!Array.isArray(doc.lines))throw new YamlError('Lyricsfile lines must be a list');
  const lines=[];
  for(const item of doc.lines||[]){
    if(!item||typeof item!=='object'||Array.isArray(item))continue;
    const timeMs=finiteMs(item.start_ms);if(timeMs===null)continue;
    const endMs=finiteMs(item.end_ms);
    let words;
    if(Array.isArray(item.words)&&item.words.length){
      words=[];
      for(const w of item.words){
        if(!w||typeof w!=='object')continue;
        const t=finiteMs(w.start_ms);const text=textOf(w.text);if(t===null||!text.trim())continue;
        const e=finiteMs(w.end_ms);words.push(e!==null&&e>=t?{timeMs:t,endMs:e,text}:{timeMs:t,text});
      }
      words.sort((a,b)=>a.timeMs-b.timeMs);
      if(!words.length)words=undefined;
    }
    const text=(textOf(item.text).trim()||(words?words.map(w=>w.text).join(''):'')).replace(/\s+/g,' ').trim();
    const line={timeMs,text};
    if(endMs!==null&&endMs>=timeMs)line.endMs=endMs;
    if(words)line.words=words;
    lines.push(line);
    if(lines.length>MAX_LINES)break;
  }
  lines.sort((a,b)=>a.timeMs-b.timeMs);
  return {lines,instrumental:meta.instrumental===true,plain:typeof doc.plain==='string'?doc.plain:null,language:typeof meta.language==='string'?meta.language:null};
}
function plainLines(text){
  const lines=String(text).replace(/\r\n?/g,'\n').split('\n').map(s=>s.replace(/\s+/g,' ').trim());
  while(lines.length&&!lines[0])lines.shift();while(lines.length&&!lines[lines.length-1])lines.pop();
  return lines.slice(0,MAX_LINES).map(text=>({timeMs:null,text}));
}
// Converts the chosen LRCLIB record into the payload the renderer consumes.
function lyricsFromRecord(record){
  const base={sourceId:Number.isSafeInteger(record.id)?record.id:null,matched:{title:textOf(record.trackName??record.name),artist:textOf(record.artistName),album:textOf(record.albumName),duration:Number.isFinite(record.duration)?record.duration:null}};
  if(record.instrumental===true)return {...base,status:'instrumental',synced:false,hasWordSync:false,lines:[]};
  if(record.hasWordSync===true&&typeof record.lyricsfile==='string'){
    try{
      const parsed=linesFromLyricsfile(parseYaml(record.lyricsfile));
      if(parsed.lines.some(l=>l.words))return {...base,status:'synced',synced:true,hasWordSync:true,lines:parsed.lines};
    }catch{/* malformed Lyricsfile: fall back to the record's LRC */}
  }
  if(typeof record.syncedLyrics==='string'&&record.syncedLyrics.trim()){
    const lines=parseLrc(record.syncedLyrics);
    if(lines.length)return {...base,status:'synced',synced:true,hasWordSync:lines.some(l=>l.words),lines};
  }
  if(typeof record.plainLyrics==='string'&&record.plainLyrics.trim())return {...base,status:'plain',synced:false,hasWordSync:false,lines:plainLines(record.plainLyrics)};
  return {...base,status:'none',synced:false,hasWordSync:false,lines:[]};
}

// ---------------------------------------------------------------------------------------------------------
// HTTP client: identified, sequential, spaced, cancellable, honours Retry-After.
class ProviderError extends Error{constructor(kind,message,retryAt=null){super(message);this.kind=kind;this.retryAt=retryAt;}}
function abortError(){const e=new Error('Lookup cancelled');e.name='AbortError';return e;}
function isAbort(e){return e&&(e.name==='AbortError');}
function sleep(ms,signal){
  return new Promise((resolve,reject)=>{
    if(signal?.aborted)return reject(abortError());
    const timer=setTimeout(()=>{signal?.removeEventListener('abort',stop);resolve();},ms);
    const stop=()=>{clearTimeout(timer);reject(abortError());};
    signal?.addEventListener('abort',stop,{once:true});
  });
}
function retryAfterMs(header,now){
  if(header===null||header===undefined||header==='')return 5000;
  const seconds=Number(header);
  if(Number.isFinite(seconds))return Math.min(600_000,Math.max(1000,seconds*1000));
  const date=Date.parse(header);
  return Number.isFinite(date)?Math.min(600_000,Math.max(1000,date-now)):5000;
}
class LrclibClient{
  constructor({fetchImpl=globalThis.fetch,baseUrl=BASE_URL,userAgent=USER_AGENT,gapMs=REQUEST_GAP_MS,timeoutMs=REQUEST_TIMEOUT_MS,now=Date.now,random=Math.random}={}){
    if(typeof fetchImpl!=='function')throw new Error('A fetch implementation is required');
    Object.assign(this,{fetchImpl,baseUrl,userAgent,gapMs,timeoutMs,now,random});
    this.chain=Promise.resolve();this.lastAt=-Infinity;this.blockedUntil=0;this.requests=0;
  }
  request(pathname,params,signal){
    const run=()=>this.send(pathname,params,signal);
    const result=this.chain.then(run,run);
    this.chain=result.catch(()=>{});
    return result;
  }
  async send(pathname,params,signal){
    if(signal?.aborted)throw abortError();
    if(this.now()<this.blockedUntil)throw new ProviderError('limited','LRCLIB asked us to wait before the next lookup',this.blockedUntil);
    const wait=this.lastAt+this.gapMs-this.now();
    if(wait>0)await sleep(wait,signal);
    const url=new URL(pathname,this.baseUrl);
    for(const [k,v] of Object.entries(params||{}))if(v!==undefined&&v!==null&&v!=='')url.searchParams.set(k,String(v));
    const timeout=AbortSignal.timeout(this.timeoutMs);
    const combined=signal?AbortSignal.any([signal,timeout]):timeout;
    let response;
    this.requests++;
    try{response=await this.fetchImpl(url.href,{method:'GET',headers:{'User-Agent':this.userAgent,'Lrclib-Client':this.userAgent,Accept:'application/json'},signal:combined,redirect:'follow'});}
    catch(e){
      this.lastAt=this.now();
      if(signal?.aborted)throw abortError();
      throw new ProviderError('offline',timeout.aborted||e?.name==='TimeoutError'?'LRCLIB did not respond in time':'Could not reach LRCLIB');
    }
    this.lastAt=this.now();
    if(response.status===404){await response.text?.().catch(()=>{});return null;}
    if(response.status===429||response.status===503){
      const delay=retryAfterMs(response.headers?.get?.('retry-after'),this.now());
      this.blockedUntil=this.now()+Math.round(delay*(1+this.random()*.3));
      await response.text?.().catch(()=>{});
      throw new ProviderError('limited',response.status===429?'LRCLIB rate limit reached':'LRCLIB is busy',this.blockedUntil);
    }
    if(!response.ok)throw new ProviderError('error',`LRCLIB returned an error (${response.status})`);
    const type=String(response.headers?.get?.('content-type')||'');
    if(!/application\/json/i.test(type))throw new ProviderError('error','LRCLIB returned an unexpected response');
    const body=await response.text();
    if(body.length>MAX_RESPONSE_CHARS)throw new ProviderError('error','LRCLIB response was too large');
    try{return JSON.parse(body);}catch{throw new ProviderError('error','LRCLIB returned malformed data');}
  }
}

// Finds the best record for a track: exact signature first, then structured search, then keyword search.
async function resolveLyrics(client,track,signal){
  let requests=0;const candidates=[];const seen=new Set();
  const ask=async(pathname,params)=>{if(requests>=MAX_REQUESTS_PER_LOOKUP)return null;requests++;return client.request(pathname,params,signal);};
  const consider=(records,query)=>{
    for(const record of Array.isArray(records)?records:records?[records]:[]){
      if(!record||typeof record!=='object')continue;
      const id=Number.isSafeInteger(record.id)?record.id:JSON.stringify([record.trackName,record.artistName,record.duration]);
      if(seen.has(id))continue;seen.add(id);
      const s=scoreRecord(query,record);if(s)candidates.push({record,...s});
    }
  };
  const best=()=>candidates.slice().sort((a,b)=>b.score-a.score)[0]||null;
  const settled=()=>{const b=best();return b&&['word','synced','instrumental'].includes(b.kind);};
  const queries=[];
  if(track.alt&&track.alt.artist&&track.alt.title)queries.push({title:track.alt.title,artist:track.alt.artist,album:'',duration:track.duration});
  queries.push({title:track.title,artist:track.artist,album:track.album,duration:track.duration});
  for(const q of queries){
    if(q.artist){
      const params={track_name:q.title,artist_name:q.artist};
      if(q.album)params.album_name=q.album;
      if(q.duration>=1)params.duration=Math.round(q.duration);
      consider(await ask('/api/get',params),q);
      if(settled())break;
      consider(await ask('/api/search',{track_name:q.title,artist_name:q.artist}),q);
      if(settled())break;
    }
  }
  if(!settled()){
    const q=queries[0];
    consider(await ask('/api/search',{q:[q.artist,q.title].filter(Boolean).join(' ')}),q);
    if(!settled()&&queries.length>1&&!queries[1].artist)consider(await ask('/api/search',{track_name:queries[1].title}),queries[1]);
  }
  const chosen=best();
  if(!chosen)return {status:'none',synced:false,hasWordSync:false,lines:[],sourceId:null,matched:null};
  return lyricsFromRecord(chosen.record);
}

// ---------------------------------------------------------------------------------------------------------
// Small JSON files in the app's data directory, written atomically.
class JsonFile{
  constructor(file,fallback,validate){this.file=file;this.fallback=fallback;this.validate=validate;this.data=null;this.loadError=null;}
  get(){
    if(this.data)return this.data;
    try{const parsed=JSON.parse(fs.readFileSync(this.file,'utf8'));this.data=this.validate(parsed)?parsed:structuredClone(this.fallback);}
    catch(e){if(e.code!=='ENOENT')this.loadError=e.message;this.data=structuredClone(this.fallback);}
    return this.data;
  }
  save(){
    fs.mkdirSync(path.dirname(this.file),{recursive:true});
    const temp=`${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(temp,JSON.stringify(this.data));fs.renameSync(temp,this.file);
  }
}
const isPlainObject=v=>!!v&&typeof v==='object'&&!Array.isArray(v);

function idleState(now){return {status:'idle',trackKey:null,title:'',artist:'',source:null,sourceId:null,synced:false,hasWordSync:false,lines:[],offsetMs:0,error:null,retryAt:null,cached:false,matched:null,updatedAt:now};}

class MediaServices{
  constructor({directory,onUpdate=()=>{},fetchImpl=globalThis.fetch,now=Date.now,random=Math.random,requestGapMs=REQUEST_GAP_MS,timeoutMs=REQUEST_TIMEOUT_MS,baseUrl=BASE_URL,userAgent=USER_AGENT}={}){
    if(typeof directory!=='string'||!directory)throw new Error('MediaServices needs a data directory');
    this.directory=directory;this.onUpdate=onUpdate;this.now=now;
    this.client=new LrclibClient({fetchImpl,baseUrl,userAgent,gapMs:requestGapMs,timeoutMs,now,random});
    this.cache=new JsonFile(path.join(directory,'lyrics-cache.json'),{version:1,entries:{}},d=>d&&d.version===1&&isPlainObject(d.entries));
    this.offsets=new JsonFile(path.join(directory,'lyrics-offsets.json'),{version:1,offsets:{}},d=>d&&d.version===1&&isPlainObject(d.offsets));
    this.track=null;this.generation=0;this.controller=null;this.retryTimer=null;this.retries=0;this.pending=null;this.closed=false;this.lastRefresh=-Infinity;
    this.state=idleState(now());
  }
  get snapshot(){return this.state;}
  publish(state){
    this.state={...state,updatedAt:this.now()};
    try{this.onUpdate(this.state);}catch{/* listener errors must not break lookups */}
    return this.state;
  }
  base(track){return {trackKey:track.key,title:track.title,artist:track.artist,source:PROVIDER,offsetMs:this.offsetFor(track.key)};}
  offsetFor(key){const v=this.offsets.get().offsets[key];return Number.isFinite(v)?v:0;}
  cacheGet(key){
    const entry=this.cache.get().entries[key];
    if(!isPlainObject(entry)||!isPlainObject(entry.result)||!Number.isFinite(entry.at))return null;
    const ttl=CACHE_TTL[entry.result.status];
    if(!ttl||this.now()-entry.at>ttl)return null;
    return entry;
  }
  cacheSet(key,result){
    if(!CACHE_TTL[result.status])return;
    const data=this.cache.get();
    data.entries[key]={at:this.now(),result};
    const keys=Object.keys(data.entries);
    if(keys.length>CACHE_LIMIT){keys.sort((a,b)=>data.entries[a].at-data.entries[b].at);for(const k of keys.slice(0,keys.length-CACHE_LIMIT))delete data.entries[k];}
    try{this.cache.save();}catch{/* cache is an optimisation; lookups still work without it */}
  }
  cancel(){
    this.generation++;
    if(this.controller){this.controller.abort();this.controller=null;}
    clearTimeout(this.retryTimer);this.retryTimer=null;
  }
  // Call on every native media event. Cheap when the track is unchanged.
  updateTrack(media){
    if(this.closed)return Promise.resolve(this.state);
    const track=trackFromMedia(media);
    if(!track){
      if(this.track||this.state.status!=='idle'){this.cancel();this.track=null;this.pending=null;this.publish(idleState(this.now()));}
      return Promise.resolve(this.state);
    }
    let force=false;
    if(this.track&&this.track.key===track.key){
      // Some players report the duration a moment after the title. A weak first result is retried once with it.
      const learnedDuration=this.track.duration===0&&track.duration>0;
      this.track={...this.track,duration:track.duration||this.track.duration};
      if(!(learnedDuration&&['none','plain'].includes(this.state.status)))return this.pending||Promise.resolve(this.state);
      force=true;
    }
    this.cancel();if(!force)this.track=track;this.retries=0;
    return this.pending=this.lookup(this.track,{force});
  }
  async lookup(track,{force}){
    const generation=++this.generation;
    const controller=new AbortController();this.controller=controller;
    clearTimeout(this.retryTimer);this.retryTimer=null;
    const previous=this.state.trackKey===track.key&&['synced','plain','instrumental'].includes(this.state.status)?this.state:null;
    if(!force){
      const cached=this.cacheGet(track.key);
      if(cached)return this.publish({...idleState(this.now()),...cached.result,...this.base(track),cached:true});
    }
    if(!previous)this.publish({...idleState(this.now()),...this.base(track),status:'loading'});
    try{
      const result=await resolveLyrics(this.client,track,controller.signal);
      if(generation!==this.generation)return this.state;
      this.retries=0;this.cacheSet(track.key,result);
      return this.publish({...idleState(this.now()),...result,...this.base(track)});
    }catch(e){
      if(generation!==this.generation||isAbort(e))return this.state;
      if(!(e instanceof ProviderError))e=new ProviderError('error','Lyrics could not be loaded');
      if(previous)return this.publish({...previous,offsetMs:this.offsetFor(track.key),error:e.message,retryAt:null});
      const retryAt=Math.max(e.retryAt||0,this.now()+RETRY_STEPS[Math.min(this.retries,RETRY_STEPS.length-1)]);
      this.retries++;
      this.retryTimer=setTimeout(()=>{if(!this.closed&&generation===this.generation&&this.track?.key===track.key)this.pending=this.lookup(this.track,{force:false});},Math.max(1000,retryAt-this.now()));
      this.retryTimer.unref?.();
      return this.publish({...idleState(this.now()),...this.base(track),status:e.kind==='offline'?'offline':'error',error:e.message,retryAt});
    }finally{if(this.controller===controller)this.controller=null;}
  }
  // Commands routed from the renderer: lyrics.refresh and lyrics.offset ({deltaMs} | {offsetMs} | {reset:true}).
  async command(name,args={},media){
    if(this.closed)throw new Error('Lyrics service has stopped');
    if(media!==undefined)void this.updateTrack(media);
    if(name==='lyrics.refresh'){
      if(!this.track)throw new Error('Nothing is playing');
      if(this.now()-this.lastRefresh<3000)return this.state;
      this.lastRefresh=this.now();
      this.cancel();this.retries=0;
      return this.pending=this.lookup(this.track,{force:true});
    }
    if(name==='lyrics.offset'){
      if(!this.track)throw new Error('Nothing is playing');
      const a=isPlainObject(args)?args:{};
      let value;
      if(a.reset===true)value=0;
      else if(Number.isFinite(a.deltaMs))value=this.offsetFor(this.track.key)+a.deltaMs;
      else if(Number.isFinite(a.offsetMs))value=a.offsetMs;
      else throw new Error('Invalid lyrics offset');
      value=Math.round(Math.max(-OFFSET_LIMIT_MS,Math.min(OFFSET_LIMIT_MS,value))/10)*10;
      const data=this.offsets.get();
      if(value===0)delete data.offsets[this.track.key];else data.offsets[this.track.key]=value;
      const keys=Object.keys(data.offsets);if(keys.length>2000)for(const k of keys.slice(0,keys.length-2000))delete data.offsets[k];
      this.offsets.save();
      return this.publish({...this.state,offsetMs:value});
    }
    throw new Error('Unknown lyrics command');
  }
  close(){this.closed=true;this.cancel();this.pending=null;}
}

module.exports={MediaServices,LrclibClient,ProviderError,YamlError,parseLrc,parseYaml,linesFromLyricsfile,lyricsFromRecord,resolveLyrics,scoreRecord,trackFromMedia,cleanTitle,similarity,artistSimilarity,fold,retryAfterMs,MEDIA_SETTINGS,LYRIC_STYLES,VISUALIZER_STYLES,isMediaSetting,validMediaSetting,USER_AGENT,PROVIDER};
