// All data generated here is fictional; no local drafts or actual reader records.
import {empty,createProduct} from './model.mjs?v=0311';
import {saveEntity,addEpisodeRange} from './catalog.mjs?v=0311';
import {emptyLedger,registerRevision,setDraft,freezeEdition,readPlan} from './shared/ahako-collection-ledger.mjs';
import {createEntitlementService} from './shared/ahako-entitlement-service.mjs';
export async function fixture({limited=false}={}){
 let s=createProduct(empty(),{mode:'new',title:'星を届ける郵便屋（見本）',author:'',language:'ja',contentType:'novel',productLabel:'作品見本'}).state;
 const work=s.registry.works[0].id;
 let x=addEpisodeRange(s,work,1,4);s=x.state;const episodes=x.ids;
 const specs=[];
 for(const [label,kind,count,amount,mode,start=0] of [['第1話（単話）','episode',1,100,'purchase'],['第1巻（第1〜3話）','volume',3,500,'purchase'],['合本（第1〜4話）','anthology',4,800,'purchase'],['第1話 MY COPY','episode',1,100,'my_copy'],['第2話（単話）','episode',1,100,'purchase',1],['第3話（単話）','episode',1,100,'purchase',2]]){
  let target=episodes[start];
  if(kind!=='episode'){x=saveEntity(s,'volume',{kind,scopeType:'work',scopeId:work,title:label});s=x.state;target=x.id;}
  x=createProduct(s,{mode:'existing',editionId:s.registry.editions.find(e=>e.target.id===target&&e.kind==='standard').id,productLabel:label});s=x.state;
  specs.push({productId:x.productId,editionId:s.registry.products.find(p=>p.id===x.productId).editionId,label,count,amount,mode,start});
 }
 let ledger=emptyLedger();const revisions=[],blobs=new Map();
 for(let i=0;i<episodes.length;i++){
  const contentId=s.registry.contents.find(c=>c.episodeId===episodes[i]).id;
  const x=await registerRevision(s.registry,ledger,{contentId,format:'text',entryPath:'body.txt',files:[{path:'body.txt',data:new TextEncoder().encode(['第1話　星明かりの下、郵便屋は小さな手紙を受け取った。','第2話　夜の橋を渡ると、遠くに灯りが見えた。','第3話　手紙は丘の上の家へ届いた。','第4話　朝になり、次の旅が始まった。'][i])}]});
  ledger=x.ledger;revisions.push(x.revisionId);x.newBlobs.forEach(b=>blobs.set(b.digest,b.data));
 }
 const offers=[];
 for(const spec of specs){
  if(!ledger.frozen.some(f=>f.editionId===spec.editionId)){
   ledger=await setDraft(s.registry,ledger,spec.editionId,revisions.slice(spec.start,spec.start+spec.count).map((revisionId,i)=>({revisionId,label:'第'+(i+spec.start+1)+'話',role:'main',toc:true})));
   ledger=await freezeEdition(s.registry,ledger,spec.editionId);
  }
  const plan=await readPlan(s.registry,ledger,spec.productId);
  offers.push({...spec,id:'offer-'+offers.length,digest:plan.digest,currency:'JPY',...(limited?{issueLimit:({1:2,2:3,3:1})[offers.length]??null}:{})});
 }
 const orders=new Map(),refunds=new Map();
 const service=await createEntitlementService({registry:s.registry,ledger,offers,lookupPaidOrder:async id=>orders.get(id),lookupRefund:async id=>refunds.get(id),getBlob:async digest=>blobs.get(digest)});
 let seq=0;
 function order(offer,readerId,override={}){
  const orderId='order-'+(++seq);
  orders.set(orderId,{orderId,offerId:offer.id,readerId,productId:offer.productId,editionId:offer.editionId,digest:offer.digest,mode:offer.mode,amount:offer.amount,currency:offer.currency,status:'paid',...override});return orderId;
 }
 return {registry:s.registry,ledger,offers,revisions,service,order,orders,refunds,blobs};
}
