import {getSample,sampleFromQuery} from './sample-loader.mjs';
import {openPlain,restore,groups,groupAt,step} from './model.mjs';
import {inspectHeader} from './image.mjs';
import {openBrowserPdf,renderBlob} from './pdf-browser.mjs';
import {openFixedEpub} from './fixed-epub.mjs';
import {openVolume,partFor} from './volume.mjs';
import {toScene} from './pdf-book.mjs';
const $=id=>document.getElementById(id),vp=$('viewport'),controls=$('controls'),footer=$('footer');
let book=null,state=null,layout=[],cells=[],active=new Map(),generation=0,opening=0,queue=Promise.resolve(),raf=0,saveTimer=0,gesture=null;
let exporting=false,exportAbort=null;
let storage;try{storage=localStorage}catch{}
function status(text,error=false){$('status').textContent=text;$('status').classList.toggle('error',error)}
function save(){if(!book||!state)return;try{storage?.setItem(book.key,JSON.stringify(state))}catch{}}
function sync(){
 const g=layout[groupAt(layout,state.index)]||[state.index],vertical=['vertical','webtoon'].includes(state.mode),rtl=!vertical&&state.direction==='rtl';
 $('chapterLabel').hidden=!book.parts;if(book.parts)$('chapter').value=String(partFor(book.parts,state.index));
 $('mode').value=state.mode;$('direction').value=state.direction;$('directionLabel').hidden=vertical;
 $('count').textContent=(g.length>1?(g[0]+1)+'–'+(g.at(-1)+1):String(state.index+1))+' / '+book.pages.length+' ページ';
 $('seek').max=book.pages.length;$('seek').value=state.index+1;
 const gi=groupAt(layout,state.index),prev=gi===0,next=gi===layout.length-1;
 $('left').textContent=rtl?'← 次へ':vertical?'↑ 前へ':'← 前へ';$('right').textContent=rtl?'前へ →':vertical?'次へ ↓':'次へ →';
 $('left').disabled=rtl?next:prev;$('right').disabled=rtl?prev:next;
}
function unload(i){const a=active.get(i);if(!a)return;active.delete(i);a.abort?.abort();a.img?.removeAttribute('src');a.img?.remove();if(a.url)URL.revokeObjectURL(a.url);a.cell.querySelector('.hint').hidden=false}
function clear(){generation++;for(const i of [...active.keys()])unload(i);vp.replaceChildren();cells=[]}
function makeCell(i){const p=book.pages[i],el=document.createElement('div');el.className='page';el.style.setProperty('--ratio',p.width+'/'+p.height);const h=document.createElement('span');h.className='hint';h.textContent=(i+1)+'ページ';el.append(h);return el}
function mount(i,cell){
 if(active.has(i)||exporting)return;
 const source=book,p=source.pages[i],gen=generation,a={cell,img:null,url:null,abort:new AbortController()};
 active.set(i,a);const hint=cell.querySelector('.hint');hint.hidden=false;hint.textContent='読み込み中… '+(i+1);
 const current=()=>gen===generation&&active.get(i)===a;
 queue=queue.then(async()=>{
  if(!current())return;
  try{
   let blob,width,height;
   if(['pdf','epub-fixed'].includes(source.kind)){const r=await renderBlob(source,i,1800,'png',a.abort.signal);blob=r.blob;width=r.width;height=r.height;if(current()&&r.fontWarnings.length)status('PDF '+(i+1)+'ページ：フォントが未埋め込みのため、文字が欠落・変化する可能性があります。',true)}
   else {const bytes=await p.read();if(!current())return;const h=inspectHeader(p.path,bytes);width=h.width;height=h.height;
    if(width!==p.width||height!==p.height)throw Error('画像寸法が原稿情報と一致しません。');blob=new Blob([bytes],{type:'image/'+h.type})}
   if(!current())return;
   if(source.kind==='volume-manga'&&typeof createImageBitmap==='function'&&Math.max(width,height)>1800){
    const scale=1800/Math.max(width,height),w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));let bitmap;
    try{bitmap=await createImageBitmap(blob,{resizeWidth:w,resizeHeight:h,resizeQuality:'high'});if(!current())return;
     const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;try{canvas.getContext('2d').drawImage(bitmap,0,0,w,h);blob=await new Promise((res,rej)=>canvas.toBlob(x=>x?res(x):rej(Error('画像を縮小できませんでした。')),'image/png'));width=w;height=h}finally{canvas.width=canvas.height=0}
    }catch(e){if(!current())return;/* unsupported browser resize: retain original */}finally{bitmap?.close()}
   }
   if(!current())return;
   const image=new Image();a.img=image;image.alt=(i+1)+'ページ '+p.title;image.draggable=false;image.decoding='async';
   a.url=URL.createObjectURL(blob);image.src=a.url;
   await image.decode();if(!current())return;
   if(image.naturalWidth!==width||image.naturalHeight!==height)throw Error('画像寸法が一致しません。');
   cell.append(image);hint.hidden=true;
  }catch(e){if(!current())return;if(a.url){URL.revokeObjectURL(a.url);a.url=null}a.img?.removeAttribute('src');hint.textContent=(i+1)+'ページを表示できません。';status('ページ '+(i+1)+'：'+e.message,true)}
 }).catch(()=>{});
}
function scrollIndex(){
 // binary search for the page crossing the reading line near the top
 const y=vp.scrollTop+1;let lo=0,hi=cells.length-1;
 while(lo<hi){const m=(lo+hi)>>1;if(cells[m].offsetTop+cells[m].offsetHeight<=y)lo=m+1;else hi=m}
 return lo;
}
function reconcile(){
 if(!book||state.mode!=='webtoon'||!cells.length)return;
 const top=vp.scrollTop,bottom=top+vp.clientHeight,first=scrollIndex();
 let last=first;while(last+1<cells.length&&cells[last+1].offsetTop<bottom)last++;
 const want=new Set();for(let i=first;i<=last;i++)want.add(i);
 if(first>0)want.add(first-1);if(last+1<cells.length)want.add(last+1);
 if(book.kind==='volume-manga'&&want.size>12){for(const i of [...want].sort((a,b)=>Math.abs(a-first)-Math.abs(b-first)).slice(12))want.delete(i)}
 // Very short landscape strips can produce many visible items; only visible
 // rows are mounted, plus one on each side. Never decode the entire archive.
 for(const i of [...active.keys()])if(!want.has(i))unload(i);
 for(const i of want)mount(i,cells[i]);
}
function scrollToIndex(i){if(cells[i]){vp.style.paddingBottom=Math.max(0,vp.clientHeight-cells.at(-1).offsetHeight)+'px';vp.scrollTop=cells[i].offsetTop}reconcile()}
function render(){
 clear();layout=groups(book.pages,state.mode,state.direction);const scroll=state.mode==='webtoon';
 vp.className=scroll?'scroll':'paged '+state.direction;vp.style.paddingBottom='';vp.scrollTop=0;
 if(scroll){for(let i=0;i<book.pages.length;i++){const c=makeCell(i);cells.push(c);vp.append(c)}scrollToIndex(state.index)}
 else {const g=layout[groupAt(layout,state.index)];if(g.length===2)vp.classList.add('spread');for(const i of g){const c=makeCell(i);vp.append(c);mount(i,c)}}
 sync();save()
}
function go(i){
 if(!book)return;i=Math.max(0,Math.min(book.pages.length-1,i));state.index=i;
 if(state.mode==='webtoon'){scrollToIndex(i);sync();save()}else render()
}
function move(delta){if(book)go(step(layout,state.index,delta))}
vp.addEventListener('scroll',()=>{if(!book||state.mode!=='webtoon')return;cancelAnimationFrame(raf);raf=requestAnimationFrame(()=>{
 if(!book||state.mode!=='webtoon')return;reconcile();state.index=scrollIndex();
 
 sync();clearTimeout(saveTimer);saveTimer=setTimeout(save,180);
})},{passive:true});
window.addEventListener('resize',()=>{if(book&&state.mode==='webtoon')scrollToIndex(state.index)});
window.addEventListener('pagehide',save);
async function openFile(file){
 if(!file||exporting)return;const token=++opening;
 $('file').disabled=true;$('export').disabled=true;status('原稿情報を確認中…');
 try{
  const b=/\.pdf$/i.test(file.name)?await openBrowserPdf(file,(i,n)=>status('PDFのページ情報を確認中 '+i+' / '+n)):/\.epub$/i.test(file.name)?await openFixedEpub(file,(i,n)=>status('EPUBのページ構成を確認中 '+i+' / '+n)):/\.ahvol$/i.test(file.name)?await openVolume(file):await openPlain(file);
  if(b.kind==='volume-novel'){await b.close();throw Error('小説の巻です。小説Playerで開いてください。')}
  if(token!==opening){await b.close?.();return}
  save();const previous=book;clear();await queue;if(previous?.close)await previous.close().catch(()=>{});
  book=b;state=restore(b,storage);$('chapter').replaceChildren();if(b.parts)for(const [i,p] of b.parts.entries()){const opt=document.createElement('option');opt.value=String(i);opt.textContent=(i+1)+'｜'+p.label;$('chapter').append(opt)}$('title').textContent=b.title+(b.author?' ／ '+b.author:'');$('welcome').hidden=true;controls.hidden=false;footer.hidden=false;$('export').hidden=!['pdf','epub-fixed'].includes(b.kind);status('');render()
 }catch(err){if(token===opening)status(err.message,true)}
 finally{if(token===opening){$('file').disabled=false;$('export').disabled=false}}
}
$('file').addEventListener('change',e=>{const file=e.target.files?.[0];e.target.value='';return openFile(file)});
const dlg=$('exportDialog'), fields=['exportName','exportAuthor','exportStart','exportEnd','exportEdge','exportFormat','exportFallback','startExport'];
$('export').addEventListener('click',()=>{
 if(!['pdf','epub-fixed'].includes(book?.kind)||exporting)return;
 $('exportName').value=book.title;$('exportAuthor').value=book.author;$('exportStart').value=1;$('exportEnd').value=book.pages.length;$('exportStart').max=$('exportEnd').max=book.pages.length;$('exportStatus').textContent='';$('exportFallback').checked=false;$('exportFallback').parentElement.hidden=book.kind!=='pdf';dlg.showModal();
});
$('cancelExport').addEventListener('click',()=>{if(exporting){exportAbort.abort();$('exportStatus').textContent='中止しています…'}else dlg.close()});
dlg.addEventListener('cancel',e=>{if(exporting){e.preventDefault();exportAbort.abort()}});
$('startExport').addEventListener('click',async()=>{
 if(exporting||!['pdf','epub-fixed'].includes(book?.kind))return;
 exporting=true;exportAbort=new AbortController();const current=book;
 for(const k of fields)$(k).disabled=true;$('cancelExport').textContent='中止';$('file').disabled=true;
 $('exportStatus').textContent='変換を準備中…';
 try{
  await queue;
  const f=await toScene(current,{start:Number($('exportStart').value),end:Number($('exportEnd').value),title:$('exportName').value,author:$('exportAuthor').value,direction:['webtoon','vertical'].includes(state.mode)?state.mode:state.direction,edge:Number($('exportEdge').value),format:$('exportFormat').value,allowFallback:$('exportFallback').checked},renderBlob,(i,n,phase)=>{$('exportStatus').textContent=(phase==='pack'?'原稿を梱包中 ':'画像化中 ')+i+' / '+n},exportAbort.signal);
  const url=URL.createObjectURL(f),a=document.createElement('a');a.href=url;a.download=f.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
  $('exportStatus').textContent='保存を開始しました。ダウンロード完了を確認してください。';
 }catch(e){$('exportStatus').textContent=exportAbort.signal.aborted?'変換を中止しました。':e.message}
 finally{exporting=false;exportAbort=null;for(const k of fields)$(k).disabled=false;$('cancelExport').textContent='閉じる';$('file').disabled=false;if(state.mode==='webtoon')reconcile()}
});
$('mode').addEventListener('change',()=>{if(!book)return;state.mode=$('mode').value;render()});
$('direction').addEventListener('change',()=>{if(!book)return;state.direction=$('direction').value;render()});
$('chapter').addEventListener('change',()=>{if(book?.parts)go(book.parts[Number($('chapter').value)].start)});
$('seek').addEventListener('input',()=>{if(book)go(Number($('seek').value)-1)});
const leftDelta=()=>state&&!['vertical','webtoon'].includes(state.mode)&&state.direction==='rtl'?1:-1;
$('left').addEventListener('click',()=>move(leftDelta()));$('right').addEventListener('click',()=>move(-leftDelta()));
vp.addEventListener('pointerdown',e=>{if(!book||state.mode==='webtoon'||!e.isPrimary||e.button!==0)return;gesture={id:e.pointerId,x:e.clientX,y:e.clientY};try{vp.setPointerCapture(e.pointerId)}catch{}});
vp.addEventListener('pointercancel',()=>{gesture=null});
vp.addEventListener('pointerup',e=>{
 if(!gesture||gesture.id!==e.pointerId||!book)return;const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y;gesture=null;
 if(state.mode==='vertical'){if(Math.abs(dy)>45&&Math.abs(dy)>Math.abs(dx)*1.2)move(dy<0?1:-1)}
 else if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.2)move(dx>0?leftDelta():-leftDelta());
});
document.addEventListener('keydown',e=>{
 if(!book||e.target.closest('input,select,button,label')||e.altKey||e.ctrlKey||e.metaKey)return;
 if(state.mode==='webtoon')return;
 let d=0;if(e.key==='PageDown')d=1;if(e.key==='PageUp')d=-1;
 if(state.mode==='vertical'){if(e.key==='ArrowDown')d=1;if(e.key==='ArrowUp')d=-1}
 else {if(e.key==='ArrowLeft')d=leftDelta();if(e.key==='ArrowRight')d=-leftDelta()}
 if(d){e.preventDefault();move(d)}
});

// Test sample open is initiated only by explicit test-page links.
if(typeof location!=='undefined'){const test=sampleFromQuery(['manga','mangavol','pdf','fixed']);if(test){$('file').disabled=true;status('テスト原稿を取得中…');getSample(test).then(openFile).catch(e=>{status(e.message,true);$('file').disabled=false})}}
