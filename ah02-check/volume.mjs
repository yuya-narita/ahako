// AH-02-11. Indexed, local volume container. No changes to source formats.
import {readArchive} from './archive.mjs';
import {makeStoreZip} from './zip-write.mjs';
import {openPlain} from './model.mjs';
import {inspectHeader} from './image.mjs';
import {validateNovelDocument,EDIT_LIMITS} from './ahako-novel-editor.mjs';
const MiB=1024*1024;
export const LIMITS=Object.freeze({byteLimit:512*MiB,entryLimit:6000,pages:2000,blocks:200000,parts:1500,files:100,manifest:4*MiB,chunk:2*MiB,chunkBlocks:300,chunkText:100000,chunkImages:8,chunkImageBytes:8*MiB});
const check=(v,msg)=>{if(!v)throw Error(msg)};
const abort=s=>check(!s?.aborted,'処理を中止しました。');
const dec=new TextDecoder('utf-8',{fatal:true}),enc=new TextEncoder();
const json=v=>new Blob([JSON.stringify(v)],{type:'application/json'});
const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
const str=(v,n)=>typeof v==='string'&&v.length<=n&&!/[\x00-\x1f]/.test(v);
const int=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
const sha=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const assetPath=(id,mime)=>'assets/'+id.slice(7)+'.'+mime.split('/')[1];
const imageMime=m=>['image/png','image/jpeg','image/webp','image/gif'].includes(m);
const exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
const cleanLabel=(s,n)=>String(s||'').replace(/[\x00-\x1f]/g,' ').slice(0,n);
const cleanName=s=>String(s||'無題').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,100)||'無題';
const dirname=(i)=>'parts/'+String(i).padStart(4,'0')+'.json';
const decode64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
function encode64(b){let s='';for(let i=0;i<b.length;i+=16384)s+=String.fromCharCode(...b.subarray(i,i+16384));return btoa(s)}
export function partFor(parts,index){let lo=0,hi=parts.length-1;while(lo<=hi){const m=(lo+hi)>>1,p=parts[m];if(index<p.start)hi=m-1;else if(index>=p.start+p.count)lo=m+1;else return m}throw Error('本文位置が範囲外です。')}
export async function createVolume(files,{title='',author='',direction='rtl',signal,progress=()=>{}}={}){
 check(files.length>0&&files.length<=LIMITS.files,'原稿は1〜100ファイルを選択してください。');
 const manga=files.every(f=>/\.scene$/i.test(f.name)),novel=files.every(f=>/\.novel\.json$/i.test(f.name));
 check(manga||novel,'通常漫画.scene または .novel.json のどちらか一方を選んでください。');
 check(['rtl','ltr','vertical','webtoon'].includes(direction),'読み方向が不正です。');
 const entries=new Map(),parts=[],pages=[],assetMeta=new Map();let total=0,stored=0;
 const add=(name,blob)=>{check(!entries.has(name),'重複エントリです。');stored+=blob.size;check(stored<=LIMITS.byteLimit-8*MiB&&entries.size<LIMITS.entryLimit-1,'巻の容量上限に達しました。巻を分けてください。');entries.set(name,blob)};
 let firstTitle='',firstAuthor='';
 for(let i=0;i<files.length;i++){
  abort(signal);const f=files[i];progress(i+1,files.length,'原稿確認中');
  if(manga){
   const b=await openPlain(f);firstTitle||=b.title;firstAuthor||=b.author;
   const start=total;check(total+b.pages.length<=LIMITS.pages,'漫画は1巻2000ページまでです。');
   for(const [pi,p] of b.pages.entries()){
    abort(signal);const bytes=await p.read(),h=inspectHeader(p.path,bytes);check(h.width===p.width&&h.height===p.height,'漫画画像の寸法が不一致です。');
    const key=await hash(bytes),path='assets/'+key+'.'+h.type;
    if(!entries.has(path))add(path,p.read.storedBlob?.()||new Blob([bytes]));
    pages.push({id:'p'+(total+1),title:cleanLabel(p.title,200),width:p.width,height:p.height,path});total++;progress(pi+1,b.pages.length,'漫画 '+(i+1)+' / '+files.length+'：ページ確認');
   }
   parts.push({start,count:total-start,label:cleanLabel(b.title||f.name,200)});
  }else{
   check(f.size<=EDIT_LIMITS.json,'小説原稿が40 MiBを超えています。原稿自体を分けてください。');
   const doc=JSON.parse(dec.decode(await f.arrayBuffer()));await validateNovelDocument(doc);abort(signal);check(doc.blocks.length>0,'空の小説原稿は追加できません。');
   firstTitle||=doc.title;firstAuthor||=doc.source.epub?.creators.join('、')||'';
   check(total+doc.blocks.length<=LIMITS.blocks,'小説は1巻20万ブロックまでです。');
   // Each referenced asset stored once, hydrated only when its section is requested.
   const byId=new Map(doc.assets.map(a=>[a.id,a]));
   let group=[],groupBytes=0,groupText=0,groupIds=new Set(),groupImageBytes=0,groupImages=0;
   const flush=async()=>{
    if(!group.length)return;
    const ids=new Set(group.map(b=>b.id)),source=doc.source.format==='epub'?{...doc.source,epub:{...doc.source.epub,toc:doc.source.epub.toc.filter(t=>ids.has(t.blockId))}}:doc.source;
    const partDoc={...doc,source,blocks:group,assets:[]};
    const assetIds=[...groupIds];const blob=json({doc:partDoc,assetIds});check(blob.size<=LIMITS.chunk,'単一区間が2 MiBを超えています。原稿を段落単位で分割してください。');
    check(parts.length<LIMITS.parts,'区間数の上限に達しました。');
    const path=dirname(parts.length),heading=group.find(b=>b.type==='heading');
    const label=cleanLabel(heading?.runs.map(r=>r.text||'').join('')||doc.title||f.name,180);
    add(path,blob);parts.push({start:total,count:group.length,label,path,assetIds,sha256:await hash(await blob.arrayBuffer())});total+=group.length;
    group=[];groupBytes=0;groupText=0;groupIds=new Set();groupImageBytes=0;groupImages=0;
   };
   for(const b of doc.blocks){
    abort(signal);const ids=[...new Set(b.runs.filter(r=>r.kind==='image'&&r.assetId).map(r=>r.assetId))];
    const cost=enc.encode(JSON.stringify(b)).length,textCost=b.runs.reduce((n,r)=>n+(r.text?.length||0)+(r.reading?.length||0),0),imageCount=b.runs.filter(r=>r.kind==='image').length;
    const uniqueBytes=()=>ids.filter(id=>!groupIds.has(id)).reduce((n,id)=>n+byId.get(id).byteLength,0);
    if(group.length&&(group.length>=LIMITS.chunkBlocks||groupBytes+cost>LIMITS.chunk/2||groupText+textCost>LIMITS.chunkText||groupImageBytes+uniqueBytes()>LIMITS.chunkImageBytes||groupImages+imageCount>LIMITS.chunkImages))await flush();
    check(cost<LIMITS.chunk-100000&&uniqueBytes()<=LIMITS.chunkImageBytes&&imageCount<=LIMITS.chunkImages,'単一段落の容量が大き過ぎます。段落を分割してください。');
    for(const id of ids){
     if(!groupIds.has(id)){groupIds.add(id);groupImageBytes+=byId.get(id).byteLength}
     if(!assetMeta.has(id)){const a=byId.get(id),path=assetPath(id,a.mime);add(path,new Blob([decode64(a.dataBase64)]));assetMeta.set(id,{id,mime:a.mime,byteLength:a.byteLength,path})}
    }
    group.push(b);groupText+=textCost;groupBytes+=cost;groupImages+=imageCount;
   }await flush();
  }
 }
 check(parts.length>0&&parts.length<=LIMITS.parts,'原稿の区間数が不正です。');
 const manifest={format:'ahako-volume',version:1,kind:manga?'manga':'novel',title:cleanLabel(title.trim()||firstTitle||'無題',200),author:cleanLabel(author.trim()||firstAuthor,120),direction,total,parts,pages:manga?pages:[],assets:novel?[...assetMeta.values()]:[]};
 const mb=json(manifest);check(mb.size<=LIMITS.manifest,'巻の管理情報が大き過ぎます。');
 const blob=await makeStoreZip([{name:'volume.json',blob:mb},...[...entries].map(([name,blob])=>({name,blob}))],(a,b)=>progress(a,b,'保存用データを準備中'),{...LIMITS,signal});
 abort(signal);return new File([blob],cleanName(manifest.title)+'.ahvol',{type:'application/zip'});
}
export async function openVolume(file,{onRead=()=>{}}={}){
 const entries=await readArchive(file,LIMITS);
 async function bytes(path,max){const r=entries.get(path);check(r&&r.size<=max,'巻の素材がないか容量上限を超えています。');onRead(path,r.size);return r()}
 const raw=await bytes('volume.json',LIMITS.manifest),m=JSON.parse(dec.decode(raw));
 const valid=(b)=>check(b,'巻の管理情報が不正です。');
 valid(exact(m,['format','version','kind','title','author','direction','total','parts','pages','assets'])&&m.format==='ahako-volume'&&m.version===1&&['manga','novel'].includes(m.kind)&&str(m.title,200)&&str(m.author,120)&&['rtl','ltr','vertical','webtoon'].includes(m.direction)&&int(m.total,1,m.kind==='manga'?LIMITS.pages:LIMITS.blocks)&&Array.isArray(m.parts)&&int(m.parts.length,1,LIMITS.parts)&&Array.isArray(m.pages)&&Array.isArray(m.assets));
 const expected=new Set(['volume.json']),assets=new Map();let next=0;
 for(const a of m.assets){
  valid(exact(a,['id','mime','byteLength','path'])&&typeof a.id==='string'&&a.id.startsWith('sha256:')&&sha(a.id.slice(7))&&imageMime(a.mime)&&int(a.byteLength,1,4*MiB)&&a.path===assetPath(a.id,a.mime)&&!assets.has(a.id)&&entries.get(a.path)?.size===a.byteLength&&!expected.has(a.path));
  assets.set(a.id,a);expected.add(a.path);
 }
 const referenced=new Set();
 for(const [i,p] of m.parts.entries()){
  valid(exact(p,m.kind==='manga'?['start','count','label']:['start','count','label','path','assetIds','sha256'])&&p.start===next&&int(p.count,1,m.kind==='manga'?300:LIMITS.chunkBlocks)&&str(p.label,200));
  next+=p.count;
  if(m.kind==='novel'){valid(sha(p.sha256)&&p.path===dirname(i)&&entries.has(p.path)&&entries.get(p.path).size<=LIMITS.chunk&&Array.isArray(p.assetIds)&&p.assetIds.length<=LIMITS.chunkImages&&new Set(p.assetIds).size===p.assetIds.length&&p.assetIds.every(id=>assets.has(id))&&p.assetIds.reduce((n,id)=>n+assets.get(id).byteLength,0)<=LIMITS.chunkImageBytes);expected.add(p.path);p.assetIds.forEach(id=>referenced.add(id))}
 }
 valid(next===m.total&&referenced.size===assets.size);
 let closed=false;const assertOpen=()=>check(!closed,'巻は閉じられています。');
 const book={kind:'volume-'+m.kind,title:m.title,author:m.author,direction:m.direction,total:m.total,parts:m.parts,key:'ahako-volume-v1:'+await hash(raw),close:async()=>{closed=true;entries.clear()}};
 if(m.kind==='manga'){
  valid(!m.assets.length&&m.pages.length===m.total);
  book.pages=m.pages.map((p,i)=>{
   valid(exact(p,['id','title','width','height','path'])&&p.id==='p'+(i+1)&&str(p.title,200)&&int(p.width,1,16384)&&int(p.height,1,16384)&&p.width*p.height<=20000000&&typeof p.path==='string'&&/^assets\/[a-f0-9]{64}\.(png|jpeg|webp)$/.test(p.path)&&entries.has(p.path));expected.add(p.path);
   return {...p,async read(){assertOpen();const b=await bytes(p.path,32*MiB);assertOpen();check(await hash(b)===p.path.slice(7,71),'巻の画像のハッシュが不一致です。');const h=inspectHeader(p.path,b);check(h.width===p.width&&h.height===p.height,'巻の画像の寸法が不一致です。');return b}};
  });
 }else{
  valid(!m.pages.length);
  book.loadPart=async(i,signal)=>{
   assertOpen();abort(signal);check(int(i,0,m.parts.length-1),'区間番号が不正です。');const p=m.parts[i],raw=await bytes(p.path,LIMITS.chunk);abort(signal);valid(await hash(raw)===p.sha256);const value=JSON.parse(dec.decode(raw));
   valid(exact(value,['doc','assetIds'])&&Array.isArray(value.assetIds)&&JSON.stringify(value.assetIds)===JSON.stringify(p.assetIds)&&value.doc?.blocks?.length===p.count&&Array.isArray(value.doc.assets)&&!value.doc.assets.length);
   const doc=value.doc;const actual=new Set(doc.blocks.flatMap(b=>Array.isArray(b.runs)?b.runs.filter(r=>r.kind==='image'&&r.assetId).map(r=>r.assetId):[]));valid(actual.size===p.assetIds.length&&p.assetIds.every(id=>actual.has(id)));
   for(const id of p.assetIds){assertOpen();abort(signal);const a=assets.get(id),b=await bytes(a.path,4*MiB);abort(signal);doc.assets.push({id,mime:a.mime,byteLength:a.byteLength,dataBase64:encode64(b)})}
   await validateNovelDocument(doc);assertOpen();abort(signal);return doc;
  };
 }
 valid(expected.size===entries.size&&[...entries.keys()].every(k=>expected.has(k)));return book;
}
