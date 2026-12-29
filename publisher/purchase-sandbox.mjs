// Synthetic reader sandbox ONLY. No network, payment provider, production access or real manuscripts.
// Public preview range is computed from a verified unit layout; an actual server must separately
// build/sanitize and serve preview-only assets. Never include a full protected manuscript in client JS.
import {unitLabel,isCopyMode,fixedCopyPrice} from './sales.mjs?v=0312';
import {priceLimits} from './pricing.mjs?v=0312';
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
export function resolveTrialRange(policy,layout){
 check(policy?.mode==='purchase'&&layout&&Object.hasOwn(unitLabel,layout.unit)&&Number.isSafeInteger(layout.total)&&layout.total>0,'実原稿の範囲を確認できません');
 if(policy.trial?.kind==='none')return {unit:layout.unit,start:0,end:0};
 const p=policy.trial;check(p?.kind==='prefix'&&p.unit===layout.unit&&Number.isSafeInteger(p.count)&&p.count>0&&p.count<layout.total,'試し読み範囲が実原稿と一致しません');
 return {unit:layout.unit,start:0,end:p.count};
}
export function quotePurchase(offer,readerAmount){
 const mode=offer?.policy?.mode;check(offer?.status==='active'&&(mode==='purchase'||isCopyMode(mode)),'購入できない商品です');
 const price=offer.price,validAmount=n=>Number.isSafeInteger(n)&&n>=priceLimits.minimum&&n<=priceLimits.maximum&&n%priceLimits.step===0;
 check(price?.currency===priceLimits.currency&&validAmount(price.amount)&&(!fixedCopyPrice(mode)||price.amount===100),'有効な販売価格がありません');
 if(mode==='purchase')resolveTrialRange(offer.policy,offer.layout);
 else check(offer.layout&&Object.hasOwn(unitLabel,offer.layout.unit)&&Number.isSafeInteger(offer.layout.total)&&offer.layout.total>0&&(offer.policy.trial?.kind==='full'||offer.policy.trial?.kind==='first_read'&&mode!=='my_copy_reader'),'MY COPY条件が無効です');
 let amount=price.amount;if(mode==='my_copy_reader'){check(typeof readerAmount==='number'&&validAmount(readerAmount),'読者価格は100円〜100,000円の100円刻みです');amount=readerAmount}
 return {productId:offer.productId,label:offer.label,currency:price.currency,amount,mode};
}
const fixtures=[
 {productId:'demo-single',label:'【見本】星の郵便屋 第1話',price:{currency:'JPY',amount:100},status:'active',policy:{mode:'purchase',trial:{kind:'prefix',unit:'page',count:2}},layout:{unit:'page',total:4},units:[
  {label:'1ページ',text:'夜明け前、郵便屋は小さな箱を受け取った。'},
  {label:'2ページ',text:'箱の隙間から、一筋の星明かりが漏れる。'},
  {label:'3ページ',text:'坂の上の灯台へ、郵便屋は走り始めた。'},
  {label:'4ページ',text:'最後の星が届くと、町の窓がひとつずつ灯った。'}]},
 {productId:'demo-volume',label:'【見本】星の郵便屋 第1巻',price:{currency:'JPY',amount:500},status:'active',policy:{mode:'purchase',trial:{kind:'prefix',unit:'entry',count:1}},layout:{unit:'entry',total:3},units:[
  {label:'第1話',text:'夜明けの配達。郵便屋は星を受け取った。'},
  {label:'第2話',text:'海辺の町。遠い灯台から手紙が届いた。'},
  {label:'第3話',text:'帰り道。最後の手紙を友達に渡した。'}]},
 {productId:'demo-no-preview',label:'【見本】星の郵便屋 特別商品',price:{currency:'JPY',amount:800},status:'active',policy:{mode:'purchase',trial:{kind:'none'}},layout:{unit:'entry',total:2},units:[
  {label:'特典1',text:'郵便屋の旅日記。'},
  {label:'特典2',text:'小さな星の秘密。'}]}
];
for(const [id,label,mode,amount,kind] of [
 ['demo-copy','【見本】星の郵便屋・MY COPY 100円','my_copy',100,'first_read'],
 ['demo-author','【見本】星の郵便屋・作者価格','my_copy_author',500,'full'],
 ['demo-reader','【見本】星の郵便屋・読者価格','my_copy_reader',100,'full']
])fixtures.push({productId:id,label,price:{currency:'JPY',amount},status:'active',policy:{mode,trial:{kind}},layout:structuredClone(fixtures[0].layout),units:structuredClone(fixtures[0].units)});
export function createDemoCheckout(){
 const data=new Map(fixtures.map(x=>[x.productId,structuredClone(x)])),orders=new Map(),paid=new Map(),completed=new Set(),opened=new Set();let nextId=0;
 const lookup=id=>{const x=data.get(id);check(x,'見本商品が見つかりません');return x};
 const key=(id,reader)=>JSON.stringify([id,reader]);
 const readerCheck=reader=>check(typeof reader==='string'&&reader.length>0,'模擬読者IDが必要です');
 return {
  list:()=>[...data.values()].map(x=>({...quotePurchase(x,x.policy.mode==='my_copy_reader'?100:undefined),trial:structuredClone(x.policy.trial),total:x.layout.total})),
  preview:id=>{const x=lookup(id),range=resolveTrialRange(x.policy,x.layout);return structuredClone(x.units.slice(range.start,range.end))},
  openFree:(id,reader)=>{readerCheck(reader);const x=lookup(id),k=key(id,reader);check(isCopyMode(x.policy.mode),'無料閲覧方式ではありません');
   const limited=x.policy.trial.kind==='first_read'&&completed.has(k)&&!paid.has(k);if(!limited)opened.add(k);
   return {scope:limited?'reread':'full',units:structuredClone(limited?x.units.slice(0,Math.max(0,Math.min(3,x.units.length-1))):x.units)}
  },
  finishFree:(id,reader)=>{readerCheck(reader);const x=lookup(id),k=key(id,reader);check(isCopyMode(x.policy.mode)&&opened.has(k),'先に全文を読んでください');completed.add(k);opened.delete(k);return true},
  finished:(id,reader)=>completed.has(key(id,reader)),
  begin:(id,reader,readerAmount)=>{readerCheck(reader);const x=lookup(id),k=key(id,reader);check(!paid.has(k),'購入済みです');const quote=quotePurchase(x,readerAmount);const old=[...orders.values()].find(o=>o.productId===id&&o.reader===reader&&o.amount===quote.amount);if(old)return structuredClone(old);
   const order={orderId:'demo-order-'+(++nextId),...quote,reader,state:'pending'};orders.set(order.orderId,order);return structuredClone(order)},
  // Simulated payment event, not a provider callback. Real implementation must verify payment
  // independently and grant rights server-side in AH-03-08 / AH-03-13.
  complete:(orderId,reader)=>{readerCheck(reader);const o=orders.get(orderId);check(o&&o.reader===reader,'模擬注文が見つかりません');const k=key(o.productId,reader);check(!paid.has(k)||paid.get(k)===o.orderId,'既に購入済みの別注文です');if(!paid.has(k))paid.set(k,o.orderId);o.state='paid';return structuredClone(o)},
  owned:(id,reader)=>paid.has(key(id,reader)),
  read:(id,reader)=>{readerCheck(reader);check(paid.has(key(id,reader)),'購入が必要です');return structuredClone(lookup(id).units)}
 }
}
