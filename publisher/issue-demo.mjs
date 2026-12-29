import {fixture} from './entitlement-fixture.mjs?v=0312';
const $=id=>document.getElementById(id);
const readers=['reader-a','reader-b','reader-c'],names=['読者 A','読者 B','読者 C'];
let f,busy=false,active=new Map(),history=[];
const note=t=>$('status').textContent=t;
const selected=()=>f.offers.find(o=>o.id===$('product').value);
const key=(r,o)=>r+'|'+o.id;
function render(){
 const o=selected(),r=$('reader').value,inv=f.service.inventory(o.productId),serial=f.service.serialFor(r,o.productId),pending=active.get(key(r,o))?.state==='pending';
 $('issued').textContent=inv.issued+' / '+inv.limit;$('reserved').textContent=inv.reserved;$('remaining').textContent=inv.remaining;$('progress').max=inv.limit;$('progress').value=inv.issued+inv.reserved;
 $('availability').textContent=inv.issued===inv.limit?'発行終了（売り切れ）':inv.remaining===0?'すべての残枠を決済手続き中':'購入可能：残り '+inv.remaining+'部';
 $('owner').textContent=serial?'発行番号 No.'+serial.number+' / '+serial.limit:pending?'決済待ち（番号はまだ未発行）':'未購入';
 $('reserve').disabled=busy||!!serial||pending||inv.remaining===0;
 $('pay').disabled=busy||!pending;$('cancel').disabled=busy||!pending;$('refund').disabled=busy||!serial;
 $('reader').disabled=$('product').disabled=$('reset').disabled=busy;
 $('history').replaceChildren();
 for(const h of history.filter(h=>h.offerId===o.id)){
  const li=document.createElement('li');li.textContent=names[readers.indexOf(h.reader)]+'：'+(h.state==='issued'?'No.'+h.serial+' 発行済み':h.state==='refunded'?'No.'+h.serial+' 返金済み（欠番）':h.state==='pending'?'決済待ち':'決済取消');$('history').append(li);
 }
}
async function operation(type){
 if(busy)return;const o=selected(),r=$('reader').value,k=key(r,o);busy=true;render();
 try{
  if(type==='reserve'){
   const id=f.order(o,r,{status:'pending'});
   const report=f.service.purchaseCheck(r,o.id);
   // The demo does not contain unacknowledged paid checkout. For overlapping
   // products, require the user to explicitly confirm via the browser.
   if(report.overlap&&!window.confirm('購入済みの収録話があります。'+o.amount+'円で別商品を購入しますか？')){f.orders.delete(id);note('購入手続きを中止しました。');return}
   const result=f.service.reserveCheckout(r,o.id,id,report.overlap?report.confirmationKey:null);
   if(!result.allowed){f.orders.delete(id);note('購入手続き不可：残枠または購入状況をご確認ください。');return}
   const h={reader:r,offerId:o.id,id,state:'pending'};active.set(k,h);history.push(h);note('1部を確保しました。別の読者に切り替えて残枠を確認できます。');
  }else{
   const h=active.get(k);if(!h)throw Error('MISSING_ORDER');
   if(type==='pay'){f.orders.get(h.id).status='paid';await f.service.grantPaidOrder(h.id);h.state='issued';h.serial=f.service.serialFor(r,o.productId).number;note('No.'+h.serial+' を発行しました。')}
   else if(type==='cancel'){f.orders.get(h.id).status='canceled';await f.service.cancelReservation(h.id);h.state='canceled';active.delete(k);note('確保枠を1部戻しました。')}
   else if(type==='refund'){f.refunds.set(h.id,{orderId:h.id,status:'fully_refunded'});await f.service.recordVerifiedRefund(h.id);h.state='refunded';active.delete(k);note('閲覧権限を取り消しました。発行済み番号と発行数は保持します。')}
  }
 }catch{note('処理できませんでした。見本をリセットしてください。')}
 finally{busy=false;render()}
}
async function init(){
 busy=true;for(const id of ['product','reader','reserve','pay','cancel','refund','reset'])$(id).disabled=true;
 try{f=await fixture({limited:true});active=new Map();history=[];$('product').replaceChildren();for(const o of f.offers.filter(o=>o.issueLimit)){const opt=document.createElement('option');opt.value=o.id;opt.textContent=o.label+' ／ '+o.issueLimit+'部限定';$('product').append(opt)}$('reader').value=readers[0];note('購入手続きへ進み、発行と取消を試してください。');busy=false;render()}catch{note('初期化できませんでした。再読み込みしてください。')}
}
for(const type of ['reserve','pay','cancel','refund'])$(type).addEventListener('click',()=>operation(type));
$('reader').addEventListener('change',render);$('product').addEventListener('change',render);$('reset').addEventListener('click',init);init();
