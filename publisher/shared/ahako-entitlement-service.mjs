// AH-03-08: domain candidate. Real authority must instantiate this on a trusted server.
// No local Publisher drafts, browser identity, or raw payment payload are trusted.
import {readPlan,validateLedger,sha256,assertLedgerEvolution,verifyPlanBytes} from './ahako-collection-ledger.mjs';
import {resolveProduct,validateRegistry} from './ahako-publication-registry.mjs';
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
 const byOffer=new Map(),grants=new Map(),refunds=new Set(),caps=new Map(),reservations=new Map(),serials=new Map();
 async function checkedOffer(r,l,o){
  require(str(o.id)&&modes.has(o.mode)&&money(o.amount)&&(!['my_copy','my_copy_reader'].includes(o.mode)||o.amount===100)&&o.currency==='JPY','INVALID_OFFER');
  const cap=o.issueLimit??null;
  require(cap===null||Number.isSafeInteger(cap)&&cap>=1&&cap<=100000,'INVALID_ISSUE_LIMIT');
  const plan=await readPlan(r,l,o.productId);
  require(o.editionId===plan.editionId&&o.digest===plan.digest,'OFFER_SNAPSHOT_MISMATCH');
  const identity=resolveProduct(r,o.productId),edition=r.editions.find(e=>e.id===identity.editionId),product=r.products.find(p=>p.id===o.productId);
  const volume=identity.target.type==='volume'?r.volumes.find(v=>v.id===identity.target.id):null;
  return {...o,plan,target:identity.target,book:{label:product.label,editionLabel:edition.label,editionKind:edition.kind,kind:volume?.kind||identity.target.type}};
 }
 for(const o of offers){
  require(!byOffer.has(o.id),'INVALID_OFFER');
  const checked=await checkedOffer(registry,ledger,o),cap=o.issueLimit??null;
  require(!caps.has(o.productId)||caps.get(o.productId)===cap,'CONFLICTING_ISSUE_LIMIT');
  caps.set(o.productId,cap);byOffer.set(o.id,checked);
 }
 let appending=false;
 // Trusted internal publication action; not callable by an untrusted reader.
 // Existing offer maps and paid grants remain intact. New products only.
 async function appendPublishedOffers(nextRegistry,nextLedger,nextOffers){
  require(!appending,'RELEASE_IN_PROGRESS');appending=true;
  try{
   const r=copy(nextRegistry),l=copy(nextLedger),list=copy(nextOffers);
   require(Array.isArray(list)&&list.length>0,'EMPTY_RELEASE');
   await assertLedgerEvolution(registry,ledger,r,l);
   const pending=new Map(),newCaps=new Map();
   for(const o of list){
    require(!byOffer.has(o.id)&&!pending.has(o.id)&&!caps.has(o.productId),'EXISTING_OFFER_OR_PRODUCT');
    const cap=o.issueLimit??null;
    require(!newCaps.has(o.productId)||newCaps.get(o.productId)===cap,'CONFLICTING_ISSUE_LIMIT');
    const checked=await checkedOffer(r,l,o);
    await verifyPlanBytes(checked.plan,getBlob);
    pending.set(o.id,checked);newCaps.set(o.productId,cap);
   }
   // No await between commit steps. Payment/refund operations keep old state.
   registry=r;ledger=l;for(const [id,o] of pending)byOffer.set(id,o);for(const [id,cap] of newCaps)caps.set(id,cap);
   return {added:pending.size};
  }finally{appending=false}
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
 // AH-03-12: only active paid grants are listed. No draft, overlap, trial,
 // pending reservation or refunded grant can appear as an owned product.
 function ownedOffer(readerId,productId){
  if(!str(readerId)||!str(productId))return null;
  for(const [id,g] of grants)if(!refunds.has(id)&&g.readerId===readerId&&g.productId===productId)return byOffer.get(g.offerId);
  return null;
 }
 function ownedBook(readerId,productId){
  const o=ownedOffer(readerId,productId);if(!o)return null;
  return {...copy(o.book),productId,editionId:o.editionId,digest:o.digest,mode:o.mode,entryCount:o.plan.entries.length,serial:serialFor(readerId,productId)};
 }
 function listOwnedBooks(readerId){
  if(!str(readerId))return [];
  const ids=new Set();for(const [id,g] of grants)if(!refunds.has(id)&&g.readerId===readerId)ids.add(g.productId);
  return [...ids].map(id=>ownedBook(readerId,id)).filter(Boolean);
 }
 function ownedManifest(readerId,productId){
  const o=ownedOffer(readerId,productId);if(!o)return null;
  return {...ownedBook(readerId,productId),entries:o.plan.entries.map(e=>({index:e.index,revisionId:e.revisionId,contentId:e.contentId,label:e.label,role:e.role,toc:e.toc,format:e.format,entryPath:e.entryPath}))};
 }
 // AH-03-09: overlap is a purchase advisory, not an alternative entitlement.
 // Only paid, non-refunded grants of this authenticated reader are considered.
 function purchaseCheck(readerId,offerId){
  require(str(readerId)&&byOffer.has(offerId),'INVALID_CHECKOUT');
  const o=byOffer.get(offerId),owned=owns(readerId,o.productId);
  const active=[...grants.entries()].filter(([id,g])=>!refunds.has(id)&&g.readerId===readerId);
  const entries=o.plan.entries.map(e=>{
   const sources=new Map();let eligible=0;
   for(const [,g] of active){
    if(g.productId===o.productId)continue;
    const source=byOffer.get(g.offerId);
    if(!source.plan.entries.some(x=>x.contentId===e.contentId&&x.revisionId===e.revisionId))continue;
    sources.set(g.productId,{productId:g.productId,mode:source.mode});
    // Optional estimate only: actual paid ordinary single, exact revision, one main entry.
    // No MY COPY, volume allocation, bonus, or double count of a single revision.
    if(o.mode==='purchase'&&o.target.type==='volume'&&e.role==='main'&&source.mode==='purchase'&&
       source.target.type==='episode'&&source.plan.entries.length===1&&source.plan.entries[0].role==='main')
      eligible=Math.max(eligible,g.amount);
   }
   return {index:e.index,revisionId:e.revisionId,label:e.label,role:e.role,
    sources:[...sources.values()].sort((a,b)=>a.productId.localeCompare(b.productId)),eligible};
  });
  const overlap=entries.filter(e=>e.sources.length>0).length;
  const estimateEligible=o.mode==='purchase'&&o.target.type==='volume';
  const credit=estimateEligible?Math.min(Math.max(0,o.amount-100),entries.reduce((n,e)=>n+e.eligible,0)):0;
  const result={offerId,productId:o.productId,owned,overlap,total:entries.length,
   state:owned?'owned':overlap===0?'new':overlap===entries.length?'all':'partial',
   entries,amount:o.amount,currency:o.currency,
   estimate:estimateEligible?{credit,amount:o.amount-credit,minimum:100,applied:false}:null};
  // Not a payment authorization or bearer token. Compare at checkout while
  // creating a trusted server-side order, under the future storage transaction.
  return {...result,confirmationKey:JSON.stringify([readerId,result])};
 }
 // AH-03-10: in-memory candidate for serializable server transactions.
 function inventory(productId){
  require(caps.has(productId),'UNKNOWN_PRODUCT');
  const limit=caps.get(productId);
  if(limit===null)return {limit:null,issued:null,reserved:null,remaining:null};
  const rows=[...reservations.values()].filter(r=>r.productId===productId);
  const issued=rows.filter(r=>r.status==='issued').length;
  const reserved=rows.filter(r=>r.status==='pending').length;
  return {limit,issued,reserved,remaining:limit-issued-reserved,
   refunded:[...reservations.entries()].filter(([id,r])=>r.productId===productId&&r.status==='issued'&&refunds.has(id)).length};
 }
 function serialFor(readerId,productId){
  const found=[...reservations.entries()].find(([id,r])=>r.readerId===readerId&&r.productId===productId&&r.status==='issued'&&!refunds.has(id));
  return found?{number:serials.get(found[0]),limit:caps.get(productId)}:null;
 }
 function reserveCheckout(readerId,offerId,orderId,confirmationKey=null){
  require(str(orderId)&&str(readerId)&&byOffer.has(offerId),'INVALID_RESERVATION');
  const o=byOffer.get(offerId);require(caps.get(o.productId)!==null,'UNLIMITED_PRODUCT');
  const prior=reservations.get(orderId);
  if(prior){require(prior.readerId===readerId&&prior.offerId===offerId,'RESERVATION_CONFLICT');return {allowed:prior.status==='pending',reason:prior.status==='pending'?'ALREADY_RESERVED':'ORDER_CLOSED'};}
  require(!grants.has(orderId)&&!refunds.has(orderId),'ORDER_CLOSED');
  const check=preparePurchase(readerId,offerId,confirmationKey);
  if(!check.allowed)return check;
  if([...reservations.values()].some(r=>r.productId===o.productId&&r.readerId===readerId&&r.status==='pending'))return {allowed:false,reason:'RESERVATION_EXISTS'};
  reservations.set(orderId,{readerId,offerId,productId:o.productId,status:'pending'});
  return {allowed:true,reason:'RESERVED',inventory:inventory(o.productId)};
 }
 async function cancelReservation(orderId){
  const p=copy(await lookupPaidOrder(orderId)),r=reservations.get(orderId);
  require(r&&p?.orderId===orderId&&p.status==='canceled'&&p.readerId===r.readerId&&p.offerId===r.offerId&&p.productId===r.productId,'CANCELLATION_NOT_VERIFIED');
  if(r.status==='canceled')return {status:'canceled'};
  require(r.status==='pending'&&!grants.has(orderId),'ORDER_ALREADY_ISSUED');
  r.status='canceled';return {status:'canceled'};
 }
 function preparePurchase(readerId,offerId,confirmationKey=null){
  const report=purchaseCheck(readerId,offerId);
  if(report.owned)return {allowed:false,reason:'ALREADY_OWNED',report};
  if(inventory(report.productId).remaining===0)return {allowed:false,reason:'SOLD_OUT_OR_RESERVED',report};
  if(report.overlap&&confirmationKey!==report.confirmationKey)return {allowed:false,reason:'OVERLAP_CONFIRMATION_REQUIRED',report};
  if(confirmationKey!==null&&confirmationKey!==report.confirmationKey)return {allowed:false,reason:'CHECKOUT_CHANGED',report};
  return {allowed:true,amount:report.amount,currency:report.currency,report};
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
  if(caps.get(o.productId)!==null){
   const r=reservations.get(orderId);
   require(r&&r.status==='pending'&&r.readerId===p.readerId&&r.offerId===o.id&&r.productId===p.productId,'RESERVATION_REQUIRED');
   require(!owns(p.readerId,p.productId),'ALREADY_OWNED_RECONCILE_PAYMENT');
   const number=inventory(o.productId).issued+1;
   require(number<=caps.get(o.productId),'ISSUE_LIMIT_REACHED');
   r.status='issued';serials.set(orderId,number);
  }
  grants.set(orderId,g);return {status:'granted'};
 }
 async function recordVerifiedRefund(orderId){
  require(str(orderId),'INVALID_ORDER_ID');
  const p=await lookupRefund(orderId);
  require(p?.orderId===orderId&&p.status==='fully_refunded','REFUND_NOT_VERIFIED');
  // Tombstone even if webhook arrives before capture event.
  refunds.add(orderId);const r=reservations.get(orderId);if(r?.status==='pending')r.status='canceled';return {status:'refunded'};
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
 return Object.freeze({grantPaidOrder,recordVerifiedRefund,authorize,owns,readFile,purchaseCheck,preparePurchase,inventory,serialFor,reserveCheckout,cancelReservation,appendPublishedOffers,listOwnedBooks,ownedManifest});
}
