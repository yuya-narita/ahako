// AH-01-03: publication identity graph prototype, pure in-memory, no I/O.
const types=Object.freeze({bibliography:'bib',series:'ser',work:'wrk',episode:'ep',volume:'vol',edition:'ed',product:'prd',content:'cnt'});
const tables=Object.freeze({bibliography:'bibliographies',series:'series',work:'works',episode:'episodes',volume:'volumes',edition:'editions',product:'products',content:'contents'});
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const fail=(code,detail='')=>{throw Object.assign(new Error(code+(detail?': '+detail:'')),{code})};
const check=(v,c,d)=>{if(!v)fail(c,d)};
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const exact=(v,ks)=>plain(v)&&Object.keys(v).length===ks.length&&ks.every(k=>own(v,k));
const string=v=>typeof v==='string';
const masterId=v=>string(v)&&/^[A-Za-z0-9_-]{12,80}$/.test(v);
const publicationId=v=>string(v)&&/^[A-Za-z0-9_-]{6,80}$/.test(v);
const oldSeriesId=v=>string(v)&&/^series_[a-f0-9]{32}$/i.test(v);
const idFor=(type,v)=>own(types,type)&&string(v)&&new RegExp('^ah_'+types[type]+'_[a-f0-9]{32}$').test(v);
const fields={
 bibliography:['id','data'],series:['id','bibliographyId'],
 work:['id','seriesId','bibliographyId'],
 episode:['id','workId','label','bibliographyId'],
 volume:['id','scope','kind','label','bibliographyId'],
 edition:['id','target','kind','label','bibliographyId'],
 product:['id','editionId','label'],
 content:['id','workId','episodeId','label']
};
export function emptyRegistry(){
 return {schemaVersion:'1.0',...Object.fromEntries(Object.values(tables).map(k=>[k,[]])),legacyPublications:[],legacySeries:[]};
}
export function newIdentity(type){
 check(own(types,type),'UNKNOWN_TYPE',type);
 return 'ah_'+types[type]+'_'+globalThis.crypto.randomUUID().replaceAll('-','').toLowerCase();
}
// Embedded bibliography shape guard (full schema check is available separately).
function validBibliography(b){
 const strs=['title','subtitle','authorDisplay','publisher','imprint','description'];
 if(!exact(b,['schemaVersion',...strs,'contributors','contentType','genres','keywords','language','series','cover'])||b.schemaVersion!=='1.0'||!strs.every(k=>string(b[k])))return false;
 const uniqueStrings=a=>Array.isArray(a)&&a.every(s=>string(s)&&s.length>0)&&new Set(a).size===a.length;
 if(!Array.isArray(b.contributors)||!b.contributors.every(c=>exact(c,['name','role'])&&string(c.name)&&c.name.length>0&&['author','illustrator','translator','editor','narrator','other'].includes(c.role)))return false;
 if(!['scene','dive-comic','manga','novel','audiobook','fixed-layout','unknown'].includes(b.contentType)||!uniqueStrings(b.genres)||!uniqueStrings(b.keywords))return false;
 if(!exact(b.language,['primary','declared'])||!string(b.language.primary)||!b.language.primary||!uniqueStrings(b.language.declared))return false;
 if(!exact(b.series,['title','episodeLabel','episodeTitle','position'])||!['title','episodeLabel','episodeTitle'].every(k=>string(b.series[k]))||!(b.series.position===null||Number.isInteger(b.series.position)&&b.series.position>=1&&b.series.position<=9999))return false;
 return b.cover===null||exact(b.cover,['kind','ref'])&&(['url','package','hosted'].includes(b.cover.kind)&&string(b.cover.ref)&&b.cover.ref.length>0||['inline','session','unresolved'].includes(b.cover.kind)&&b.cover.ref===null);
}
export function validateRegistry(r){
 check(exact(r,['schemaVersion',...Object.values(tables),'legacyPublications','legacySeries'])&&r.schemaVersion==='1.0','BAD_REGISTRY');
 const index={};
 for(const [type,table] of Object.entries(tables)){
  check(Array.isArray(r[table]),'BAD_TABLE',table);index[type]=new Map();
  for(const row of r[table]){
   check(exact(row,fields[type])&&idFor(type,row.id),'BAD_RECORD',type);
   check(!index[type].has(row.id),'DUPLICATE_ID',row.id);index[type].set(row.id,row);
  }
 }
 const ref=(type,id,nullable=false)=>{if(nullable&&id===null)return null;check(idFor(type,id)&&index[type].has(id),'MISSING_REFERENCE',type+' '+id);return index[type].get(id)};
 const target=(t,allowed)=>{check(exact(t,['type','id'])&&allowed.includes(t.type),'BAD_TARGET');return ref(t.type,t.id)};
 for(const b of r.bibliographies)check(validBibliography(b.data),'BAD_BIBLIOGRAPHY',b.id);
 for(const type of ['series','work','episode','volume','edition'])for(const row of r[tables[type]])ref('bibliography',row.bibliographyId,true);
 for(const w of r.works)ref('series',w.seriesId,true);
 for(const e of r.episodes){ref('work',e.workId);check(string(e.label),'BAD_LABEL')}
 for(const v of r.volumes){
  check(['volume','anthology','magazine'].includes(v.kind)&&string(v.label),'BAD_VOLUME');
  if(v.scope!==null)target(v.scope,['work','series']);
  else check(v.kind!=='volume','VOLUME_NEEDS_SCOPE');
 }
 for(const e of r.editions){target(e.target,['work','episode','volume']);check(['standard','translated','special','revised','other'].includes(e.kind)&&string(e.label),'BAD_EDITION')}
 for(const p of r.products){ref('edition',p.editionId);check(string(p.label),'BAD_LABEL')}
 for(const c of r.contents){
  ref('work',c.workId);const ep=ref('episode',c.episodeId,true);
  check(!ep||ep.workId===c.workId,'CONTENT_WORK_MISMATCH',c.id);check(string(c.label),'BAD_LABEL');
 }
 check(Array.isArray(r.legacyPublications)&&Array.isArray(r.legacySeries),'BAD_LEGACY_TABLE');
 const seenMaster=new Set(),seenPublication=new Set(),seenContent=new Set(),seenLegacySeries=new Set(),seenNewSeries=new Set();
 for(const l of r.legacyPublications){
  check(exact(l,['masterId','publicationId','contentId'])&&masterId(l.masterId)&&publicationId(l.publicationId),'BAD_LEGACY_PUBLICATION');
  ref('content',l.contentId);
  check(!seenMaster.has(l.masterId)&&!seenPublication.has(l.publicationId)&&!seenContent.has(l.contentId),'LEGACY_LINK_CONFLICT');
  seenMaster.add(l.masterId);seenPublication.add(l.publicationId);seenContent.add(l.contentId);
 }
 for(const l of r.legacySeries){
  check(exact(l,['legacySeriesId','seriesId'])&&oldSeriesId(l.legacySeriesId),'BAD_LEGACY_SERIES');
  ref('series',l.seriesId);const key=l.legacySeriesId.toLowerCase();
  check(!seenLegacySeries.has(key)&&!seenNewSeries.has(l.seriesId),'LEGACY_SERIES_CONFLICT');
  seenLegacySeries.add(key);seenNewSeries.add(l.seriesId);
 }
 return r;
}
export function addRecord(registry,type,fieldsWithoutId){
 validateRegistry(registry);check(own(tables,type),'UNKNOWN_TYPE');
 check(plain(fieldsWithoutId)&&!own(fieldsWithoutId,'id'),'ID_ALLOCATOR_ONLY');
 const next=structuredClone(registry),row={...structuredClone(fieldsWithoutId),id:newIdentity(type)};
 next[tables[type]].push(row);validateRegistry(next);return {registry:next,id:row.id};
}
// Verified pair from existing Worker forward and reverse records must agree.
// This checks data consistency only, not authorization or ownership.
export function linkLegacyPublication(registry,{identity,inverse,contentId}){
 validateRegistry(registry);
 check(plain(identity)&&plain(inverse)&&masterId(identity.workId)&&publicationId(identity.publicationId)
 &&identity.workId===inverse.workId&&identity.publicationId===inverse.publicationId
 &&identity.authorId===inverse.authorId&&string(identity.authorId)&&identity.authorId.length>0,'LEGACY_IDENTITY_UNVERIFIED');
 const row={masterId:identity.workId,publicationId:identity.publicationId,contentId};
 const matches=registry.legacyPublications.find(l=>l.masterId===row.masterId||l.publicationId===row.publicationId||l.contentId===row.contentId);
 if(matches){check(matches.masterId===row.masterId&&matches.publicationId===row.publicationId&&matches.contentId===row.contentId,'LEGACY_LINK_CONFLICT');return structuredClone(registry)}
 const next=structuredClone(registry);next.legacyPublications.push(row);return validateRegistry(next);
}
export function linkLegacySeries(registry,legacySeriesId,seriesId){
 validateRegistry(registry);check(oldSeriesId(legacySeriesId),'BAD_LEGACY_SERIES');
 const old=registry.legacySeries.find(l=>l.legacySeriesId.toLowerCase()===legacySeriesId.toLowerCase()||l.seriesId===seriesId);
 if(old){check(old.legacySeriesId===legacySeriesId&&old.seriesId===seriesId,'LEGACY_SERIES_CONFLICT');return structuredClone(registry)}
 const next=structuredClone(registry);next.legacySeries.push({legacySeriesId,seriesId});return validateRegistry(next);
}
export function resolveLegacyPublication(registry,legacyPublicId){
 validateRegistry(registry);
 const link=registry.legacyPublications.find(l=>l.publicationId===legacyPublicId);if(!link)return null;
 const content=registry.contents.find(c=>c.id===link.contentId);
 return {masterId:link.masterId,publicationId:link.publicationId,contentId:content.id,workId:content.workId,episodeId:content.episodeId};
}
// Existing IDs and their identity relations may not silently change or be removed.
// Labels and bibliography references may be corrected; immutable sold editions will
// be defined by AH-01-04/08, not inferred from this draft registry.
export function assertCompatibleEvolution(before,after){
 validateRegistry(before);validateRegistry(after);
 const stable={bibliography:[],series:[],work:['seriesId'],episode:['workId'],volume:['scope','kind'],edition:['target','kind'],product:['editionId'],content:['workId','episodeId']};
 const same=(a,b)=>a===b||plain(a)&&plain(b)&&a.type===b.type&&a.id===b.id;
 for(const [type,table] of Object.entries(tables)){
  const ids=new Map(after[table].map(v=>[v.id,v]));
  for(const old of before[table]){
   const cur=ids.get(old.id);check(cur,'ID_REMOVED',old.id);
   for(const k of stable[type])check(same(old[k],cur[k]),'IDENTITY_REBOUND',old.id+' '+k);
  }
 }
 for(const table of ['legacyPublications','legacySeries']){
  for(const old of before[table])check(after[table].some(v=>Object.keys(old).every(k=>old[k]===v[k])),'LEGACY_LINK_REMOVED',table);
 }
 return after;
}

// Resolve identity chain only; volume contents are intentionally not expanded yet.
export function resolveProduct(registry,productId){
 validateRegistry(registry);
 const product=registry.products.find(p=>p.id===productId);if(!product)return null;
 const edition=registry.editions.find(e=>e.id===product.editionId);
 const target=registry[tables[edition.target.type]].find(t=>t.id===edition.target.id);
 const scope=edition.target.type==='volume'?target.scope:edition.target.type==='episode'?{type:'work',id:target.workId}:{type:'work',id:target.id};
 return {productId:product.id,editionId:edition.id,target:structuredClone(edition.target),scope:structuredClone(scope)};
}
