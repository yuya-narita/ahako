import {fixture} from './entitlement-fixture.mjs?v=0308';
const $=id=>document.getElementById(id);
let f,activeOrders=new Map(),busy=false,view=0;
function note(t){$('status').textContent=t}
function selected(){return f.offers.find(o=>o.id===$('product').value)}
function reader(){return $('reader').value}
function key(r,o){return r+'|'+o.id}
function render(){
 view++;
 const o=selected(),r=reader(),owned=f.service.owns(r,o.productId);
 $('summary').textContent=o.amount+'円 · '+(owned?'購入済み':'未購入');
 $('buy').disabled=busy||owned;$('refund').disabled=busy||!owned||!activeOrders.has(key(r,o));
 $('body').hidden=true;$('body').textContent='';
 $('entries').replaceChildren();$('owned').replaceChildren();
 for(let i=0;i<o.count;i++){
  const rev=f.revisions[i],can=f.service.authorize(r,o.productId,rev).allowed;
  const button=document.createElement('button');button.type='button';button.className='demo-link';button.textContent='第'+(i+1)+'話 · '+(can?'読む':'未購入（読めません）');button.disabled=!can||busy;
  button.addEventListener('click',async()=>{const token=++view;try{const result=await f.service.readFile(r,o.productId,rev,'body.txt');if(token!==view)return;$('body').textContent=result.allowed?new TextDecoder().decode(result.bytes):'閲覧権限がありません';$('body').hidden=false}catch{if(token===view)note('原稿の読み込みに失敗しました')}});
  $('entries').append(button);
 }
 for(const p of f.offers){const li=document.createElement('li');li.textContent=p.label+'：'+(f.service.owns(r,p.productId)?'購入済み':'未購入');$('owned').append(li)}
}
async function operation(refund){
 if(busy)return;const r=reader(),o=selected(),k=key(r,o);
 busy=true;render();$('reader').disabled=$('product').disabled=$('reset').disabled=true;
 try{
  if(refund){const id=activeOrders.get(k);f.refunds.set(id,{orderId:id,status:'fully_refunded'});await f.service.recordVerifiedRefund(id);activeOrders.delete(k);note('模擬返金を完了しました。')}
  else{const id=f.order(o,r);await f.service.grantPaidOrder(id);activeOrders.set(k,id);note('模擬購入を完了しました。')}
 }catch{note('処理できませんでした。')}
 finally{busy=false;$('reader').disabled=$('product').disabled=$('reset').disabled=false;render()}
}
async function init(){
 $('reader').disabled=$('product').disabled=$('reset').disabled=true;$('buy').disabled=$('refund').disabled=true;
 try{f=await fixture();activeOrders=new Map();$('product').replaceChildren();for(const o of f.offers){const opt=document.createElement('option');opt.value=o.id;opt.textContent=o.label;$('product').append(opt)}$('reader').value='reader-a';note('商品を選び、模擬購入を試してください。');$('reader').disabled=$('product').disabled=$('reset').disabled=false;render()}catch{note('見本の初期化に失敗しました。再読み込みしてください。')}
}
$('reader').addEventListener('change',()=>{note('読者を変更しました。');render()});$('product').addEventListener('change',()=>{note('商品を変更しました。');render()});$('buy').addEventListener('click',()=>operation(false));$('refund').addEventListener('click',()=>operation(true));$('reset').addEventListener('click',init);init();
