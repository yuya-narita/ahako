// AH-02-03: bounded cursor-based reading pagination, no writing/publishing.
// Browser view supplies an actual layout-fit predicate; no character count is
// claimed to match a rendered page. All cursors are logical manuscript positions.
export const READER_LIMITS=Object.freeze({candidateUnits:1800,history:300,imagePixels:16000000});
const ck=(v,c)=>{if(!v)throw Object.assign(new Error(c),{code:c})};
const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter('ja',{granularity:'grapheme'}):null;
export const startCursor=()=>({b:0,r:0,o:0});
const cursor=(b,r=0,o=0)=>({b,r,o});
export const equalCursor=(a,b)=>a.b===b.b&&a.r===b.r&&a.o===b.o;
const isText=r=>r?.kind==='text'||r?.kind==='link';
const isEmpty=r=>isText(r)&&!r.text.length;
const specialBlock=b=>b.type==='separator'||!b.runs.length||b.runs.every(isEmpty);
const blockKind=b=>b.type==='separator'?'separator':'blank';
function getSegment(cache,doc,b,r){
 const run=doc.blocks[b].runs[r],key=b+':'+r;
 if(cache.key!==key){cache.key=key;cache.seg=segmenter?.segment(run.text)||null}
 return cache.seg;
}
function pointAt(text,o,seg){if(seg){const s=seg.containing(o);return s?{start:s.index,end:s.index+s.segment.length}:null}const n=text.codePointAt(o);return n===undefined?null:{start:o,end:o+(n>0xffff?2:1)}}
function pointBefore(text,o,seg){if(seg){const s=seg.containing(o-1);return s?{start:s.index,end:s.index+s.segment.length}:null}let n=o-1;if(n>0&&/[\uDC00-\uDFFF]/.test(text[n])&&/[\uD800-\uDBFF]/.test(text[n-1]))n--;return {start:n,end:o}}
export function nextUnit(doc,pos,cache={}){
 let {b,r,o}=pos;
 while(b<doc.blocks.length){
  const block=doc.blocks[b];
  if(specialBlock(block)){return {kind:blockKind(block),b,r:-1,from:cursor(b),to:cursor(b+1)}}
  if(r>=block.runs.length){b++;r=0;o=0;continue}
  const run=block.runs[r];
  if(isText(run)){if(o>=run.text.length){r++;o=0;continue}const p=pointAt(run.text,o,getSegment(cache,doc,b,r));ck(p&&p.start===o,'BAD_READER_CURSOR');return {kind:'text',b,r,start:p.start,end:p.end,from:cursor(b,r,o),to:p.end===run.text.length?cursor(b,r+1):cursor(b,r,p.end)}}
  const kind=run.kind==='page-break'?'break':run.kind;
  return {kind,b,r,from:cursor(b,r),to:cursor(b,r+1)};
 }
 return null;
}
export function previousUnit(doc,pos,cache={}){
 let {b,r,o}=pos;
 if(b>=doc.blocks.length){b=doc.blocks.length;r=0;o=0}
 while(b>=0){
  const block=doc.blocks[b];
  // A canonical block start excludes that block. Empty blocks are recovered
  // only when stepping from the subsequent block, not their own start.
  if(r===0&&o===0){b--;if(b<0)return null;r=doc.blocks[b].runs.length;o=0;
   if(specialBlock(doc.blocks[b]))return {kind:blockKind(doc.blocks[b]),b,r:-1,from:cursor(b),to:cursor(b+1)};
   continue;}
  if(specialBlock(block))return {kind:blockKind(block),b,r:-1,from:cursor(b),to:cursor(b+1)};
  if(o>0&&r<block.runs.length){const run=block.runs[r],p=pointBefore(run.text,o,getSegment(cache,doc,b,r));ck(p&&p.end===o,'BAD_READER_CURSOR');return {kind:'text',b,r,start:p.start,end:p.end,from:cursor(b,r,p.start),to:cursor(b,r,o)}}
  if(r>0){r--;const run=block.runs[r];if(isText(run)){o=run.text.length;if(!o)continue;continue}
   return {kind:run.kind==='page-break'?'break':run.kind,b,r,from:cursor(b,r),to:cursor(b,r+1)};
  }
 }
 return null;
}
export function normalizeCursor(doc,pos){
 const p=nextUnit(doc,pos);return p?p.from:cursor(doc.blocks.length);
}
export function skipBreaks(doc,pos,direction=1){
 const get=direction===1?nextUnit:previousUnit;let x=get(doc,pos);
 while(x?.kind==='break'){pos=direction===1?x.to:x.from;x=get(doc,pos)}
 return x?direction===1?x.from:x.to:direction===1?cursor(doc.blocks.length):startCursor();
}
export function forwardCandidate(doc,pos,max=READER_LIMITS.candidateUnits){
 ck(Number.isInteger(max)&&max>0&&max<=READER_LIMITS.candidateUnits,'BAD_LIMIT');
 const units=[],cache={};let p=normalizeCursor(doc,pos);
 while(units.length<max){
  const u=nextUnit(doc,p,cache);if(!u)break;
  if(u.kind==='break'){if(units.length)break;p=u.to;continue}
  if(u.kind==='image'){if(units.length)break;return {kind:'image',units:[u],start:u.from,end:normalizeCursor(doc,u.to)}}
  units.push(u);p=u.to;
 }
 return {kind:units.length?'text':'end',units,start:units[0]?.from||normalizeCursor(doc,p),end:normalizeCursor(doc,p)};
}
export function backwardCandidate(doc,pos,max=READER_LIMITS.candidateUnits){
 ck(Number.isInteger(max)&&max>0&&max<=READER_LIMITS.candidateUnits,'BAD_LIMIT');
 const units=[],cache={};let p=pos;
 while(units.length<max){
  const u=previousUnit(doc,p,cache);if(!u)break;
  if(u.kind==='break'){if(units.length)break;p=u.from;continue}
  if(u.kind==='image'){if(units.length)break;return {kind:'image',units:[u],start:u.from,end:normalizeCursor(doc,u.to)}}
  units.push(u);p=u.from;
 }
 units.reverse();return {kind:units.length?'text':'end',units,start:units[0]?.from||startCursor(),end:units.length?normalizeCursor(doc,units.at(-1).to):startCursor()};
}
// Fit prefix/suffix. Binary search uses bounded DOM measurement supplied by
// the reader. A single oversize atomic unit must stay readable (scroll fallback).
function fitCount(units,fits,reverse=false){
 if(!units.length)return 0;const slice=n=>reverse?units.slice(units.length-n):units.slice(0,n);
 if(fits(units))return units.length;
 if(!fits(slice(1)))return 1;
 let lo=1,hi=units.length-1;while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(fits(slice(mid)))lo=mid;else hi=mid-1}return lo;
}
export function paginateForward(doc,pos,fits,max){
 const c=forwardCandidate(doc,pos,max);if(c.kind!=='text')return c;
 const count=fitCount(c.units,fits),units=c.units.slice(0,count);
 return {kind:'text',units,start:units[0].from,end:normalizeCursor(doc,units.at(-1).to)};
}
export function paginateBackward(doc,pos,fits,max){
 const c=backwardCandidate(doc,pos,max);if(c.kind!=='text')return c;
 const count=fitCount(c.units,fits,true),units=c.units.slice(-count);
 return {kind:'text',units,start:units[0].from,end:normalizeCursor(doc,units.at(-1).to)};
}
// Merge adjacent grapheme units into fragments, preserving original run marks
// and ruby. Each block spans only the portion shown on this page.
export function groupUnits(doc,units){
 const blocks=[];let b=null,fr=null;
 for(const u of units){
  if(!b||b.index!==u.b){const source=doc.blocks[u.b];b={index:u.b,id:source.id,type:source.type,level:source.level,marker:source.marker,continued:u.r>0||(u.start||0)>0,fragments:[]};blocks.push(b);fr=null}
  if(u.kind==='text'){
   if(fr?.kind==='text'&&fr.run===u.r&&fr.end===u.start)fr.end=u.end;
   else{fr={kind:'text',run:u.r,start:u.start,end:u.end};b.fragments.push(fr)}
  }else{fr={kind:u.kind,run:u.r};b.fragments.push(fr)}
 }
 return blocks.map(block=>({...block,fragments:block.fragments.map(f=>f.kind==='text'?{...f,text:doc.blocks[block.index].runs[f.run].text.slice(f.start,f.end),marks:doc.blocks[block.index].runs[f.run].marks,link:doc.blocks[block.index].runs[f.run].kind==='link'}:f.run>=0?{...f,value:doc.blocks[block.index].runs[f.run]}:f)}));
}
// Header-only dimension guard: no SVG, no remote retrieval. Unsupported or
// unreasonably large raster dimensions are rendered as a placeholder.
export function rasterDimensions(bytes,mime){
 const b=bytes,d=new DataView(b.buffer,b.byteOffset,b.byteLength);let width=0,height=0;
 try{
  if(mime==='image/png'&&b.length>=24){width=d.getUint32(16);height=d.getUint32(20)}
  else if(mime==='image/gif'&&b.length>=10){width=d.getUint16(6,true);height=d.getUint16(8,true)}
  else if(mime==='image/jpeg'){
   let i=2;while(i+3<b.length){if(b[i++]!==255)break;while(b[i]===255)i++;const marker=b[i++];if(marker===0xda||marker===0xd9)break;const len=d.getUint16(i);if(len<2||i+len>b.length)break;if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)&&len>=7){height=d.getUint16(i+3);width=d.getUint16(i+5);break}i+=len}
  }else if(mime==='image/webp'&&b.length>=30){
   const tag=String.fromCharCode(...b.subarray(12,16));
   if(tag==='VP8X'){width=1+b[24]+(b[25]<<8)+(b[26]<<16);height=1+b[27]+(b[28]<<8)+(b[29]<<16)}
   else if(tag==='VP8 '&&b[23]===0x9d&&b[24]===1&&b[25]===0x2a){width=d.getUint16(26,true)&0x3fff;height=d.getUint16(28,true)&0x3fff}
   else if(tag==='VP8L'&&b[20]===0x2f){const v=d.getUint32(21,true);width=(v&0x3fff)+1;height=((v>>>14)&0x3fff)+1}
  }
 }catch{return null}
 return width>0&&height>0&&width<=8192&&height<=8192&&width*height<=READER_LIMITS.imagePixels?{width,height}:null;
}
