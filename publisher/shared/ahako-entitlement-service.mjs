// AH-03-08: domain candidate. Real authority must instantiate this on a trusted server.
// No local Publisher drafts, browser identity, or raw payment payload are trusted.
import {readPlan,validateLedger,sha256} from './ahako-collection-ledger.mjs';
import {validateRegistry} from './ahako-publication-registry.mjs';
const require=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code})};
const str=x=>typeof x==='string'&&x.length>0&&x.length<=256;
const money=x=>Number.isSafeInteger(x)&&x>=100&&x<=100000&&x%100===0;
const modes=new Set(['purchase','my_copy','my_copy_author','my_copy_reader']);
const copy=structuredClone;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export async function createEntitlementService({registry,ledger,offers,lookupPaidOrder,lookupRefund,getBlob}){
 // Take private snapshots; clients cannot mutate a published plan through drafts.
 registry=copy(registry);ledger=copy(ledger);offers=copy(offers);
 validateRegistry(registry);await validateLedger(registry,ledger);
 require(typeof lookupPaidOrder==='function'&&typeof lookupRefund==='function'&&typeof getBlob==='function','MISSING_TRUSTED_ADAPTER');
 const byOffer=new Map(),grants=new Map(),refunds=new Set();
 for(const o of offers){
  require(str(o.id)&&!byOffer.has(o.id)&&modes.has(o.mode)&&money(o.amount)&&
    (!['my_copy','my_copy_reader'].includes(o.mode)||o.amount===100)&&o.currency==='JPY','INVALID_OFFER');
  const plan=await readPlan(registry,ledger,o.productId);
  require(o.editionId===plan.editionId&&o.digest===plan.digest,'OFFER_SNAPSHOT_MISMATCH');
  byOffer.set(o.id,{...o,plan});
 }
 const deny=()=>({allowed:false});
 function resolve(readerId,productId,revisionId){
  if(!str(readerId)||!str(productId)||!str(revisionId))return null;
  for(const [orderId,g] of grants){
   if(refunds.has(orderId)||g.readerId!==readerId||g.productId!==productId)continue;
   const offer=byOffer.get(g.offerId),entry=offer.plan.entries.find(e=>e.revisionId===revisionId);
   if(entry)return {offer,entry};
  }
  return null;
 }
 function authorize(readerId,productId,revisionId){
  const r=resolve(readerId,productId,revisionId);
  return r?{allowed:true,editionId:r.offer.editionId,digest:r.offer.digest,revisionId}:deny();
 }
 function owns(readerId,productId){
  return str(readerId)&&str(productId)&&[...grants].some(([id,g])=>!refunds.has(id)&&g.readerId===readerId&&g.productId===productId);
 }
 async function grantPaidOrder(orderId){
  require(str(orderId),'INVALID_ORDER_ID');
  // Adapter must return the canonical server-owned checkout and verified captured
  // payment, not any field supplied by the requesting browser.
  const p=copy(await lookupPaidOrder(orderId)),o=byOffer.get(p?.offerId);
  require(p?.orderId===orderId&&p.status==='paid'&&str(p.readerId)&&o&&p.productId===o.productId&&
    p.editionId===o.editionId&&p.digest===o.digest&&p.mode===o.mode&&p.currency===o.currency&&
    (o.mode==='my_copy_reader'?money(p.amount)&&p.amount>=o.amount:p.amount===o.amount),'ORDER_NOT_VERIFIED');
  const g={readerId:p.readerId,productId:p.productId,offerId:p.offerId,amount:p.amount,currency:p.currency};
  if(grants.has(orderId)){
   require(same(grants.get(orderId),g),'ORDER_CONFLICT');
   return {status:refunds.has(orderId)?'refunded':'already_granted'};
  }
  require(!refunds.has(orderId),'ORDER_REFUNDED');
  grants.set(orderId,g);return {status:'granted'};
 }
 async function recordVerifiedRefund(orderId){
  require(str(orderId),'INVALID_ORDER_ID');
  const p=await lookupRefund(orderId);
  require(p?.orderId===orderId&&p.status==='fully_refunded','REFUND_NOT_VERIFIED');
  // Tombstone even if webhook arrives before capture event.
  refunds.add(orderId);return {status:'refunded'};
 }
 async function readFile(readerId,productId,revisionId,path){
  const r=resolve(readerId,productId,revisionId);
  if(!r)return deny();
  const f=r.entry.files.find(f=>f.path===path);
  if(!f)return deny();
  const bytes=await getBlob(f.digest),expected=r.offer.plan.uniqueBlobs.find(b=>b.digest===f.digest);
  require(bytes instanceof Uint8Array||bytes instanceof ArrayBuffer,'BLOB_MISSING');
  const snapshot=new Uint8Array(new Uint8Array(bytes));
  require(snapshot.byteLength===expected.byteLength&&await sha256(snapshot)===f.digest,'BLOB_CORRUPT');
  // Recheck after async I/O; a refund may have arrived during a read.
  if(!resolve(readerId,productId,revisionId))return deny();
  return {allowed:true,bytes:snapshot};
 }
 return Object.freeze({grantPaidOrder,recordVerifiedRefund,authorize,owns,readFile});
}
