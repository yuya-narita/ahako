import {createDemoCheckout} from './purchase-sandbox.mjs?v=0306';
import {unitLabel} from './sales.mjs?v=0306';
const $=id=>document.getElementById(id);let api=createDemoCheckout(),pending=null;const reader='demo-reader';
const current=()=>$('demoProduct').value;
for(const offer of api.list()){const opt=document.createElement('option');opt.value=offer.productId;opt.textContent=offer.label;$('demoProduct').append(opt)}
function refresh(){
 const offer=api.list().find(x=>x.productId===current()),owned=api.owned(current(),reader);$('demoTitle').textContent=offer.label;$('demoPrice').textContent=offer.amount.toLocaleString('ja-JP')+'円（模擬）';$('demoTrial').textContent=offer.trial.kind==='none'?'試し読みなし':'先頭 '+offer.trial.count+' '+unitLabel[offer.trial.unit]+'を無料で試し読み';
 $('demoPreview').disabled=offer.trial.kind==='none';$('demoBuy').hidden=owned;$('demoRead').hidden=!owned;$('demoStatus').textContent=owned?'模擬購入済み':'未購入';$('demoConfirm').hidden=true;pending=null;
}
function render(units,full){$('demoReader').hidden=false;$('demoReaderTitle').textContent=full?'購入後の本文（見本）':'試し読み（見本）';$('demoUnits').replaceChildren();for(const unit of units){const article=document.createElement('article');article.className='demo-page';const h=document.createElement('strong');h.textContent=unit.label;const p=document.createElement('p');p.textContent=unit.text;article.append(h,p);$('demoUnits').append(article)}$('demoGate').textContent=full?'作品の終わり':'ここまで無料。続きは通常購入（模擬）で読めます。'}
function action(fn){try{fn()}catch(e){$('demoStatus').textContent=e.message}}
$('demoProduct').onchange=()=>{refresh();$('demoReader').hidden=true;$('demoUnits').replaceChildren()};
$('demoPreview').onclick=()=>action(()=>render(api.preview(current()),false));
$('demoBuy').onclick=()=>action(()=>{pending=api.begin(current(),reader);$('demoOrder').textContent=pending.label+' ／ '+pending.amount.toLocaleString('ja-JP')+'円（実際の請求はありません）';$('demoConfirm').hidden=false});
$('demoPay').onclick=()=>action(()=>{if(!pending)return;const order=api.complete(pending.orderId,reader);refresh();render(api.read(order.productId,reader),true)});
$('demoCancel').onclick=()=>{pending=null;$('demoConfirm').hidden=true};
$('demoRead').onclick=()=>action(()=>render(api.read(current(),reader),true));
$('demoReset').onclick=()=>{api=createDemoCheckout();refresh();$('demoReader').hidden=true;$('demoUnits').replaceChildren()};
refresh();
