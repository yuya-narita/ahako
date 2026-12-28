// AH-01-02 / read-only bibliography adapter. Browser/Node, no dependencies.
// No writes, requests, ID generation, or changes to source .scene.
const obj=v=>v&&typeof v==='object'&&!Array.isArray(v)?v:{};
const str=v=>typeof v==='string'?v.trim():'';
const first=(...v)=>v.map(str).find(Boolean)||'';
const uniq=v=>[...new Set(v.map(str).filter(Boolean))];
const positive=v=>{const n=typeof v==='number'||typeof v==='string'&&/^\d+$/.test(v.trim())?Number(v):0;return Number.isSafeInteger(n)&&n>=1&&n<=9999?n:null};
const types=new Set(['scene','dive-comic','manga','novel','audiobook','fixed-layout','unknown']);
const genres=new Set(['fantasy','romance','horror','mystery','sf','everyday','essay','other']);
const roles=new Set(['author','illustrator','translator','editor','narrator','other']);
function coverRef(v){
 const ref=str(v);if(!ref)return null;
 // Never copy large inline image bytes or transient blob URLs into metadata.
 if(/^data:/i.test(ref))return {kind:'inline',ref:null};
 if(/^blob:/i.test(ref))return {kind:'session',ref:null};
 if(/^https?:\/\//i.test(ref))return {kind:'url',ref};
 if(/^\/?(?:\.\/)?assets\//i.test(ref)&&!ref.includes('\\')&&!ref.split('/').includes('..'))return {kind:'package',ref};
 if(/^\/?asset\//i.test(ref)||/^[A-Za-z0-9_-]{12,96}(?:\.[A-Za-z0-9]{1,8})?$/.test(ref))return {kind:'hosted',ref};
 return {kind:'unresolved',ref:null};
}
function normalize(input){
 const v=obj(input), s=obj(v.series), langs=obj(v.language);
 const contributors=Array.isArray(v.contributors)?v.contributors.map(c=>({name:str(c?.name),role:roles.has(c?.role)?c.role:'other'})).filter(c=>c.name):[];
 const display=str(v.authorDisplay);
 if(display&&!contributors.some(c=>c.role==='author'))contributors.unshift({name:display,role:'author'});
 return {
  schemaVersion:'1.0', title:str(v.title),subtitle:str(v.subtitle),
  authorDisplay:display||contributors.filter(c=>c.role==='author').map(c=>c.name).join('、'),
  contributors,publisher:str(v.publisher),imprint:str(v.imprint),description:str(v.description),
  contentType:types.has(v.contentType)?v.contentType:'unknown',
  genres:uniq(Array.isArray(v.genres)?v.genres:[]),keywords:uniq(Array.isArray(v.keywords)?v.keywords:[]),
  language:{primary:str(langs.primary)||'und',declared:uniq(Array.isArray(langs.declared)?langs.declared:[])},
  series:{title:str(s.title),episodeLabel:str(s.episodeLabel),episodeTitle:str(s.episodeTitle),position:positive(s.position)},
  cover:coverRef(v.coverSource)
 };
}
export function bibliographyFromScene(document,manifest={}){
 const d=obj(document),m=obj(manifest),a=obj(d.metadata),ms=obj(m.series),p=obj(d.publication),ps=obj(p.series);
 if(d.format!=='scene-format'||String(d.version)!=='1.0'||!Array.isArray(d.scenes)||!d.scenes.length)throw Error('scene-format 1.0 の文書を指定してください');
 const manga=d.extensions?.ahakoManga;
 const pages=manga?.project?.pages;
 const contentType=manga?(Array.isArray(pages)&&pages.length?(pages.every(x=>typeof x?.pageImage==='string'&&x.pageImage)?'manga':'dive-comic'):'unknown'):'scene';
 const conflicts=[];
 for(const [field,x,y] of [
  ['title',d.title,m.title],['author',d.author,m.author],['language',d.language,m.language],
  ['subtitle',a.subtitle,m.subtitle],['description',a.description,m.description],
  ['series.title',a.seriesTitle,ms.title],['series.episodeLabel',a.episode,ms.episode],['series.episodeTitle',a.episodeTitle,m.episodeTitle],
  ['cover',d.cover?.src,m.cover?.image]
 ])if(str(x)&&str(y)&&str(x)!==str(y))conflicts.push(field);
 const rawGenre=first(a.genre,d.genre);
 const record=normalize({
  title:first(d.title,m.title),authorDisplay:first(d.author,p.authorDisplayName,m.author),
  subtitle:first(a.subtitle,d.subtitle,m.subtitle),description:first(a.description,d.description,m.description),
  contentType,genres:rawGenre?[genres.has(rawGenre.toLowerCase())?rawGenre.toLowerCase():rawGenre]:[],
  language:{primary:first(d.language,m.language),declared:d.languages},
  series:{title:first(ps.title,a.seriesTitle,ms.title),episodeLabel:first(a.episode,ms.episode),episodeTitle:first(a.episodeTitle,m.episodeTitle),position:positive(ps.episodeNumber)??positive(a.episodeNumber)??positive(ms.episodeNumber)},
  coverSource:first(d.cover?.src,m.cover?.image)
 });
 return {record,conflicts};
}
export function bibliographyFromCatalog(row){
 const r=obj(row);
 return normalize({title:r.title,subtitle:r.subtitle,
  authorDisplay:first(r.author,r.author?.displayName),description:r.description,
  contentType:r.format==='scene'?'scene':r.format==='manga'?'unknown':'unknown', // public listing cannot tell flat vs Dive
  genres:typeof r.genre==='string'?[r.genre]:[],
  language:{primary:r.language,declared:r.languages},
  series:{title:r.seriesTitle,episodeLabel:r.episodeLabel,episodeTitle:r.episodeTitle,position:r.episodeNumber},
  coverSource:r.coverUrl
 });
}
// New-publication form/adapter entry point, for future Publisher use.
// contentType and contributor roles are explicit; no guessing from file name/genre.
export function bibliographyFromInput(input){return normalize(input);}
