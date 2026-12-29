// Synthetic reader sandbox ONLY. No network, payment provider, production access or real manuscripts.
// Public preview range is computed from a verified unit layout; an actual server must separately
// build/sanitize and serve preview-only assets. Never include a full protected manuscript in client JS.
import {unitLabel} from './sales.mjs?v=0306';
import {priceLimits} from './pricing.mjs?v=0306';
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
export function resolveTrialRange(policy,layout){
 check(policy?.mode==='purchase'&&layout&&Object.hasOwn(unitLabel,layout.unit)&&Number.isSafeInteger(layout.total)&&layout.total>0,'実原稿の範囲を確認できません');
 if(policy.trial?.kind==='none')return {unit:layout.unit,start:0,end:0};
 const p=policy.trial;check(p?.kind==='prefix'&&p.unit===layout.unit&&Number.isSafeInteger(p.count)&&p.count>0&&p.count<layout.total,'試し読み範囲が実原稿と一致しません');
 return {unit:layout.unit,start:0,end:p.count};
}
export function quotePurchase(offer){
 check(offer?.status==='active'&&offer.policy?.mode==='purchase','通常購入できない商品です');
 const price=offer.price;check(price?.currency===priceLimits.currency&&Number.isSafeInteger(price.amount)&&price.amount>=priceLimits.minimum&&price.amount<=priceLimits.maximum&&price.amount%priceLimits.step===0,'有効な販売価格がありません');
 resolveTrialRange(offer.policy,offer.layout);
 return {productId:offer.productId,label:offer.label,currency:price.currency,amount:price.amount};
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
export function createDemoCheckout(){
 const data=new Map(fixtures.map(x=>[x.productId,structuredClone(x)])),orders=new Map(),paid=new Map();let nextId=0;
 const lookup=id=>{const x=data.get(id);check(x,'見本商品が見つかりません');return x};
 const key=(id,reader)=>JSON.stringify([id,reader]);
 const readerCheck=reader=>check(typeof reader==='string'&&reader.length>0,'模擬読者IDが必要です');
 return {
  list:()=>[...data.values()].map(x=>({...quotePurchase(x),trial:structuredClone(x.policy.trial),total:x.layout.total})),
  preview:id=>{const x=lookup(id),range=resolveTrialRange(x.policy,x.layout);return structuredClone(x.units.slice(range.start,range.end))},
  begin:(id,reader)=>{readerCheck(reader);const x=lookup(id),k=key(id,reader);check(!paid.has(k),'購入済みです');const old=[...orders.values()].find(o=>o.productId===id&&o.reader===reader);if(old)return structuredClone(old);
   const order={orderId:'demo-order-'+(++nextId),...quotePurchase(x),reader,state:'pending'};orders.set(order.orderId,order);return structuredClone(order)},
  // Simulated payment event, not a provider callback. Real implementation must verify payment
  // independently and grant rights server-side in AH-03-08 / AH-03-13.
  complete:(orderId,reader)=>{readerCheck(reader);const o=orders.get(orderId);check(o&&o.reader===reader,'模擬注文が見つかりません');const k=key(o.productId,reader);if(!paid.has(k))paid.set(k,o.orderId);o.state='paid';return structuredClone(o)},
  owned:(id,reader)=>paid.has(key(id,reader)),
  read:(id,reader)=>{readerCheck(reader);check(paid.has(key(id,reader)),'購入が必要です');return structuredClone(lookup(id).units)}
 }
}
