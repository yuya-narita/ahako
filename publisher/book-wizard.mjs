// AH-03-UI-03: compose existing domain operations without writing any intermediate state.
import {validate,createProduct,updateProduct,products} from './model.mjs?v=0312';
import {catalog,saveEntity} from './catalog.mjs?v=0312';
import {blockedIds,isTrashed,standardEdition,planFor,savePlan,contentChoices} from './draft-meta.mjs?v=0312';
import {editionContents} from './assortment.mjs?v=0312';
import {priceInput} from './pricing.mjs';
import {trialSpec,saleInput,fixedCopyPrice,purchaseReadiness} from './sales.mjs?v=0312';
import {issueInput} from './issue-limit.mjs?v=0312';
const check=(cond,msg)=>{if(!cond)throw Error(msg)};
const volumeKinds=['volume','anthology','magazine'];
export function wizardWorks(s){return catalog(s).works.filter(w=>!w.locked)}
export function wizardTargets(s,workId){
 const w=wizardWorks(s).find(x=>x.id===workId);check(w,'編集できる作品を選んでください');
 const data=catalog(s),r=s.registry,used=new Set(r.products.map(p=>p.editionId)),blocked=blockedIds(s);
 const episodes=data.episodes.filter(e=>e.workId===workId);
 const options=[];
 for(const t of [...episodes.map(e=>({type:'episode',id:e.id,title:e.title})),...(!episodes.length?[{type:'work',id:workId,title:w.title}]:[])]){
  const e=r.editions.find(e=>e.target.type===t.type&&e.target.id===t.id&&e.kind==='standard');
  if(e&&!blocked.has(t.id)&&!used.has(e.id))options.push({...t,editionId:e.id});
 }
 for(const v of data.volumes.filter(v=>v.scope?.type==='work'&&v.scope.id===workId&&!v.locked)){
  const e=standardEdition(s,v.id);if(e&&!used.has(e.id))options.push({type:'volume',id:v.id,title:v.title,kind:v.kind,editionId:e.id})
 }
 return options;
}
export function wizardContentChoices(s,workId){
 const w=wizardWorks(s).find(x=>x.id===workId);check(w,'編集できる作品を選んでください');
 const eps=catalog(s).episodes.filter(e=>e.workId===workId),r=s.registry;
 const blocked=blockedIds(s);return r.contents.filter(c=>c.workId===workId&&!isTrashed(s,c.episodeId)&&!blocked.has(c.episodeId)&&(c.episodeId||!eps.length)).map(c=>({id:c.id,label:eps.find(e=>e.id===c.episodeId)?.title||w.title,number:eps.find(e=>e.id===c.episodeId)?.number||0})).sort((a,b)=>a.number-b.number)
}
export function wizardEditInfo(s,productId){
 const p=products(s).find(p=>p.id===productId),r=s.registry,e=r.editions.find(e=>e.id===p?.editionId);
 check(p&&p.state!=='reference'&&e&&!blockedIds(s).has(e.target.id),'参照商品は詳細画面で確認してください');
 const v=e.target.type==='volume'?r.volumes.find(v=>v.id===e.target.id):null;
 const c=editionContents(s,e.id),workId=e.target.type==='work'?e.target.id:e.target.type==='episode'?r.episodes.find(x=>x.id===e.target.id)?.workId:v?.scope?.type==='work'?v.scope.id:null;
 const w=wizardWorks(s).find(w=>w.id===workId);
 check(w,'複数作品・シリーズの本は従来の詳細編集を利用してください');
 const plan=v?planFor(s,v.id,e.id):null;
 return {p,e,v,w,c,plan,canChangePlan:!!v&&['standard','revised'].includes(e.kind)&&r.products.filter(p=>p.editionId===e.id).length===1};
}
export function wizardBuild(before,d){
 validate(before);const work=wizardWorks(before).find(w=>w.id===d.workId);check(work,'編集できる作品を選んでください');
 let state=before,editionId,productId=d.productId||null,info=null,volumeId=null;
 if(productId){
  info=wizardEditInfo(before,productId);check(info.w.id===work.id,'作品を変更できません');editionId=info.e.id;volumeId=info.v?.id;
  if(info.canChangePlan)state=savePlan(state,volumeId,d.entries,d.cover,editionId);
 }else if(d.kind==='new-volume'){
  check(volumeKinds.includes(d.volumeKind),'本の種類を選択してください');
  // Include trash in the duplicate guard so the user can restore the old volume.
  check(!before.registry.volumes.some(v=>v.scope?.type==='work'&&v.scope.id===work.id&&v.kind===d.volumeKind&&v.label===d.volumeName.trim()),'同じ巻名があります。登録済みの巻またはごみ箱を確認してください');
  const result=saveEntity(state,'volume',{kind:d.volumeKind,scopeType:'work',scopeId:work.id,title:d.volumeName});state=result.state;volumeId=result.id;editionId=standardEdition(state,volumeId).id;state=savePlan(state,volumeId,d.entries,d.cover,editionId);
 }else{
  const t=wizardTargets(before,work.id).find(t=>t.editionId===d.editionId);check(t,'登録済み・削除済み・対象外の本です。既存の本またはごみ箱を確認してください');
  editionId=t.editionId;if(t.type==='volume'){volumeId=t.id;state=savePlan(state,volumeId,d.entries,d.cover,editionId)}
 }
 const c=editionContents(state,editionId);
 // Empty existing draft may still be updated for cleanup; new books must have content.
 check(productId||c.rows.length,'収録する話・作品を選択してください');
 if(volumeId&&(!info||info.canChangePlan)){
  const allow=new Set(contentChoices(state,volumeId).filter(x=>!x.hasEpisodes&&!blockedIds(state).has(x.workId)&&!blockedIds(state).has(x.episodeId)).map(x=>x.id));
  check(c.rows.every(x=>allow.has(x.contentId)),'対象外の原稿が含まれています');
 }
 const spec=trialSpec(state,editionId);
 check(d.saleMode!=='purchase'||d.trialMode!=='prefix'||!d.originalTrialUnit||d.originalTrialUnit===spec.unit,'以前の試読単位が変わっています。試し読みの範囲を再入力してください');
 const price=fixedCopyPrice(d.saleMode)?priceInput('fixed','100'):priceInput(d.priceMode,d.priceAmount);
 const sale=saleInput(d.saleMode,d.saleMode.startsWith('my_copy')?d.copyAccess:d.trialMode,spec.unit,d.trialCount);
 const issueLimit=issueInput(d.issueMode,d.issueCount);
 const fields={productLabel:d.title,note:d.note,price,sale,issueLimit};
 if(productId)state=updateProduct(state,productId,{...fields,state:info.p.state});
 else{const out=createProduct(state,{...fields,mode:'existing',editionId});state=out.state;productId=out.productId}
 return {state,productId,editionId,contents:c,price,sale,issueLimit,readiness:purchaseReadiness(state,productId)};
}
