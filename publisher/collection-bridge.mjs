// Explicit bridge for later actual manuscript revisions. Never invent IDs or freeze editions.
import {validate} from './model.mjs?v=0311';
import {planFor,isTrashed,blockedIds} from './draft-meta.mjs?v=0311';
import {setDraft} from './shared/ahako-collection-ledger.mjs';
export async function materializeCollectionDraft(state,volumeId,ledger,revisionMap,editionId=null){
 validate(state);const plan=planFor(state,volumeId,editionId);
 if(!plan||isTrashed(state,volumeId)||blockedIds(state).has(volumeId))throw Error('編集できる収録案がありません');
 if(!plan.entries.length)throw Error('収録案が空です');
 const entries=plan.entries.map(x=>{
  const revisionId=revisionMap.get(x.contentId);
  const revision=ledger.revisions.find(r=>r.id===revisionId&&r.contentId===x.contentId);
  if(!revision)throw Error('原稿revisionが未登録です：'+x.contentId);
  return {revisionId,label:x.label,role:'main',toc:x.toc}
 });
 return setDraft(state.registry,ledger,plan.editionId,entries);
}
