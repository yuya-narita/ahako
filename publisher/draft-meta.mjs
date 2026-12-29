// Local, reversible trash + pre-publication volume plan. Does not authorize or freeze a sale.
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const exact=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
export const tableFor={series:'series',work:'works',episode:'episodes',volume:'volumes',product:'products'};
export const isTrashed=(s,id)=>(s.trash||[]).includes(id);
export const upgrade=s=>{
 if(s.version===6)return s;
 const x=structuredClone(s);
 if(x.version<2)Object.assign(x,{trash:[],plans:[],covers:[]});
 if(x.version<3)x.prices=[];
 if(x.version<4)x.sales=[];
 return {...x,version:6,issueLimits:[]};
};
export const findRow=(r,type,id)=>r[tableFor[type]]?.find(x=>x.id===id);
export function blockedIds(s){
 const r=s.registry,blocked=new Set();
 const mark=(type,id)=>{if(!id||blocked.has(id))return;blocked.add(id);const x=findRow(r,type,id);if(type==='episode')mark('work',x?.workId);if(type==='work')mark('series',x?.seriesId);if(type==='volume'&&x?.scope)mark(x.scope.type,x.scope.id)};
 for(const l of r.legacySeries)mark('series',l.seriesId);
 for(const l of r.legacyPublications){const c=r.contents.find(x=>x.id===l.contentId);mark('work',c?.workId);mark('episode',c?.episodeId)}
 for(const p of r.products){if(s.drafts.some(d=>d.productId===p.id))continue;blocked.add(p.id);const e=r.editions.find(x=>x.id===p.editionId);mark(e.target.type,e.target.id)}
 for(const w of r.works)if(blocked.has(w.seriesId))blocked.add(w.id);
 for(const e of r.episodes)if(blocked.has(e.workId))blocked.add(e.id);
 for(const v of r.volumes)if(blocked.has(v.scope?.id))blocked.add(v.id);
 return blocked;
}
const targetOf=(r,editionId)=>r.editions.find(x=>x.id===editionId)?.target;
const availableContent=(s,c)=>!isTrashed(s,c.workId)&&!isTrashed(s,c.episodeId);
function inScope(r,v,c){return !v.scope||v.scope.type==='work'&&c.workId===v.scope.id||v.scope.type==='series'&&r.works.find(w=>w.id===c.workId)?.seriesId===v.scope.id}
const bibTitle=(r,id)=>r.bibliographies.find(b=>b.id===id)?.data.title;
export function contentChoices(s,volumeId){
 const r=s.registry,v=findRow(r,'volume',volumeId);check(v,'巻が見つかりません');
 return r.contents.filter(c=>inScope(r,v,c)&&availableContent(s,c)).map(c=>{
 const work=findRow(r,'work',c.workId),ep=findRow(r,'episode',c.episodeId);
 return {id:c.id,workId:c.workId,episodeId:c.episodeId,label:ep?.label||bibTitle(r,work.bibliographyId)||c.label,workTitle:bibTitle(r,work.bibliographyId)||'作品',number:ep?Number(/^第\s*(\d+)\s*話/.exec(ep.label)?.[1]||0):0,whole:!ep,hasEpisodes:!ep&&r.episodes.some(e=>e.workId===work.id&&!isTrashed(s,e.id))};
 }).sort((a,b)=>a.workTitle.localeCompare(b.workTitle,'ja')||a.number-b.number);
}
export const standardEdition=(s,volumeId)=>s.registry.editions.find(e=>e.target.type==='volume'&&e.target.id===volumeId&&e.kind==='standard');
export const planFor=(s,volumeId,editionId=null)=>{const ed=editionId?s.registry.editions.find(e=>e.id===editionId&&e.target.type==='volume'&&e.target.id===volumeId):standardEdition(s,volumeId);return ed?(s.plans||[]).find(p=>p.editionId===ed.id)||{editionId:ed.id,coverDigest:null,entries:[]}:null};
const maxBytes=1024*1024,maxTotal=8*1024*1024;
function coverShape(a){
 check(exact(a,['digest','mime','base64'])&&/^[a-f0-9]{64}$/.test(a.digest)&&['image/png','image/jpeg','image/webp'].includes(a.mime)&&typeof a.base64==='string'&&a.base64.length<=Math.ceil(maxBytes/3)*4&&a.base64.length>0&&a.base64.length%4===0,'表紙データが不正です');return a.base64.length/4*3-(a.base64.endsWith('==')?2:a.base64.endsWith('=')?1:0)
}
export function coverBytes(a){
 const n=coverShape(a);check(n>0&&n<=maxBytes&&/^[A-Za-z0-9+/]+={0,2}$/.test(a.base64),'表紙データが不正です');
 let b;try{b=Uint8Array.from(atob(a.base64),x=>x.charCodeAt(0))}catch{throw Error('表紙データが不正です')}
 check(b.length>0&&b.length<=maxBytes&&imageType(b)===a.mime,'表紙形式またはサイズが不正です');return b
}
function imageType(b){if(b.length>=24&&[137,80,78,71,13,10,26,10].every((x,i)=>b[i]===x))return 'image/png';if(b.length>=4&&b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg';if(b.length>=16&&String.fromCharCode(...b.slice(0,4))==='RIFF'&&String.fromCharCode(...b.slice(8,12))==='WEBP')return 'image/webp';return null}
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
export async function makeCover(bytes){
 const b=new Uint8Array(bytes);const mime=imageType(b);check(mime&&b.byteLength<=maxBytes,'表紙はPNG・JPEG・WebP、1MiB以下です');
 const digest=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',b)));let str='';for(let i=0;i<b.length;i+=8192)str+=String.fromCharCode(...b.subarray(i,i+8192));return {digest,mime,base64:btoa(str)}
}
export async function verifyCovers(s){for(const a of s.covers||[]){const b=coverBytes(a);check(hex(new Uint8Array(await crypto.subtle.digest('SHA-256',b)))===a.digest,'表紙のハッシュが一致しません')}return s}
export function validateMeta(s){
 const r=s.registry;check(Array.isArray(s.trash)&&Array.isArray(s.plans)&&Array.isArray(s.covers),'編集台帳が不正です');
 const all=new Set(Object.values(tableFor).flatMap(t=>r[t].map(x=>x.id))),blocked=blockedIds(s);
 check(new Set(s.trash).size===s.trash.length&&s.trash.every(id=>all.has(id)&&!blocked.has(id)),'ごみ箱に参照専用または不明なIDがあります');
 const active=id=>!isTrashed(s,id);
 for(const w of r.works)if(active(w.id))check(active(w.seriesId),'所属シリーズを先に復元してください');
 for(const e of r.episodes)if(active(e.id))check(active(e.workId),'所属作品を先に復元してください');
 for(const v of r.volumes)if(active(v.id))check(active(v.scope?.id),'対象作品・シリーズを先に復元してください');
 for(const p of r.products)if(active(p.id))check(active(targetOf(r,p.editionId)?.id),'関連する商品を先に削除、または対象を先に復元してください');
 const covers=new Map();let sum=0;
 for(const a of s.covers){check(!covers.has(a.digest),'表紙IDが重複しています');const size=coverShape(a);check(size>0&&size<=maxBytes,'表紙サイズが不正です');sum+=size;covers.set(a.digest,a)}
 check(sum<=maxTotal,'表紙の保存合計は8MiBまでです');
 const usedPlans=new Set();
 for(const p of s.plans){
  check(exact(p,['editionId','coverDigest','entries'])&&!usedPlans.has(p.editionId)&&Array.isArray(p.entries)&&p.entries.length<=1000&&(p.coverDigest===null||covers.has(p.coverDigest)),'収録案が不正です');usedPlans.add(p.editionId);
  const t=targetOf(r,p.editionId),v=findRow(r,'volume',t?.id);check(t?.type==='volume'&&v&&(standardEdition(s,v.id)?.id===p.editionId||r.editions.find(e=>e.id===p.editionId)?.kind==='revised'&&r.products.some(pr=>pr.editionId===p.editionId&&s.drafts.some(d=>d.productId===pr.id)))&&!blocked.has(v.id),'収録案の巻は編集できません');
  const seen=new Set();
  for(const x of p.entries){const c=r.contents.find(c=>c.id===x?.contentId);check(exact(x,['contentId','label','toc'])&&c&&inScope(r,v,c)&&!seen.has(x.contentId)&&typeof x.label==='string'&&x.label.trim()&&x.label.length<=200&&typeof x.toc==='boolean','収録作品・順序・目次が不正です');seen.add(x.contentId);if(active(v.id))check(availableContent(s,c),'収録中の話・作品です。巻の収録から外してから削除してください')}
 }
 return s
}
export function savePlan(before,volumeId,entries,cover,editionId=null){
 const s=structuredClone(upgrade(before)),v=findRow(s.registry,'volume',volumeId),ed=editionId?s.registry.editions.find(e=>e.id===editionId&&e.target.type==='volume'&&e.target.id===volumeId):standardEdition(s,volumeId);check(v&&ed&&(ed.kind==='standard'||ed.kind==='revised'&&s.registry.products.some(p=>p.editionId===ed.id&&s.drafts.some(d=>d.productId===p.id&&!isTrashed(s,p.id))))&&!isTrashed(s,volumeId)&&!blockedIds(s).has(volumeId),'編集できる通常版がありません');
 const old=planFor(s,volumeId,ed.id);let coverDigest=old.coverDigest;
 if(cover===null)coverDigest=null;
 else if(cover){coverBytes(cover);const existing=s.covers.find(a=>a.digest===cover.digest);if(existing)check(existing.base64===cover.base64&&existing.mime===cover.mime,'表紙IDが競合しています');else s.covers.push(structuredClone(cover));coverDigest=cover.digest}
 const next={editionId:ed.id,coverDigest,entries:structuredClone(entries)};
 s.plans=s.plans.filter(p=>p.editionId!==ed.id);s.plans.push(next);
 const used=new Set(s.plans.map(p=>p.coverDigest));s.covers=s.covers.filter(a=>used.has(a.digest));return validateMeta(s)
}
function episodeNumber(r,e){return r.bibliographies.find(b=>b.id===e.bibliographyId)?.data.series.position||Number(/^第\s*(\d+)\s*話/.exec(e.label)?.[1]||0)}
export function trashItem(before,type,id,restore=false){
 const s=structuredClone(upgrade(before)),r=s.registry,x=findRow(r,type,id);check(x,'対象が見つかりません');check(!blockedIds(s).has(id),'旧公開・参照商品は削除できません');
 if(restore){check(isTrashed(s,id),'ごみ箱にありません');if(type==='episode'){const n=episodeNumber(r,x);check(!n||!r.episodes.some(e=>e.id!==id&&!isTrashed(s,e.id)&&e.workId===x.workId&&episodeNumber(r,e)===n),'同じ話数が既にあります。先に整理してください')}if(type==='volume')check(!r.volumes.some(v=>v.id!==id&&!isTrashed(s,v.id)&&v.kind===x.kind&&v.label===x.label&&v.scope?.type===x.scope?.type&&v.scope?.id===x.scope?.id),'同じ巻名が既にあります');s.trash=s.trash.filter(x=>x!==id)}
 else{check(!isTrashed(s,id),'既に削除されています');if(type==='series')check(!r.works.some(w=>w.seriesId===id&&!isTrashed(s,w.id)),'所属作品を先に整理してください');if(type==='work')check(!r.episodes.some(e=>e.workId===id&&!isTrashed(s,e.id)),'登録済みの話を先に整理してください');if(type==='series'||type==='work')check(!r.volumes.some(v=>v.scope?.id===id&&!isTrashed(s,v.id)),'関連する巻を先に整理してください');s.trash.push(id)}
 return validateMeta(s)
}
