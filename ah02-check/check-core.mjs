// Same checks are used by the on-device page and the Node/Canvas regression.
import {importNovel} from './ahako-novel-import.mjs';
import {validateNovelDocument} from './ahako-novel-editor.mjs';
import {forwardCandidate,groupUnits} from './ahako-novel-reader.mjs';
import {openPlain,groups,restore} from './model.mjs';
import {inspectHeader} from './image.mjs';
import {openFixedEpub} from './fixed-epub.mjs';
import {createVolume,openVolume,partFor} from './volume.mjs';
import {toScene} from './pdf-book.mjs';
const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
const cancel=signal=>assert(!signal?.aborted,'中断しました');
const kib=n=>(n/1024).toFixed(1)+' KiB';
const meta=async(f,signal)=>{cancel(signal);return f};
export function makeChecks({load,decode,render,openPdf,storage,features}){
 const work=(f)=>async(signal)=>{cancel(signal);return f(signal)};
 const readPage=async(b,i,signal)=>{cancel(signal);const p=b.pages[i],bytes=await p.read();cancel(signal);const h=inspectHeader(p.path,bytes);assert(h.width===p.width&&h.height===p.height,'画像情報が不一致');await decode(new Blob([bytes],{type:'image/'+h.type}),h.width,h.height);return bytes.length};
 return [
 {id:'env',name:'ブラウザ機能・読書位置の保存',run:work(async()=>{
  const s=await features();const key='ahako:ah0212:temporary-test';
  const old=storage.getItem(key);try{storage.setItem(key,'0123');assert(storage.getItem(key)==='0123','読書位置を保存できません')}finally{if(old===null)storage.removeItem(key);else storage.setItem(key,old)}
  return s+'／保存 OK';
 })},
 {id:'import',name:'原稿取り込み（TXT・DOCX・Markdown・EPUB）',run:work(async(signal)=>{
  const result=[];for(const k of ['txt','docx','md','reflow']){cancel(signal);const f=await load(k,signal),doc=await importNovel({filename:f.name,data:await f.arrayBuffer()});await validateNovelDocument(doc);assert(doc.blocks.length>0,'本文が空です');result.push(k+': '+doc.blocks.length)}
  return result.join(' ／ ')+' ブロック';
 })},
 {id:'novel',name:'一般小説・ルビ・挿絵の読込',run:work(async(signal)=>{
  const f=await load('novel',signal),doc=JSON.parse(await f.text());await validateNovelDocument(doc);
  const c=forwardCandidate(doc,{b:0,r:0,o:0},100);assert(c.units.length>0&&groupUnits(doc,c.units).length>0,'本文候補が空です');assert(doc.assets.length>0,'挿絵がありません');
  const a=doc.assets[0],bytes=Uint8Array.from(atob(a.dataBase64),v=>v.charCodeAt(0));await decode(new Blob([bytes],{type:a.mime}));return doc.blocks.length+' ブロック／本文・画像 OK';
 })},
 {id:'manga',name:'通常漫画 .scene・4表示モードの構成',run:work(async(signal)=>{
  const b=await openPlain(await load('manga',signal));try{assert(b.pages.length===7,'ページ数が不一致');for(const mode of ['single','spread','vertical','webtoon'])assert(groups(b.pages,mode,'rtl').flat().length===7,'ページ構成が不一致');await readPage(b,0,signal);await readPage(b,6,signal);return '7ページ／先頭・末尾画像と表示構成 OK'}finally{await b.close?.()}
 })},
 {id:'pdf',name:'PDFの実描画（日本語・縦書き）',run:work(async(signal)=>{
  const b=await openPdf(await load('pdf',signal));try{assert(b.pages.length===5,'PDFページ数が不一致');for(const i of [0,1]){cancel(signal);const p=await render(b,i,1000,'png',signal);assert(p.blob.size>1000,'PDFの画像化が失敗');assert(!p.fontWarnings?.length,'日本語埋め込みフォントの警告：'+p.fontWarnings.join(', '));await decode(p.blob,p.width,p.height)}return '5ページ構成／2ページ実描画（文字の見た目は目視確認）'}finally{await b.close()}
 })},
 {id:'fixed',name:'固定EPUB・.sceneへの変換',run:work(async(signal)=>{
  const b=await openFixedEpub(await load('fixed',signal));try{assert(b.pages.length===5,'固定EPUBページ数が不一致');for(const i of [0,2,4]){cancel(signal);const r=await render(b,i,1000,'png',signal);await decode(r.blob,r.width,r.height)}
   const f=await toScene(b,{start:1,end:1,edge:1600,direction:b.direction},render,()=>{},signal);const check=await openPlain(f);assert(check.pages.length===1,'書き出しページ数不一致');await readPage(check,0,signal);return '5ページ構成／3ページ実描画／1ページ変換・再読込 OK'
  }finally{await b.close()}
 })},
 {id:'mangavol',name:'漫画巻（224ページ）の連続取得・解放',run:work(async(signal)=>{
  const log=[],f=await load('mangavol',signal),b=await openVolume(f,{onRead:(p,n)=>log.push([p,n])});try{assert(b.total===224&&b.parts.length===32&&log.length===1,'初期読込が不正');const init=log[0][1];let total=0;
   for(const i of [0,1,2,3,4,5,50,51,99,100,111,112,168,169,218,219,220,221,222,223,0,223,10,0]){total+=await readPage(b,i,signal)}
   assert(log.length===25&&partFor(b.parts,223)===31,'遅延取得が不正');const r=restore(b,{getItem:()=>JSON.stringify({index:223,mode:'spread',direction:'rtl'})});assert(r.index===223,'復元情報が不正');
   return '初期管理情報 '+kib(init)+'／24画像 '+kib(total)+' 順次取得・解放'
  }finally{await b.close()}
 })},
 {id:'novelvol',name:'小説巻（7,200ブロック）の区間移動',run:work(async(signal)=>{
  const log=[],b=await openVolume(await load('novelvol',signal),{onRead:(p,n)=>log.push([p,n])});try{assert(b.total===7200&&b.parts.length===24&&log.length===1,'初期読込が不正');for(const i of [0,11,12,23,0]){cancel(signal);const doc=await b.loadPart(i,signal);assert(doc.blocks.length===300,'区間の段落数不一致');const c=forwardCandidate(doc,{b:0,r:0,o:0},100);assert(c.units.length>0,'本文候補が空です')}
   assert(partFor(b.parts,3600)===12,'巻全体の位置が不正');return '24区間中5区間を順次取得／最大300ブロックずつ'
  }finally{await b.close()}
 })},
 {id:'makevol',name:'巻作成・保存データの再読込',run:work(async(signal)=>{
  const f=await load('manga',signal),out=await createVolume([f,f],{title:'AH02-12 確認用',signal});const b=await openVolume(out);try{assert(b.total===14&&b.parts.length===2,'作成した巻が不正');await readPage(b,13,signal);return '2話14ページ／'+kib(out.size)+'／再読込 OK（端末への保存は手動確認）'}finally{await b.close()}
 })}
 ];
}
