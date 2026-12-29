// AH-03-11: trusted, append-only release candidate, no production I/O.
import {addRecord,resolveProduct} from './ahako-publication-registry.mjs';
import {assertLedgerEvolution,validateLedger,setDraft,freezeEdition,readPlan,verifyPlanBytes} from './ahako-collection-ledger.mjs';
const require=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code})};
const clone=structuredClone;
// New edition shares the exact same work/episode/volume target, not a new work.
// A new product ID is mandatory; published product mappings cannot be rebound.
export async function forkReleasedEdition(registry,ledger,sourceProductId,{editionLabel,productLabel}){
 registry=clone(registry);ledger=clone(ledger);await validateLedger(registry,ledger);
 require(typeof editionLabel==='string'&&editionLabel.trim()&&editionLabel.length<=200&&typeof productLabel==='string'&&productLabel.trim()&&productLabel.length<=200,'BAD_REVISION_LABEL');
 const source=await readPlan(registry,ledger,sourceProductId);
 const original=registry.editions.find(e=>e.id===source.editionId);
 const added=addRecord(registry,'edition',{target:clone(original.target),kind:'revised',label:editionLabel.trim(),bibliographyId:original.bibliographyId});
 const product=addRecord(added.registry,'product',{editionId:added.id,label:productLabel.trim()});
 const entries=ledger.frozen.find(x=>x.editionId===source.editionId).entries;
 const next=await setDraft(product.registry,ledger,added.id,entries);
 await assertLedgerEvolution(registry,ledger,product.registry,next);
 return {registry:product.registry,ledger:next,editionId:added.id,productId:product.id,sourceProductId,sourceEditionId:source.editionId,sourceDigest:source.digest};
}
// Compare content IDs, exact revisions and position. No title-based inference.
export async function compareEdition(registry,ledger,sourceProductId,targetProductId){
 const source=await readPlan(registry,ledger,sourceProductId),target=resolveProduct(registry,targetProductId);
 require(target&&source.editionId!==target.editionId,'BAD_TARGET_EDITION');
 const from=resolveProduct(registry,sourceProductId);
 require(from.target.id===target.target.id&&from.target.type===target.target.type,'DIFFERENT_TARGET');
 const row=ledger.drafts.find(d=>d.editionId===target.editionId)||ledger.frozen.find(d=>d.editionId===target.editionId);
 require(row,'DRAFT_NOT_FOUND');
 const revs=new Map(ledger.revisions.map(r=>[r.id,r]));
 const before=new Map(source.entries.map(e=>[e.contentId,e]));
 const entries=row.entries.map((e,i)=>{
  const contentId=revs.get(e.revisionId).contentId,old=before.get(contentId);before.delete(contentId);
  return {contentId,label:e.label,index:i+1,previousIndex:old?.index??null,status:!old?'added':old.revisionId!==e.revisionId?'revised':old.index!==i+1||old.label!==e.label||old.role!==e.role||old.toc!==e.toc?'reordered_or_metadata':'unchanged'};
 });
 return [...entries,...[...before.values()].map(e=>({contentId:e.contentId,label:e.label,index:null,previousIndex:e.index,status:'removed'}))];
}
// Verify ALL referenced private blob bytes before returning a frozen candidate.
// Caller must persist blobs, registry, ledger and release record atomically.
export async function finalizeRelease(registry,ledger,productId,getBlob,sourceProductId=null){
 registry=clone(registry);ledger=clone(ledger);
 const product=resolveProduct(registry,productId);require(product,'PRODUCT_NOT_FOUND');
 let predecessor=null;
 if(sourceProductId!==null){
  const from=await readPlan(registry,ledger,sourceProductId),identity=resolveProduct(registry,sourceProductId);
  require(from.editionId!==product.editionId&&identity.target.type===product.target.type&&identity.target.id===product.target.id&&registry.editions.find(e=>e.id===product.editionId)?.kind==='revised','BAD_PREDECESSOR');
  predecessor={productId:sourceProductId,editionId:from.editionId,digest:from.digest};
 }
 const frozen=await freezeEdition(registry,ledger,product.editionId);
 const plan=await readPlan(registry,frozen,productId);
 await verifyPlanBytes(plan,getBlob);
 await assertLedgerEvolution(registry,ledger,registry,frozen);
 return {registry,ledger:frozen,release:{productId,editionId:plan.editionId,digest:plan.digest,predecessor,frozenAt:frozen.frozen.find(x=>x.editionId===plan.editionId).frozenAt}};
}
