import {fixture} from './entitlement-fixture.mjs?v=0309';
const $=id=>document.getElementById(id);
let f,activeOrders=new Map(),busy=false,view=0,confirmKey=null;
function note(t){$('status').textContent=t}
function selected(){return f.offers.find(o=>o.id===$('product').value)}
function reader(){return $('reader').value}
function key(r,o){return r+'|'+o.id}
function clearConfirm(){confirmKey=null;$('confirmation').hidden=true}
function labelFor(id){return f.offers.find(o=>o.productId===id)?.label||'購入済み商品'}
const yen=n=>n.toLocaleString('ja-JP')+'円';
async function showBody(r,productId,rev){
 const token=++view;
 try{const result=await f.service.readFile(r,productId,rev,'body.txt');
  if(token!==view)return;
  $('body').textContent=result.allowed?labelFor(productId)+'： '+new TextDecoder().decode(result.bytes):'閲覧権限がありません';$('body').hidden=false;
 }catch{if(token===view)note('原稿の読み込みに失敗しました')}
}
function render(){
 view++;
 const o=selected(),r=reader(),report=f.service.purchaseCheck(r,o.id),owned=report.owned;
 $('summary').textContent=yen(o.amount)+' · '+(owned?'購入済み':'未購入');
 $('buy').textContent=report.overlap?'購入内容を確認':'模擬購入';
 $('buy').disabled=busy||owned||confirmKey!==null;$('refund').disabled=busy||!owned||!activeOrders.has(key(r,o));
 $('overlap').hidden=owned||!report.overlap;
 $('overlap').textContent=report.state==='all'?'全'+report.total+'話を別の商品から閲覧できます。この商品自体は未購入です。':report.overlap+' / '+report.total+'話を購入済みの別商品から閲覧できます。';
 $('estimate').hidden=owned||!report.estimate||!report.overlap;
 if(report.estimate)$('estimateText').textContent='定価 '+yen(report.amount)+' − 対象単話 '+yen(report.estimate.credit)+' ＝ '+yen(report.estimate.amount)+'（参考・実際の模擬購入は定価）';
 $('body').hidden=true;$('body').textContent='';
 $('entries').replaceChildren();$('owned').replaceChildren();
 for(const e of report.entries){
  const rev=e.revisionId,can=f.service.authorize(r,o.productId,rev).allowed;
  const row=document.createElement('div');row.className='entitlement-row';
  const title=document.createElement('strong');title.textContent=e.label+' · '+(can?'この商品で閲覧可能':e.sources.length?'別の商品で閲覧可能':'未購入');row.append(title);
  if(can){
   const button=document.createElement('button');button.type='button';button.textContent='読む';button.disabled=busy;button.addEventListener('click',()=>showBody(r,o.productId,rev));row.append(button);
  }else for(const src of e.sources){
   const button=document.createElement('button');button.type='button';button.textContent=labelFor(src.productId)+' から読む';button.disabled=busy;button.addEventListener('click',()=>showBody(r,src.productId,rev));row.append(button);
  }
  $('entries').append(row);
 }
 for(const p of f.offers){const li=document.createElement('li');li.textContent=p.label+'：'+(f.service.owns(r,p.productId)?'購入済み':'未購入');$('owned').append(li)}
}
async function operation(refund,confirmed=false){
 if(busy)return;const r=reader(),o=selected(),k=key(r,o);
 if(!refund){
  const approval=f.service.preparePurchase(r,o.id,confirmed?confirmKey:null);
  if(!approval.allowed){
   if(approval.reason==='OVERLAP_CONFIRMATION_REQUIRED'){
    confirmKey=approval.report.confirmationKey;$('confirmText').textContent='別商品で読める'+approval.report.overlap+'話を含みます。'+yen(approval.report.amount)+'でこの商品も購入しますか？';$('confirmation').hidden=false;render();return;
   }
   clearConfirm();note(approval.reason==='ALREADY_OWNED'?'この商品は購入済みです。':'購入状況が変わりました。再確認してください。');render();return;
  }
 }
 clearConfirm();busy=true;render();$('reader').disabled=$('product').disabled=$('reset').disabled=true;
 try{
  if(refund){const id=activeOrders.get(k);f.refunds.set(id,{orderId:id,status:'fully_refunded'});await f.service.recordVerifiedRefund(id);activeOrders.delete(k);note('模擬返金を完了しました。')}
  else{const id=f.order(o,r);await f.service.grantPaidOrder(id);activeOrders.set(k,id);note('模擬購入を完了しました（'+yen(o.amount)+'）。')}
 }catch{note('処理できませんでした。')}
 finally{busy=false;$('reader').disabled=$('product').disabled=$('reset').disabled=false;render()}
}
async function init(){
 clearConfirm();$('reader').disabled=$('product').disabled=$('reset').disabled=true;$('buy').disabled=$('refund').disabled=true;
 try{f=await fixture();activeOrders=new Map();$('product').replaceChildren();for(const o of f.offers){const opt=document.createElement('option');opt.value=o.id;opt.textContent=o.label;$('product').append(opt)}$('reader').value='reader-a';note('商品を選び、模擬購入を試してください。');$('reader').disabled=$('product').disabled=$('reset').disabled=false;render()}catch{note('見本の初期化に失敗しました。再読み込みしてください。')}
}
$('reader').addEventListener('change',()=>{clearConfirm();note('読者を変更しました。');render()});$('product').addEventListener('change',()=>{clearConfirm();note('商品を変更しました。');render()});$('buy').addEventListener('click',()=>operation(false));$('confirmBuy').addEventListener('click',()=>operation(false,true));$('cancelBuy').addEventListener('click',()=>{clearConfirm();note('購入を取り消しました。');render()});$('refund').addEventListener('click',()=>operation(true));$('reset').addEventListener('click',init);init();
