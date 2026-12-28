import {getSample} from './sample-loader.mjs';
import {makeChecks} from './check-core.mjs';
import {openVolume} from './volume.mjs';
import {inspectHeader} from './image.mjs';
import {openBrowserPdf,renderBlob} from './pdf-browser.mjs';
const $=id=>document.getElementById(id);
const KEY='ahako:ah0212:check-v1',names={
 'm1':'小説：縦書き/横書き・ルビ・挿絵・しおり・再開',
 'm2':'漫画：見開き・左右送り・縦読み・再開',
 'm3':'漫画巻：収録話変更・巻末移動・再開',
 'm4':'小説巻：区間移動・巻末移動・再開',
 'm5':'PDF：日本語表示・回転/ページ送り・1ページ変換保存',
 'm6':'固定EPUB：画面表示・1ページ変換保存',
 'm7':'リフローEPUB：目次・本文の表示',
 'm8':'巻作成：原稿を追加・並び替え・保存・再読込',
 'm9':'10分程度の連続利用：固まる・強制再読込・著しい発熱がない'
};
const device=()=>/iPhone|iPad|iPod/i.test(navigator.userAgent)?'iPhone / iPad':'PC / その他';
let saved;try{saved=JSON.parse(localStorage.getItem(KEY)||'null')}catch{}
const state={device:saved?.device||device(),results:saved?.results||{},manual:saved?.manual||{},note:saved?.note||'',at:saved?.at||'',status:saved?.status||'未実施',optional:saved?.optional||''};
let controller=null, optionalBusy=false;
function persist(){try{localStorage.setItem(KEY,JSON.stringify(state))}catch{}}
function now(){return new Date().toLocaleString('ja-JP',{hour12:false})}
function tick(){return new Promise(r=>setTimeout(r,0))}
async function decode(blob,width,height){
 const u=URL.createObjectURL(blob),im=new Image();let c;
 try{const loaded=new Promise((res,rej)=>{im.onload=res;im.onerror=()=>rej(Error('画像デコード失敗'))});im.src=u;await loaded;
  if(width!==undefined&&(im.naturalWidth!==width||im.naturalHeight!==height))throw Error('画像の縦横寸法が不一致');
  if(!im.naturalWidth||!im.naturalHeight)throw Error('画像サイズが0');
  c=document.createElement('canvas');c.width=c.height=32;const ctx=c.getContext('2d');ctx.drawImage(im,0,0,32,32);ctx.getImageData(0,0,1,1);
 }finally{im.onload=im.onerror=null;im.removeAttribute('src');URL.revokeObjectURL(u);if(c)c.width=c.height=0}
}
async function features(){
 const missing=[];if(!globalThis.isSecureContext||!crypto?.subtle)missing.push('HTTPS/暗号化API');if(!globalThis.File||!Blob.prototype.slice)missing.push('File API');if(!globalThis.DOMParser)missing.push('XML');
 // Actual decompress rather than checking constructor presence only.
 try{const raw=new Uint8Array([3,0]);const b=await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();if(b.byteLength!==0)throw Error()}catch{missing.push('ZIP deflate-raw')}
 if(missing.length)throw Error('未対応：'+missing.join('、'));
 return 'File・SHA-256・XML・ZIP OK';
}
const checks=makeChecks({load:getSample,decode,render:renderBlob,openPdf:openBrowserPdf,storage:{getItem:k=>localStorage.getItem(k),setItem:(k,v)=>localStorage.setItem(k,v),removeItem:k=>localStorage.removeItem(k)},features});
function show(){
 let ok=0,fail=0;for(const c of checks){const r=state.results[c.id];const el=$('row-'+c.id);el.querySelector('.result').textContent=r?.status||'未確認';el.querySelector('.result').dataset.state=r?.status||'';el.querySelector('.detail').textContent=r?.detail?((r.ms!=null?(r.ms/1000).toFixed(2)+' 秒　':'')+r.detail):'';if(r?.status==='合格')ok++;if(r?.status==='失敗')fail++}
 $('progress').max=checks.length;$('progress').value=ok+fail;$('autoSummary').textContent=ok+' / '+checks.length+' 合格'+(fail?'・'+fail+' 件エラー':'');
 const done=Object.keys(names).filter(k=>state.manual[k]&&state.manual[k]!=='未確認').length;
 $('manualSummary').textContent=done+' / '+Object.keys(names).length+' 確認済み';
 $('report').value=['AH-02-12 実機確認 v1',state.device,'記録: '+(state.at||'未実施'),'自動: '+state.status,...checks.map(c=>{const r=state.results[c.id];return c.id+' '+c.name+'：'+(r?.status||'未確認')+(r?.ms!=null?' ('+(r.ms/1000).toFixed(2)+'秒)':'')+(r?.detail?' '+r.detail:'')}),'手動:',...Object.entries(names).map(([k,v])=>k+' '+v+'：'+(state.manual[k]||'未確認')),'大容量の実作品：'+(state.optional||'未確認'),'補足：'+state.note].join('\n');
 $('optionalResult').textContent=state.optional;$('optionalFile').disabled=!!controller||optionalBusy;$('start').disabled=!!controller||optionalBusy;persist();
}
for(const c of checks){const row=document.createElement('li');row.id='row-'+c.id;const line=document.createElement('div'),title=document.createElement('span'),r=document.createElement('span'),detail=document.createElement('div');line.className='line';title.textContent=c.name;r.className='result';detail.className='detail';line.append(title,r);row.append(line,detail);$('autoList').append(row)}
for(const k of Object.keys(names)){const el=$(k);el.value=state.manual[k]||'未確認';el.addEventListener('change',()=>{state.manual[k]=el.value;state.at=now();show()})}
$('device').value=state.device;$('device').onchange=()=>{state.device=$('device').value;show()};
$('note').value=state.note;$('note').oninput=()=>{state.note=$('note').value;show()};
$('start').onclick=async()=>{
 if(controller||optionalBusy)return;controller=new AbortController();const signal=controller.signal;
 state.results={};state.status='実行中';state.at=now();$('start').disabled=true;$('stop').disabled=false;show();
 try{
  for(const c of checks){if(signal.aborted)break;state.results[c.id]={status:'実行中'};show();await tick();const t=performance.now();
   try{const detail=await c.run(signal);if(signal.aborted){state.results[c.id]={status:'中断',detail:'ユーザー中断'};break}state.results[c.id]={status:'合格',detail,ms:Math.round(performance.now()-t)}}
   catch(e){state.results[c.id]={status:signal.aborted?'中断':'失敗',detail:String(e?.message||e).slice(0,450),ms:Math.round(performance.now()-t)}}
   show();await tick();
  }
  state.status=signal.aborted?'中断':'終了';
 }finally{controller=null;$('start').disabled=false;$('stop').disabled=true;state.at=now();show()}
};
$('stop').onclick=()=>{controller?.abort();state.status='中断要求（現在の処理終了待ち）';show()};
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText($('report').value);$('copyStatus').textContent='コピーしました。チャットに貼り付けてください。'}catch{$('report').focus();$('report').select();$('copyStatus').textContent='自動コピーできない場合は選択範囲をコピーしてください。'}};
$('clear').onclick=()=>{if(controller||optionalBusy)return;state.optional='';state.results={};state.manual={};state.note='';state.status='未実施';state.at='';for(const k of Object.keys(names))$(k).value='未確認';$('note').value='';show()};
if(state.status==='実行中'||state.status.startsWith('中断要求')){state.status='前回途中で終了';for(const r of Object.values(state.results))if(r.status==='実行中'){r.status='中断';r.detail='再読み込みまたはタブ終了'}}
show();

