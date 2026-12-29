import {revisionExample} from './revision-example.mjs?v=0311';
const $=id=>document.getElementById(id);
let f,busy=false,token=0;
const note=t=>$('status').textContent=t;
const offer=()=>$('edition').value==='revised'?f.revised:f.original;
async function render(){
 const id=++token,o=offer(),r=$('reader').value;
 $('draft').disabled=busy||!!f.draft;$('publish').disabled=busy||!f.draft||!!f.revised;
 $('reader').disabled=$('edition').disabled=$('reset').disabled=busy;
 $('buy').disabled=true;$('entries').replaceChildren();$('body').hidden=true;
 if(!o){$('ownership').textContent='改訂版はまだ発売されていません。';return}
 const serial=f.f.service.serialFor(r,o.productId),inv=f.f.service.inventory(o.productId);
 $('ownership').textContent=serial?'購入済み・発行番号 No.'+serial.number+' / '+serial.limit:'未購入'+(inv.remaining===0?'・売り切れ':'');
 $('buy').disabled=busy||!!serial||inv.remaining===0;
 const plan=await f.plan(o);if(id!==token)return;
 for(const e of plan.entries){
  const b=document.createElement('button');b.type='button';b.textContent=e.label+' を読む';
  b.disabled=busy||!f.f.service.authorize(r,o.productId,e.revisionId).allowed;
  b.addEventListener('click',async()=>{const readToken=++token;try{const result=await f.f.service.readFile(r,o.productId,e.revisionId,e.entryPath);if(readToken===token){$('body').textContent=result.allowed?new TextDecoder().decode(result.bytes):'未購入';$('body').hidden=false}}catch{note('原稿の読み込みに失敗しました。')}});
  $('entries').append(b);
 }
}
async function action(type){
 if(busy)return;busy=true;await render();
 try{
  if(type==='draft'){
   const changes=await f.createDraft();$('changes').replaceChildren();
   for(const c of changes){const li=document.createElement('li');li.textContent=c.label+'：'+({revised:'原稿を変更',unchanged:'元の原稿を再利用',added:'追加',removed:'削除',reordered_or_metadata:'順序・目次変更'}[c.status]);$('changes').append(li)}
   $('releaseStatus').textContent='初版：固定済み ／ 改訂版：下書き';note('初版の収録内容は変更していません。');
  }else if(type==='publish'){await f.publish();$('releaseStatus').textContent='初版・改訂版：それぞれ固定済み';$('edition').value='revised';note('改訂版を模擬発売しました。初版の購入権限はそのままです。')}
  else {const o=offer(),r=$('reader').value,report=f.f.service.purchaseCheck(r,o.id);if(report.overlap&&!window.confirm('一部、別の購入商品と同じ原稿が含まれます。別商品として購入しますか？'))return;const serial=await f.buy(r,o);note('模擬購入完了：No.'+serial.number)}
 }catch{note('処理できませんでした。')}
 finally{busy=false;await render()}
}
async function init(){
 busy=true;for(const id of ['draft','publish','buy','reader','edition','reset'])$(id).disabled=true;
 try{f=await revisionExample();$('reader').value='reader-a';$('edition').value='original';$('changes').replaceChildren();$('releaseStatus').textContent='初版：収録3話を固定済み';note('まず読者Aで初版を購入し、第2話を読んでみてください。');busy=false;await render()}catch{note('初期化に失敗しました。再読み込みしてください。')}
}
for(const id of ['draft','publish','buy'])$(id).addEventListener('click',()=>action(id));$('reader').addEventListener('change',render);$('edition').addEventListener('change',render);$('reset').addEventListener('click',init);init();
