import {crc32} from './zip-write.mjs';
export const maxBytes=160*1024*1024;
const invalid=()=>{throw Error('ZIPの構造または内容が不正です。')};
const maxEntry=32*1024*1024;
const read=async(file,a,b)=>new Uint8Array(await file.slice(a,b).arrayBuffer());
const dv=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
export async function readArchive(file,{byteLimit=maxBytes,entryLimit=1500}={}){
 if(file.size>byteLimit||file.size<22)throw Error('ZIPの形式・容量を確認してください（容量上限を確認してください）。');
 const tailStart=Math.max(0,file.size-65557),tail=await read(file,tailStart,file.size),t=dv(tail);let end=tail.length-22;
 while(end>=0&&(t.getUint32(end,true)!==0x06054b50||end+22+t.getUint16(end+20,true)!==tail.length))end--;
 if(end<0||t.getUint16(end+4,true)||t.getUint16(end+6,true)||t.getUint16(end+8,true)!==t.getUint16(end+10,true))invalid();
 const count=t.getUint16(end+10,true),size=t.getUint32(end+12,true),start=t.getUint32(end+16,true);
 if(count>entryLimit||size>8*1024*1024||start+size!==tailStart+end)invalid();
 const central=await read(file,start,start+size),v=dv(central),entries=new Map(),ranges=[];let p=0,total=0;
 for(let i=0;i<count;i++){
  if(p+46>size||v.getUint32(p,true)!==0x02014b50)invalid();
  const flags=v.getUint16(p+8,true),method=v.getUint16(p+10,true),crc=v.getUint32(p+16,true),packed=v.getUint32(p+20,true),length=v.getUint32(p+24,true),n=v.getUint16(p+28,true),extra=v.getUint16(p+30,true),comment=v.getUint16(p+32,true),local=v.getUint32(p+42,true);
  if(v.getUint16(p+34,true)||!n||p+46+n+extra+comment>size)invalid();
  const raw=central.subarray(p+46,p+46+n);p+=46+n+extra+comment;
  let name;try{name=new TextDecoder('utf-8',{fatal:true}).decode(raw)}catch{if(flags&2048)invalid();name=new TextDecoder('shift_jis').decode(raw)}
  if(!name||/[\\:\x00-\x1f]/.test(name)||name.startsWith('/')||name.split('/').some(x=>x==='..'||x==='.')||entries.has(name))invalid();
  if(flags&1||![0,8].includes(method))throw Error('暗号化または未対応の圧縮方式です。');
  total+=length;if(length>maxEntry||total>byteLimit||packed>byteLimit)throw Error('展開後の容量が上限を超えます。');
  if(local+30>start)invalid();const h=dv(await read(file,local,local+30));if(h.getUint32(0,true)!==0x04034b50||h.getUint16(6,true)!==flags||h.getUint16(8,true)!==method||h.getUint16(26,true)!==n)invalid();
  if(!(flags&8)&&(h.getUint32(14,true)!==crc||h.getUint32(18,true)!==packed||h.getUint32(22,true)!==length))invalid();
  const data=local+30+n+h.getUint16(28,true);if(data+packed>start||data<local)invalid();
  const nameCheck=await read(file,local+30,local+30+n);if(!raw.every((b,i)=>nameCheck[i]===b))invalid();ranges.push([local,data+packed]);
  const get=async()=>{
   let bytes=await read(file,data,data+packed);
   if(method===8){
    if(typeof DecompressionStream!=='function')throw Error('このブラウザでは圧縮ZIPを展開できません。画像ファイルを直接選択してください。');
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(),out=new Uint8Array(length);let at=0;
    while(true){const {done,value}=await stream.read();if(done)break;if(at+value.length>length){await stream.cancel();invalid()}out.set(value,at);at+=value.length}if(at!==length)invalid();bytes=out;
   }
   if(bytes.length!==length||crc32(bytes)!==crc)invalid();return bytes;
  };
  get.size=length;get.storedBlob=method===0?()=>file.slice(data,data+packed):null;entries.set(name,get);
 }
 if(p!==size)invalid();ranges.sort((a,b)=>a[0]-b[0]);for(let i=1;i<ranges.length;i++)if(ranges[i][0]<ranges[i-1][1])invalid();return entries;
}