$('optionalFile').onchange=async()=>{
 const file=$('optionalFile').files?.[0];$('optionalFile').value='';if(!file||controller||optionalBusy)return;
 optionalBusy=true;state.optional='確認中…';show();let b;
 try{let sliceBytes=0,reads=0;const tracked={size:file.size,name:file.name,lastModified:file.lastModified,slice(a,z){sliceBytes+=Math.max(0,Math.min(file.size,z??file.size)-a);return file.slice(a,z)}};
  const t=performance.now();b=await openVolume(tracked,{onRead:()=>reads++});if(reads!==1)throw Error('巻全体の本文が先読みされています。');
  const init=sliceBytes,openMs=Math.round(performance.now()-t);
  if(b.kind==='volume-manga'){for(const i of new Set([0,Math.floor(b.total/2),b.total-1])){const p=b.pages[i],bytes=await p.read(),h=inspectHeader(p.path,bytes);await decode(new Blob([bytes],{type:'image/'+h.type}),h.width,h.height)}}
  else for(const i of new Set([0,Math.floor(b.parts.length/2),b.parts.length-1]))await b.loadPart(i);
  state.optional='合格／'+(file.size/1048576).toFixed(1)+' MiB／初期読み込み '+(init/1024).toFixed(1)+' KiB・'+openMs+' ms／先頭・中間・末尾取得 OK';
 }catch(e){state.optional='失敗：'+String(e?.message||e).slice(0,450)}finally{await b?.close();optionalBusy=false;state.at=now();show()}
};
