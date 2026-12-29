// AH-03-04. Local intended price, keyed by product ID, not work/edition ID.
// No checkout, authorization, sales mode, taxes, fee calculation or publication.
export const priceLimits=Object.freeze({currency:'JPY',minimum:100,maximum:100000,step:100});
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const exact=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const within=n=>Number.isSafeInteger(n)&&n>=priceLimits.minimum&&n<=priceLimits.maximum&&n%priceLimits.step===0;
function amountValid(n){return n===0||within(n)}
const message='予定価格は100〜100,000円（100円刻み）で入力してください。無料予定は別に選択できます。';
export function priceInput(mode,raw){
 if(mode==='unset')return null;
 if(mode==='free')return {currency:'JPY',amount:0};
 check(mode==='fixed'&&typeof raw==='string'&&/^\d{1,6}$/.test(raw.trim()),message);
 const amount=Number(raw.trim());check(within(amount),message);return {currency:'JPY',amount}
}
export function priceFor(s,productId){const p=(s.prices||[]).find(x=>x.productId===productId);return p?{currency:p.currency,amount:p.amount}:null}
export function priceText(price,reference=false){
 if(reference)return '現行価格未取得';
 if(!price)return '価格未設定';
 return price.amount===0?'無料予定':price.amount.toLocaleString('ja-JP')+'円（予定）'
}
export function validatePrices(s){
 check(Array.isArray(s.prices),'価格台帳が不正です');
 const ids=new Set(s.registry.products.map(p=>p.id)),drafts=new Set(s.drafts.map(d=>d.productId)),seen=new Set();
 for(const p of s.prices){check(exact(p,['productId','currency','amount'])&&ids.has(p.productId)&&drafts.has(p.productId)&&!seen.has(p.productId)&&p.currency==='JPY'&&amountValid(p.amount),'価格台帳の値または商品IDが不正です');seen.add(p.productId)}
 return s
}
// Receives a private working copy of a validated local envelope v5.
export function writeDraftPrice(s,productId,price){
 check([5,6].includes(s.version)&&s.registry.products.some(p=>p.id===productId)&&s.drafts.some(d=>d.productId===productId)&&!s.trash.includes(productId),'参照商品・削除済み商品の予定価格は変更できません');
 check(price===null||exact(price,['currency','amount'])&&price.currency==='JPY'&&amountValid(price.amount),message);
 s.prices=s.prices.filter(p=>p.productId!==productId);
 if(price)s.prices.push({productId,currency:price.currency,amount:price.amount});
 return validatePrices(s)
}
