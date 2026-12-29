// All material is fictional. Real publication and payments are not connected.
import {fixture} from './entitlement-fixture.mjs?v=0311';
import {forkReleasedEdition,compareEdition,finalizeRelease} from './shared/ahako-revision-release.mjs';
import {registerRevision,setDraft,readPlan} from './shared/ahako-collection-ledger.mjs';
export async function revisionExample(){
 const f=await fixture({limited:true}),original=f.offers[1];
 let registry=f.registry,ledger=f.ledger,draft=null,revised=null;
 const encoder=new TextEncoder();
 async function createDraft(){
  if(draft)throw Error('改訂版は作成済みです');
  const fork=await forkReleasedEdition(registry,ledger,original.productId,{editionLabel:'改訂版',productLabel:'第1巻 改訂版'});
  // Change only episode 2. Episode 1 and 3 retain their exact revision IDs.
  const old=ledger.revisions.find(x=>x.id===f.revisions[1]);
  const change=await registerRevision(fork.registry,fork.ledger,{contentId:old.contentId,format:'text',entryPath:'body.txt',files:[{path:'body.txt',data:encoder.encode('第2話（改訂）　夜の橋を渡った郵便屋は、遠い灯りの下で迷子の猫を見つけた。')}]});
  const entries=fork.ledger.drafts.find(x=>x.editionId===fork.editionId).entries.map(e=>e.revisionId===old.id?{...e,revisionId:change.revisionId}:e);
  const next=await setDraft(fork.registry,change.ledger,fork.editionId,entries);
  for(const b of change.newBlobs)f.blobs.set(b.digest,b.data);
  registry=fork.registry;ledger=next;draft={...fork,registry,ledger,revisionId:change.revisionId};
  return compareEdition(registry,ledger,original.productId,draft.productId);
 }
 async function publish(){
  if(!draft||revised)throw Error('改訂の下書きがありません');
  const frozen=await finalizeRelease(registry,ledger,draft.productId,id=>f.blobs.get(id),original.productId);
  const offer={id:'revision-offer',productId:draft.productId,editionId:draft.editionId,digest:frozen.release.digest,amount:500,currency:'JPY',mode:'purchase',issueLimit:2,label:'第1巻 改訂版'};
  await f.service.appendPublishedOffers(frozen.registry,frozen.ledger,[offer]);
  registry=frozen.registry;ledger=frozen.ledger;revised=offer;return {offer,release:frozen.release};
 }
 async function buy(reader,offer){
  const check=f.service.purchaseCheck(reader,offer.id);
  const id=f.order(offer,reader,{status:'pending'});
  const result=f.service.reserveCheckout(reader,offer.id,id,check.overlap?check.confirmationKey:null);
  if(!result.allowed)throw Error(result.reason);
  f.orders.get(id).status='paid';await f.service.grantPaidOrder(id);
  return f.service.serialFor(reader,offer.productId);
 }
 return {f,original,createDraft,publish,buy,get revised(){return revised},get draft(){return draft},get registry(){return registry},get ledger(){return ledger},async plan(offer){return readPlan(registry,ledger,offer.productId)}};
}
