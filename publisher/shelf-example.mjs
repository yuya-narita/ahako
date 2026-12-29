// Fictional demo only. Persisted events are NOT trusted payments in production.
import {sample} from './shelf-sample.mjs?v=0312a';
import {createEntitlementService} from './shared/ahako-entitlement-service.mjs?v=0312a';
import {createReadingProgress} from './shared/ahako-reading-progress.mjs?v=0312a';
export const STORE='ahako:demo:owned-shelf:v1';
const readers=['reader-a','reader-b'];
const seed=[{type:'buy',readerId:'reader-a',offerId:'offer-0'},{type:'buy',readerId:'reader-a',offerId:'offer-1'},{type:'buy',readerId:'reader-b',offerId:'offer-2'}];
const check=(ok,code)=>{if(!ok)throw Error(code)};
export async function createShelfExample(saved=null){
 const {registry,ledger,offers}=structuredClone(sample),blobs=new Map(sample.blobs.map(b=>[b.digest,Uint8Array.from(b.bytes)]));
 check(saved===null||saved?.version===1&&Array.isArray(saved.events)&&saved.events.length<=256&&Array.isArray(saved.progress)&&saved.progress.length<=100,'BAD_DEMO_SAVE');
 const events=[],orders=new Map(),refunds=new Map(),active=new Map();
 const service=await createEntitlementService({registry,ledger,offers,lookupPaidOrder:async id=>orders.get(id),lookupRefund:async id=>refunds.get(id),getBlob:async digest=>blobs.get(digest)});
 check(typeof service.listOwnedBooks==='function'&&typeof service.ownedManifest==='function','SHELF_VERSION_MISMATCH');
 const k=(r,o)=>r+'|'+o;
 async function apply(event){
  check(event&&readers.includes(event.readerId)&&['buy','refund'].includes(event.type)&&Object.keys(event).length===3,'BAD_DEMO_EVENT');
  check(events.length<256,'DEMO_LIMIT');
  const o=offers.find(o=>o.id===event.offerId),reader=event.readerId,key=k(reader,event.offerId);check(o,'UNKNOWN_OFFER');
  if(event.type==='buy'){
   const report=service.purchaseCheck(reader,o.id),confirm=report.overlap?report.confirmationKey:null;
   const approved=service.preparePurchase(reader,o.id,confirm);check(approved.allowed,approved.reason);
   const orderId='shelf-order-'+(events.length+1);
   if(o.issueLimit){const reservation=service.reserveCheckout(reader,o.id,orderId,confirm);check(reservation.allowed,reservation.reason)}
   orders.set(orderId,{orderId,offerId:o.id,readerId:reader,productId:o.productId,editionId:o.editionId,digest:o.digest,mode:o.mode,currency:o.currency,amount:o.amount,status:'paid'});
   await service.grantPaidOrder(orderId);active.set(key,orderId);
  }else{
   const id=active.get(key);check(id,'NOT_OWNED');
   refunds.set(id,{orderId:id,status:'fully_refunded'});await service.recordVerifiedRefund(id);active.delete(key);
  }
  events.push(structuredClone(event));
 }
 for(const e of saved?.events??seed)await apply(e);
 const progress=createReadingProgress(service,saved?.progress??[]);
 return {service,progress,offers,apply,exportSave:()=>({version:1,events:structuredClone(events),progress:progress.exportRows()})};
}
