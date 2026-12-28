// AH-01-05: offline BCP47 namespace and catalog filtering.
// Registry-driven case/preferred-value mapping; no browser locale guessing.
import data from './iana-language-data.mjs';
export const REGISTRY_DATE=data.date;
const alpha=(s,n,m=n)=>new RegExp('^[a-z]{'+n+','+m+'}$').test(s||'');
const alnum=(s,n,m=n)=>new RegExp('^[a-z0-9]{'+n+','+m+'}$').test(s||'');
const codeSets=Object.fromEntries(Object.entries(data.codes).map(([k,v])=>[k,new Set(v.split(' '))]));
const depSets=Object.fromEntries(Object.entries(data.deprecated).map(([k,v])=>[k,new Set(v.split(' '))]));
const specials=new Set(['mul','und','zxx']);
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const titleCase=s=>s[0].toUpperCase()+s.slice(1);
const result=(tag,status,notes=[])=>({tag,status,notes});
const invalid=note=>result(null,'invalid',[note]);
const registered=(k,v)=>codeSets[k].has(v);
const prefixMatches=(tag,p)=>tag===p||tag.startsWith(p+'-');
// IANA snapshot validates registered language/script/region/variant/extlang.
// Extension payload semantics (u/t etc.) are not validated; mark for review.
export function normalizeTag(input,{legacy=false}={}){
 if(input===undefined||input===null||typeof input==='string'&&!input.trim())return result(null,'missing');
 if(typeof input!=='string')return invalid('NOT_STRING');
 let raw=input.trim(),notes=[];
 if(raw.length>255)return invalid('TOO_LONG'); // AHAKO input cap, not RFC maximum
 if(/^(auto|inherit)$/i.test(raw))return legacy?result(null,'missing',['LEGACY_SENTINEL']):invalid('LEGACY_SENTINEL');
 if(legacy&&raw.includes('_')){raw=raw.replaceAll('_','-');notes.push('LEGACY_UNDERSCORE')}
 const lo=raw.toLowerCase();
 if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(lo))return invalid('BAD_CHARACTERS');
 const whole=own(data.whole,lo)?data.whole[lo]:null;
 if(whole?.preferred){const r=normalizeTag(whole.preferred);return result(r.tag,r.status,[...notes,'PREFERRED_TAG',...r.notes])}
 if(whole?.kind==='grandfathered')return result(whole.tag,whole.deprecated?'deprecated':'valid',[...notes,'GRANDFATHERED']);
 const p=lo.split('-');let i=0;
 if(p[0]==='x'){if(p.length<2||!p.slice(1).every(s=>alnum(s,1,8)))return invalid('BAD_PRIVATE_USE');return result(lo,'private',[...notes,'PRIVATE_USE'])}
 if(!alpha(p[0],2,8)||p[0].length===4)return invalid('BAD_LANGUAGE');
 let primary=p[i++],extlangs=[];
 if(primary.length<=3)while(extlangs.length<3&&alpha(p[i],3))extlangs.push(p[i++]);
 let script=alpha(p[i],4)?p[i++]:null;
 let region=alpha(p[i],2)||/^\d{3}$/.test(p[i]||'')?p[i++]:null;
 const variants=[];
 while(alnum(p[i],5,8)||/^\d[a-z0-9]{3}$/.test(p[i]||'')){if(variants.includes(p[i]))return invalid('REPEATED_VARIANT');variants.push(p[i++])}
 const extensions=[],singles=new Set();
 while(alnum(p[i],1)&&p[i]!=='x'){
  const key=p[i++],segments=[];if(singles.has(key))return invalid('REPEATED_EXTENSION');singles.add(key);
  while(alnum(p[i],2,8))segments.push(p[i++]);
  if(!segments.length)return invalid('EMPTY_EXTENSION');extensions.push([key,...segments]);
 }
 let privateUse=[];if(p[i]==='x'){i++;privateUse=p.slice(i);if(!privateUse.length||!privateUse.every(s=>alnum(s,1,8)))return invalid('BAD_PRIVATE_USE');i=p.length}
 if(i!==p.length)return invalid('BAD_SUBTAG_ORDER');
 if(!registered('language',primary))return result(null,'unknown',['UNREGISTERED_LANGUAGE']);
 for(const ex of extlangs){
  if(!registered('extlang',ex))return result(null,'unknown',['UNREGISTERED_EXTLANG']);
  if(!(data.extlangPrefixes[ex]||[]).includes(primary))return invalid('EXTLANG_PREFIX_MISMATCH');
 }
 // Registry entries currently describe a single extlang; do not accept ambiguous chains.
 if(extlangs.length>1)return invalid('EXTLANG_CHAIN_UNSUPPORTED');
 for(const [k,s] of [['script',script],['region',region],...variants.map(v=>['variant',v])])if(s&&!registered(k,s))return result(null,'unknown',['UNREGISTERED_'+k.toUpperCase()]);
 let deprecated=false;
 const pref=(k,v)=>{
  if(!v)return v;
  if(own(data.preferred[k],v)){notes.push('PREFERRED_SUBTAG');return data.preferred[k][v].toLowerCase()}
  if(depSets[k].has(v)){deprecated=true;notes.push('DEPRECATED_SUBTAG')}
  return v;
 };
 // Prefix for variants is advisory in RFC5646: report, don't silently rewrite.
 let prefix=[primary,...extlangs,script,region].filter(Boolean).join('-');
 for(const v of variants){const prefv=data.variantPrefixes[v];if(prefv?.length&&!prefv.some(x=>prefixMatches(prefix,x)))notes.push('VARIANT_PREFIX_REVIEW');prefix+='-'+v}
 if(extlangs.length){primary=pref('extlang',extlangs[0]);extlangs=[];notes.push('EXTLANG_CANONICALIZED')}
 primary=pref('language',primary);script=pref('script',script);region=pref('region',region);
 const canonVariants=variants.map(v=>pref('variant',v));if(new Set(canonVariants).size!==canonVariants.length)return invalid('REPEATED_CANONICAL_VARIANT');
 extensions.sort((a,b)=>a[0].localeCompare(b[0],'en'));
 const tag=[primary,script&&titleCase(script),region&&region.toUpperCase(),...canonVariants,...extensions.flat(),...(privateUse.length?['x',...privateUse]:[])].filter(Boolean).join('-');
 if(extensions.length)return result(tag,'extension',[...notes,'EXTENSION_REVIEW']);
 if(privateUse.length)return result(tag,'private',[...notes,'PRIVATE_USE']);
 return result(tag,deprecated?'deprecated':'valid',notes);
}
export const isConcreteTag=tag=>typeof tag==='string'&&tag.length>0&&!specials.has(tag.split('-')[0].toLowerCase())&&!/^x-/i.test(tag);
export function normalizeProfile(input,{legacy=false}={}){
 const issues=[],x=input&&typeof input==='object'?input:{};
 function parse(v,field){
  const r=normalizeTag(v,{legacy});
  if(r.status!=='valid'||r.notes.length)issues.push({field,input:typeof v==='string'?v:null,status:r.status,notes:r.notes});
  return r.tag;
 }
 const parsedPrimary=parse(x.primary,'primary'),primary=parsedPrimary||'und',declared=[];
 const eligible=t=>typeof t==='string'&&!specials.has(t.split('-')[0].toLowerCase());
 const add=t=>{if(eligible(t)&&!declared.includes(t))declared.push(t)};
 add(primary);
 if(Array.isArray(x.declared))x.declared.forEach((s,i)=>{const t=parse(s,'declared['+i+']');if(t&&!eligible(t))issues.push({field:'declared['+i+']',input:s,status:'summary-only',notes:['NOT_CONCRETE']});add(t)});
 else if(x.declared!==undefined)issues.push({field:'declared',input:null,status:'invalid',notes:['NOT_ARRAY']});
 if(primary==='zxx'&&declared.length)issues.push({field:'primary',input:'zxx',status:'conflict',notes:['NO_LINGUISTIC_CONTENT_CONFLICT']});
 return {profile:{primary,declared},issues};
}
// Preserve original fields. Per-scene explicit language tags add evidence;
// missing/auto/inherit never classify visual pages or infer from text.
export function profileFromScene(doc,manifest={}){
 if(!doc||doc.format!=='scene-format'||String(doc.version)!=='1.0'||!Array.isArray(doc.scenes))throw Error('NOT_SCENE_FORMAT');
 const primary=doc.language!==undefined&&doc.language!==null&&String(doc.language).trim()?doc.language:manifest.language;
 const declared=Array.isArray(doc.languages)?[...doc.languages]:[];
 if(doc.languages!==undefined&&!Array.isArray(doc.languages))declared.push(doc.languages);
 for(const s of doc.scenes)if(s?.language!==undefined&&s.language!==null)declared.push(s.language);
 const r=normalizeProfile({primary,declared},{legacy:true});
 const a=normalizeTag(doc.language,{legacy:true}),b=normalizeTag(manifest.language,{legacy:true});
 if(a.tag&&b.tag&&a.tag!==b.tag)r.issues.push({field:'manifest.language',input:manifest.language,status:'conflict',notes:['DOCUMENT_PRIORITY']});
 return r;
}
export function matchesLanguage(profile,query){
 if(query==='*')return true;
 const r=normalizeTag(query,{legacy:true});if(!r.tag)return false;
 const needle=r.tag.toLowerCase();
 const tags=[profile?.primary,...(Array.isArray(profile?.declared)?profile.declared:[])];
 return tags.some(t=>typeof t==='string'&&prefixMatches(t.toLowerCase(),needle));
}
export function languageLabel(tag,locale='ja'){
 const r=normalizeTag(tag,{legacy:true});if(!r.tag)return '未設定';
 try{return new Intl.DisplayNames([locale],{type:'language',fallback:'code'}).of(r.tag)||r.tag}catch{return r.tag}
}
