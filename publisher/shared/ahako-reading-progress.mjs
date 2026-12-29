// AH-03-12: reading UI state only, NOT evidence of entitlement or consumption.
// Server must inject authenticated reader ID and a trusted persistent repository.
const check=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code})};
const str=x=>typeof x==='string'&&x.length>0&&x.length<=256;
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const copy=structuredClone;
const key=(r,p,e,d)=>JSON.stringify([r,p,e,d]);
export function createReadingProgress(entitlements,initialRows=[]){
 const rows=new Map();
 check(Array.isArray(initialRows)&&initialRows.length<=10000,'BAD_PROGRESS_STORE');
 for(const x of initialRows){
  check(x&&str(x.readerId)&&str(x.productId)&&str(x.editionId)&&digest(x.digest)&&integer(x.version)&&x.version>0&&integer(x.index)&&x.index>0&&str(x.revisionId)&&Array.isArray(x.completed)&&x.completed.length<=1000&&x.completed.every(str)&&new Set(x.completed).size===x.completed.length,'BAD_PROGRESS_ROW');
  const k=key(x.readerId,x.productId,x.editionId,x.digest);check(!rows.has(k),'DUPLICATE_PROGRESS');
  rows.set(k,copy({readerId:x.readerId,productId:x.productId,editionId:x.editionId,digest:x.digest,version:x.version,index:x.index,revisionId:x.revisionId,completed:x.completed}));
 }
 const manifest=(r,p)=>entitlements.ownedManifest(r,p);
 function state(readerId,m){
  const k=key(readerId,m.productId,m.editionId,m.digest),row=rows.get(k);
  if(row&&m.entries[row.index-1]?.revisionId===row.revisionId&&row.completed.every(id=>m.entries.some(e=>e.revisionId===id)))return row;
  // An invalid saved cursor cannot broaden access. Restart at first entry.
  return {readerId,productId:m.productId,editionId:m.editionId,digest:m.digest,version:row?.version??0,index:1,revisionId:m.entries[0].revisionId,completed:[]};
 }
 function view(row,m){
  const completedCount=row.completed.length,total=m.entries.length;
  return {editionId:m.editionId,digest:m.digest,index:row.index,revisionId:row.revisionId,version:row.version,
   completed:copy(row.completed),completedCount,total,percent:Math.round(completedCount*100/total),status:completedCount===total?'finished':row.version?'reading':'unread',label:m.entries[row.index-1].label};
 }
 function get(readerId,productId){
  const m=manifest(readerId,productId);return m?view(state(readerId,m),m):null;
 }
 function shelf(readerId){
  return entitlements.listOwnedBooks(readerId).map(b=>({...b,progress:get(readerId,b.productId)}));
 }
 // Update exact immutable location, with optimistic version comparison.
 // 'complete' explicitly marks one entry and moves to next. It is not first-read gating.
 function update(readerId,productId,location,expectedVersion,action='seek'){
  const m=manifest(readerId,productId);check(m,'NOT_OWNED');
  check(location&&location.editionId===m.editionId&&location.digest===m.digest&&integer(location.index)&&location.index>0&&m.entries[location.index-1]?.revisionId===location.revisionId,'INVALID_LOCATION');
  const prev=state(readerId,m);check(integer(expectedVersion)&&expectedVersion===prev.version,'STALE_PROGRESS');
  check(action==='seek'||action==='complete'||action==='restart','BAD_PROGRESS_ACTION');
  const completed=new Set(prev.completed);let index=location.index;
  if(action==='complete'){completed.add(location.revisionId);index=Math.min(index+1,m.entries.length)}
  if(action==='restart'){index=1;completed.clear()}
  check(prev.version<Number.MAX_SAFE_INTEGER,'PROGRESS_VERSION_EXHAUSTED');
  const next={readerId,productId,editionId:m.editionId,digest:m.digest,version:prev.version+1,index,revisionId:m.entries[index-1].revisionId,completed:[...completed]};
  rows.set(key(readerId,productId,m.editionId,m.digest),next);return view(next,m);
 }
 return Object.freeze({get,shelf,update,manifest,exportRows:()=>copy([...rows.values()])});
}
