// AH-01-04, isolated append-only collection ledger prototype.
// All changes return a new ledger. Bytes are kept outside it by SHA-256.
import {validateRegistry,assertCompatibleEvolution,resolveProduct} from './ahako-publication-registry.mjs';
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const exact=(v,keys)=>plain(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const check=(v,code,detail='')=>{if(!v)throw Object.assign(new Error(code+(detail?': '+detail:'')),{code})};
const str=v=>typeof v==='string';
const dig=v=>str(v)&&/^[a-f0-9]{64}$/.test(v);
const revId=v=>str(v)&&/^ah_rev_[a-f0-9]{32}$/.test(v);
const editionId=v=>str(v)&&/^ah_ed_[a-f0-9]{32}$/.test(v);
const pathOK=v=>str(v)&&v.length>0&&v.length<=1024&&!/[\\\u0000-\u001f\u007f:]/.test(v)&&!v.split('/').some(p=>!p||p==='.'||p==='..');
const formats=['scene-package','text','epub','pdf','audio','image-set'];
const roles=['main','bonus','front','back'];
const canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':plain(v)?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v);
const same=(a,b)=>canonical(a)===canonical(b);
const copy=structuredClone;
const bytes=v=>v instanceof Uint8Array?v:new Uint8Array(v);
export async function sha256(v){
 check(v instanceof Uint8Array||v instanceof ArrayBuffer,'BAD_BYTES');
 return [...new Uint8Array(await crypto.subtle.digest('SHA-256',v))].map(x=>x.toString(16).padStart(2,'0')).join('');
}
const hashObject=v=>sha256(new TextEncoder().encode(canonical(v)));
const freezeFields=(f,revisions)=>({editionId:f.editionId,entries:f.entries,frozenAt:f.frozenAt,revisions:f.entries.map(e=>revisions.get(e.revisionId))});
export const emptyLedger=()=>({schemaVersion:'1.0',blobs:[],revisions:[],drafts:[],frozen:[]});

function indexUnique(rows,key,code){
 const index=new Map();for(const row of rows){check(!index.has(row[key]),code,row[key]);index.set(row[key],row)}return index;
}
function validateStructure(registry,l){
 validateRegistry(registry);
 check(exact(l,['schemaVersion','blobs','revisions','drafts','frozen'])&&l.schemaVersion==='1.0','BAD_LEDGER');
 for(const k of ['blobs','revisions','drafts','frozen'])check(Array.isArray(l[k]),'BAD_TABLE',k);
 for(const b of l.blobs)check(exact(b,['digest','byteLength'])&&dig(b.digest)&&Number.isSafeInteger(b.byteLength)&&b.byteLength>=0,'BAD_BLOB');
 const blobs=indexUnique(l.blobs,'digest','DUPLICATE_BLOB');
 const contents=new Map(registry.contents.map(c=>[c.id,c]));
 const works=new Map(registry.works.map(w=>[w.id,w]));
 const episodes=new Map(registry.episodes.map(e=>[e.id,e]));
 const volumes=new Map(registry.volumes.map(v=>[v.id,v]));
 const editions=new Map(registry.editions.map(e=>[e.id,e]));
 const revisionKeys=new Set();
 for(const r of l.revisions){
  check(exact(r,['id','contentId','format','entryPath','files'])&&revId(r.id)&&contents.has(r.contentId)&&formats.includes(r.format)&&pathOK(r.entryPath)&&Array.isArray(r.files)&&r.files.length>0,'BAD_REVISION');
  let previous='';
  for(const f of r.files){
   check(exact(f,['path','digest'])&&pathOK(f.path)&&dig(f.digest)&&blobs.has(f.digest),'BAD_FILE_REFERENCE');
   check(f.path>previous,'DUPLICATE_OR_UNSORTED_PATH',f.path);previous=f.path;
  }
  check(r.files.some(f=>f.path===r.entryPath),'MISSING_ENTRY');
  if(r.format==='scene-package')check(r.entryPath!=='manifest.json'&&r.files.some(f=>f.path==='manifest.json'),'MISSING_MANIFEST');
  const key=canonical([r.contentId,r.format,r.entryPath,r.files]);
  check(!revisionKeys.has(key),'DUPLICATE_REVISION');revisionKeys.add(key);
 }
 const revisions=indexUnique(l.revisions,'id','DUPLICATE_REVISION_ID');
 const seen=new Set();
 for(const [table,locked] of [[l.drafts,false],[l.frozen,true]]){
  for(const row of table){
   check(exact(row,locked?['editionId','entries','frozenAt','digest']:['editionId','entries'])&&editionId(row.editionId)&&editions.has(row.editionId)&&Array.isArray(row.entries),'BAD_COLLECTION');
   check(!seen.has(row.editionId),'DUPLICATE_COLLECTION');seen.add(row.editionId);
   if(locked){
    check(str(row.frozenAt)&&Number.isFinite(Date.parse(row.frozenAt))&&new Date(row.frozenAt).toISOString()===row.frozenAt&&dig(row.digest),'BAD_FROZEN_METADATA');
    check(row.entries.some(e=>e?.role==='main'),'NO_MAIN_CONTENT');
   }
   const e=editions.get(row.editionId),target=e.target;
   const scope=target.type==='volume'?volumes.get(target.id).scope:target.type==='episode'?{type:'work',id:episodes.get(target.id).workId}:target;
   const usedContent=new Set();let prevRole=0;
   for(const item of row.entries){
    check(exact(item,['revisionId','label','role','toc'])&&revId(item.revisionId)&&revisions.has(item.revisionId)&&str(item.label)&&item.label.trim().length>0&&roles.includes(item.role)&&typeof item.toc==='boolean','BAD_ENTRY');
    const rev=revisions.get(item.revisionId),c=contents.get(rev.contentId);
    check(!usedContent.has(c.id),'DUPLICATE_CONTENT',c.id);usedContent.add(c.id);
    // Main and supplements must stay within scoped work/series; episode main
    // must be that episode. Unscoped anthology/magazine allows cross-work content,
    // subject to future rights checks (no authorization inferred).
    if(scope?.type==='work')check(c.workId===scope.id,'OUTSIDE_COLLECTION_SCOPE');
    if(scope?.type==='series')check(works.get(c.workId).seriesId===scope.id,'OUTSIDE_COLLECTION_SCOPE');
    if(target.type==='episode'&&item.role==='main')check(c.episodeId===target.id,'OUTSIDE_EPISODE');
    const order=item.role==='front'?0:item.role==='back'?2:1;
    check(order>=prevRole,'BAD_SECTION_ORDER');prevRole=order;
   }
  }
 }
 return {blobs,revisions,editions};
}
export async function validateLedger(registry,l){
 const {revisions}=validateStructure(registry,l);
 for(const f of l.frozen)check(await hashObject(freezeFields(f,revisions))===f.digest,'FROZEN_DIGEST_MISMATCH',f.editionId);
 return l;
}
// Register a revision from trusted, distribution-ready file bytes.
// Return only newly referenced blobs for persistence; caller must persist and
// verify them atomically before committing its ledger. No network/rights checking.
export async function registerRevision(registry,ledger,{contentId,format,entryPath,files}){
 await validateLedger(registry,ledger);
 check(registry.contents.some(c=>c.id===contentId)&&formats.includes(format)&&pathOK(entryPath)&&Array.isArray(files)&&files.length>0,'BAD_REVISION_INPUT');
 // Reject obvious author Master packages; a trusted Publisher still needs to
 // sanitize/check all files and resolve rights upstream before registration.
 if(format==='scene-package'){
  const get=p=>files.find(f=>f?.path===p)?.data;
  let m,d;try{m=JSON.parse(new TextDecoder().decode(get('manifest.json')));d=JSON.parse(new TextDecoder().decode(get(entryPath)))}catch{check(false,'BAD_SCENE_PACKAGE_JSON')}
  check(m?.package==='scene-package'&&String(m.packageVersion)==='1.0'&&(m.entry||'scene.json')===entryPath&&d?.format==='scene-format'&&String(d.version)==='1.0'&&Array.isArray(d.scenes)&&d.scenes.length>0,'BAD_SCENE_PACKAGE');
  check(String(m.packageRole||'').toLowerCase()!=='master'&&String(d.package?.role||'').toLowerCase()!=='master'&&!Object.hasOwn(d.studio?.identity||{},'ownerKey')&&!Object.hasOwn(m,'ownerKey'),'PRIVATE_MASTER_NOT_ALLOWED');
 }
 const next=copy(ledger),known=new Map(next.blobs.map(b=>[b.digest,b])),newBlobs=[],refs=[],paths=new Set();
 for(const f of files){
  check(exact(f,['path','data'])&&pathOK(f.path)&&!paths.has(f.path),'BAD_INPUT_FILE');
  paths.add(f.path);check(f.data instanceof Uint8Array||f.data instanceof ArrayBuffer,'BAD_BYTES');
  // Snapshot bytes before asynchronous digest.
  const data=new Uint8Array(bytes(f.data)),digest=await sha256(data),byteLength=data.byteLength;
  const old=known.get(digest);
  if(old)check(old.byteLength===byteLength,'BLOB_LENGTH_MISMATCH');
  else{const b={digest,byteLength};next.blobs.push(b);known.set(digest,b);newBlobs.push({digest,data})}
  refs.push({path:f.path,digest});
 }
 refs.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 const existing=next.revisions.find(r=>r.contentId===contentId&&r.format===format&&r.entryPath===entryPath&&same(r.files,refs));
 if(existing)return {ledger:next,revisionId:existing.id,newBlobs};
 const id='ah_rev_'+crypto.randomUUID().replaceAll('-','').toLowerCase();
 next.revisions.push({id,contentId,format,entryPath,files:refs});await validateLedger(registry,next);
 return {ledger:next,revisionId:id,newBlobs};
}
export async function setDraft(registry,ledger,edition,entries){
 await validateLedger(registry,ledger);
 check(!ledger.frozen.some(x=>x.editionId===edition),'EDITION_ALREADY_FROZEN');
 const next=copy(ledger),row={editionId:edition,entries:copy(entries)};
 next.drafts=next.drafts.filter(x=>x.editionId!==edition);next.drafts.push(row);return validateLedger(registry,next);
}
export async function freezeEdition(registry,ledger,edition){
 await validateLedger(registry,ledger);
 // Idempotent retry on the same snapshot.
 if(ledger.frozen.some(x=>x.editionId===edition))return copy(ledger);
 const draft=ledger.drafts.find(x=>x.editionId===edition);check(draft,'DRAFT_NOT_FOUND');
 check(draft.entries.some(x=>x.role==='main'),'NO_MAIN_CONTENT');
 const next=copy(ledger),fields={editionId:edition,entries:copy(draft.entries),frozenAt:new Date().toISOString()};
 next.drafts=next.drafts.filter(x=>x.editionId!==edition);
 next.frozen.push({...fields,digest:await hashObject(freezeFields(fields,new Map(next.revisions.map(r=>[r.id,r]))))});return validateLedger(registry,next);
}
// For persistence: compare each immutable revision, blob, and frozen edition
// against the previous committed snapshot, in addition to identity compatibility.
export async function assertLedgerEvolution(beforeRegistry,before,afterRegistry,after){
 assertCompatibleEvolution(beforeRegistry,afterRegistry);
 await validateLedger(beforeRegistry,before);await validateLedger(afterRegistry,after);
 for(const [table,key] of [['blobs','digest'],['revisions','id'],['frozen','editionId']]){
  const index=new Map(after[table].map(x=>[x[key],x]));
  for(const row of before[table])check(index.has(row[key])&&same(index.get(row[key]),row),'IMMUTABLE_RECORD_CHANGED',table+' '+row[key]);
 }
 return after;
}
// Plan for a *frozen* edition only. This is NOT a reader authorization check.
export async function readPlan(registry,ledger,productId){
 const {revisions,blobs}=validateStructure(registry,ledger);await validateLedger(registry,ledger);
 const product=resolveProduct(registry,productId);check(product,'PRODUCT_NOT_FOUND');
 const edition=ledger.frozen.find(x=>x.editionId===product.editionId);check(edition,'EDITION_NOT_FROZEN');
 const unique=new Set();
 const entries=edition.entries.map((e,i)=>{
  const revision=revisions.get(e.revisionId);revision.files.forEach(f=>unique.add(f.digest));
  return {...copy(e),index:i+1,contentId:revision.contentId,format:revision.format,entryPath:revision.entryPath,files:copy(revision.files)};
 });
 return {productId,editionId:edition.editionId,digest:edition.digest,entries,toc:entries.filter(e=>e.toc).map(e=>({index:e.index,label:e.label})),uniqueBlobs:[...unique].map(d=>copy(blobs.get(d)))};
}
// Optional read-time verification. Caller supplies private blob store; this
// function verifies digest + length, but grants no access or public URLs.
export async function verifyPlanBytes(plan,getBytes){
 for(const b of plan.uniqueBlobs){
  const data=await getBytes(b.digest);
  check(data instanceof Uint8Array||data instanceof ArrayBuffer,'BLOB_MISSING',b.digest);
  check(data.byteLength===b.byteLength&&await sha256(data)===b.digest,'BLOB_INTEGRITY_FAILURE',b.digest);
 }
 return true;
}
