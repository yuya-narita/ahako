// AH-02-02: local manuscript editor. Pure data model, no publication, networking or scene mutation.
export const EDIT_LIMITS=Object.freeze({blocks:50000,textUnits:8*1024*1024,runs:200000,image:4*1024*1024,images:12*1024*1024,json:40*1024*1024,undo:50,undoUnits:2*1024*1024});
const E=EDIT_LIMITS,clone=structuredClone;
const check=(v,c,m=c)=>{if(!v)throw Object.assign(new Error(m),{code:c})};
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const str=v=>typeof v==='string'&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v);
const docId=v=>typeof v==='string'&&/^b[0-9]{6}$/.test(v)&&Number(v.slice(1))>0;
const assetId=v=>typeof v==='string'&&/^sha256:[a-f0-9]{64}$/.test(v);
const marksOk=m=>Array.isArray(m)&&m.every(x=>['bold','italic','underline','code'].includes(x))&&new Set(m).size===m.length;
const validTypes=['paragraph','heading','blank','quote','code','separator','table-row','list-item'];
export const makeText=(text='',marks=[])=>({kind:'text',text,marks});
const blockCost=b=>b.runs.reduce((n,r)=>n+['text','reading','alt','target'].reduce((s,k)=>s+(typeof r[k]==='string'?r[k].length:0),0),b.marker?.length||0);
const runCount=b=>b.runs.length;
const plainBlock=b=>b&&(b.type==='blank'&&b.runs.length===0||b.type==='paragraph'&&b.runs.length<=1&&b.runs.every(r=>r.kind==='text'&&r.marks.length===0&&!/[\r\n]/.test(r.text)));
const plainLine=b=>b.runs[0]?.text||'';
const validImageMime=b=>b.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v)?'image/png':b[0]===255&&b[1]===216&&b[2]===255?'image/jpeg':String.fromCharCode(...b.subarray(0,6)).match(/^GIF8[79]a$/)?'image/gif':String.fromCharCode(...b.subarray(0,4))==='RIFF'&&String.fromCharCode(...b.subarray(8,12))==='WEBP'?'image/webp':null;
const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
const b64=b=>{let s='';for(let i=0;i<b.length;i+=16384)s+=String.fromCharCode(...b.subarray(i,i+16384));return btoa(s)};
function validateRun(r,ids){
 check(r&&typeof r==='object','BAD_RUN');
 if(r.kind==='text')check(exact(r,['kind','text','marks'])&&str(r.text)&&marksOk(r.marks),'BAD_TEXT_RUN');
 else if(r.kind==='ruby')check(exact(r,['kind','text','reading','marks'])&&str(r.text)&&str(r.reading)&&marksOk(r.marks),'BAD_RUBY_RUN');
 else if(r.kind==='link')check(exact(r,['kind','text','target','marks'])&&str(r.text)&&str(r.target)&&marksOk(r.marks),'BAD_LINK_RUN');
 else if(r.kind==='image')check(exact(r,['kind','assetId','alt','target'])&&str(r.alt)&&str(r.target)&&(r.assetId===null||ids.has(r.assetId)),'MISSING_IMAGE_ASSET');
 else check(exact(r,['kind'])&&r.kind==='page-break','BAD_RUN_KIND');
}
function validateBlock(b,ids){
 check(b&&validTypes.includes(b.type)&&docId(b.id)&&Array.isArray(b.runs),'BAD_BLOCK');
 const fields=['id','type','runs'];
 if(b.type==='heading'){fields.push('level');check(Number.isInteger(b.level)&&b.level>=1&&b.level<=6,'BAD_HEADING')}
 if(b.type==='list-item'){fields.push('marker');check(str(b.marker)&&b.marker.length<=100,'BAD_MARKER')}
 check(exact(b,fields),'BAD_BLOCK_FIELDS');
 // Legacy imports can contain an empty paragraph; never flatten or infer formatting.
 for(const r of b.runs)validateRun(r,ids);
}
export async function validateNovelDocument(input){
 const isOld=input?.version==='1.0';
 check(exact(input,['format','version','title','language','source','blocks','assets','warnings',...isOld?[]:['editor']])&&input.format==='ahako-novel'&&['1.0','1.1'].includes(input.version),'BAD_NOVEL_FORMAT','対応する .novel.json ではありません。');
 check(str(input.title)&&input.title.length<=1024&&input.language==='und','BAD_METADATA');
 const s=input.source;
 check(exact(s,['filename','format','encoding',...(s?.format==='epub'?['epub']:[])])&&str(s.filename)&&s.filename.length<=240&&['txt','markdown','docx','epub',...isOld?[]:['editor']].includes(s.format)&&['utf-8','shift_jis','utf-16le','utf-16be'].includes(s.encoding),'BAD_SOURCE');
 if(s.format==='epub'){
  const m=s.epub,strings=v=>Array.isArray(v)&&v.length<=32&&v.every(x=>str(x)&&x.length<=400);
  check(exact(m,['creators','languages','identifiers','readingDirection','toc'])&&strings(m.creators)&&strings(m.languages)&&strings(m.identifiers)&&['ltr','rtl','default'].includes(m.readingDirection)&&Array.isArray(m.toc)&&m.toc.length<=5000&&m.toc.every(t=>exact(t,['blockId','label','level'])&&docId(t.blockId)&&str(t.label)&&t.label.length>0&&t.label.length<=400&&Number.isInteger(t.level)&&t.level>=1&&t.level<=6),'BAD_EPUB_METADATA');
 }
 check(Array.isArray(input.assets)&&Array.isArray(input.blocks)&&input.blocks.length<=E.blocks&&Array.isArray(input.warnings)&&input.warnings.every(x=>str(x)&&x.length<=200)&&input.warnings.length<=512,'BAD_DOCUMENT_CONTENT');
 const ids=new Set();let imageBytes=0;
 for(const a of input.assets){
  check(exact(a,['id','mime','byteLength','dataBase64'])&&assetId(a.id)&&!ids.has(a.id)&&Number.isSafeInteger(a.byteLength)&&a.byteLength>0&&a.byteLength<=E.image&&typeof a.dataBase64==='string'&&a.dataBase64.length===4*Math.ceil(a.byteLength/3)&&/^[A-Za-z0-9+/]*={0,2}$/.test(a.dataBase64),'BAD_IMAGE_ASSET');
  imageBytes+=a.byteLength;check(imageBytes<=E.images,'IMAGE_TOTAL_LIMIT');
  let decoded;try{decoded=Uint8Array.from(atob(a.dataBase64),x=>x.charCodeAt(0))}catch{check(false,'BAD_IMAGE_BASE64')}
  check(decoded.length===a.byteLength&&validImageMime(decoded)===a.mime&&a.id==='sha256:'+await hash(decoded),'IMAGE_INTEGRITY');
  ids.add(a.id);
 }
 const blockIds=new Set();let textUnits=0,runs=0,maxId=0;
 for(const b of input.blocks){validateBlock(b,ids);check(!blockIds.has(b.id),'DUPLICATE_BLOCK_ID');blockIds.add(b.id);maxId=Math.max(maxId,Number(b.id.slice(1)));textUnits+=blockCost(b);runs+=runCount(b);check(textUnits<=E.textUnits&&runs<=E.runs,'MANUSCRIPT_LIMIT')}
 if(!isOld)check(exact(input.editor,['nextBlockId'])&&Number.isSafeInteger(input.editor.nextBlockId)&&input.editor.nextBlockId>maxId&&input.editor.nextBlockId<=1000000,'BAD_EDITOR_ID_SEQUENCE');
 return {maxId,textUnits,runs,imageBytes};
}
export function createNewNovel(){
 return {format:'ahako-novel',version:'1.1',title:'無題の小説',language:'und',source:{filename:'無題.novel.json',format:'editor',encoding:'utf-8'},blocks:[{id:'b000001',type:'paragraph',runs:[makeText()]}],assets:[],warnings:[],editor:{nextBlockId:2}};
}
export async function openNovelEditor(input){
 const stats=await validateNovelDocument(input),doc=clone(input);
 if(doc.version==='1.0'){doc.version='1.1';doc.editor={nextBlockId:stats.maxId+1}}
 return new NovelEditor(doc,stats);
}
export class NovelEditor{
 constructor(doc,stats){this.doc=doc;this.units=stats.textUnits;this.runs=stats.runs;this.imageBytes=stats.imageBytes;this.assets=new Set(doc.assets.map(a=>a.id));this.undoStack=[];this.redoStack=[];this.historyUnits=0;this.serial=0;this.dirty=false}
 get blocks(){return this.doc.blocks}
 get title(){return this.doc.title}
 get canUndo(){return !!this.undoStack.length}
 get canRedo(){return !!this.redoStack.length}
 get history(){return {undo:this.undoStack.length,redo:this.redoStack.length,units:this.historyUnits}}
 allocate(){const n=this.doc.editor.nextBlockId;check(n<=999999,'BLOCK_ID_EXHAUSTED');this.doc.editor.nextBlockId++;return 'b'+String(n).padStart(6,'0')}
 #index(id){const i=this.blocks.findIndex(b=>b.id===id);check(i>=0,'BLOCK_NOT_FOUND');return i}
 #trim(){while(this.undoStack.length>E.undo||this.historyUnits>E.undoUnits){const p=this.undoStack.shift();this.historyUnits-=p.cost}}
 #commit(p,coalesce=null){
  // Keep only local patches; assets never cloned into undo history.
  for(const r of this.redoStack)this.historyUnits-=r.cost;this.redoStack=[];
  const last=this.undoStack.at(-1),now=Date.now();
  if(coalesce&&last?.key===coalesce&&p.kind==='splice'&&last.kind==='splice'&&now-last.time<1000&&p.index===last.index&&last.after.length===1&&p.after.length===1&&last.after[0].id===p.after[0].id){
   this.historyUnits-=last.cost;last.after=p.after;last.time=now;last.cost=JSON.stringify([last.before,last.after]).length;this.historyUnits+=last.cost;
  }else{p.key=coalesce;p.time=now;this.undoStack.push(p);this.historyUnits+=p.cost}
  this.#trim();this.serial++;this.dirty=true;
 }
 #splice(index,remove,insert,key=null){
  const old=this.blocks.slice(index,index+remove),next=clone(insert);
  for(const b of next)validateBlock(b,this.assets);
  const nu=this.units-old.reduce((n,b)=>n+blockCost(b),0)+next.reduce((n,b)=>n+blockCost(b),0),nr=this.runs-old.reduce((n,b)=>n+runCount(b),0)+next.reduce((n,b)=>n+runCount(b),0);
  check(this.blocks.length-remove+next.length<=E.blocks&&nu<=E.textUnits&&nr<=E.runs,'MANUSCRIPT_LIMIT','原稿の上限を超えました。分割してください。');
  if(JSON.stringify(old)===JSON.stringify(next))return false;
  this.blocks.splice(index,remove,...next);this.units=nu;this.runs=nr;
  this.#commit({kind:'splice',index,before:old,after:next,cost:JSON.stringify([old,next]).length},key);return true;
 }
 setTitle(title){check(str(title)&&title.length<=1024,'BAD_TITLE');if(title===this.title)return;const before=this.title;this.doc.title=title;this.#commit({kind:'title',before,after:title,cost:before.length+title.length})}
 updateBlock(id,block,coalesce=null){check(block.id===id,'BLOCK_ID_CHANGE');return this.#splice(this.#index(id),1,[block],coalesce)}
 editRun(id,i,run,coalesce=false){const b=clone(this.blocks[this.#index(id)]);check(i>=0&&i<b.runs.length,'RUN_NOT_FOUND');b.runs[i]=clone(run);return this.updateBlock(id,b,coalesce?'run:'+id+':'+i:null)}
 insertRun(id,i,run){const b=clone(this.blocks[this.#index(id)]);check(Number.isInteger(i)&&i>=0&&i<=b.runs.length,'RUN_POSITION');b.runs.splice(i,0,clone(run));if(['blank','separator'].includes(b.type))b.type='paragraph';return this.updateBlock(id,b)}
 removeRun(id,i){const b=clone(this.blocks[this.#index(id)]);check(i>=0&&i<b.runs.length,'RUN_NOT_FOUND');b.runs.splice(i,1);return this.updateBlock(id,b)}
 rubyFromSelection(id,i,start,end,reading){
  const b=clone(this.blocks[this.#index(id)]),r=b.runs[i];check(r?.kind==='text'&&Number.isInteger(start)&&Number.isInteger(end)&&start>=0&&end>start&&end<=r.text.length&&str(reading)&&reading.trim(),'RUBY_SELECTION','文字を選択して読みを入力してください。');
  const middle={kind:'ruby',text:r.text.slice(start,end),reading,marks:[...r.marks]},parts=[];
  if(start)parts.push(makeText(r.text.slice(0,start),[...r.marks]));parts.push(middle);if(end<r.text.length)parts.push(makeText(r.text.slice(end),[...r.marks]));
  b.runs.splice(i,1,...parts);return this.updateBlock(id,b);
 }
 changeType(id,type,level=1){const b=clone(this.blocks[this.#index(id)]);check(validTypes.includes(type),'BAD_BLOCK_TYPE');
  // Deliberate no destructive conversion of text to invisible blank/separator.
  check(!['blank','separator'].includes(type)||b.runs.length===0||b.runs.every(r=>r.kind==='text'&&r.text===''),'NONEMPTY_BLOCK','本文を失わないため、文字のある段落を空行・区切り線へ変更できません。');
  delete b.level;delete b.marker;b.type=type;
  if(type==='heading')b.level=level;if(type==='list-item')b.marker='•';return this.updateBlock(id,b)}
 insertBlocks(afterId,blocks){
  check(Array.isArray(blocks)&&blocks.length>0&&blocks.length<=10000,'BAD_INSERT');
  const index=afterId===null?0:this.#index(afterId)+1;
  const start=this.doc.editor.nextBlockId;check(start+blocks.length<=1000000,'BLOCK_ID_EXHAUSTED');const next=blocks.map((b,i)=>({...clone(b),id:'b'+String(start+i).padStart(6,'0')}));this.#splice(index,0,next);this.doc.editor.nextBlockId=start+blocks.length;return next.map(b=>b.id)
 }
 addParagraph(afterId,text=''){return this.insertBlocks(afterId,[{type:'paragraph',runs:[makeText(text)]}])[0]}
 addHeading(afterId,text='新しい章',level=1){return this.insertBlocks(afterId,[{type:'heading',level,runs:[makeText(text)]}])[0]}
 pasteParagraphs(afterId,text){check(str(text)&&text.length<=E.textUnits,'BAD_PASTE');return this.insertBlocks(afterId,text.replace(/\r\n?/g,'\n').split('\n').map(t=>t===''?{type:'blank',runs:[]}:{type:'paragraph',runs:[makeText(t)]}))}
 plainWindow(anchor){
  let i=this.#index(anchor);if(this.blocks[i].type==='heading')i++;
  check(plainBlock(this.blocks[i]),'RICH_BLOCK','装飾や画像のある段落は個別に編集してください。');
  let start=i,end=i+1;
  while(start>0&&i-start<250&&plainBlock(this.blocks[start-1]))start--;
  while(end<this.blocks.length&&end-start<500&&plainBlock(this.blocks[end]))end++;
  const rows=this.blocks.slice(start,end);
  return {ids:rows.map(b=>b.id),text:rows.map(plainLine).join('\n')};
 }
 replacePlainWindow(window,text){
  check(window&&Array.isArray(window.ids)&&window.ids.length>0&&str(text)&&text.length<=E.textUnits,'BAD_PLAIN_EDIT');
  const start=this.#index(window.ids[0]),old=this.blocks.slice(start,start+window.ids.length);
  check(old.length===window.ids.length&&old.every((b,i)=>b.id===window.ids[i]&&plainBlock(b))&&old.map(plainLine).join('\n')===window.text,'STALE_PLAIN_WINDOW','他の編集が反映されています。本文を再取得してください。');
  const lines=text.replace(/\r\n?/g,'\n').split('\n');check(lines.length<=10000,'BAD_INSERT');
  if(lines.join('\n')===window.text)return old[0].id;
  const before=old.map(plainLine);let prefix=0,suffix=0;
  while(prefix<Math.min(before.length,lines.length)&&before[prefix]===lines[prefix])prefix++;
  while(suffix<Math.min(before.length,lines.length)-prefix&&before[before.length-1-suffix]===lines[lines.length-1-suffix])suffix++;
  const changed=lines.slice(prefix,lines.length-suffix),oldMiddle=old.slice(prefix,old.length-suffix);let nextId=this.doc.editor.nextBlockId;
  const next=changed.map((line,i)=>{const id=oldMiddle[i]?.id||'b'+String(nextId++).padStart(6,'0');return line===''?{id,type:'blank',runs:[]}:{id,type:'paragraph',runs:[makeText(line)]}});
  check(nextId<=1000000,'BLOCK_ID_EXHAUSTED');
  this.#splice(start+prefix,oldMiddle.length,next);this.doc.editor.nextBlockId=nextId;
  return this.blocks[start]?.id||null;
 }
 removeBlock(id){return this.#splice(this.#index(id),1,[])}
 moveBlock(id,delta){check(delta===1||delta===-1,'BAD_MOVE');const i=this.#index(id),j=i+delta;if(j<0||j>=this.blocks.length)return false;return this.#splice(Math.min(i,j),2,[this.blocks[Math.max(i,j)],this.blocks[Math.min(i,j)]])}
 async registerImage(data){
  const bytes=data instanceof Uint8Array?data:new Uint8Array(data);check(bytes.length>0&&bytes.length<=E.image,'IMAGE_SIZE','画像は4MBまでです。');const mime=validImageMime(bytes);check(mime,'IMAGE_TYPE','PNG・JPEG・GIF・WebPに対応しています。');
  const id='sha256:'+await hash(bytes);if(this.assets.has(id))return id;
  check(this.imageBytes+bytes.length<=E.images,'IMAGE_TOTAL_LIMIT','画像の合計上限は12MBです。');
  this.doc.assets.push({id,mime,byteLength:bytes.length,dataBase64:b64(bytes)});this.assets.add(id);this.imageBytes+=bytes.length;
  return id
 }
 async insertImage(id,data,alt='挿絵'){
  this.#index(id);check(str(alt),'BAD_IMAGE_ALT');const asset=await this.registerImage(data);const b=this.blocks[this.#index(id)];this.insertRun(id,b.runs.length,{kind:'image',assetId:asset,alt,target:''});return asset
 }
 #apply(p,inverse){
  if(p.kind==='title'){this.doc.title=inverse?p.before:p.after;return}
  const remove=inverse?p.after:p.before,add=inverse?p.before:p.after;
  this.blocks.splice(p.index,remove.length,...add);
  this.units+=add.reduce((n,b)=>n+blockCost(b),0)-remove.reduce((n,b)=>n+blockCost(b),0);
  this.runs+=add.reduce((n,b)=>n+runCount(b),0)-remove.reduce((n,b)=>n+runCount(b),0);
 }
 undo(){const p=this.undoStack.pop();if(!p)return false;this.#apply(p,true);this.redoStack.push(p);this.serial++;this.dirty=true;return true}
 redo(){const p=this.redoStack.pop();if(!p)return false;this.#apply(p,false);this.undoStack.push(p);this.serial++;this.dirty=true;return true}
 clearHistory(){this.undoStack=[];this.redoStack=[];this.historyUnits=0;const used=new Set(this.blocks.flatMap(b=>b.runs.filter(r=>r.kind==='image'&&r.assetId).map(r=>r.assetId)));this.doc.assets=this.doc.assets.filter(a=>used.has(a.id));this.assets=new Set(this.doc.assets.map(a=>a.id));this.imageBytes=this.doc.assets.reduce((n,a)=>n+a.byteLength,0)}
 exportDocument(){const out=clone(this.doc);const used=new Set(out.blocks.flatMap(b=>b.runs.filter(r=>r.kind==='image'&&r.assetId).map(r=>r.assetId)));out.assets=out.assets.filter(a=>used.has(a.id));return out}
}
