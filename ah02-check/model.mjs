import {readArchive} from './archive.mjs';
const exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
const ok=b=>{if(!b)throw Error('通常漫画Packerの未編集.sceneを選んでください。Dive Comic・演出付き作品は従来のPlayerで開いてください。')};
const str=(s,n)=>typeof s==='string'&&s.length<=n;
const id=s=>typeof s==='string'&&/^[a-z0-9_-]{1,150}$/i.test(s)&&!['__proto__','constructor','prototype'].includes(s);
export const modes=['single','spread','vertical','webtoon'];
export const initialMode=d=>d==='webtoon'?'webtoon':d==='vertical'?'vertical':'single';
export const portrait=p=>p.width/p.height<0.95&&p.height/p.width<2;
export function groups(pages,mode,direction='rtl'){
 const result=[];
 for(let i=0;i<pages.length;){
  const a=pages[i],b=pages[i+1],first=direction==='rtl'?'right':'left',second=direction==='rtl'?'left':'right';
  if(mode==='spread'&&(i>0||a.spread===first)&&portrait(a)&&b&&portrait(b)&&(!a.spread||a.spread===first)&&(!b.spread||b.spread===second)){result.push([i,i+1]);i+=2}
  else{result.push([i]);i++}
 }
 return result;
}
export const groupAt=(g,index)=>g.findIndex(a=>a.includes(index));
export function step(g,index,delta){const at=groupAt(g,index),next=Math.max(0,Math.min(g.length-1,at+delta));return next===at?index:g[next][0]}
export function validate(m,d,entries){
 ok(exact(m,['package','packageVersion','entry','assets'])&&m.package==='scene-package'&&m.packageVersion==='1.0'&&m.entry==='scene.json'&&Array.isArray(m.assets));
 ok(exact(d,['format','version','theme','language','title','author','metadata','cover','scenes','extensions'])&&d.format==='scene-format'&&d.version==='1.0'&&d.theme==='dark'&&d.language==='ja'&&str(d.title,200)&&str(d.author,120)&&exact(d.metadata,['packerVersion'])&&d.metadata.packerVersion===1&&exact(d.cover,['src','fit'])&&d.cover.fit==='contain'&&exact(d.extensions,['ahakoManga']));
 const g=d.extensions.ahakoManga,p=g?.project;
 ok(exact(g,['version','project','resources'])&&g.version===1&&exact(p,['format','version','title','readingDirection','pages'])&&p.format==='ahako-immersive'&&p.version===1&&p.title===d.title&&['rtl','ltr','vertical','webtoon'].includes(p.readingDirection)&&Array.isArray(p.pages)&&p.pages.length>0&&p.pages.length<=300&&Array.isArray(d.scenes)&&d.scenes.length===p.pages.length&&g.resources&&typeof g.resources==='object'&&!Array.isArray(g.resources));
 const ids=new Set(),assets=new Set(),paths=new Set();
 const pages=p.pages.map((r,i)=>{
  ok(exact(r,['id','title','width','height','pageImage'])&&id(r.id)&&!ids.has(r.id)&&str(r.title,200)&&id(r.pageImage)&&!assets.has(r.pageImage)&&Number.isInteger(r.width)&&Number.isInteger(r.height)&&r.width>0&&r.height>0&&r.width*r.height<=20000000&&Math.max(r.width,r.height)<=16384);
  ids.add(r.id);assets.add(r.pageImage);
  const path=Object.hasOwn(g.resources,r.pageImage)?g.resources[r.pageImage]:null,s=d.scenes[i];
  ok(typeof path==='string'&&/^assets\/[a-z0-9_-]+\.(png|jpeg|webp)$/i.test(path)&&!paths.has(path)&&entries.has(path)&&exact(s,['id','type','text','presentation'])&&s.id===r.id&&s.type==='text'&&s.text===''&&exact(s.presentation,['display','background'])&&s.presentation.display==='solo'&&exact(s.presentation.background,['src','fit'])&&s.presentation.background.src===path&&s.presentation.background.fit==='contain');
  paths.add(path);return {...r,path,read:entries.get(path)};
 });
 ok(paths.has(d.cover.src)&&Object.keys(g.resources).length===assets.size&&m.assets.length===paths.size&&new Set(m.assets).size===paths.size&&m.assets.every(x=>paths.has(x))&&[...entries.keys()].every(x=>paths.has(x)||x==='manifest.json'||x==='scene.json'));
 return {title:d.title,author:d.author,direction:p.readingDirection,pages};
}
export async function openPlain(file){
 const entries=await readArchive(file),dec=new TextDecoder('utf-8',{fatal:true});
 const json=async k=>{ok(entries.has(k));return JSON.parse(dec.decode(await entries.get(k)()))};
 const book=validate(await json('manifest.json'),await json('scene.json'),entries);
 // local identity; only reading position, never contents, is stored
 book.key='ahako-manga-v1:'+JSON.stringify([file.name,file.size,file.lastModified,book.pages[0].id,book.pages.at(-1).id]);return book;
}
export function restore(book,storage){
 const defaults={index:0,mode:initialMode(book.direction),direction:book.direction==='ltr'?'ltr':'rtl'};
 try{const s=JSON.parse(storage.getItem(book.key));if(s&&Number.isInteger(s.index)&&s.index>=0&&s.index<book.pages.length&&modes.includes(s.mode)&&['ltr','rtl'].includes(s.direction))return {index:s.index,mode:s.mode,direction:s.direction}}catch{}
 return defaults;
}
