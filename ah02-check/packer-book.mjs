import {maxBytes,readArchive} from './archive.mjs';
import {makeStoreZip} from './zip-write.mjs';
export const LIMITS=Object.freeze({pages:300,bytes:maxBytes-1024*1024,each:32*1024*1024});
export const DIRECTIONS=['rtl','ltr','vertical','webtoon'];
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true}),cmp=new Intl.Collator('ja',{numeric:true,sensitivity:'base'}),safe=/^[a-z0-9_-]{1,150}$/i;
const safeId=v=>typeof v==='string'&&safe.test(v)&&v!=='__proto__'&&v!=='constructor'&&v!=='prototype';
const exact=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
const text=(s,n)=>typeof s==='string'&&s.length<=n;
const validSize=(w,h)=>Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&w*h<=20000000&&Math.max(w,h)<=16384;
const requirePlain=ok=>{if(!ok)throw Error('通常漫画Packerの未編集原稿のみ開けます。演出・公開情報付き作品はStudioで開いてください。')};
export function checkLimit(n,bytes){if(n>LIMITS.pages||bytes>LIMITS.bytes||n<0||bytes<0)throw Error('1冊の原稿上限は300ページ・159 MiBです。')}
export const pageBytes=pages=>pages.reduce((n,p)=>n+(p.blob?.size||0),0);
export const imageName=name=>/\.(jpe?g|png|webp)$/i.test(name);
export function newPageId(){return 'pg-'+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2))}
export function movePage(pages,from,to){if(from<0||to<0||from>=pages.length||to>=pages.length)return false;if(from!==to)pages.splice(to,0,pages.splice(from,1)[0]);return true}
export async function collectSources(files){
 const sources=[];if(files.length>1500)throw Error('ファイル数が多すぎます。');
 for(const f of files){if(/\.(zip|cbz)$/i.test(f.name)){
  for(const [name,read] of await readArchive(f))if(imageName(name)&&!name.split('/').some(p=>p.startsWith('.')||p==='__MACOSX'))sources.push({name,read});
 }else if(imageName(f.name))sources.push({name:f.name,read:async()=>{if(f.size>LIMITS.each)throw Error('画像1枚の上限は32 MiBです。');return new Uint8Array(await f.arrayBuffer())}});else throw Error('未対応の形式です。 '+f.name);
 }
 if(!sources.length)throw Error('画像が見つかりません。');if(sources.length>LIMITS.pages)throw Error('1冊は300ページまでです。');
 return sources.sort((a,b)=>cmp.compare(a.name,b.name)||a.name.localeCompare(b.name));
}
export async function importPages(files,pages,inspect,onProgress=()=>{}){
 const sources=await collectSources(files);let size=pageBytes(pages);checkLimit(pages.length+sources.length,size);
 const added=[],ids=new Set(pages.map(p=>p.id||p.originalId));
 for(const [i,s] of sources.entries()){const bytes=await s.read();size+=bytes.length;checkLimit(pages.length+sources.length,size);const p=await inspect(s.name,bytes);let id;do{id=newPageId()}while(ids.has(id));ids.add(id);added.push({...p,id,assetId:id});onProgress(i+1,sources.length)}
 return added;
}
export async function packBook(pages,cover,meta,onProgress){
 if(!pages.length||!pages.includes(cover))throw Error('本文と表紙を指定してください。');checkLimit(pages.length,pageBytes(pages));
 const title=String(meta.title||'').trim().slice(0,200)||'無題',author=String(meta.author||'').trim().slice(0,120),direction=DIRECTIONS.includes(meta.direction)?meta.direction:'rtl';
 const resources=Object.create(null),items=[],scenes=[],entries=[],ids=new Set(),assets=new Set();
 for(const p of pages){
  const id=p.id,asset=p.assetId||id;
  if(!safeId(id)||!safeId(asset)||ids.has(id)||assets.has(asset)||!validSize(p.width,p.height)||!['png','jpeg','webp'].includes(p.type)||!(p.blob instanceof Blob)||p.blob.size>LIMITS.each||p.blob.size===0)throw Error('ページ情報が不正です。');
  ids.add(id);assets.add(asset);const path='assets/'+asset+'.'+p.type;
  entries.push({name:path,blob:p.blob});resources[asset]=path;items.push({id,title:String(p.name||'ページ').slice(0,200),width:p.width,height:p.height,pageImage:asset});
  scenes.push({id,type:'text',text:'',presentation:{display:'solo',background:{src:path,fit:'contain'}}});
 }
 const project={format:'ahako-immersive',version:1,title,readingDirection:direction,pages:items},doc={format:'scene-format',version:'1.0',theme:'dark',language:'ja',title,author,metadata:{packerVersion:1},cover:{src:resources[items[pages.indexOf(cover)].pageImage],fit:'contain'},scenes,extensions:{ahakoManga:{version:1,project,resources}}};
 const manifest={package:'scene-package',packageVersion:'1.0',entry:'scene.json',assets:Object.values(resources)};
 for(const [name,o] of [['manifest.json',manifest],['scene.json',doc]])entries.push({name,bytes:enc.encode(JSON.stringify(o))});
 return new File([await makeStoreZip(entries,onProgress)],title.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_')+'.scene',{type:'application/zip'});
}
// Only open exactly the known Packer v1 plain schema. Do not silently strip
// Studio fields, author/owner IDs, audio, text, effects, or distribution data.
export async function openBook(file,inspect,onProgress=()=>{}){
 const entries=await readArchive(file),json=async k=>{const f=entries.get(k);requirePlain(f);return JSON.parse(dec.decode(await f()))};
 const m=await json('manifest.json');requirePlain(exact(m,['package','packageVersion','entry','assets'])&&m.package==='scene-package'&&m.packageVersion==='1.0'&&m.entry==='scene.json'&&Array.isArray(m.assets));
 const d=await json('scene.json');requirePlain(exact(d,['format','version','theme','language','title','author','metadata','cover','scenes','extensions'])&&d.format==='scene-format'&&d.version==='1.0'&&d.theme==='dark'&&d.language==='ja'&&text(d.title,200)&&text(d.author,120)&&exact(d.metadata,['packerVersion'])&&d.metadata.packerVersion===1&&exact(d.cover,['src','fit'])&&d.cover.fit==='contain'&&exact(d.extensions,['ahakoManga']));
 const g=d.extensions.ahakoManga,p=g?.project;
 requirePlain(exact(g,['version','project','resources'])&&g.version===1&&exact(p,['format','version','title','readingDirection','pages'])&&p.format==='ahako-immersive'&&p.version===1&&p.title===d.title&&DIRECTIONS.includes(p.readingDirection)&&Array.isArray(p.pages)&&p.pages.length>0&&Array.isArray(d.scenes)&&d.scenes.length===p.pages.length&&g.resources&&typeof g.resources==='object'&&!Array.isArray(g.resources));
 checkLimit(p.pages.length,0);const ids=new Set(),assets=new Set(),paths=new Set(),loaded=[];let size=0,cover=null;
 for(const [i,row] of p.pages.entries()){
  requirePlain(exact(row,['id','title','width','height','pageImage'])&&safeId(row.id)&&!ids.has(row.id)&&text(row.title,200)&&safeId(row.pageImage)&&!assets.has(row.pageImage)&&validSize(row.width,row.height));
  ids.add(row.id);assets.add(row.pageImage);const path=Object.hasOwn(g.resources,row.pageImage)?g.resources[row.pageImage]:null,s=d.scenes[i];
  requirePlain(typeof path==='string'&&/^assets\/[a-z0-9_-]+\.(png|jpeg|webp)$/i.test(path)&&!paths.has(path)&&entries.has(path)&&exact(s,['id','type','text','presentation'])&&s.id===row.id&&s.type==='text'&&s.text===''&&exact(s.presentation,['display','background'])&&s.presentation.display==='solo'&&exact(s.presentation.background,['src','fit'])&&s.presentation.background.src===path&&s.presentation.background.fit==='contain');
  paths.add(path);const bytes=await entries.get(path)();size+=bytes.length;checkLimit(p.pages.length,size);
  const page=await inspect(path,bytes);requirePlain(page.width===row.width&&page.height===row.height);
  const obj={...page,id:row.id,assetId:row.pageImage,name:row.title};loaded.push(obj);if(path===d.cover.src)cover=obj;onProgress(i+1,p.pages.length)
 }
 requirePlain(cover&&Object.keys(g.resources).length===assets.size&&m.assets.length===paths.size&&new Set(m.assets).size===paths.size&&m.assets.every(x=>paths.has(x))&&[...entries.keys()].every(x=>paths.has(x)||x==='manifest.json'||x==='scene.json'));
 return {pages:loaded,cover,meta:{title:d.title,author:d.author,direction:p.readingDirection}};
}
