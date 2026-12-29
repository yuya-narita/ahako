// AH-03-05: derived assortment of existing IDs. No storage format change or sale.
// Publication is not authorized by presence of any draft row.
import {validate,products,createProduct} from './model.mjs?v=0305';
import {isTrashed,blockedIds,planFor,contentChoices,standardEdition} from './draft-meta.mjs?v=0305';
import {catalog} from './catalog.mjs?v=0305';
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
export const typeLabel={work:'作品単体',episode:'単話',volume:'単行本',anthology:'合本',magazine:'雑誌'};
export function editionContents(state,editionId){
 const r=state.registry,e=r.editions.find(x=>x.id===editionId);check(e&&!isTrashed(state,e.target.id),'対象の版がありません');
 const t=e.target,volume=t.type==='volume'?r.volumes.find(v=>v.id===t.id):null,kind=volume?.kind||t.type;
 const title=c=>{const w=r.works.find(x=>x.id===c.workId),ep=r.episodes.find(x=>x.id===c.episodeId);return {workTitle:r.bibliographies.find(x=>x.id===w.bibliographyId)?.data.title||w.id,contentLabel:ep?.label||c.label}};
 // Nonstandard volumes have no draft plan in this phase. Never reuse standard edition by inference.
 const plan=volume&&standardEdition(state,volume.id)?.id===e.id?state.plans?.find(p=>p.editionId===e.id):null;
 const entries=volume?(plan?.entries||[]):r.contents.filter(c=>t.type==='episode'?c.episodeId===t.id:c.workId===t.id&&c.episodeId===null).map(c=>({contentId:c.id,label:c.label,toc:true}));
 const rows=entries.map(x=>{const c=r.contents.find(c=>c.id===x.contentId);return {...x,workId:c.workId,episodeId:c.episodeId,...title(c)}});
 return {editionId,kind,rows,coverDigest:plan?.coverDigest||null,status:rows.length?'planned':'empty',workScope:t.type==='work'?[t.id]:t.type==='episode'?[r.episodes.find(x=>x.id===t.id).workId]:volume.scope?.type==='work'?[volume.scope.id]:volume.scope?.type==='series'?r.works.filter(w=>w.seriesId===volume.scope.id).map(w=>w.id):[]};
}
export function productAssortment(state){
 validate(state);return products(state).map(p=>{const c=editionContents(state,p.editionId);return {...p,saleKind:c.kind,contents:c,workIds:[...new Set([...c.workScope,...c.rows.map(x=>x.workId)])]}});
}
export function workAssortment(state,workId){
 const data=catalog(state),work=data.works.find(w=>w.id===workId);check(work,'作品が見つかりません');
 const items=productAssortment(state),r=state.registry;
 const episodes=data.episodes.filter(e=>e.workId===workId).map(e=>{
  const ed=r.editions.find(x=>x.target.type==='episode'&&x.target.id===e.id&&x.kind==='standard');
  const all=ed?r.products.filter(p=>p.editionId===ed.id):[],active=items.filter(p=>p.editionId===ed?.id);
  // Archived, reference, trash are not silently replaced. Restore if appropriate.
  return {...e,editionId:ed?.id||null,products:active,deletedCount:all.filter(p=>isTrashed(state,p.id)).length,eligible:!!ed&&!work.locked&&!e.locked&&!all.length};
 });
 const volumes=data.volumes.filter(v=>v.scope?.type==='work'&&v.scope.id===workId||v.scope?.type==='series'&&v.scope.id===work.seriesId||planFor(state,v.id)?.entries.some(x=>r.contents.find(c=>c.id===x.contentId)?.workId===workId)).map(v=>({...v,products:items.filter(p=>r.editions.find(e=>e.id===p.editionId)?.target.id===v.id),count:planFor(state,v.id)?.entries.length||0}));
 return {work,episodes,volumes,products:items.filter(p=>p.workIds.includes(workId))};
}
export function createMissingSingles(before,workId,episodeIds,price=null){
 const view=workAssortment(before,workId);check(!view.work.locked,'参照作品は一括商品化できません');
 check(Array.isArray(episodeIds)&&episodeIds.length>0&&episodeIds.length<=100&&new Set(episodeIds).size===episodeIds.length,'1〜100話を選択してください');
 let state=before;const ids=[];
 for(const id of episodeIds){
  const ep=view.episodes.find(e=>e.id===id);check(ep?.eligible,'商品登録済み・削除済み、または対象外の話があります。登録を中止しました。');
  const out=createProduct(state,{mode:'existing',editionId:ep.editionId,productLabel:view.work.title+' '+ep.title,note:'',price});state=out.state;ids.push(out.productId);
 }
 return {state,ids};
}
// Flatten saved source volume plans to references in the target. No nested product or volume dependency.
export function bundleSources(state,targetId){
 const r=state.registry,v=r.volumes.find(x=>x.id===targetId);if(!v||v.kind!=='anthology'||isTrashed(state,targetId)||blockedIds(state).has(targetId))return [];
 const allowed=new Set(contentChoices(state,targetId).map(c=>c.id));
 return catalog(state).volumes.filter(s=>s.id!==targetId&&!s.locked).map(s=>({id:s.id,title:s.scopeTitle+' / '+s.title,entries:planFor(state,s.id)?.entries||[]})).filter(s=>s.entries.length&&s.entries.every(e=>allowed.has(e.contentId)));
}
export function appendVolumeEntries(state,targetId,current,sourceId){
 validate(state);const src=bundleSources(state,targetId).find(s=>s.id===sourceId);check(src,'対象外または未保存の巻です');
 const entries=structuredClone(current),seen=new Set(entries.map(e=>e.contentId));let skipped=0;
 for(const x of src.entries){if(seen.has(x.contentId)){skipped++;continue}entries.push(structuredClone(x));seen.add(x.contentId)}
 check(entries.length<=1000,'1巻の収録案は1000件までです');
 return {entries,added:entries.length-current.length,skipped};
}
