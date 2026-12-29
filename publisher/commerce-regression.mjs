// AH-03-13 — isolated synthetic integration tests, never call live services.
// Can run in either the browser or Node. Each test has a fresh in-memory fixture.
import {sample} from './shelf-sample.mjs?v=0313';
import {createEntitlementService} from './shared/ahako-entitlement-service.mjs?v=0313';
import {createReadingProgress} from './shared/ahako-reading-progress.mjs?v=0313';
import {createDemoCheckout} from './purchase-sandbox.mjs?v=0313';
import {createShelfExample} from './shelf-example.mjs?v=0313';
const a='reader-a',b='reader-b',c='reader-c';
const check=(v,msg='期待した結果と異なります')=>{if(!v)throw Error(msg)};
const eq=(x,y,msg)=>check(Object.is(x,y),msg||('期待: '+JSON.stringify(y)+' / 実際: '+JSON.stringify(x)));
const reject=async(fn,pattern)=>{try{await fn()}catch(e){check(pattern.test(e.message),'想定外のエラー: '+e.message);return}throw Error('拒否されませんでした: '+pattern)};
const id=o=>o.productId;
const find=(s,r,o,i=1)=>{const m=s.ownedManifest(r,id(o));check(m,'所有権限がありません');const e=m.entries[i-1];return {editionId:m.editionId,digest:m.digest,index:i,revisionId:e.revisionId}};
const read=async(s,r,o,i=1)=>{const m=s.ownedManifest(r,id(o)),e=m?.entries[i-1];check(e,'原稿参照がありません');const result=await s.readFile(r,id(o),e.revisionId,e.entryPath);check(result.allowed);return new TextDecoder().decode(result.bytes)};
async function fixture(){
 const {registry,ledger,offers}=structuredClone(sample);
 const blobs=new Map(sample.blobs.map(x=>[x.digest,Uint8Array.from(x.bytes)])),orders=new Map(),refunds=new Map();
 let hold=null,seq=0;
 const s=await createEntitlementService({registry,ledger,offers,lookupPaidOrder:async k=>orders.get(k),lookupRefund:async k=>refunds.get(k),getBlob:async k=>{if(hold)await hold();return blobs.get(k)}});
 const order=(o,r,override={})=>{const k='test-order-'+(++seq);orders.set(k,{orderId:k,offerId:o.id,readerId:r,productId:id(o),editionId:o.editionId,digest:o.digest,mode:o.mode,currency:o.currency,amount:o.amount,status:'pending',...override});return k};
 const reserve=(o,r,k)=>{const p=s.purchaseCheck(r,o.id);return s.reserveCheckout(r,o.id,k,p.overlap?p.confirmationKey:null)};
 const pay=k=>{orders.get(k).status='paid';return s.grantPaidOrder(k)};
 const buy=async(o,r)=>{const k=order(o,r);if(o.issueLimit)check(reserve(o,r,k).allowed);await pay(k);return k};
 const refund=(k,status='fully_refunded')=>{refunds.set(k,{orderId:k,status});return s.recordVerifiedRefund(k)};
 return {s,p:createReadingProgress(s),offers,orders,blobs,order,reserve,pay,buy,refund,setHold:x=>hold=x};
}
export const cases=[
 ['未決済・試し読み','未決済では本棚・本文・読書位置にアクセスできない',async()=>{
  const f=await fixture(),[single,volume]=f.offers,rev=sample.ledger.frozen.find(e=>e.editionId===single.editionId).entries[0].revisionId;
  const k=f.order(single,a);await reject(()=>f.s.grantPaidOrder(k),/ORDER_NOT_VERIFIED/);
  eq(f.s.listOwnedBooks(a).length,0);eq(f.p.get(a,id(single)),null);eq((await f.s.readFile(a,id(single),rev,'body.txt')).allowed,false);
  const v=f.order(volume,a);check(f.reserve(volume,a,v).allowed);eq(f.s.ownedManifest(a,id(volume)),null);eq(f.p.shelf(a).length,0);
  const q=createDemoCheckout();eq(q.preview('demo-single').length,2);eq(q.owned('demo-single',a),false);await reject(()=>q.read('demo-single',a),/購入/);
 }],
 ['支払情報の照合','金額・通貨・商品・版・原稿digest等が違えば拒否',async()=>{
  const f=await fixture(),[s,v]=f.offers;
  for(const override of [{amount:200},{currency:'USD'},{productId:id(v)},{editionId:v.editionId},{digest:'0'.repeat(64)},{mode:'my_copy'},{readerId:''},{orderId:'other'}]){
   const k=f.order(s,a,override);await reject(()=>f.pay(k),/ORDER_NOT_VERIFIED/);
  }eq(f.s.listOwnedBooks(a).length,0);
 }],
 ['同一決済の重複通知','同一注文を並行で確定しても所有本は1冊',async()=>{
  const f=await fixture(),[s]=f.offers,k=f.order(s,a);
  const result=await Promise.all([f.pay(k),f.pay(k),f.pay(k)]);
  eq(result.filter(x=>x.status==='granted').length,1);eq(result.filter(x=>x.status==='already_granted').length,2);
  eq(f.p.shelf(a).length,1);check(!f.s.preparePurchase(a,s.id).allowed);check((await read(f.s,a,s)).includes('第1話'));
 }],
 ['単話・巻・合本','収録重複は通知、別商品の所有権限は付けない',async()=>{
  const f=await fixture(),[s,v,bundle]=f.offers;await f.buy(s,a);
  const report=f.s.purchaseCheck(a,v.id);eq(report.overlap,1);eq(report.state,'partial');eq(report.estimate.applied,false);
  eq(f.s.preparePurchase(a,v.id).allowed,false);eq(f.s.preparePurchase(a,v.id,report.confirmationKey).amount,v.amount);
  eq(f.s.ownedManifest(a,id(v)),null);await f.buy(v,a);await f.buy(bundle,a);eq(f.p.shelf(a).length,3);
  check((await read(f.s,a,bundle,4)).includes('第4話'));
 }],
 ['読者・原稿の隔離','他読者、収録外、誤ったパスからの閲覧を拒否',async()=>{
  const f=await fixture(),[s,v]=f.offers;await f.buy(s,a);await f.buy(v,b);
  const r=find(f.s,a,s).revisionId,r2=find(f.s,b,v,2).revisionId;
  eq(f.s.authorize(b,id(s),r).allowed,false);eq(f.s.authorize(a,id(s),r2).allowed,false);eq((await f.s.readFile(a,id(s),r,'../body.txt')).allowed,false);
  eq(f.s.ownedManifest(c,id(s)),null);eq(f.p.shelf(a).length,1);eq(f.p.shelf(b).length,1);
 }],
 ['限定版の予約・同時確定','予約上限、取消、発行番号、返金後の欠番',async()=>{
  const f=await fixture(),[,v]=f.offers;
  const x=f.order(v,a),y=f.order(v,b),z=f.order(v,c);check(f.reserve(v,a,x).allowed);check(f.reserve(v,b,y).allowed);eq(f.reserve(v,c,z).allowed,false);
  f.orders.get(y).status='canceled';await f.s.cancelReservation(y);check(f.reserve(v,c,z).allowed);
  await Promise.all([f.pay(x),f.pay(x),f.pay(z)]);eq(f.s.inventory(id(v)).issued,2);eq(new Set([f.s.serialFor(a,id(v)).number,f.s.serialFor(c,id(v)).number]).size,2);
  await f.refund(x);eq(f.s.inventory(id(v)).remaining,0);eq(f.s.inventory(id(v)).refunded,1);eq(f.s.serialFor(a,id(v)),null);eq(f.p.shelf(c).length,1);
 }],
 ['返金と他商品の保持','返金された注文だけ失効、残りの本は読める',async()=>{
  const f=await fixture(),[s,v]=f.offers,k=await f.buy(s,a);await f.buy(v,a);await f.buy(s,b);
  await reject(()=>f.refund(k,'partially_refunded'),/REFUND_NOT_VERIFIED/);eq(f.p.shelf(a).length,2);
  await f.refund(k);await f.refund(k);eq(f.s.owns(a,id(s)),false);eq(f.s.owns(b,id(s)),true);eq(f.p.shelf(a).length,1);
  check((await read(f.s,a,v)).includes('第1話'));eq((await f.pay(k)).status,'refunded');eq(f.s.owns(a,id(s)),false);
 }],
 ['通知の順序逆転','返金が決済確定より先でも権限を付与しない',async()=>{
  const f=await fixture(),[s,v]=f.offers,k=f.order(s,a),p=f.order(v,b);
  check(f.reserve(v,b,p).allowed);await f.refund(k);await f.refund(p);
  await reject(()=>f.pay(k),/ORDER_REFUNDED/);await reject(()=>f.pay(p),/ORDER_REFUNDED/);
  eq(f.p.shelf(a).length,0);eq(f.p.shelf(b).length,0);eq(f.s.inventory(id(v)).remaining,2);
 }],
 ['本文取得中の返金','非同期で原稿を取得中に返金された場合も返さない',async()=>{
  const f=await fixture(),[s]=f.offers,k=await f.buy(s,a),r=find(f.s,a,s).revisionId;
  let release,start;const ready=new Promise(resolve=>{start=resolve}),gate=new Promise(resolve=>{release=resolve});
  f.setHold(()=>{start();return gate});const pending=f.s.readFile(a,id(s),r,'body.txt');await ready;
  try{await f.refund(k)}finally{release()}eq((await pending).allowed,false);eq(f.p.shelf(a).length,0);
 }],
 ['改訂版・原稿固定','初版の購入者は元の本文、改訂版は別商品',async()=>{
  const f=await fixture(),[,v,,,,,rev]=f.offers;await f.buy(v,a);await f.buy(rev,b);
  const old=await read(f.s,a,v,2),next=await read(f.s,b,rev,2);check(old!==next);check(old.includes('遠くに灯り'));check(next.includes('迷子の猫'));
  eq(f.s.owns(a,id(rev)),false);eq(f.s.owns(b,id(v)),false);
  await f.buy(rev,a);eq(f.p.shelf(a).length,2);eq(await read(f.s,a,v,2),old);
 }],
 ['MY COPYとの共存','無料初読・再読制限・有料所有を区別する',async()=>{
  const q=createDemoCheckout(),k='demo-copy';eq(q.openFree(k,a).scope,'full');q.finishFree(k,a);eq(q.openFree(k,a).scope,'reread');eq(q.openFree(k,b).scope,'full');
  eq(q.owned(k,a),false);const order=q.begin(k,a);await reject(()=>q.complete(order.orderId,b),/見つかりません/);q.complete(order.orderId,a);eq(q.openFree(k,a).scope,'full');
  const f=await fixture(),[s,,,copy]=f.offers;await f.buy(copy,a);eq(f.s.owns(a,id(s)),false);eq(f.p.shelf(a).length,1);eq(f.p.shelf(a)[0].mode,'my_copy');
 }],
 ['巻の途中から再開','第2話から再開、読者・版・商品別の進捗維持',async()=>{
  const f=await fixture(),[s,v]=f.offers;await f.buy(v,a);await f.buy(s,a);
  eq(f.p.update(a,id(v),find(f.s,a,v),0,'complete').index,2);eq(f.p.get(a,id(v)).percent,33);eq(f.p.get(a,id(s)).status,'unread');
  const copy=createReadingProgress(f.s,f.p.exportRows());eq(copy.get(a,id(v)).index,2);eq(copy.get(b,id(v)),null);
  await reject(()=>copy.update(a,id(v),find(f.s,a,v),0),/STALE_PROGRESS/);eq(copy.get(a,id(v)).index,2);
 }],
 ['所有本棚の再読込・再購入','模擬保存の再読込、返金後の非表示、同一版の再購入',async()=>{
  const f=await createShelfExample(),[s,v]=f.offers;f.progress.update(a,id(v),find(f.service,a,v),0,'complete');f.progress.update(a,id(s),find(f.service,a,s),0,'complete');
  const restored=await createShelfExample(JSON.parse(JSON.stringify(f.exportSave())));eq(restored.progress.get(a,id(v)).index,2);
  await restored.apply({type:'refund',readerId:a,offerId:s.id});eq(restored.progress.get(a,id(s)),null);eq(restored.progress.shelf(a).length,1);
  await restored.apply({type:'buy',readerId:a,offerId:s.id});eq(restored.progress.get(a,id(s)).status,'finished');eq(restored.progress.shelf(b).length,1);
 }],
 ['原稿破損・進捗偽装','破損原稿を拒否、読書進捗を入力しても購入権限を増やさない',async()=>{
  const f=await fixture(),[s]=f.offers;await f.buy(s,a);
  f.p.update(a,id(s),find(f.s,a,s),0);const rows=f.p.exportRows();rows[0].readerId=b;const fake=createReadingProgress(f.s,rows);eq(fake.get(b,id(s)),null);eq(fake.shelf(b).length,0);
  const rev=find(f.s,a,s).revisionId;const file=sample.ledger.revisions.find(x=>x.id===rev).files[0];const bytes=f.blobs.get(file.digest);f.blobs.set(file.digest,new Uint8Array(bytes.length));
  await reject(()=>f.s.readFile(a,id(s),rev,file.path),/BLOB_CORRUPT/);
 }]
];
export async function runCommerceRegression(onResult=()=>{}){
 const results=[];
 for(const [name,detail,run] of cases){const start=performance.now();let row;
  try{await run();row={name,detail,ok:true,ms:Math.round(performance.now()-start)}}catch(e){row={name,detail,ok:false,error:String(e?.message||e),ms:Math.round(performance.now()-start)}}
  results.push(row);onResult(row,results.length,cases.length);
 }return results;
}
