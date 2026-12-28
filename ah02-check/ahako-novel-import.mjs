// AH-02-01: browser-only original manuscript intake. No upload, publish, or .scene rewrite.
export const LIMITS=Object.freeze({text:8*1024*1024,docx:24*1024*1024,epub:24*1024*1024,zipDeclared:64*1024*1024,zipExtracted:32*1024*1024,zipEntries:2048,xml:8*1024*1024,image:4*1024*1024,imagesTotal:12*1024*1024,blocks:50000});
const fail=(code,message=code)=>{throw Object.assign(new Error(message),{code})};
const check=(x,code,message)=>{if(!x)fail(code,message)};
const textRun=(text,marks=[])=>({kind:'text',text,marks});
const plain=r=>r.map(x=>x.kind==='text'||x.kind==='ruby'||x.kind==='link'?x.text:x.alt||'').join('');
const toBytes=v=>v instanceof Uint8Array?v:new Uint8Array(v);
const basename=name=>String(name||'原稿').split(/[\\/]/).at(-1).slice(0,240);
const normalizeLines=s=>s.replace(/\r\n?/g,'\n');
const safeText=s=>check(!/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(s),'BINARY_TEXT','テキストに未対応の制御文字があります。');
function decodeText(bytes,encoding='auto'){
 check(['auto','utf-8','shift_jis','utf-16le','utf-16be'].includes(encoding),'ENCODING');
 const bom=bytes[0]===0xef&&bytes[1]===0xbb&&bytes[2]===0xbf?'utf-8':bytes[0]===0xff&&bytes[1]===0xfe?'utf-16le':bytes[0]===0xfe&&bytes[1]===0xff?'utf-16be':null;
 if(encoding!=='auto'&&bom&&bom!==encoding)fail('BOM_MISMATCH','BOMと選択文字コードが一致していません。');
 let used=encoding==='auto'?bom||'utf-8':encoding,s;
 try{s=new TextDecoder(used,{fatal:true}).decode(bytes)}catch(e){
  if(encoding!=='auto'||bom)fail('DECODE_FAILED','文字コードを確認してください。');
  fail('ENCODING_REVIEW','UTF-8として読めません。Shift_JISなどを指定して取り込んでください。');
 }
 safeText(s);return {text:normalizeLines(s),encoding:used};
}
function rubyRuns(s,marks=[],warn=()=>{}){
 // Explicit Aozora notation ｜漢字《かんじ》 and common kanji-only shorthand.
 const re=/[｜|]([^｜|《》\n]+)《([^《》\n]+)》|([\p{Script=Han}々〆ヶ]+)《([^《》\n]+)》/gu;
 const a=[];let p=0;
 for(const m of s.matchAll(re)){if(m.index>p)a.push(textRun(s.slice(p,m.index),marks));a.push({kind:'ruby',text:m[1]??m[3],reading:m[2]??m[4],marks});p=m.index+m[0].length}
 if(p<s.length)a.push(textRun(s.slice(p),marks));return a;
}
function createDoc(filename,format,encoding){
 return {format:'ahako-novel',version:'1.0',title:basename(filename).replace(/\.[^.]+$/,''),language:'und',source:{filename:basename(filename),format,encoding},blocks:[],assets:[],warnings:[]};
}
function builder(doc){
 const seen=new Set();return {warn(code){if(!seen.has(code)){doc.warnings.push(code);seen.add(code)}},add(type,runs=[],extra={}){check(doc.blocks.length<LIMITS.blocks,'TOO_MANY_BLOCKS','段落数が上限を超えています。原稿を分割してください。');doc.blocks.push({id:'b'+String(doc.blocks.length+1).padStart(6,'0'),type,runs,...extra});}};
}
function parseTxt(doc,s){const b=builder(doc);for(const line of s.split('\n'))b.add(line===''?'blank':'paragraph',rubyRuns(line));}
function markdownInline(s,b,marks=[]){
 // Deliberately bounded subset. Unknown syntax remains literal, never HTML.
 const re=/!\[([^\]\n]*)\]\(([^)\n]+)\)|\[([^\]\n]+)\]\(([^)\n]+)\)|\*\*([^*\n]+)\*\*|__([^_\n]+)__|\*([^*\n]+)\*|_([^_\n]+)_|`([^`\n]+)`/g;
 let pos=0;const out=[];
 for(const m of s.matchAll(re)){
  out.push(...rubyRuns(s.slice(pos,m.index),marks));
  if(m[1]!==undefined){out.push({kind:'image',assetId:null,alt:m[1],target:m[2]});b.warn('MARKDOWN_IMAGE_REFERENCE_ONLY')}
  else if(m[3]!==undefined){out.push({kind:'link',text:m[3],target:m[4],marks});b.warn('LINKS_NOT_OPENED')}
  else if(m[5]!==undefined||m[6]!==undefined)out.push(...rubyRuns(m[5]??m[6],[...marks,'bold']));
  else if(m[7]!==undefined||m[8]!==undefined)out.push(...rubyRuns(m[7]??m[8],[...marks,'italic']));
  else out.push(textRun(m[9],[...marks,'code']));
  pos=m.index+m[0].length;
 }
 out.push(...rubyRuns(s.slice(pos),marks));return out;
}
function parseMarkdown(doc,s){
 const b=builder(doc),lines=s.split('\n');let para=[],fence=null,code=[],firstHeading=true;
 const flush=()=>{if(para.length){b.add('paragraph',markdownInline(para.join('\n'),b));para=[]}};
 for(let i=0;i<lines.length;i++){
  const line=lines[i],f=line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
  if(fence){if(f&&f[1][0]===fence[0]&&f[1].length>=fence.length&&!f[2].trim()){b.add('code',[textRun(code.join('\n'),['code'])]);code=[];fence=null}else code.push(line);continue}
  if(f){flush();fence=f[1];if(f[2].trim())b.warn('CODE_LANGUAGE_NOT_STORED');continue}
  if(!line.trim()){flush();b.add('blank');continue}
  const h=line.match(/^ {0,3}(#{1,6})[ \t]+(.+?)\s*#*\s*$/);
  const under=i+1<lines.length&&lines[i+1].match(/^ {0,3}(=+|-+)\s*$/);
  if(h||under&&line.trim()&&!/^[-*>]/.test(line.trim())){flush();const level=h?h[1].length:under[1][0]==='='?1:2,runs=markdownInline(h?h[2]:line,b);b.add('heading',runs,{level});if(firstHeading&&level===1){doc.title=plain(runs)||doc.title;firstHeading=false}if(!h)i++;continue}
  if(/^ {0,3}(?:\*\s*){3,}$|^ {0,3}(?:-\s*){3,}$|^ {0,3}(?:_\s*){3,}$/.test(line)){flush();b.add('separator');continue}
  const q=line.match(/^ {0,3}> ?(.*)$/);if(q){flush();b.add('quote',markdownInline(q[1],b));continue}
  const l=line.match(/^( {0,3})([-+*]|\d+[.)])[ \t]+(.*)$/);if(l){flush();b.add('list-item',markdownInline(l[3],b),{marker:l[2]});continue}
  if(/<[^>]+>|^\s*\||^\s*\[.+\]:|^\s{4,}\S|^\s*\[\^/.test(line))b.warn('MARKDOWN_UNSUPPORTED_LITERAL');
  para.push(line);
 }
 if(fence){b.warn('UNCLOSED_CODE_FENCE');b.add('code',[textRun(code.join('\n'),['code'])])}flush();
}
const u16=(d,i)=>d.getUint16(i,true),u32=(d,i)=>d.getUint32(i,true);
const CRC_TABLE=Uint32Array.from({length:256},(_,n)=>{for(let j=0;j<8;j++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0});
function crc32(bytes){let c=0xffffffff;for(const x of bytes)c=CRC_TABLE[(c^x)&255]^(c>>>8);return (c^0xffffffff)>>>0}
function safeZipPath(n){return !!n&&n.length<=512&&!/[\\:\u0000-\u001f\u007f]/.test(n)&&!n.startsWith('/')&&!n.split('/').some((s,i,a)=>s==='..'||s==='.'||!s&&i!==a.length-1)}
export function openDocxZip(bytes,kind='DOCX'){
 const ar=toBytes(bytes),d=new DataView(ar.buffer,ar.byteOffset,ar.byteLength);
 check(ar.length>=22&&ar.length<=LIMITS.docx,'ZIP_SIZE',kind+'が破損しているかサイズ上限を超えています。');
 let end=-1;for(let i=ar.length-22;i>=Math.max(0,ar.length-65557);i--)if(u32(d,i)===0x06054b50&&i+22+u16(d,i+20)===ar.length){end=i;break}
 check(end>=0,'BAD_ZIP','有効な'+kind+' ZIPではありません。');
 const n=u16(d,end+10),size=u32(d,end+12),start=u32(d,end+16);
 check(u16(d,end+4)===0&&u16(d,end+6)===0&&u16(d,end+8)===n&&n>0&&n<=LIMITS.zipEntries&&start+size===end,'ZIP_FORMAT','分割ZIP・ZIP64などは未対応です。');
 let p=start,total=0,extracted=0;const entries=new Map(),ranges=[],decoder=new TextDecoder('utf-8',{fatal:true});
 for(let i=0;i<n;i++){
  check(p+46<=end&&u32(d,p)===0x02014b50,'ZIP_CENTRAL');
  const flag=u16(d,p+8),method=u16(d,p+10),crc=u32(d,p+16),packed=u32(d,p+20),len=u32(d,p+24),nl=u16(d,p+28),el=u16(d,p+30),cl=u16(d,p+32),offset=u32(d,p+42);
  check(p+46+nl+el+cl<=end&&!(flag&0x2041)&&[0,8].includes(method)&&u16(d,p+34)===0,'ZIP_UNSUPPORTED');
  const name=decoder.decode(ar.subarray(p+46,p+46+nl));check(safeZipPath(name)&&!entries.has(name),'ZIP_PATH');
  check(offset+30<=start&&u32(d,offset)===0x04034b50,'ZIP_LOCAL');const lf=u16(d,offset+6),lm=u16(d,offset+8),ln=u16(d,offset+26),le=u16(d,offset+28),data=offset+30+ln+le;
  check(data+packed<=start&&flag===lf&&method===lm&&decoder.decode(ar.subarray(offset+30,offset+30+ln))===name,'ZIP_HEADER_MISMATCH');
  if(!(flag&8))check(u32(d,offset+14)===crc&&u32(d,offset+18)===packed&&u32(d,offset+22)===len,'ZIP_HEADER_MISMATCH');
  check(method!==0||packed===len,'ZIP_SIZE_MISMATCH');total+=len;check(total<=LIMITS.zipDeclared,'ZIP_EXPANSION_LIMIT');
  ranges.push([offset,data+packed]);entries.set(name,{data,packed,len,method,crc});p+=46+nl+el+cl;
 }
 check(p===end,'ZIP_CENTRAL');ranges.sort((a,b)=>a[0]-b[0]);for(let i=1;i<ranges.length;i++)check(ranges[i-1][1]<=ranges[i][0],'ZIP_OVERLAP');
 const cache=new Map();
 async function read(name,max=LIMITS.xml){
  const e=entries.get(name);if(!e)return null;check(e.len<=max,'ENTRY_SIZE_LIMIT');if(cache.has(name))return cache.get(name);
  check(extracted+e.len<=LIMITS.zipExtracted,'ZIP_EXPANSION_LIMIT');let out;
  if(e.method===0)out=ar.slice(e.data,e.data+e.packed);
  else{
   check(typeof DecompressionStream==='function','DEFLATE_UNSUPPORTED','このブラウザでは'+kind+'を展開できません。');
   let stream;try{stream=new Blob([ar.subarray(e.data,e.data+e.packed)]).stream().pipeThrough(new DecompressionStream('deflate-raw'))}catch{fail('DEFLATE_UNSUPPORTED',kind+'の圧縮形式に対応していません。')}
   const reader=stream.getReader();out=new Uint8Array(e.len);let pos=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;if(pos+value.length>e.len){await reader.cancel();fail('ZIP_EXPANSION_LIMIT')}out.set(value,pos);pos+=value.length}check(pos===e.len,'ZIP_SIZE_MISMATCH')}finally{reader.releaseLock()}
  }
  check(crc32(out)===e.crc,'ZIP_CRC_MISMATCH');extracted+=out.length;cache.set(name,out);return out;
 }
 return {names:[...entries.keys()],read};
}
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main',R='http://schemas.openxmlformats.org/officeDocument/2006/relationships',A='http://schemas.openxmlformats.org/drawingml/2006/main';
const P='http://schemas.openxmlformats.org/package/2006/relationships';
const direct=(el,ns,name)=>Array.from(el?.children||[]).find(c=>c.namespaceURI===ns&&c.localName===name);
const w=(el,name)=>direct(el,W,name),val=(el,name)=>el?.getAttributeNS(W,name)||'';
const parseXml=bytes=>{
 if(!bytes)return null;
 let s;try{s=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{fail('XML_ENCODING','UTF-8のDOCX XMLのみ対応しています。')}
 check(!/<!\s*(?:DOCTYPE|ENTITY)/i.test(s),'XML_DTD','DTD・外部実体を含むXMLは読み込めません。');
 const d=new DOMParser().parseFromString(s,'application/xml');check(!d.querySelector('parsererror'),'BAD_XML','DOCXのXMLが破損しています。');return d;
};
const base64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(s)};
const imageMime=b=>b.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v)?'image/png':b[0]===255&&b[1]===216&&b[2]===255?'image/jpeg':String.fromCharCode(...b.subarray(0,6)).match(/^GIF8[79]a$/)?'image/gif':String.fromCharCode(...b.subarray(0,4))==='RIFF'&&String.fromCharCode(...b.subarray(8,12))==='WEBP'?'image/webp':null;
function relativePart(target){
 if(!target||/[\\:%?#\u0000-\u001f]/.test(target))return null;
 const parts=target.startsWith('/')?[]:['word'];for(const p of target.replace(/^\//,'').split('/')){if(!p||p==='.')continue;if(p==='..'){if(!parts.length)return null;parts.pop()}else parts.push(p)}
 const name=parts.join('/');return safeZipPath(name)&&name.startsWith('word/media/')?name:null;
}
async function parseDocx(doc,bytes){
 const b=builder(doc),zip=openDocxZip(bytes);
 check(zip.names.includes('[Content_Types].xml')&&zip.names.includes('word/document.xml'),'NOT_DOCX','標準的なWord文書(.docx)ではありません。');
 const types=parseXml(await zip.read('[Content_Types].xml'));check(types&&Array.from(types.documentElement.children).some(n=>n.getAttribute('PartName')==='/word/document.xml'&&n.getAttribute('ContentType')==='application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'),'NOT_DOCX');
 if(zip.names.some(n=>/^word\/(header|footer|footnotes|endnotes|comments)|vbaProject|embeddings\//i.test(n)))b.warn('DOCX_EXTRA_PARTS_OMITTED');
 const tree=parseXml(await zip.read('word/document.xml')),body=w(tree.documentElement,'body');check(body,'DOCX_BODY_MISSING','未対応のWord XML形式です。');
 const styles=parseXml(await zip.read('word/styles.xml')),styleMap=new Map();
 for(const s of styles?.getElementsByTagNameNS(W,'style')||[]){
  const name=val(w(s,'name'),'val'),type=val(s,'styleId'),outline=val(w(w(s,'pPr'),'outlineLvl'),'val');
  const h=(name+' '+type).match(/(?:heading\s*|見出し\s*)([1-6])/i);
  if(h)styleMap.set(type,Number(h[1]));else if(/^(?:title|表題)$/i.test(name)||type==='Title')styleMap.set(type,1);else if(/^[0-5]$/.test(outline))styleMap.set(type,Number(outline)+1);
 }
 const relDoc=parseXml(await zip.read('word/_rels/document.xml.rels')),rels=new Map();
 for(const x of relDoc?.getElementsByTagNameNS(P,'Relationship')||[]){const id=x.getAttribute('Id');check(!rels.has(id),'DUPLICATE_RELATIONSHIP');rels.set(id,{target:x.getAttribute('Target'),external:x.getAttribute('TargetMode')==='External',type:x.getAttribute('Type')})}
 const assetByPath=new Map();let imageTotal=0;
 async function image(id,alt){
  const rel=rels.get(id),placeholder={kind:'image',assetId:null,alt,target:rel?.target||''};
  if(!rel||rel.external||!rel.type?.endsWith('/image')){b.warn('DOCX_IMAGE_UNRESOLVED');return placeholder}
  const name=relativePart(rel.target);if(!name){b.warn('DOCX_IMAGE_UNRESOLVED');return placeholder}
  if(assetByPath.has(name))return {...placeholder,assetId:assetByPath.get(name),target:''};
  let bytes;try{bytes=await zip.read(name,LIMITS.image)}catch(e){if(e.code==='ENTRY_SIZE_LIMIT'){b.warn('DOCX_IMAGE_TOO_LARGE');return placeholder}throw e}
  const mime=bytes&&imageMime(bytes);if(!mime){b.warn('DOCX_IMAGE_UNSUPPORTED');return placeholder}
  if(imageTotal+bytes.length>LIMITS.imagesTotal){b.warn('DOCX_IMAGE_TOTAL_LIMIT');return placeholder}
  check(globalThis.crypto?.subtle,'CRYPTO_UNAVAILABLE','素材の識別に対応したブラウザで開いてください。');
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
  const assetId='sha256:'+hash;if(!doc.assets.some(a=>a.id===assetId)){imageTotal+=bytes.length;doc.assets.push({id:assetId,mime,byteLength:bytes.length,dataBase64:base64(bytes)})}
  assetByPath.set(name,assetId);return {...placeholder,assetId,target:''};
 }
 const getText=el=>Array.from(el?.getElementsByTagNameNS(W,'t')||[],x=>x.textContent).join('');
 const on=el=>el&&(!el.hasAttributeNS(W,'val')||!['0','false','off'].includes(val(el,'val')));
 async function runs(node,marks=[]){
  const out=[];
  for(const x of Array.from(node.children)){
   if(x.namespaceURI!==W){b.warn('DOCX_UNSUPPORTED_OBJECT');continue}
   const n=x.localName;
   if(n==='r'){const props=w(x,'rPr'),next=[...marks];if(on(w(props,'b')))next.push('bold');if(on(w(props,'i')))next.push('italic');if(w(props,'u')&&!['none','0'].includes(val(w(props,'u'),'val')))next.push('underline');out.push(...await runs(x,[...new Set(next)]))}
   else if(n==='t')out.push(textRun(x.textContent,marks));
   else if(n==='tab')out.push(textRun('\t',marks));
   else if(n==='br'||n==='cr'){if(val(x,'type')==='page'){out.push({kind:'page-break'});b.warn('DOCX_PAGE_BREAK_METADATA_ONLY')}else out.push(textRun('\n',marks))}
   else if(n==='ruby'){const text=getText(w(x,'rubyBase')),reading=getText(w(x,'rt'));if(text&&reading)out.push({kind:'ruby',text,reading,marks});else{out.push(textRun(text||reading,marks));b.warn('DOCX_RUBY_INCOMPLETE')}}
   else if(n==='drawing'){const props=Array.from(x.getElementsByTagName('*')).find(e=>e.localName==='docPr');const alt=props?.getAttribute('descr')||props?.getAttribute('title')||'挿絵';const blips=x.getElementsByTagNameNS(A,'blip');if(!blips.length){b.warn('DOCX_DRAWING_UNSUPPORTED');out.push({kind:'image',assetId:null,alt,target:''})}else for(const blip of blips)out.push(await image(blip.getAttributeNS(R,'embed')||blip.getAttributeNS(R,'link'),alt))}
   else if(n==='hyperlink'){b.warn('LINKS_NOT_OPENED');out.push(...await runs(x,marks))}
   else if(['ins','moveTo','smartTag','sdt','sdtContent','fldSimple'].includes(n)){if(['ins','moveTo'].includes(n))b.warn('DOCX_TRACKED_CHANGES_FINAL_VIEW');if(n==='fldSimple')b.warn('DOCX_FIELD_RESULT_ONLY');out.push(...await runs(x,marks))}
   else if(['del','moveFrom'].includes(n))b.warn('DOCX_TRACKED_CHANGES_FINAL_VIEW');
   else if(['instrText','fldChar','footnoteReference','endnoteReference','commentReference','pict','object','sym','txbxContent'].includes(n))b.warn('DOCX_UNSUPPORTED_INLINE');
   else if(!['pPr','rPr','bookmarkStart','bookmarkEnd','proofErr','lastRenderedPageBreak','commentRangeStart','commentRangeEnd','sdtPr'].includes(n))b.warn('DOCX_UNSUPPORTED_INLINE');
  }
  return out;
 }
 async function paragraph(p){
  const props=w(p,'pPr'),style=val(w(props,'pStyle'),'val'),outline=val(w(props,'outlineLvl'),'val');
  const level=/^[0-5]$/.test(outline)?Number(outline)+1:styleMap.get(style)||Number(style.match(/^Heading([1-6])$/i)?.[1])||0;
  const rr=await runs(p);
  if(w(props,'numPr'))b.warn('DOCX_LIST_NUMBERING_NOT_RESOLVED');
  if(w(props,'pageBreakBefore'))b.warn('DOCX_PAGE_BREAK_METADATA_ONLY');
  b.add(level?'heading':w(props,'numPr')?'list-item':rr.length?'paragraph':'blank',rr,level?{level}:w(props,'numPr')?{marker:'•'}:{});
 }
 async function bodyNodes(el){for(const x of Array.from(el.children)){
  if(x.namespaceURI!==W){b.warn('DOCX_UNSUPPORTED_BLOCK');continue}
  if(x.localName==='p')await paragraph(x);
  else if(x.localName==='tbl'){
   b.warn('DOCX_TABLE_FLATTENED');
   for(const row of Array.from(x.children).filter(e=>e.namespaceURI===W&&e.localName==='tr')){
    const rr=[];let first=true;
    for(const cell of Array.from(row.children).filter(e=>e.namespaceURI===W&&e.localName==='tc')){
     if(!first)rr.push(textRun('\t'));first=false;
     let firstP=true;for(const p of Array.from(cell.getElementsByTagNameNS(W,'p'))){if(!firstP)rr.push(textRun('\n'));firstP=false;rr.push(...await runs(p))}
    }
    b.add('table-row',rr);
   }
  }else if(['sdt','sdtContent','ins','moveTo'].includes(x.localName)){if(['ins','moveTo'].includes(x.localName))b.warn('DOCX_TRACKED_CHANGES_FINAL_VIEW');await bodyNodes(x)}
  else if(['del','moveFrom'].includes(x.localName))b.warn('DOCX_TRACKED_CHANGES_FINAL_VIEW');
  else if(!['sectPr','sdtPr'].includes(x.localName))b.warn('DOCX_UNSUPPORTED_BLOCK');
 }}
 await bodyNodes(body);
 const core=parseXml(await zip.read('docProps/core.xml')),title=core?.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/','title')[0]?.textContent?.trim();
 if(title)doc.title=title;else{const h=doc.blocks.find(b=>b.type==='heading'&&b.level===1);if(h)doc.title=plain(h.runs)||doc.title}
 b.warn('DOCX_PAGE_LAYOUT_NOT_IMPORTED');
}
export async function importNovel({filename,data,encoding='auto'}){
 check(data instanceof Uint8Array||data instanceof ArrayBuffer,'BAD_BYTES');
 const name=basename(filename),ext=name.split('.').at(-1).toLowerCase(),format=ext==='txt'?'txt':['md','markdown'].includes(ext)?'markdown':ext==='docx'?'docx':ext==='epub'?'epub':null;
 check(format,'UNSUPPORTED_FILE','TXT・DOCX・Markdown・EPUBを選択してください。');
 const bytes=toBytes(data);check(bytes.length>0&&bytes.length<=(LIMITS[format]||LIMITS.text),'FILE_SIZE','空ファイル、または上限を超えています。');
 const doc=createDoc(name,format,['docx','epub'].includes(format)?'utf-8':null);
 if(format==='epub')await parseEpub(doc,bytes);else if(format==='docx')await parseDocx(doc,bytes);else{const decoded=decodeText(bytes,encoding);doc.source.encoding=decoded.encoding;if(format==='txt')parseTxt(doc,decoded.text);else parseMarkdown(doc,decoded.text)}
 check(doc.blocks.some(b=>b.runs.some(r=>r.kind==='image'||r.kind==='page-break'||r.text?.trim())),'EMPTY_MANUSCRIPT','本文がありません。');
 return doc;
}

// AH-02-09: EPUB 2/3 reflow intake. Parse inert XML; do not insert publication
// DOM, fetch URLs, run scripts, apply publisher CSS or decrypt resources.
const EPUB_XHTML='http://www.w3.org/1999/xhtml',EPUB_OPF='http://www.idpf.org/2007/opf',EPUB_DC='http://purl.org/dc/elements/1.1/',EPUB_NS='http://www.idpf.org/2007/ops';
const epubKids=e=>Array.from(e?.children||[]),epubTag=e=>String(e?.localName||'').toLowerCase(),epubAttr=(e,k)=>e?.getAttribute(k)||'';
const epubDirect=(e,n)=>epubKids(e).find(c=>epubTag(c)===n);
const epubAll=(e,n)=>Array.from(e?.getElementsByTagNameNS('*',n)||[]);
const epubClean=(s,n=1024)=>String(s||'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').trim().slice(0,n);
function epubXml(bytes,label){
 check(bytes,'EPUB_MISSING_PART','EPUBが参照しているファイルがありません：'+label);
 let s;try{s=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{fail('EPUB_XML_ENCODING','UTF-8のEPUB XMLのみ対応しています。')}
 // Allow the usual XHTML external declaration without resolving it. Internal
 // subsets/entities are rejected, and XML is never parsed in HTML mode.
 check(!/<!\s*ENTITY|<!\s*DOCTYPE[^>]*\[/i.test(s),'EPUB_DTD','外部実体・内部DTDを含むEPUBは未対応です。');
 s=s.replace(/<!DOCTYPE\s+[^>]*>/gi,'').replace(/&(nbsp|ensp|emsp|thinsp|hellip|mdash|ndash|lsquo|rsquo|ldquo|rdquo|copy|reg);/g,(_,k)=>({nbsp:'&#160;',ensp:'&#8194;',emsp:'&#8195;',thinsp:'&#8201;',hellip:'&#8230;',mdash:'&#8212;',ndash:'&#8211;',lsquo:'&#8216;',rsquo:'&#8217;',ldquo:'&#8220;',rdquo:'&#8221;',copy:'&#169;',reg:'&#174;'}[k]));
 const d=new DOMParser().parseFromString(s,'application/xml');check(d.documentElement&&!d.querySelector('parsererror'),'EPUB_BAD_XML','EPUBのXMLを読み込めません：'+label);
 // xml:base is not supported; never reinterpret archive paths using it.
 check(![d.documentElement,...epubAll(d.documentElement,'*')].some(x=>x.getAttributeNS?.('http://www.w3.org/XML/1998/namespace','base')),'EPUB_XML_BASE','xml:baseを指定するEPUBには未対応です。');
 return d.documentElement;
}
function epubResolve(base,href){
 if(typeof href!=='string'||!href||href.length>2048||/^[a-z][a-z0-9+.-]*:|^\/|[\\?\u0000-\u001f]/i.test(href))return null;
 const hash=href.indexOf('#'),raw=hash<0?href:href.slice(0,hash),frag=hash<0?'':href.slice(hash+1);let fragment;
 try{fragment=decodeURIComponent(frag);if(/[\u0000-\u001f]/.test(fragment))return null}catch{return null}
 const parts=base.split('/');parts.pop();
 if(!raw)return {path:base,fragment};
 for(const piece of raw.split('/')){let p;try{p=decodeURIComponent(piece)}catch{return null}
  if(/[\\/:?#\u0000-\u001f]/.test(p))return null;if(!p||p==='.')continue;
  if(p==='..'){if(!parts.length)return null;parts.pop()}else parts.push(p)
 }
 const path=parts.join('/');return safeZipPath(path)&&!path.endsWith('/')?{path,fragment}:null;
}
const epubBlocks=new Set(['p','h1','h2','h3','h4','h5','h6','div','section','article','body','main','header','footer','aside','address','blockquote','pre','hr','ul','ol','li','dl','dt','dd','table','thead','tbody','tfoot','tr','td','th','figure','figcaption']);
const epubSkip=new Set(['script','style','iframe','object','embed','link','meta','canvas','audio','video','source','svg','math','form','input','button','template','noscript']);
async function parseEpub(doc,bytes){
 const b=builder(doc),zip=openDocxZip(bytes,'EPUB'),names=new Set(zip.names);
 check(new TextDecoder().decode(await zip.read('mimetype',64)||new Uint8Array())==='application/epub+zip','NOT_EPUB','EPUBのmimetypeを確認できません。');
 check(!names.has('META-INF/encryption.xml'),'EPUB_ENCRYPTED','暗号化・難読化された素材を含むEPUBには未対応です。');
 const container=epubXml(await zip.read('META-INF/container.xml'),'container.xml');
 const roots=epubAll(container,'rootfile').filter(e=>epubAttr(e,'media-type')==='application/oebps-package+xml');
 check(roots.length===1,'EPUB_ROOTFILE','複数版を含むEPUB、または書誌ファイルがないEPUBには未対応です。');
 const opf=epubAttr(roots[0],'full-path');check(safeZipPath(opf)&&names.has(opf),'EPUB_PACKAGE_PATH','EPUBの書誌ファイルが不正です。');
 const pkg=epubXml(await zip.read(opf),opf);check(epubTag(pkg)==='package'&&pkg.namespaceURI===EPUB_OPF&&/^[23](?:\.|$)/.test(epubAttr(pkg,'version')),'EPUB_VERSION','EPUB 2/3を選択してください。');
 const metadata=epubDirect(pkg,'metadata'),manifest=epubDirect(pkg,'manifest'),spine=epubDirect(pkg,'spine');
 check(metadata&&manifest&&spine,'EPUB_STRUCTURE','EPUBの書誌・収録順が不正です。');
 const metas=epubKids(metadata).filter(e=>epubTag(e)==='meta'),fixed=metas.some(e=>((epubAttr(e,'property')==='rendition:layout'&&e.textContent.trim()==='pre-paginated')||(/fixed-layout/i.test(epubAttr(e,'name'))&&/^(true|yes|pre-paginated)$/i.test(epubAttr(e,'content')))));
 let appleFixed=false;if(names.has('META-INF/com.apple.ibooks.display-options.xml')){const a=epubXml(await zip.read('META-INF/com.apple.ibooks.display-options.xml'),'display-options.xml');appleFixed=epubAll(a,'option').some(x=>epubAttr(x,'name')==='fixed-layout'&&x.textContent.trim()==='true')}
 check(!fixed&&!appleFixed,'EPUB_FIXED_LAYOUT','固定レイアウトEPUBです。AH-02-10の対象となるためリフロー変換しません。');
 const metaValues=n=>{const values=Array.from(metadata.getElementsByTagNameNS(EPUB_DC,n),e=>e.textContent.trim()).filter(Boolean);if(values.length>32||values.some(x=>x.length>400))b.warn('EPUB_METADATA_TRUNCATED');return values.slice(0,32).map(x=>epubClean(x,400))};
 const title=metaValues('title')[0];if(title)doc.title=title;
 const readingDirection=epubAttr(spine,'page-progression-direction'),info={creators:metaValues('creator'),languages:metaValues('language'),identifiers:metaValues('identifier'),readingDirection:['ltr','rtl'].includes(readingDirection)?readingDirection:'default',toc:[]};
 doc.source.epub=info;
 const items=new Map(),paths=new Map();
 for(const item of epubKids(manifest).filter(e=>epubTag(e)==='item')){
  const id=epubAttr(item,'id'),href=epubAttr(item,'href'),ref=epubResolve(opf,href),type=epubAttr(item,'media-type'),properties=epubAttr(item,'properties').split(/\s+/);
  check(id&&!items.has(id),'EPUB_MANIFEST_ID','EPUBのmanifest IDが不正です。');
  const value={id,path:ref&&!ref.fragment?ref.path:null,type,properties};items.set(id,value);
  if(value.path){check(!paths.has(value.path),'EPUB_DUPLICATE_PATH','EPUBのmanifestに重複したパスがあります。');paths.set(value.path,value)}
  else b.warn('EPUB_REMOTE_OR_UNRESOLVED_RESOURCE');
 }
 const reading=epubKids(spine).filter(e=>epubTag(e)==='itemref');check(reading.length>0&&reading.length<=1000,'EPUB_SPINE','EPUBの本文ファイル数が上限を超えています。');
 for(const x of reading){const item=items.get(epubAttr(x,'idref'));check(item,'EPUB_SPINE_REFERENCE','EPUBの本文参照が不正です。');
  check(!epubAttr(x,'properties').split(/\s+/).includes('rendition:layout-pre-paginated')&&!item.properties.includes('rendition:layout-pre-paginated'),'EPUB_FIXED_LAYOUT','固定レイアウトのページを含むEPUBはAH-02-10の対象です。')}
 const anchorMap=new Map(),assetByPath=new Map(),assetIds=new Set();let imageTotal=0,textTotal=0,runTotal=0;
 const add=(type,runs,extra={},anchors=[],path)=>{
  for(const r of runs)for(const k of ['text','reading','alt','target'])if(typeof r[k]==='string'){safeText(r[k]);textTotal+=r[k].length}
  runTotal+=runs.length;check(textTotal<=8*1024*1024&&runTotal<=200000,'EPUB_MANUSCRIPT_LIMIT','変換後の原稿が上限を超えています。分割してください。');
  b.add(type,runs,extra);const id=doc.blocks.at(-1).id;
  if(!anchorMap.has(path+'#'))anchorMap.set(path+'#',id);
  for(const a of anchors)if(a&&!anchorMap.has(path+'#'+a))anchorMap.set(path+'#'+a,id);
 };
 function nodeId(el){return epubAttr(el,'id')||el?.getAttributeNS?.('http://www.w3.org/XML/1998/namespace','id')||''}
 async function image(el,path,sourceOverride=null,altOverride=null){
  const alt=epubClean(altOverride||epubAttr(el,'alt')||epubAttr(el,'title')||'挿絵',400),src=sourceOverride??epubAttr(el,'src'),ref=epubResolve(path,src),fallback={kind:'image',assetId:null,alt,target:epubClean(src,1024)};
  if(!ref||ref.fragment||!paths.has(ref.path)){b.warn('EPUB_IMAGE_UNRESOLVED');return fallback}
  const item=paths.get(ref.path);if(!['image/jpeg','image/png','image/gif','image/webp'].includes(item.type)){b.warn('EPUB_IMAGE_UNSUPPORTED');return fallback}
  if(assetByPath.has(ref.path))return {...fallback,assetId:assetByPath.get(ref.path),target:''};
  let data;try{data=await zip.read(ref.path,LIMITS.image)}catch(e){if(e.code==='ENTRY_SIZE_LIMIT'){b.warn('EPUB_IMAGE_TOO_LARGE');return fallback}throw e}
  const mime=data&&imageMime(data);if(mime!==item.type){b.warn('EPUB_IMAGE_INVALID');return fallback}
  check(globalThis.crypto?.subtle,'CRYPTO_UNAVAILABLE','素材の識別に対応したブラウザで開いてください。');
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join(''),assetId='sha256:'+hash;
  if(!assetIds.has(assetId)){if(imageTotal+data.length>LIMITS.imagesTotal){b.warn('EPUB_IMAGE_TOTAL_LIMIT');return fallback}imageTotal+=data.length;assetIds.add(assetId);doc.assets.push({id:assetId,mime,byteLength:data.length,dataBase64:base64(data)})}
  assetByPath.set(ref.path,assetId);return {...fallback,assetId,target:''};
 }
 const hidden=e=>e.hasAttribute?.('hidden')||/\bdisplay\s*:\s*none\b/i.test(epubAttr(e,'style'));
 function compact(runs,preserve=false){
  const out=[];for(const r of runs){if(r.kind==='text'||r.kind==='link'){
    
    if(!preserve&&out.at(-1)?.text?.endsWith(' ')&&r.text.startsWith(' '))r.text=r.text.slice(1);
    if(!out.length&&!preserve)r.text=r.text.replace(/^ +/,'');if(!r.text)continue;
    const prev=out.at(-1);if(prev?.kind===r.kind&&JSON.stringify(prev.marks)===JSON.stringify(r.marks)&&prev.target===r.target){prev.text+=r.text;continue}
   }out.push(r)}
  if(!preserve&&['text','link'].includes(out.at(-1)?.kind))out.at(-1).text=out.at(-1).text.replace(/ +$/,'');
  return out.filter(r=>!['text','link'].includes(r.kind)||r.text);
 }
 async function chapter(root,path){
  const body=epubDirect(root,'body');check(epubTag(root)==='html'&&(!root.namespaceURI||root.namespaceURI===EPUB_XHTML)&&body,'EPUB_XHTML_BODY','EPUB本文がXHTMLではありません：'+path);
  let current=[],pending=[],context={type:'paragraph',extra:{}},depth=0;
  function flush(force=false){const runs=compact(current,context.type==='code');current=[];if(runs.length||force){add(runs.length?context.type:'blank',runs,runs.length?context.extra:{},pending,path);pending=[]}}
  function id(e){const a=nodeId(e);if(a&&a.length<=1024)pending.push(a)}
  function ruby(el,marks){
   const out=[];let base='',readings=[];
   const emit=()=>{if(!base&&!readings.length)return;const reading=readings.join('');if(base&&reading)out.push({kind:'ruby',text:base,reading,marks});else if(base||reading){out.push(textRun(base||reading,marks));b.warn('EPUB_RUBY_INCOMPLETE')}base='';readings=[]};
   for(const n of Array.from(el.childNodes||[])){
    if(n.nodeType===3||n.nodeType===4){if(readings.length)emit();base+=n.textContent}
    else if(n.nodeType===1){const t=epubTag(n);if(t==='rp')continue;if(t==='rt'){readings.push(n.textContent);continue}if(t==='rtc'){b.warn('EPUB_COMPLEX_RUBY');continue}if(readings.length)emit();base+=n.textContent}
   }
   emit();return out;
  }
  async function walk(n,marks=[],link=null,list=null){
   check(++depth<=128,'EPUB_NESTING_LIMIT','EPUBの入れ子が深すぎます。');
   try{
    if(n.nodeType===3||n.nodeType===4){const text=context.type==='code'?n.textContent:n.textContent.replace(/[ \t\r\n]+/g,' ');if(text)current.push(link?{kind:'link',text,target:link,marks}:textRun(text,marks));return}
    if(n.nodeType!==1)return;const t=epubTag(n);
    if(hidden(n))return;
    if(t==='svg'){
     const images=epubAll(n,'image'),allowed=new Set(['image','title','desc']);
     if(images.length===1&&epubKids(n).every(c=>allowed.has(epubTag(c)))){
      const im=images[0],src=epubAttr(im,'href')||im.getAttributeNS?.('http://www.w3.org/1999/xlink','href')||'';
      id(n);current.push(await image(im,path,src,epubDirect(n,'title')?.textContent||'挿絵'));b.warn('EPUB_SVG_LAYOUT_SIMPLIFIED');return
     }
    }
    if(epubSkip.has(t)){if(!['style','link','meta'].includes(t))b.warn('EPUB_ACTIVE_OR_UNSUPPORTED_CONTENT_OMITTED');return}
    if(t==='ruby'){id(n);current.push(...ruby(n,marks));if(link)b.warn('EPUB_LINK_RUBY_LABEL_ONLY');return}
    if(t==='img'){id(n);current.push(await image(n,path));return}
    if(t==='br'){id(n);current.push(textRun('\n',marks));return}
    if(t==='hr'){flush();id(n);add('separator',[],{},pending,path);pending=[];return}
    const nextMarks=[...new Set([...marks,...(['b','strong'].includes(t)?['bold']:['i','em'].includes(t)?['italic']:t==='u'?['underline']:t==='code'?['code']:[])])];
    const nextLink=t==='a'&&epubAttr(n,'href')?epubClean(epubAttr(n,'href'),1024):link;if(t==='a'&&nextLink)b.warn('EPUB_LINKS_NOT_OPENED');
    if(epubBlocks.has(t)){
     flush();id(n);const prev=context;
     if(/^h[1-6]$/.test(t))context={type:'heading',extra:{level:Number(t[1])}};
     else if(t==='blockquote')context={type:'quote',extra:{}};
     else if(t==='pre')context={type:'code',extra:{}};
     else if(t==='li')context={type:'list-item',extra:{marker:list?.ordered?String(list.next++)+'.':'•'}};
     else if(t==='tr'){context={type:'table-row',extra:{}};b.warn('EPUB_TABLE_FLATTENED')}
     else if(!['td','th'].includes(t)&&!['quote','list-item','code','table-row'].includes(context.type))context={type:'paragraph',extra:{}};
     const newList=t==='ol'?{ordered:true,next:Number(epubAttr(n,'start')||1)||1}:t==='ul'?{ordered:false}:list;
     const before=doc.blocks.length;for(const child of Array.from(n.childNodes||[]))await walk(child,nextMarks,nextLink,newList);
     flush(t==='p'&&doc.blocks.length===before&&current.length===0);context=prev;return;
    }
    id(n);for(const child of Array.from(n.childNodes||[]))await walk(child,nextMarks,nextLink,list);
   }finally{depth--}
  }
  await walk(body);flush();if(pending.length&&anchorMap.has(path+'#'))for(const a of pending)if(!anchorMap.has(path+'#'+a))anchorMap.set(path+'#'+a,doc.blocks.at(-1).id);
 }
 const readPaths=new Set();
 for(const ref of reading){const item=items.get(epubAttr(ref,'idref'));
  if(epubAttr(ref,'linear')==='no'){b.warn('EPUB_NONLINEAR_OMITTED');continue}
  check(item.path&&names.has(item.path)&&item.type==='application/xhtml+xml','EPUB_SPINE_MEDIA','本文に未対応の形式・外部参照があります。');
  check(!readPaths.has(item.path),'EPUB_REPEATED_SPINE','同一本文ファイルを繰り返すEPUBは未対応です。');readPaths.add(item.path);
  await chapter(epubXml(await zip.read(item.path),item.path),item.path);
 }
 function tocAdd(path,href,label,level){
  const ref=epubResolve(path,href),blockId=ref&&anchorMap.get(ref.path+'#'+ref.fragment),name=epubClean(label,400);
  if(!blockId||!name){b.warn('EPUB_TOC_TARGET_UNRESOLVED');return}
  check(info.toc.length<5000,'EPUB_TOC_LIMIT','EPUBの目次が上限を超えています。');
  if(!info.toc.some(x=>x.blockId===blockId&&x.label===name))info.toc.push({blockId,label:name,level:Math.min(6,Math.max(1,level))});
 }
 const nav=[...items.values()].find(x=>x.properties.includes('nav'));
 if(nav?.path&&names.has(nav.path)){
  const root=epubXml(await zip.read(nav.path),nav.path),toc=epubAll(root,'nav').find(e=>(e.getAttributeNS?.(EPUB_NS,'type')||epubAttr(e,'epub:type')).split(/\s+/).includes('toc'));
  function navWalk(el,level=0,depth=0){check(depth<=128,'EPUB_NESTING_LIMIT');const next=epubTag(el)==='ol'?level+1:level;if(epubTag(el)==='a')tocAdd(nav.path,epubAttr(el,'href'),el.textContent,next);for(const c of epubKids(el))navWalk(c,next,depth+1)}
  if(toc)navWalk(toc);else b.warn('EPUB_TOC_NOT_FOUND');
 }else{
  const ncx=items.get(epubAttr(spine,'toc'))||[...items.values()].find(x=>x.type==='application/x-dtbncx+xml');
  if(ncx?.path&&names.has(ncx.path)){
   const root=epubXml(await zip.read(ncx.path),ncx.path),map=epubDirect(root,'navmap');
   function ncxWalk(el,level=1){check(level<=128,'EPUB_NESTING_LIMIT');for(const c of epubKids(el).filter(e=>epubTag(e)==='navpoint')){const label=epubDirect(epubDirect(c,'navlabel'),'text')?.textContent,src=epubAttr(epubDirect(c,'content'),'src');tocAdd(ncx.path,src,label,level);ncxWalk(c,level+1)}}
   if(map)ncxWalk(map);
  }
 }
 if(!info.toc.length)b.warn('EPUB_TOC_FALLBACK_HEADINGS');
 b.warn('EPUB_CSS_LAYOUT_NOT_IMPORTED');
}
