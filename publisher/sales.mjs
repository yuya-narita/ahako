// AH-03-07: local purchase and MY COPY policy only. Never use browser drafts as commerce authority.
import {priceFor,priceLimits} from './pricing.mjs?v=0311';
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const exact=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
export const unitLabel=Object.freeze({entry:'収録話・作品',page:'ページ',scene:'Scene',block:'本文ブロック',second:'秒'});
export const formatUnit=Object.freeze({novel:'block',manga:'page','dive-comic':'page','fixed-layout':'page',scene:'scene',audiobook:'second'});
export function trialSpec(s,editionId){
 const r=s.registry,e=r.editions.find(e=>e.id===editionId);if(!e)return {unit:null,total:null};
 if(e.target.type==='volume'){
  const p=(s.plans||[]).find(p=>p.editionId===editionId);
  return {unit:'entry',total:p?.entries.length||0};
 }
 const w=e.target.type==='work'?r.works.find(w=>w.id===e.target.id):r.works.find(w=>w.id===r.episodes.find(ep=>ep.id===e.target.id)?.workId);
 const b=r.bibliographies.find(b=>b.id===e.bibliographyId)?.data?.contentType;
 const fallback=r.bibliographies.find(b=>b.id===w?.bibliographyId)?.data?.contentType;
 return {unit:formatUnit[b]||formatUnit[fallback]||null,total:null};
}
export const copyModes=Object.freeze(['my_copy','my_copy_author','my_copy_reader']);
export const isCopyMode=mode=>copyModes.includes(mode);
export const fixedCopyPrice=mode=>mode==='my_copy'||mode==='my_copy_reader';
export const saleLabels=Object.freeze({purchase:'通常購入',my_copy:'MY COPY・100円固定',my_copy_author:'MY COPY・作者価格',my_copy_reader:'MY COPY・読者価格'});
function validPolicy(p,version=5){
 if(version>=5&&exact(p,['mode','trial'])&&isCopyMode(p.mode))return exact(p.trial,['kind'])&&(p.trial.kind==='full'||p.trial.kind==='first_read'&&p.mode!=='my_copy_reader');
 return exact(p,['mode','trial'])&&p.mode==='purchase'&&(exact(p.trial,['kind'])&&p.trial.kind==='none'||exact(p.trial,['kind','unit','count'])&&p.trial.kind==='prefix'&&Object.hasOwn(unitLabel,p.trial.unit)&&Number.isSafeInteger(p.trial.count)&&p.trial.count>=1&&p.trial.count<=100000);
}
export function saleInput(mode,trialMode,unit,raw){
 if(mode==='unset')return null;
 if(isCopyMode(mode)){const p={mode,trial:{kind:trialMode}};check(validPolicy(p),'MY COPYの読書条件を確認してください');return p}
 check(mode==='purchase','販売方式を確認してください');
 if(trialMode==='none')return {mode:'purchase',trial:{kind:'none'}};
 check(trialMode==='prefix'&&Object.hasOwn(unitLabel,unit)&&typeof raw==='string'&&/^\d{1,6}$/.test(raw.trim()),'試し読みの範囲を確認してください');
 const p={mode:'purchase',trial:{kind:'prefix',unit,count:Number(raw.trim())}};check(validPolicy(p),'試し読みは1〜100,000の整数です');return p;
}
export function saleFor(s,id){const p=(s.sales||[]).find(x=>x.productId===id);return p?{mode:p.mode,trial:structuredClone(p.trial)}:null}
export function saleText(p,reference=false){if(reference)return '販売方式未取得';if(!p)return '販売方式未設定';if(isCopyMode(p.mode))return saleLabels[p.mode]+'・'+(p.trial.kind==='first_read'?'初読無料':'何度でも無料閲覧');return '通常購入・'+(p.trial.kind==='none'?'試読なし':'試読 '+p.trial.count+' '+unitLabel[p.trial.unit])}
export function offerPriceText(price,sale,reference=false){
 if(reference)return '現行価格未取得';if(sale?.mode==='my_copy_reader')return '100円〜（読者が決定）';if(!price)return '価格未設定';return price.amount===0?'無料予定':price.amount.toLocaleString('ja-JP')+'円（予定）';
}
export function validateSales(s){
 const ids=new Set(s.drafts.map(d=>d.productId)),seen=new Set();check(Array.isArray(s.sales),'販売設定台帳が不正です');
 for(const p of s.sales){check(exact(p,['productId','mode','trial'])&&ids.has(p.productId)&&!seen.has(p.productId)&&validPolicy({mode:p.mode,trial:p.trial},s.version)&&(!fixedCopyPrice(p.mode)||priceFor(s,p.productId)?.amount===100),'販売設定データが不正です');seen.add(p.productId)}
 return s;
}
export function writeDraftSale(s,id,p){
 const product=s.registry.products.find(p=>p.id===id);check([5,6].includes(s.version)&&product&&s.drafts.some(d=>d.productId===id)&&!s.trash.includes(id),'参照商品・削除済み商品は販売設定を変更できません');
 check(p===null||validPolicy(p),'販売設定を確認してください');
 if(p&&fixedCopyPrice(p.mode))check(priceFor(s,id)?.amount===100,'MY COPY固定額・読者価格の下限は100円です');
 if(p?.trial.kind==='prefix'){
  const spec=trialSpec(s,product.editionId),t=p.trial;
  check(t.unit===spec.unit,'試し読み単位が作品形式と一致しません');
  check(spec.total===null||t.count<spec.total,'巻・合本の試し読みは収録数未満にしてください（収録案を先に設定）');
 }
 s.sales=s.sales.filter(p=>p.productId!==id);if(p)s.sales.push({productId:id,...structuredClone(p)});
 return validateSales(s);
}
// Draft readiness is not a publication permission. Actual verified manuscript counts are required later.
export function purchaseReadiness(s,id){
 const product=s.registry.products.find(x=>x.id===id),draft=s.drafts.find(d=>d.productId===id),p=saleFor(s,id),price=priceFor(s,id);
 if(!product||!draft)return {ok:false,reason:'参照商品・未登録'};
 if((s.trash||[]).includes(id)||draft.state!=='draft')return {ok:false,reason:'保管・削除済み'};
 if(!p)return {ok:false,reason:'販売方式未設定'};
 if(!price||price.amount<priceLimits.minimum||fixedCopyPrice(p.mode)&&price.amount!==100)return {ok:false,reason:'有料価格を設定してください'};
 const spec=trialSpec(s,product.editionId);
 if(spec.total===0)return {ok:false,reason:'収録案がありません'};
 if(p.trial.kind==='prefix'&&(p.trial.unit!==spec.unit||spec.total!==null&&p.trial.count>=spec.total))return {ok:false,reason:'試し読み範囲を再設定してください'};
 return {ok:true,reason:'設定済み（実原稿・公開・決済未接続）',needsManuscript:true};
}
