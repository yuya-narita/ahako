import {createDemoCheckout} from './purchase-sandbox.mjs?v=0308';
import {unitLabel,isCopyMode} from './sales.mjs?v=0308';
const $=id=>document.getElementById(id);let api=createDemoCheckout(),pending=null;const reader='demo-reader';
const current=()=>$('demoProduct').value;
for(const offer of api.list()){const opt=document.createElement('option');opt.value=offer.productId;opt.textContent=offer.label;$('demoProduct').append(opt)}
function refresh(){
 const offer=api.list().find(x=>x.productId===current()),owned=api.owned(current(),reader),copy=isCopyMode(offer.mode),reread=copy&&offer.trial.kind==='first_read'&&api.finished(current(),reader)&&!owned;$('demoTitle').textContent=offer.label;$('demoPrice').textContent=offer.mode==='my_copy_reader'?'MY COPY 100円〜（模擬）':offer.amount.toLocaleString('ja-JP')+'円（模擬）';
 $('demoTrial').textContent=copy?(offer.trial.kind==='first_read'?'初読は最後まで無料・再読はMY COPY':'最後まで無料・何度でも閲覧可能'):offer.trial.kind==='none'?'試し読みなし':'先頭 '+offer.trial.count+' '+unitLabel[offer.trial.unit]+'を無料で試し読み';
 $('demoReaderPriceField').hidden=offer.mode!=='my_copy_reader'||owned;$('demoPreview').textContent=copy?(reread?'冒頭を再読':'無料で読む'):'試し読み';$('demoPreview').disabled=!copy&&offer.trial.kind==='none';$('demoPreview').hidden=owned;
 $('demoBuy').textContent=copy?'MY COPYを模擬購入':'模擬購入';$('demoBuy').hidden=owned;$('demoRead').hidden=!owned;$('demoStatus').textContent=owned?'模擬購入済み':reread?'読了済み・全文の再読はMY COPY':'未購入';$('demoConfirm').hidden=true;pending=null;
}
function render(units,scope){$('demoReader').hidden=false;const titles={paid:'購入後の本文（見本）',full:'無料閲覧（見本）',reread:'再読できる冒頭（見本）',preview:'試し読み（見本）'};$('demoReaderTitle').textContent=titles[scope];$('demoUnits').replaceChildren();for(const unit of units){const article=document.createElement('article');article.className='demo-page';const h=document.createElement('strong');h.textContent=unit.label;const p=document.createElement('p');p.textContent=unit.text;article.append(h,p);$('demoUnits').append(article)}
 $('demoGate').textContent=scope==='paid'?'作品の終わり':scope==='full'?'作品の終わり。読了を押して次回の閲覧を確認できます。':scope==='reread'?'全文を読み返すにはMY COPYが必要です。':'ここまで無料。続きは通常購入（模擬）で読めます。';$('demoFinish').hidden=scope!=='full';
}
function action(fn){try{fn()}catch(e){$('demoStatus').textContent=e.message}}
$('demoProduct').onchange=()=>{refresh();$('demoReader').hidden=true;$('demoUnits').replaceChildren()};
$('demoPreview').onclick=()=>action(()=>{const offer=api.list().find(x=>x.productId===current());if(isCopyMode(offer.mode)){const r=api.openFree(current(),reader);render(r.units,r.scope)}else render(api.preview(current()),'preview')});
$('demoFinish').onclick=()=>action(()=>{api.finishFree(current(),reader);refresh();$('demoReader').hidden=true;$('demoUnits').replaceChildren()});
$('demoBuy').onclick=()=>action(()=>{const offer=api.list().find(x=>x.productId===current()),raw=$('demoReaderPrice').value.trim();if(offer.mode==='my_copy_reader'&&!/^\d{1,6}$/.test(raw))throw Error('読者価格を確認してください');pending=api.begin(current(),reader,offer.mode==='my_copy_reader'?Number(raw):undefined);$('demoOrder').textContent=pending.label+' ／ '+pending.amount.toLocaleString('ja-JP')+'円（実際の請求はありません）';$('demoConfirm').hidden=false});
$('demoPay').onclick=()=>action(()=>{if(!pending)return;const order=api.complete(pending.orderId,reader);refresh();render(api.read(order.productId,reader),'paid')});
$('demoCancel').onclick=()=>{pending=null;$('demoConfirm').hidden=true};
$('demoRead').onclick=()=>action(()=>render(api.read(current(),reader),'paid'));
$('demoReset').onclick=()=>{api=createDemoCheckout();$('demoReaderPrice').value='100';refresh();$('demoReader').hidden=true;$('demoUnits').replaceChildren()};
refresh();
