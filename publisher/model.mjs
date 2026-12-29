// AH-03-01: local catalog drafts only. No production mutation or authorization.
import {emptyRegistry,validateRegistry,addRecord,assertCompatibleEvolution,resolveProduct} from './shared/ahako-publication-registry.mjs';
import {bibliographyFromInput} from './shared/ahako-bibliography.mjs';
import {normalizeTag} from './shared/ahako-language.mjs';
import {upgrade,isTrashed,validateMeta,blockedIds} from './draft-meta.mjs?v=0312';
import {priceFor,validatePrices,writeDraftPrice} from './pricing.mjs?v=0312';
import {saleFor,validateSales,writeDraftSale} from './sales.mjs?v=0312';
import {issueLimitFor,validateIssueLimits,writeIssueLimit} from './issue-limit.mjs?v=0312';
const clone=structuredClone;
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
function label(v,max=200,required=true){check(typeof v==='string','文字列を入力してください');v=v.trim();check((!required||v.length)&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v),'入力が空か長すぎます（最大 '+max+' 文字）');return v}
export const empty=()=>({format:'ahako-product-drafts',version:6,registry:emptyRegistry(),drafts:[],trash:[],plans:[],covers:[],prices:[],sales:[],issueLimits:[]});
export function validate(s){
 check((s?.version===1&&exact(s,['format','version','registry','drafts'])||s?.version===2&&exact(s,['format','version','registry','drafts','trash','plans','covers'])||s?.version===3&&exact(s,['format','version','registry','drafts','trash','plans','covers','prices'])||[4,5].includes(s?.version)&&exact(s,['format','version','registry','drafts','trash','plans','covers','prices','sales'])||s?.version===6&&exact(s,['format','version','registry','drafts','trash','plans','covers','prices','sales','issueLimits']))&&s.format==='ahako-product-drafts'&&Array.isArray(s.drafts),'商品下書き台帳ではありません');
 validateRegistry(s.registry);const seen=new Set();
 for(const d of s.drafts){check(exact(d,['productId','state','note'])&&['draft','archived'].includes(d.state)&&typeof d.note==='string'&&d.note.length<=2000&&!seen.has(d.productId)&&s.registry.products.some(p=>p.id===d.productId),'下書き情報が不正です');seen.add(d.productId)}
 if(s.version>=2)validateMeta(s);if(s.version>=3)validatePrices(s);if(s.version>=4)validateSales(s);if(s.version>=6)validateIssueLimits(s);return s;
}
function add(s,type,data){const r=addRecord(s.registry,type,data);s.registry=r.registry;return r.id}
function targetLabel(r,e){
 const t=r[e.target.type==='work'?'works':e.target.type==='episode'?'episodes':'volumes'].find(x=>x.id===e.target.id);
 const title=id=>r.bibliographies.find(x=>x.id===id)?.data.title;
 const w=e.target.type==='episode'?r.works.find(x=>x.id===t.workId):e.target.type==='volume'&&t.scope?.type==='work'?r.works.find(x=>x.id===t.scope.id):null;
 const series=e.target.type==='volume'&&t.scope?.type==='series'?r.series.find(x=>x.id===t.scope.id):null;
 return [title((w||series)?.bibliographyId),e.target.type==='work'?title(t.bibliographyId)||t.id:t.label,e.kind!=='standard'?title(e.bibliographyId):'',e.label].filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).join(' / ');
}
export function editions(s){validate(s);return s.registry.editions.filter(e=>!isTrashed(s,e.target.id)).map(e=>({id:e.id,label:targetLabel(s.registry,e),kind:e.kind,type:e.target.type,targetId:e.target.id}))}
export function products(s){validate(s);return s.registry.products.filter(p=>!isTrashed(s,p.id)).map(p=>{const e=s.registry.editions.find(x=>x.id===p.editionId);const d=s.drafts.find(x=>x.productId===p.id);return {...p,target:targetLabel(s.registry,e),type:e.target.type,kind:e.kind,state:d?.state||'reference',note:d?.note||'',price:priceFor(s,p.id),sale:saleFor(s,p.id),issueLimit:issueLimitFor(s,p.id)}})}
function makeProduct(s,editionId,productLabel,note=''){
 const id=add(s,'product',{editionId,label:label(productLabel)});check(typeof note==='string'&&note.length<=2000,'メモは2000文字まで');s.drafts.push({productId:id,state:'draft',note});return id;
}
export function createProduct(before,input){
 validate(before);const s=clone(upgrade(before));let editionId=input.editionId;
 if(input.mode==='new'){
  const title=label(input.title),author=label(input.author,160,false);const lang=normalizeTag(input.language);check(lang.status==='valid'&&lang.tag,'言語コードを確認してください（例：ja、en、zh-Hant）');
  check(['scene','dive-comic','manga','novel','audiobook','fixed-layout'].includes(input.contentType),'作品形式を選択してください');
  const description=input.description||'';check(typeof description==='string'&&description.length<=2000,'説明は2000文字まで');
  const b=bibliographyFromInput({title,authorDisplay:author,description,contentType:input.contentType,language:{primary:lang.tag,declared:lang.tag==='und'||lang.tag==='zxx'||lang.tag==='mul'?[]:[lang.tag]}});
  const bibliographyId=add(s,'bibliography',{data:b});
  const workId=add(s,'work',{seriesId:null,bibliographyId});
  add(s,'content',{workId,episodeId:null,label:title});
  editionId=add(s,'edition',{target:{type:'work',id:workId},kind:'standard',label:'通常版',bibliographyId});
 }else check(input.mode==='existing'&&s.registry.editions.some(e=>e.id===editionId&&!isTrashed(s,e.target.id)),'既存の版を選んでください');
 const productId=makeProduct(s,editionId,input.productLabel,input.note||'');
 if(input.price!==undefined)writeDraftPrice(s,productId,input.price);
 if(input.sale!==undefined)writeDraftSale(s,productId,input.sale);
 if(input.issueLimit!==undefined)writeIssueLimit(s,productId,input.issueLimit);
 assertCompatibleEvolution(before.registry,s.registry);validate(s);return {state:s,productId};
}
// AH-03-11: create a separate local draft from the saved source, without
// copying sale terms, ownership, serial numbers or manuscript bytes.
export function createRevisionProduct(before,sourceProductId){
 validate(before);const s=clone(upgrade(before)),p=s.registry.products.find(p=>p.id===sourceProductId);
 check(p&&s.drafts.some(d=>d.productId===p.id)&&!isTrashed(s,p.id),'改訂元は編集可能な下書き商品を選択してください');
 const original=s.registry.editions.find(e=>e.id===p.editionId);
 check(!isTrashed(s,original.target.id)&&!blockedIds(s).has(original.target.id),'参照作品は改訂できません');
 let n=1;while(s.registry.editions.some(e=>e.target.id===original.target.id&&e.target.type===original.target.type&&e.label==='改訂版 '+n))n++;
 const editionId=add(s,'edition',{target:clone(original.target),kind:'revised',label:'改訂版 '+n,bibliographyId:original.bibliographyId});
 const productId=makeProduct(s,editionId,label(p.label.slice(0,200-(' 改訂版 '+n).length)+' 改訂版 '+n), '');
 const plan=s.plans.find(x=>x.editionId===original.id);
 if(plan)s.plans.push({...clone(plan),editionId});
 assertCompatibleEvolution(before.registry,s.registry);validate(s);return {state:s,productId,editionId,sourceEditionId:original.id};
}
export function updateProduct(before,id,{productLabel,note,state,price,sale,issueLimit}){
 validate(before);const s=clone(upgrade(before)),d=s.drafts.find(x=>x.productId===id);check(d&&!isTrashed(s,id),'参照商品・削除済み商品は編集できません');
 check(['draft','archived'].includes(state)&&typeof note==='string'&&note.length<=2000,'入力が不正です');
 s.registry.products.find(p=>p.id===id).label=label(productLabel);Object.assign(d,{note,state});if(price!==undefined)writeDraftPrice(s,id,price);if(sale!==undefined)writeDraftSale(s,id,sale);if(issueLimit!==undefined)writeIssueLimit(s,id,issueLimit);assertCompatibleEvolution(before.registry,s.registry);return validate(s);
}
// Additions-only import. A conflicting ID (even label) requires explicit resolution elsewhere.
const canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':v!==null&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v);
export function importData(before,data){
 validate(before);const incoming=data?.format==='ahako-product-drafts'?upgrade(validate(data)):{registry:validateRegistry(data),drafts:[],trash:[],plans:[],covers:[],prices:[],sales:[],issueLimits:[]};
 const s=clone(upgrade(before));
 for(const k of Object.keys(s.registry).filter(k=>k!=='schemaVersion')){
  const key=k==='legacyPublications'?'publicationId':k==='legacySeries'?'legacySeriesId':'id';
  const map=new Map(s.registry[k].map(r=>[r[key],r]));
  for(const row of incoming.registry[k]){const existing=map.get(row[key]);if(existing){check(canonical(existing)===canonical(row),'同じIDに異なる内容があります。取り込みを中止しました：'+row[key]);}else{s.registry[k].push(clone(row));map.set(row[key],row)}}
 }
 for(const d of incoming.drafts){const found=s.drafts.find(x=>x.productId===d.productId);if(found)check(canonical(found)===canonical(d),'同じ下書きに異なる内容があります');else {check(!before.registry.products.some(p=>p.id===d.productId),'参照商品を編集可能な下書きに変更できません');s.drafts.push(clone(d))}}
 if(data?.format==='ahako-product-drafts'&&data.version>=2){const known=new Set(Object.values(before.registry).filter(Array.isArray).flat().map(x=>x.id).filter(Boolean));const incomingIds=new Set(Object.values(incoming.registry).filter(Array.isArray).flat().map(x=>x.id).filter(Boolean));for(const id of known)if(incomingIds.has(id))check(isTrashed(before,id)===isTrashed(incoming,id),'同じIDのごみ箱状態が異なります。取込を中止しました');}
 for(const id of incoming.trash)if(!s.trash.includes(id))s.trash.push(id);
 for(const [table,key] of [['plans','editionId'],['covers','digest']])for(const x of incoming[table]){const old=s[table].find(y=>y[key]===x[key]);if(old)check(canonical(old)===canonical(x),'同じ収録案・表紙IDの内容が異なります');else s[table].push(clone(x))}
 if(data?.format==='ahako-product-drafts'&&data.version>=3){const known=new Set(before.registry.products.map(p=>p.id));for(const p of incoming.registry.products)if(known.has(p.id))check(canonical(priceFor(before,p.id))===canonical(priceFor(incoming,p.id)),'同じ商品IDの予定価格が異なります。取込を中止しました');}
 for(const x of incoming.prices||[]){const old=s.prices.find(y=>y.productId===x.productId);if(old)check(canonical(old)===canonical(x),'同じ商品IDの予定価格が異なります');else s.prices.push(clone(x))}
 if(data?.format==='ahako-product-drafts'&&data.version>=4){const known=new Set(before.registry.products.map(p=>p.id));for(const p of incoming.registry.products)if(known.has(p.id))check(canonical(saleFor(before,p.id))===canonical(saleFor(incoming,p.id)),'同じ商品IDの販売設定が異なります。取込を中止しました');}
 for(const x of incoming.sales||[]){const old=s.sales.find(y=>y.productId===x.productId);if(old)check(canonical(old)===canonical(x),'同じ商品IDの販売設定が異なります');else s.sales.push(clone(x))}
 if(data?.format==='ahako-product-drafts'&&data.version>=6){const known=new Set(before.registry.products.map(p=>p.id));for(const p of incoming.registry.products)if(known.has(p.id))check(issueLimitFor(before,p.id)===issueLimitFor(incoming,p.id),'同じ商品IDの発行数が異なります。取込を中止しました');}
 for(const x of incoming.issueLimits||[]){const old=s.issueLimits.find(y=>y.productId===x.productId);if(old)check(canonical(old)===canonical(x),'同じ商品IDの発行数が異なります');else s.issueLimits.push(clone(x))}
 assertCompatibleEvolution(before.registry,s.registry);return validate(s);
}
export function newSample(){
 // Fixed IDs avoid accidentally multiplying sample records on re-import.
 let i=1;const id=prefix=>'ah_'+prefix+'_'+(i++).toString(16).padStart(32,'0');const r=emptyRegistry();
 const b=id('bib'),w=id('wrk'),series=id('ser'),ep1=id('ep'),ep2=id('ep'),v=id('vol');
 r.bibliographies.push({id:b,data:bibliographyFromInput({title:'【見本】星を届ける郵便屋',authorDisplay:'あ箱テスト',contentType:'novel',language:{primary:'ja',declared:['ja']}})});
 r.series.push({id:series,bibliographyId:b});r.works.push({id:w,seriesId:series,bibliographyId:b});
 r.episodes.push({id:ep1,workId:w,label:'第1話',bibliographyId:null},{id:ep2,workId:w,label:'第2話',bibliographyId:null});
 r.volumes.push({id:v,scope:{type:'work',id:w},kind:'volume',label:'第1巻',bibliographyId:null});
 for(const [type,target,name] of [['episode',ep1,'第1話'],['episode',ep2,'第2話'],['volume',v,'第1巻']]){
  const e=id('ed');r.editions.push({id:e,target:{type,id:target},kind:'standard',label:'通常版',bibliographyId:null});
  if(type==='episode')r.contents.push({id:id('cnt'),workId:w,episodeId:target,label:name});
 }
 return validateRegistry(r);
}
