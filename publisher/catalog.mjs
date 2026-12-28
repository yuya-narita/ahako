// AH-03-02 — local draft bibliography management. Registry schema and storage unchanged.
import {validate} from './model.mjs?v=0302';
import {addRecord,assertCompatibleEvolution} from './shared/ahako-publication-registry.mjs';
import {bibliographyFromInput} from './shared/ahako-bibliography.mjs';
import {normalizeTag} from './shared/ahako-language.mjs';
const tables={series:'series',work:'works',episode:'episodes',volume:'volumes'};
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const clone=structuredClone;
const text=(v,max=200,required=true)=>{check(typeof v==='string','文字列を入力してください');v=v.trim();check((!required||v)&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v),'文字数または入力内容を確認してください');return v};
const number=v=>{const n=Number(v);check(/^\d+$/.test(String(v))&&Number.isInteger(n)&&n>=1&&n<=9999,'番号は1〜9999です');return n};
const formats=['novel','manga','scene','dive-comic','audiobook','fixed-layout'];
const bibliography=(r,row)=>r.bibliographies.find(b=>b.id===row?.bibliographyId)?.data;
const row=(r,type,id)=>r[tables[type]]?.find(x=>x.id===id);
const name=(r,type,id)=>{const x=row(r,type,id);return !x?'':type==='episode'||type==='volume'?x.label:bibliography(r,x)?.title||'名称未設定'};
function add(s,type,data){const out=addRecord(s.registry,type,data);s.registry=out.registry;return out.id}
const finish=(old,s)=>{assertCompatibleEvolution(old.registry,s.registry);return validate(s)};
function bib(s,data){return add(s,'bibliography',{data:bibliographyFromInput(data)})}
function standard(s,type,id,bibliographyId){return add(s,'edition',{target:{type,id},kind:'standard',label:'通常版',bibliographyId})}
function content(s,workId,episodeId,label){return add(s,'content',{workId,episodeId,label})}
// Protect legacy-linked objects and imported/reference products, including parents.
function protection(s){
 const r=s.registry,blocked=new Set();
 const mark=(type,id)=>{if(!id||blocked.has(id))return;blocked.add(id);const x=row(r,type,id);if(type==='episode')mark('work',x?.workId);if(type==='work')mark('series',x?.seriesId);if(type==='volume'&&x?.scope)mark(x.scope.type,x.scope.id)};
 for(const l of r.legacySeries)mark('series',l.seriesId);
 for(const l of r.legacyPublications){const c=r.contents.find(x=>x.id===l.contentId);mark('work',c?.workId);mark('episode',c?.episodeId)}
 for(const p of r.products){if(s.drafts.some(d=>d.productId===p.id))continue;const e=r.editions.find(x=>x.id===p.editionId);mark(e.target.type,e.target.id)}
 // A protected series/work may have a frozen external context; conservatively protect its descendants.
 for(const w of r.works)if(blocked.has(w.seriesId))blocked.add(w.id);
 for(const e of r.episodes)if(blocked.has(e.workId))blocked.add(e.id);
 for(const v of r.volumes)if(blocked.has(v.scope?.id))blocked.add(v.id);
 return blocked;
}
const ensureEditable=(s,id)=>check(!protection(s).has(id),'旧公開作品・参照商品に関連するため、この台帳では変更できません');
function freshBib(s,old,data){const src=old||bibliographyFromInput({});return add(s,'bibliography',{data:{...clone(src),...data}})}
function updateBib(s,type,target,data){const old=target.bibliographyId;const id=freshBib(s,bibliography(s.registry,target),data);row(s.registry,type,target.id).bibliographyId=id; // only the target and its matching standard editions get the new metadata
 for(const e of s.registry.editions)if(e.target.type===type&&e.target.id===target.id&&e.kind==='standard'&&(e.bibliographyId===old||e.bibliographyId===null))e.bibliographyId=id;
 return id;
}
function workBib(input){const title=text(input.title),author=text(input.author||'',160,false),description=input.description||'';check(typeof description==='string'&&description.length<=2000,'紹介は2000文字まで');const lang=normalizeTag(input.language);check(lang.status==='valid'&&lang.tag,'言語コードを確認してください');check(formats.includes(input.contentType),'作品形式を選択してください');return bibliographyFromInput({title,authorDisplay:author,description,contentType:input.contentType,language:{primary:lang.tag,declared:['und','zxx','mul'].includes(lang.tag)?[]:[lang.tag]}})}
function episodeName(n,title){return '第'+n+'話'+(title?'　'+title:'')}
function numberOf(r,e){const b=bibliography(r,e);if(b?.series?.position)return b.series.position;const m=/^第\s*(\d+)\s*話/.exec(e.label);return m?Number(m[1]):null}
function uniqueEpisode(r,workId,n,except){check(!r.episodes.some(e=>e.workId===workId&&e.id!==except&&numberOf(r,e)===n),'同じ話数が登録されています')}
export function catalog(s){validate(s);const r=s.registry,blocked=protection(s);
 return {
 series:r.series.map(x=>({...x,title:name(r,'series',x.id),locked:blocked.has(x.id)})),
 works:r.works.map(x=>({...x,title:name(r,'work',x.id),seriesTitle:name(r,'series',x.seriesId),data:clone(bibliography(r,x)||{}),locked:blocked.has(x.id)})),
 episodes:r.episodes.map(x=>({...x,title:x.label,episodeTitle:bibliography(r,x)?.series?.episodeTitle||x.label.replace(/^第\s*\d+\s*話\s*/,''),number:numberOf(r,x),workTitle:name(r,'work',x.workId),locked:blocked.has(x.id)})).sort((a,b)=>(a.number??10000)-(b.number??10000)),
 volumes:r.volumes.map(x=>({...x,title:x.label,scopeTitle:x.scope?name(r,x.scope.type,x.scope.id):'複数作品',locked:blocked.has(x.id)}))
 };
}
export function saveEntity(before,type,input,id=null){
 validate(before);check(Object.hasOwn(tables,type),'登録種別が不正です');const s=clone(before),r=s.registry,old=id?row(r,type,id):null;if(id){check(old,'対象が見つかりません');ensureEditable(s,id)}
 let result=id;
 if(type==='series'){
  const title=text(input.title);
  if(old)updateBib(s,type,old,{title});else result=add(s,'series',{bibliographyId:bib(s,{title})});
 }else if(type==='work'){
  const data=workBib(input),seriesId=input.seriesId||null;check(!seriesId||row(r,'series',seriesId),'シリーズがありません');if(seriesId)ensureEditable(s,seriesId);
  if(old){
   // AH-01 makes identity relations immutable; do not silently switch a work's series.
   check(old.seriesId===seriesId,'既存作品のシリーズ所属は変更できません');
   updateBib(s,type,old,{title:data.title,authorDisplay:data.authorDisplay,contributors:[...data.contributors,...(bibliography(r,old)?.contributors||[]).filter(c=>c.role!=='author')],description:data.description,contentType:data.contentType,language:data.language});
  }else{
   const b=add(s,'bibliography',{data});result=add(s,'work',{seriesId,bibliographyId:b});content(s,result,null,data.title);standard(s,'work',result,b);
  }
 }else if(type==='episode'){
  const workId=input.workId,work=row(r,'work',workId);check(work,'作品を選択してください');ensureEditable(s,workId);if(old)check(old.workId===workId,'話の所属作品を変更できません');
  const n=number(input.number),title=text(input.title||'',160,false);uniqueEpisode(r,workId,n,id);const label=episodeName(n,title);
  const base=bibliography(r,work)||bibliographyFromInput({}),series={...base.series,episodeLabel:'第'+n+'話',episodeTitle:title,position:n};
  if(old){old.label=label;updateBib(s,type,old,{title:title||'第'+n+'話',series});}
  else{const b=freshBib(s,base,{title:title||'第'+n+'話',series});result=add(s,'episode',{workId,label,bibliographyId:b});content(s,workId,result,label);standard(s,'episode',result,b)}
 }else{
  const kind=input.kind;check(['volume','anthology','magazine'].includes(kind),'巻の種類を選択してください');
  const scope=input.scopeId?{type:input.scopeType,id:input.scopeId}:null;check(!scope||['work','series'].includes(scope.type)&&row(r,scope.type,scope.id),'対象を選択してください');check(scope||kind!=='volume','単行本には作品またはシリーズが必要です');if(scope)ensureEditable(s,scope.id);
  const label=text(input.title);
  check(!r.volumes.some(v=>v.id!==id&&v.kind===kind&&v.scope?.type===scope?.type&&v.scope?.id===scope?.id&&v.label===label),'同じ名称の巻が登録されています');
  if(old){check(old.kind===kind&&old.scope?.type===scope?.type&&old.scope?.id===scope?.id,'巻の種類・所属を変更できません');old.label=label;if(old.bibliographyId)updateBib(s,type,old,{title:label})}
  else{result=add(s,'volume',{scope,kind,label,bibliographyId:null});standard(s,'volume',result,null)}
 }
 return {state:finish(before,s),id:result};
}
export function addEpisodeRange(before,workId,start,end){
 const a=number(start),b=number(end);check(b>=a&&b-a<100,'一括追加は1〜100話ずつです');let state=before,ids=[];
 // Atomic: no in-place changes and no store writes until all entries validate.
 for(let n=a;n<=b;n++){const x=saveEntity(state,'episode',{workId,number:n,title:''});state=x.state;ids.push(x.id)}
 return {state,ids};
}
// Explicit, narrowly-scoped local-only attachment for an already created standalone work.
// The original AH-01 guard is used with just this approved null->series relation normalized.
export function attachSeries(before,workId,seriesId){
 validate(before);const s=clone(before),r=s.registry,w=row(r,'work',workId);check(w&&w.seriesId===null&&row(r,'series',seriesId),'未所属の作品とシリーズを選択してください');ensureEditable(s,workId);ensureEditable(s,seriesId);
 const editions=new Set(r.editions.filter(e=>e.target.type==='work'&&e.target.id===workId).map(e=>e.id));
 check(r.products.some(p=>editions.has(p.editionId)&&before.drafts.some(d=>d.productId===p.id)),'既存の参照作品は所属変更できません。新規作品をシリーズ内に作成してください');
 w.seriesId=seriesId;const baseline=clone(before);row(baseline.registry,'work',workId).seriesId=seriesId;return finish(baseline,s);
}
