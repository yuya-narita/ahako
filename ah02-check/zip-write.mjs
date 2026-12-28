// AH-02-06: write standard ZIP STORE without copying entire images into local headers.
const table=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);return n>>>0});
const update=(crc,bytes)=>{for(let i=0;i<bytes.length;i++)crc=(crc>>>8)^table[(crc^bytes[i])&255];return crc>>>0};
export const crc32=bytes=>(update(0xffffffff,bytes)^0xffffffff)>>>0;
async function blobCRC(blob){let c=0xffffffff;for(let i=0;i<blob.size;i+=1024*1024)c=update(c,new Uint8Array(await blob.slice(i,i+1024*1024).arrayBuffer()));return(c^0xffffffff)>>>0}
export async function makeStoreZip(entries,onProgress=null,{byteLimit=160*1024*1024,entryLimit=1500,signal}={}){
 if(entries.length>entryLimit)throw Error('ZIPの項目数上限を超えました。');
 const locals=[],centrals=[],seen=new Set(),enc=new TextEncoder();let offset=0;
 for(const e of entries){
  if(signal?.aborted)throw Error("処理を中止しました。");
  if(typeof e.name!=='string'||!e.name||seen.has(e.name)||/[\\:\x00-\x1f]/.test(e.name)||e.name.startsWith('/')||e.name.split('/').some(p=>p==='.'||p==='..'))throw Error('ZIPのファイル名が不正です。');
  seen.add(e.name);const name=enc.encode(e.name),blob=e.blob instanceof Blob?e.blob:new Blob([e.bytes]),size=blob.size;
  if(name.length>65535||size>32*1024*1024||offset+size>byteLimit)throw Error('ZIPの容量上限を超えました。');
  const crc=await blobCRC(blob),local=new Uint8Array(30+name.length),l=new DataView(local.buffer),central=new Uint8Array(46+name.length),c=new DataView(central.buffer);
  l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,2048,true);l.setUint32(14,crc,true);l.setUint32(18,size,true);l.setUint32(22,size,true);l.setUint16(26,name.length,true);local.set(name,30);
  c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,2048,true);c.setUint32(16,crc,true);c.setUint32(20,size,true);c.setUint32(24,size,true);c.setUint16(28,name.length,true);c.setUint32(42,offset,true);central.set(name,46);
  locals.push(local,blob);centrals.push(central);offset+=local.length+size;onProgress?.(centrals.length,entries.length);if(onProgress)await new Promise(r=>setTimeout(r,0));
 }
 const size=centrals.reduce((n,v)=>n+v.length,0),end=new Uint8Array(22),v=new DataView(end.buffer);
 v.setUint32(0,0x06054b50,true);v.setUint16(8,entries.length,true);v.setUint16(10,entries.length,true);v.setUint32(12,size,true);v.setUint32(16,offset,true);
 if(offset+size+22>byteLimit)throw Error('ZIPの容量上限を超えました。');
 return new Blob([...locals,...centrals,end],{type:'application/zip'});
}
