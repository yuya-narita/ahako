import {createShelfExample,STORE} from './shelf-example.mjs?v=0312a';
const $=id=>document.getElementById(id);
let f=null,busy=false,current=null,lastRaw=null,storageOK=true,stale=false,paintToken=0;
const reader=()=>$('reader').value;
const note=t=>$('status').textContent=t;
const kind={episode:'単話',volume:'単行本',anthology:'合本',magazine:'雑誌',work:'作品'};
const statusLabel={unread:'未読',reading:'読書中',finished:'読了'};
function checkStorage(){
 if(storageOK&&localStorage.getItem(STORE)!==lastRaw){stale=true;throw Error('別のタブで見本が更新されました。再読み込みしてください。')}
}
function save(){
 if(!storageOK)return false;
 checkStorage();
 const raw=JSON.stringify(f.exportSave());
 try{localStorage.setItem(STORE,raw);lastRaw=raw;return true}catch{storageOK=false;note('端末に保存できません。現在の画面内だけで保持します。');return false}
}
function savedMessage(t){if(save())note(t+' 読書状態を保存しました。');else note(t+'（端末保存不可・画面内のみ）')}
function node(tag,text,cls){const n=document.createElement(tag);if(text!==null&&text!==undefined)n.textContent=text;if(cls)n.className=cls;return n}
function updateOffer(){
 if(!f)return;
 const o=f.offers.find(o=>o.id===$('offer').value);
 if(!o)return;
 const own=f.service.owns(reader(),o.productId),inv=f.service.inventory(o.productId);
 $('offerStatus').textContent=o.amount+'円・'+(own?'購入済み':inv.remaining===0?'発行終了／満枠':'未購入');
 $('buy').disabled=busy||stale||own||inv.remaining===0;$('refund').disabled=busy||stale||!own;
}
function paintShelf(){
 const all=f.progress.shelf(reader()),filter=$('filter').value;
 const list=all.filter(b=>filter==='all'||b.progress.status===filter);
 $('count').textContent=all.length+'冊';$('books').replaceChildren();
 if(!list.length){$('books').append(node('p',all.length?'該当する本はありません。':'まだ購入した本がありません。','empty'));return}
 for(const b of list){
  const p=b.progress,card=node('div',null,'shelf-card');
  const cover=node('div',null,'shelf-cover'+(b.editionKind==='revised'?' revised':''));cover.append(node('small',kind[b.kind]||'作品'),node('strong',b.label),node('small',b.editionLabel));card.append(cover);
  const data=node('div',null,'shelf-data');data.append(node('h3',b.label),node('p',statusLabel[p.status]+' · '+p.completedCount+' / '+p.total+'話'+(b.serial?' · No.'+b.serial.number+'/'+b.serial.limit:'')));
  const bar=node('progress');bar.max=100;bar.value=p.percent;bar.setAttribute('aria-label','読了率 '+p.percent+'%');data.append(bar);
  data.append(node('p',p.status==='unread'?'最初から':p.label+' から'));
  const btn=node('button',p.status==='unread'?'読む':p.status==='finished'?'再読する':'続きから読む','primary');btn.type='button';btn.disabled=busy||stale;
  btn.addEventListener('click',()=>run(async()=>{current=b.productId;const m=f.progress.manifest(reader(),current),pos=f.progress.get(reader(),current);if(pos.status==='unread'){f.progress.update(reader(),current,{editionId:m.editionId,digest:m.digest,index:1,revisionId:m.entries[0].revisionId},pos.version);savedMessage('読書を開始しました。')}}));data.append(btn);card.append(data);$('books').append(card);
 }
}
async function paintUnsafe(){
 const token=++paintToken;if(!f)return;
 $('reader').disabled=busy||stale;$('filter').disabled=busy||stale;$('offer').disabled=busy||stale;$('reset').disabled=busy;
 updateOffer();
 if(current&&!f.progress.get(reader(),current))current=null;
 $('shelf').hidden=!!current;$('reading').hidden=!current;
 if(!current){paintShelf();return}
 const m=f.progress.manifest(reader(),current),p=f.progress.get(reader(),current),e=m.entries[p.index-1];
 $('bookTitle').textContent=m.label;$('progressText').textContent=statusLabel[p.status]+' · '+p.completedCount+' / '+p.total+'話読了';$('bookProgress').value=p.percent;
 $('chapter').replaceChildren();for(const entry of m.entries){const opt=node('option',entry.label+(p.completed.includes(entry.revisionId)?'（読了）':''));opt.value=String(entry.index);$('chapter').append(opt)}$('chapter').value=String(p.index);
 $('back').disabled=busy||stale;$('chapter').disabled=busy||stale;$('prev').disabled=busy||stale||p.index<=1;
 $('next').disabled=busy||stale||p.index===p.total&&p.completed.includes(e.revisionId);$('next').textContent=p.index===p.total?'この話を読了':'読了して次の話へ';$('restart').disabled=busy||stale;
 $('chapterBody').textContent='読み込み中…';
 try{const result=await f.service.readFile(reader(),current,e.revisionId,e.entryPath);if(token===paintToken)$('chapterBody').textContent=result.allowed?new TextDecoder().decode(result.bytes):'閲覧権限がありません。'}catch{if(token===paintToken)$('chapterBody').textContent='原稿を読み込めませんでした。'}
}
// Distinguish a failed render from a genuinely empty shelf. Never signal success
// until the first list and its cards have been rendered.
function failure(e){
 console.error('AH-03-12A shelf:',e);
 const mismatch=e?.message?.includes('SHELF_VERSION_MISMATCH')||e?.message?.includes('listOwnedBooks')||e?.message?.includes('ownedManifest');
 note(mismatch?'本棚の更新ファイルの版が一致しません。修正版を上書きし、ページを再読み込みしてください。':'本棚を表示できませんでした。再読み込みし、改善しなければこの画面をお知らせください。');
 $('count').textContent='表示エラー';$('books').replaceChildren(node('p','所有本の表示に失敗しました。購入済みデータは消去していません。','empty'));
 $('shelf').hidden=false;$('reading').hidden=true;
 for(const id of ['reader','filter','offer','buy','refund','back','chapter','prev','next','restart'])$(id).disabled=true;
 $('reset').disabled=false;f=null;current=null;
}
async function paint(){
 try{await paintUnsafe();return true}catch(e){failure(e);return false}
}
async function run(fn){
 if(busy||stale||!f)return;busy=true;paintToken++;
 for(const id of ['reader','filter','offer','buy','refund','reset','back','chapter','prev','next','restart'])$(id).disabled=true;
 try{checkStorage();await fn()}catch(e){note('操作できません：'+e.message)}
 finally{busy=false;await paint()}
}
function move(index,action='seek'){
 const m=f.progress.manifest(reader(),current),p=f.progress.get(reader(),current);
 if(!m||!p)return;
 const e=m.entries[index-1];if(!e)return;
 f.progress.update(reader(),current,{editionId:m.editionId,digest:m.digest,index,revisionId:e.revisionId},p.version,action);
 savedMessage(action==='complete'?'読了を記録しました。':'読書位置を更新しました。');
}
$('reader').addEventListener('change',()=>run(async()=>{current=null;note('読者を切り替えました。')}));
$('filter').addEventListener('change',()=>run(async()=>{}));
$('offer').addEventListener('change',()=>run(async()=>{}));
$('chapter').addEventListener('change',()=>run(async()=>move(Number($('chapter').value))));
$('back').addEventListener('click',()=>run(async()=>{current=null;note('本棚に戻りました。')}));
$('prev').addEventListener('click',()=>run(async()=>move(f.progress.get(reader(),current).index-1)));
$('next').addEventListener('click',()=>run(async()=>move(f.progress.get(reader(),current).index,'complete')));
$('restart').addEventListener('click',()=>run(async()=>{if(window.confirm('この本の読書進捗だけをリセットしますか？'))move(1,'restart')}));
$('buy').addEventListener('click',()=>run(async()=>{const o=f.offers.find(o=>o.id===$('offer').value),report=f.service.purchaseCheck(reader(),o.id);if(report.overlap&&!window.confirm('すでに読める収録内容があります。この商品も模擬購入しますか？'))return;await f.apply({type:'buy',readerId:reader(),offerId:o.id});savedMessage('模擬購入しました。')}));
$('refund').addEventListener('click',()=>run(async()=>{if(!window.confirm('この見本商品を模擬返金しますか？'))return;await f.apply({type:'refund',readerId:reader(),offerId:$('offer').value});savedMessage('模擬返金しました。')}));
$('reset').addEventListener('click',async()=>{if(busy||!window.confirm('見本の購入と読書位置を初期化しますか？'))return;try{localStorage.removeItem(STORE)}catch{}await init()});
async function init(){
 busy=true;paintToken++;current=null;f=null;stale=false;storageOK=true;lastRaw=null;
 for(const id of ['reader','filter','offer','buy','refund','reset','back','chapter','prev','next','restart'])$(id).disabled=true;
 try{
  try{lastRaw=localStorage.getItem(STORE)}catch{storageOK=false}
  const snapshot=lastRaw?JSON.parse(lastRaw):null;
  f=await createShelfExample(snapshot);$('reader').value='reader-a';$('filter').value='all';$('offer').replaceChildren();for(const o of f.offers){const opt=node('option',o.label);opt.value=o.id;$('offer').append(opt)}$('offer').value=f.offers[0].id;
  if(!lastRaw&&storageOK)save();
  // Explicitly check the shelf surface before reporting successful initialization.
  f.progress.shelf(reader());
 }catch(e){failure(e)}
 finally{busy=false;$('reset').disabled=false;if(f&&await paint())note(storageOK?'所有本棚を読み込みました。':'端末保存不可：画面内だけで保持します。')}
}
init();
