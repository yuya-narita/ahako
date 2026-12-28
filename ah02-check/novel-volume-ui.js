const $=id=>document.getElementById(id),body=$('body');
let doc=null,page=null,mode='vertical',flow='scroll',history=[],busy=false,assetMap=new Map(),imageURLs=[],resizeTimer=null,gesture=null,sections=[],sectionIndex=0,scrollNodes=[],anchor=null,fileKey=null,saveTimer=null,layoutTimer=null,layoutAnchor=null,scrollLock=false;
const PREF_KEY='ahako-novel-prefs:1',POS_KEY='ahako-novel-positions:1',MARK_KEY='ahako-novel-bookmarks:1';
let volume=null,volumePart=0;
let toc=[],tocIndex=0,marks=[],markIndex=0,navTab='toc',viewer=null,zoom=1;
let localOK=true,memory={},unsavedKeys=new Set();
function readLocal(k){if(unsavedKeys.has(k))return memory[k];try{const v=localStorage.getItem(k);return v?JSON.parse(v):memory[k]}catch{localOK=false;return memory[k]}}
function writeLocal(k,v){memory[k]=v;try{localStorage.setItem(k,JSON.stringify(v));unsavedKeys.delete(k);localOK=true;return true}catch{unsavedKeys.add(k);localOK=false;return false}}
let prefs=Prefs.normalizePrefs(readLocal(PREF_KEY));mode=prefs.mode;flow=prefs.flow;
const add=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e};
function say(message){$('status').textContent=message||'';$('status').hidden=!message}
function releaseImage(){if(viewer)closeImage();for(const u of imageURLs)URL.revokeObjectURL(u);imageURLs=[]}
function applyPrefs(){
 const app=$('app');app.dataset.theme=prefs.theme;app.dataset.ruby=prefs.ruby;app.dataset.caption=prefs.caption?'on':'off';$('rubySetting').value=prefs.ruby;$('captionSetting').value=prefs.caption?'on':'off';app.style.setProperty('--ruby-size',prefs.ruby==='large'?'.65em':'.48em');document.body?.style?.setProperty('--surround',({paper:'#e9ebe5',white:'#ededed',sepia:'#e0d5bb',dark:'#191c1d'})[prefs.theme]);
 for(const [k,v] of Object.entries({'--font':prefs.font+'px','--margin':prefs.margin+'px','--leading':prefs.line,'--blank':prefs.blank}))app.style.setProperty(k,String(v));
 for(const k of ['font','margin','line','theme','blank'])$(k).value=String(prefs[k]);
 $('fontOut').textContent=prefs.font+'px';$('marginOut').textContent=prefs.margin+'px';$('lineOut').textContent=prefs.line.toFixed(2);
}
function actualFlow(){return flow==='scroll'&&sections!==null?'scroll':'page'}
function setModeCss(){
 body.className='pagebody '+mode;$('paper').dataset.mode=mode;
 for(const m of ['vertical','horizontal']){$(m).className=mode===m?'active':'';$(m).setAttribute('aria-pressed',String(mode===m))}
 for(const [id,m] of [['scrollMode','scroll'],['pageMode','page']]){$(id).className=actualFlow()===m?'active':'';$(id).setAttribute('aria-pressed',String(actualFlow()===m))}
 $('hint').textContent=actualFlow()==='scroll'?(mode==='vertical'?'縦書き：右から左へ読む（横スクロール）':'横書き：上から下へ読む（縦スクロール）'):(mode==='vertical'?'縦書き：左ボタン・右スワイプで次へ':'横書き：右ボタン・左スワイプで次へ');
}
function makeTextBlock(b){
 if(b.type==='separator'){const hr=add('hr');hr.className='separator';return hr}
 const tag=b.type==='heading'?'h'+b.level:b.type==='quote'?'blockquote':b.type==='code'?'pre':'p',node=add(tag);
 node.dataset.block=b.id;
 if(b.fragments[0]?.kind==='blank'){node.className='blank';node.textContent='　';return node}
 if(b.type==='list-item'&&!b.continued){const marker=add('span',(b.marker||'•')+' ');marker.className='list-marker';node.append(marker)}
 for(const f of b.fragments){
  let e;if(f.kind==='ruby'){e=add('ruby',f.value.text);e.append(add('rt',f.value.reading))}else if(f.kind==='text'){e=add('span',f.text);if(f.link)e.className='link-ref'}else continue;
  for(const m of f.marks||f.value?.marks||[]){const wrap=add({bold:'strong',italic:'em',underline:'u',code:'code'}[m]);wrap.append(e);e=wrap}
  node.append(e)
 }
 return node;
}
function renderText(units){body.replaceChildren();body.className='pagebody '+mode;for(const b of Reader.groupUnits(doc,units))body.append(makeTextBlock(b))}
function inside(){
 const rect=body.getBoundingClientRect(),tol=2;
 if(body.scrollWidth>body.clientWidth+tol||body.scrollHeight>body.clientHeight+tol)return false;
 for(const c of body.children){const r=c.getBoundingClientRect();if(r.left<rect.left-tol||r.right>rect.right+tol||r.top<rect.top-tol||r.bottom>rect.bottom+tol)return false}
 return true;
}
function fits(units){renderText(units);return inside()}
function makeImage(r,continuous=false){
 const asset=assetMap.get(r.assetId),wrap=add('div');wrap.className=continuous?'scroll-image':'imgpage';if(continuous)wrap.style.maxHeight=Math.max(60,body.clientHeight*.85)+'px';let shown=false;
 if(asset){try{const bytes=Uint8Array.from(atob(asset.dataBase64),x=>x.charCodeAt(0));const dim=Reader.rasterDimensions(bytes,asset.mime);if(dim){const url=URL.createObjectURL(new Blob([bytes],{type:asset.mime}));imageURLs.push(url);const img=add('img');img.alt=r.alt||'挿絵';img.width=dim.width;img.height=dim.height;img.style.maxHeight=Math.max(40,body.clientHeight*(continuous?.75:1)-36)+'px';img.src=url;if(continuous){img.loading='lazy';img.decoding='async'}const open=add('button');open.type='button';open.className='image-open';open.setAttribute('aria-label','挿絵を拡大：'+(r.alt||'画像'));open.onclick=()=>openImage(url,dim,r.alt,open);open.append(img);img.onerror=()=>{wrap.replaceChildren();const a=add('div','［挿絵を表示できません］ '+(r.alt||''));a.className='image-placeholder';wrap.append(a)};wrap.append(open);shown=true}}catch{}}
 if(!shown){const a=add('div','［挿絵：'+(r.alt||'画像')+'］ '+(asset?'未対応の画像サイズ・形式':'参照のみ（外部取得しません）'));a.className='image-placeholder';wrap.append(a)}
 else if(r.alt){const c=add('div',r.alt);c.className='image-caption';wrap.append(c)}return wrap;
}
function renderImage(p){const u=p.units[0],r=doc.blocks[u.b].runs[u.r];body.replaceChildren();body.className='pagebody horizontal';body.append(makeImage(r))}
function show(p){releaseImage();page=p;body.className='pagebody '+mode;if(p.kind==='image')renderImage(p);else if(p.kind==='text'){renderText(p.units);if(!inside())body.classList.add('overflow')}else{body.replaceChildren();body.append(add('div','本文がありません。'))}anchor=Prefs.recordPosition(doc,p.start);update()}
function renderPage(pos,reverse=false){scrollNodes=[];releaseImage();const p=reverse?Reader.paginateBackward(doc,pos,fits):Reader.paginateForward(doc,pos,fits);show(p)}
function makeScrollBlock(b,i){
 const wrap=add('div');wrap.className='scroll-block';wrap.dataset.index=String(i);
 const base={id:b.id,type:b.type,level:b.level,marker:b.marker,continued:false};
 const fragments=[];let continued=false;
 function flush(){if(!fragments.length)return;wrap.append(makeTextBlock({...base,continued,fragments:fragments.splice(0)}));continued=true}
 if(b.type==='separator'){wrap.append(makeTextBlock({...base,fragments:[]}));return wrap}
 for(const r of b.runs){
  if(r.kind==='image'){flush();wrap.append(makeImage(r,true));continued=true}
  else if(r.kind==='page-break'){flush();const mark=add('hr');mark.className='separator';wrap.append(mark);continued=true}
  else if(r.kind==='ruby')fragments.push({kind:'ruby',value:r});
  else if(r.text)fragments.push({kind:'text',text:r.text,marks:r.marks,link:r.kind==='link'});
 }
 flush();if(!wrap.children.length)wrap.append(makeTextBlock({...base,fragments:[{kind:'blank'}]}));return wrap;
}
function renderScroll(pos){
 releaseImage();page=null;body.replaceChildren();body.className='pagebody '+mode+' continuous';scrollNodes=[];
 if(!doc.blocks.length){body.append(add('div','本文がありません。'));anchor=null;update();return}
 sectionIndex=Prefs.sectionFor(sections,pos.b);const sec=sections[sectionIndex],fragment=document.createDocumentFragment();
 for(let b=sec.start;b<sec.end;b++){const node=makeScrollBlock(doc.blocks[b],b);scrollNodes.push(node);fragment.append(node)}
 body.append(fragment);scrollLock=true;body.scrollTop=0;body.scrollLeft=0;restoreScroll(pos);scrollLock=false;anchor=Prefs.recordPosition(doc,pos);update();
}
function blockSpan(r){return mode==='vertical'?r.right-r.left:r.bottom-r.top}
function blockDelta(r,v){return mode==='vertical'?r.right-v.right:r.top-v.top}
function restoreScroll(pos){
 const node=scrollNodes[pos.b-(sections[sectionIndex]?.start||0)];if(!node)return;
 const r=node.getBoundingClientRect(),v=body.getBoundingClientRect(),frac=pos.fraction||0;
 const d=blockDelta(r,v)+(mode==='vertical'?-1:1)*frac*blockSpan(r);
 if(mode==='vertical')body.scrollLeft+=d;else body.scrollTop+=d;
}
function captureScroll(){
 if(!scrollNodes.length)return anchor;
 const v=body.getBoundingClientRect();let lo=0,hi=scrollNodes.length-1;
 // First block crossing the reading edge, in manuscript order.
 while(lo<hi){const mid=(lo+hi)>>1,r=scrollNodes[mid].getBoundingClientRect(),passed=mode==='vertical'?r.left>=v.right-.5:r.bottom<=v.top+.5;if(passed)lo=mid+1;else hi=mid}
 const r=scrollNodes[lo].getBoundingClientRect(),b=sections[sectionIndex].start+lo,span=blockSpan(r),fraction=span?Math.max(0,Math.min(.999,mode==='vertical'?(r.right-v.right)/span:(v.top-r.top)/span)):0;
 return Prefs.recordPosition(doc,{b,r:0,o:0,fraction});
}
function current(){return actualFlow()==='scroll'?captureScroll():anchor}
function pageCursor(pos){
 if(!pos)return Reader.startCursor();if(!pos.fraction||pos.r||pos.o)return {b:pos.b,r:pos.r||0,o:pos.o||0};
 // Approximate within a long paragraph; snap to a legal grapheme boundary.
 const runs=doc.blocks[pos.b].runs,weight=r=>r.kind==='text'||r.kind==='link'?r.text.length:1;let n=Math.floor(runs.reduce((a,r)=>a+weight(r),0)*pos.fraction);
 for(let r=0;r<runs.length;r++){const run=runs[r],w=weight(run);if(n<w){if(run.kind!=='text'&&run.kind!=='link')return {b:pos.b,r,o:0};let o=n;if(typeof Intl.Segmenter==='function'){o=new Intl.Segmenter('ja',{granularity:'grapheme'}).segment(run.text).containing(n)?.index||0}else if(o>0&&/[\uDC00-\uDFFF]/.test(run.text[o]))o--;return {b:pos.b,r,o}}n-=w}
 return {b:pos.b,r:0,o:0};
}
function scrollPosition(pos){
 if(!pos)return {b:0,r:0,o:0,fraction:0};
 if(pos.fraction||(!pos.r&&!pos.o))return pos;
 const runs=doc.blocks[pos.b]?.runs||[],w=r=>r.kind==='text'||r.kind==='link'?r.text.length:1,total=runs.reduce((a,r)=>a+w(r),0);
 return {...pos,fraction:total?Math.min(.999,(runs.slice(0,pos.r).reduce((a,r)=>a+w(r),0)+pos.o)/total):0};
}
function renderAt(pos,reverse=false){
 if(!doc)return;setModeCss();if(actualFlow()==='scroll')renderScroll(scrollPosition(pos));else renderPage(pageCursor(pos),reverse);
}
function canNext(){return !!(doc&&page&&Reader.nextUnit(doc,Reader.skipBreaks(doc,page.end,1)))}
function canPrev(){return !!(doc&&page&&Reader.previousUnit(doc,Reader.skipBreaks(doc,page.start,-1)))}
function update(){
 const n=doc?.blocks.length||0,continuous=actualFlow()==='scroll',multiple=continuous&&((sections?.length||0)>1||!!volume&&volume.parts.length>1);
 for(const id of ['open','vertical','horizontal','pageMode','scrollMode'])$(id).disabled=busy;
 $('scrollMode').disabled=busy||sections===null;$('position').disabled=busy||!n;$('tocOpen').disabled=busy||!n;$('markOpen').disabled=busy||!n;$('markAdd').disabled=busy||!n||marks.length>=Nav.NAV_LIMITS.marks;
 $('navrow').className='navrow'+(continuous?' scroll':'');
 $('left').hidden=$('right').hidden=continuous&&!multiple;
 const forwardLabel=continuous?'次の区間':'次へ',backLabel=continuous?'前の区間':'前へ';
 $('left').textContent=mode==='vertical'?'← '+forwardLabel:'← '+backLabel;$('right').textContent=mode==='vertical'?backLabel+' →':forwardLabel+' →';
 const prev=(continuous?sectionIndex>0:canPrev())||!!volume&&volumePart>0,next=(continuous?sectionIndex<(sections?.length||0)-1:canNext())||!!volume&&volumePart<volume.parts.length-1;
 $('volumeNav').hidden=!volume;$('volumePart').disabled=busy;if(volume)$('volumePart').value=String(volumePart);
 $('left').disabled=busy||!(mode==='vertical'?next:prev);$('right').disabled=busy||!(mode==='vertical'?prev:next);
 if(doc){const i=Math.min(anchor?.b||0,n-1);const offset=volume?volume.parts[volumePart].start:0,whole=volume?volume.total:n;$('position').max=String(Math.max(0,whole-1));$('position').value=String(Math.max(0,offset+i));$('location').textContent=n?'本文位置 '+(offset+i+1)+' / '+whole+(multiple?'　区間 '+(sectionIndex+1)+' / '+sections.length:''):'空の原稿'}
}
function savePosition(useCurrent=true){
 if(!doc||!fileKey)return;
 if(useCurrent){const p=current();if(p)anchor=p}
 if(!anchor)return;
 const stored=readLocal(POS_KEY),records=stored&&typeof stored==='object'&&!Array.isArray(stored)?stored:{};
 records[fileKey]={...anchor,at:Date.now()};if(volume)records[volume.key]={part:volumePart,anchor,at:Date.now()};const entries=Object.entries(records).sort((a,b)=>(b[1]?.at||0)-(a[1]?.at||0)).slice(0,50);
 const ok=writeLocal(POS_KEY,Object.fromEntries(entries));$('resume').textContent=ok?'読書位置をこのブラウザに保存':'読書位置は今回の画面内のみ（保存領域が利用できません）';
}
function scheduleSave(){clearTimeout(saveTimer);saveTimer=setTimeout(()=>savePosition(),220)}
async function turn(direction){
 if(busy||!doc)return;if(actualFlow()==='scroll'){const target=sectionIndex+direction;if(target>=0&&target<sections.length){history=[];renderAt({b:direction<0?sections[target].end-1:sections[target].start,r:0,o:0,fraction:direction<0?.999:0});savePosition()}else if(volume&&volumePart+direction>=0&&volumePart+direction<volume.parts.length)await switchPart(volumePart+direction,direction<0?'end':'start');return}
 if(!page)return;if(direction>0&&canNext()){history.push(page.start);if(history.length>Reader.READER_LIMITS.history)history.shift();renderAt(page.end)}
 else if(direction<0&&canPrev()){if(history.length)renderAt(history.pop());else renderAt(page.start,true)}
 else if(volume&&volumePart+direction>=0&&volumePart+direction<volume.parts.length){await switchPart(volumePart+direction,direction<0?'end':'start');return}
 savePosition();
}
async function jump(i){if(!doc||busy||!doc.blocks.length)return;if(volume){i=Math.min(Math.max(0,i),volume.total-1);const part=partFor(volume.parts,i),local=i-volume.parts[part].start;if(part!==volumePart){await switchPart(part,{b:local,r:0,o:0});return}i=local}history=[];renderAt({b:Math.min(Math.max(0,i),doc.blocks.length-1),r:0,o:0});savePosition()}
function changeLayout(patch){
 if(busy)return;const pos=layoutAnchor||current();prefs=Prefs.normalizePrefs({...prefs,...patch});mode=prefs.mode;flow=prefs.flow;writeLocal(PREF_KEY,prefs);applyPrefs();history=[];if(doc&&pos){renderAt(pos);savePosition()}else{setModeCss();update()}
}
function switchMode(m){if(m!==mode)changeLayout({mode:m})}
async function openDoc(data,key,nextVolume=null,nextPart=0,target=null){
 await Validator.validateNovelDocument(data);clearTimeout(saveTimer);savePosition();releaseImage();const oldVolume=volume;volume=nextVolume;volumePart=nextPart;if(oldVolume&&oldVolume!==volume)await oldVolume.close();
 if(oldVolume!==volume){$('volumePart').replaceChildren();if(volume)for(const [i,p] of volume.parts.entries()){const opt=add('option',(i+1)+'｜'+p.label);opt.value=String(i);$('volumePart').append(opt)}}
 doc=data;fileKey=key;assetMap=new Map(doc.assets.map(a=>[a.id,a]));history=[];sections=Prefs.scrollSections(doc);$('title').textContent=(volume?.title||doc.title||'無題')+(doc.source.epub?.creators.length?' ／ '+doc.source.epub.creators.join('、'):'');toc=Nav.tocEntries(doc);tocIndex=0;markIndex=0;marks=Nav.cleanBookmarks(doc,fileKey?readLocal(MARK_KEY)?.[fileKey]?.marks:[],Prefs.normalizeSaved);$('tocSearch').value='';$('markLabel').value='';$('markMessage').textContent='';$('navsheet').hidden=true;renderToc();renderMarks();
 const saved=Prefs.normalizeSaved(doc,readLocal(POS_KEY)?.[fileKey]);
 if(target==='end'){if(actualFlow()==='scroll')renderAt({b:Math.max(0,doc.blocks.length-1),r:0,o:0,fraction:.999});else renderAt({b:doc.blocks.length,r:0,o:0},true)}
 else if(target==='start')renderAt(Reader.startCursor());
 else if(target&&Number.isInteger(target.b)){const pos=Prefs.normalizeSaved(doc,target)||{b:Math.max(0,Math.min(doc.blocks.length-1,target.b)),r:0,o:0};renderAt(pos)}
 else renderAt(saved||Reader.startCursor());savePosition();say([saved?'前回の読書位置を復元しました。':'',sections===null?'非常に長い単一段落があるためページ方式で開きました。':'',doc.warnings.length?'原稿取り込み時の注意 '+doc.warnings.length+' 件（編集画面で確認）':''].filter(Boolean).join('\n'));
}
async function switchPart(index,target='start'){
 if(!volume||busy)return;const v=volume;busy=true;update();say('区間を読み込み中…');try{const data=await v.loadPart(index);await openDoc(data,v.key+':'+index,v,index,target)}catch(e){say('区間を開けませんでした：'+e.message)}finally{busy=false;update()}
}
$('volumePart').onchange=()=>switchPart(Number($('volumePart').value));
$('open').onclick=()=>{if(!busy)$('file').click()};async function openFile(f){if(!f||busy)return;busy=true;update();say('原稿を読み込み中…');try{
 if(/\.ahvol$/i.test(f.name)){const v=await openVolume(f);try{if(v.kind!=='volume-novel')throw Error('漫画の巻です。漫画Playerで開いてください。');const last=readLocal(POS_KEY)?.[v.key],part=Number.isInteger(last?.part)&&last.part>=0&&last.part<v.parts.length?last.part:0;const d=await v.loadPart(part);await openDoc(d,v.key+':'+part,v,part,last?.anchor||'start');}catch(e){if(volume!==v)await v.close();throw e}return}
 const json=/\.json$/i.test(f.name),max=json?Validator.EDIT_LIMITS.json:/\.epub$/i.test(f.name)?Importer.LIMITS.epub:/\.docx$/i.test(f.name)?Importer.LIMITS.docx:Importer.LIMITS.text;if(f.size>max)throw Error('原稿サイズが上限を超えています。');const bytes=await f.arrayBuffer();
 const data=json?JSON.parse(new TextDecoder().decode(bytes)):await Importer.importNovel({filename:f.name,data:bytes,encoding:$('encoding').value});
 let key=null;try{key=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')}catch{}
 await openDoc(data,key);if(!key)$('resume').textContent='原稿の識別ができないため前回位置の保存は無効';
 }catch(e){say('開けませんでした：'+(e.message||e.code))}finally{busy=false;$('file').value='';update()}}
$('file').onchange=()=>openFile($('file').files[0]);
$('vertical').onclick=()=>switchMode('vertical');$('horizontal').onclick=()=>switchMode('horizontal');$('scrollMode').onclick=()=>changeLayout({flow:'scroll'});$('pageMode').onclick=()=>changeLayout({flow:'page'});
$('left').onclick=()=>turn(mode==='vertical'?1:-1);$('right').onclick=()=>turn(mode==='vertical'?-1:1);
$('position').onchange=()=>jump(Number($('position').value));
function togglePrefs(open){const p=current();if(open)$('navsheet').hidden=true;$('prefs').hidden=!open;$('prefsToggle').setAttribute('aria-expanded',String(open));if(doc&&p){renderAt(p);savePosition()}}
$('prefsToggle').onclick=()=>togglePrefs($('prefs').hidden);$('closePrefs').onclick=()=>togglePrefs(false);$('resetPrefs').onclick=()=>changeLayout({...Prefs.PREF_DEFAULTS,mode,flow});
for(const k of ['font','margin','line']){$(k).oninput=()=>{$(k+'Out').textContent=k==='line'?Number($(k).value).toFixed(2):$(k).value+'px'};$(k).onchange=()=>changeLayout({[k]:Number($(k).value)})}
$('theme').onchange=()=>changeLayout({theme:$('theme').value});$('blank').onchange=()=>changeLayout({blank:Number($('blank').value)});$('rubySetting').onchange=()=>changeLayout({ruby:$('rubySetting').value});$('captionSetting').onchange=()=>changeLayout({caption:$('captionSetting').value==='on'});
body.addEventListener('scroll',()=>{if(actualFlow()!=='scroll'||scrollLock||!doc)return;anchor=captureScroll();update();scheduleSave()},{passive:true});
body.addEventListener('wheel',e=>{if(doc&&actualFlow()==='scroll'&&mode==='vertical'&&!e.ctrlKey&&Math.abs(e.deltaY)>Math.abs(e.deltaX)){e.preventDefault();body.scrollLeft-=e.deltaY*(e.deltaMode===1?18:e.deltaMode===2?body.clientWidth:1)}},{passive:false});
window.addEventListener('keydown',e=>{if(viewer||!doc||busy||e.isComposing||/INPUT|SELECT|TEXTAREA|BUTTON/.test(e.target?.tagName||'')||e.ctrlKey||e.metaKey||e.altKey)return;
 if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageDown','PageUp'].includes(e.key))return;
 const dir=e.key==='PageDown'||e.key==='ArrowDown'?1:e.key==='PageUp'||e.key==='ArrowUp'?-1:e.key==='ArrowLeft'?(mode==='vertical'?1:-1):(mode==='vertical'?-1:1);
 e.preventDefault();if(actualFlow()==='scroll'){const big=e.key.startsWith('Page');if(mode==='vertical')body.scrollLeft-=dir*(big?body.clientWidth*.8:64);else body.scrollTop+=dir*(big?body.clientHeight*.8:64)}else turn(dir)
});
body.addEventListener('touchstart',e=>{if(actualFlow()==='page'&&e.touches.length===1)gesture={x:e.touches[0].clientX,y:e.touches[0].clientY};else gesture=null},{passive:true});
body.addEventListener('touchend',e=>{if(!gesture||!e.changedTouches.length)return;const dx=e.changedTouches[0].clientX-gesture.x,dy=e.changedTouches[0].clientY-gesture.y;gesture=null;if(Math.abs(dx)>65&&Math.abs(dx)>Math.abs(dy)*1.5&&!body.classList.contains('overflow'))turn(mode==='vertical'?(dx>0?1:-1):(dx<0?1:-1))},{passive:true});
body.addEventListener('touchcancel',()=>gesture=null,{passive:true});
function resized(){if(viewer){fitImage();return}if(!doc||busy)return;const pos=anchor;clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if(doc&&pos&&!busy){history=[];renderAt(pos);savePosition()}},150)}

function navButton(text,fn){const b=add('button',text);b.type='button';b.onclick=fn;return b}
function renderToc(){
 const q=Nav.tocPage(toc,$('tocSearch').value,tocIndex);tocIndex=q.page;const list=$('tocList');list.replaceChildren();
 if(!q.total)list.append(add('p',toc.length?'一致する見出しがありません。':'この原稿には章・節の見出しがありません。小説編集で見出しを設定してください。'));
 for(const e of q.entries){const row=add('div');row.className='naventry';const bt=navButton(e.label,()=>goFromNav({b:e.b,r:0,o:0,fraction:0}));bt.style.paddingInlineStart=(8+Math.min(e.level-1,5)*10)+'px';bt.title=e.label;row.append(bt);list.append(row)}
 $('tocCount').textContent=q.total+'件　'+(q.page+1)+' / '+q.pages;$('tocPrev').disabled=q.page===0;$('tocNext').disabled=q.page+1>=q.pages;
}
function renderMarks(){
 const list=$('markList');list.replaceChildren();const step=20,pages=Math.max(1,Math.ceil(marks.length/step));markIndex=Math.min(pages-1,Math.max(0,markIndex));
 if(!marks.length)list.append(add('p','しおりはまだありません。読書中の位置を追加できます。'));
 for(const m of marks.slice(markIndex*step,(markIndex+1)*step)){const row=add('div');row.className='naventry';const jump=navButton(m.label+'（位置 '+(m.pos.b+1)+'）',()=>goFromNav(m.pos));const rename=navButton('名前',()=>{const label=window.prompt('しおりの名前',m.label);if(label===null)return;m.label=Nav.cleanLabel(label)||'本文位置 '+(m.pos.b+1);persistMarks();renderMarks()});rename.className='small';const del=navButton('削除',()=>{if(!window.confirm('このしおりを削除しますか？'))return;marks=marks.filter(x=>x.id!==m.id);persistMarks();renderMarks()});del.className='small';row.append(jump,rename,del);list.append(row)}
 $('markCount').textContent=marks.length+' / '+Nav.NAV_LIMITS.marks+'件　'+(markIndex+1)+' / '+pages;$('markPrev').disabled=markIndex===0;$('markNext').disabled=markIndex+1>=pages;$('markAdd').disabled=busy||!doc||!doc.blocks.length||marks.length>=Nav.NAV_LIMITS.marks;
}
function persistMarks(){
 let ok=false;if(fileKey)try{ok=writeLocal(MARK_KEY,Nav.updateBookmarkStore(readLocal(MARK_KEY),fileKey,marks))}catch(e){$('markMessage').textContent=e.message+' 今回の画面内に保持します。';return}
 $('markMessage').textContent=ok?'しおりをこのブラウザに保存しました。':'しおりは今回の画面内のみ（原稿識別または保存領域が利用できません）。';
}
function addBookmark(){
 if(!doc||busy||marks.length>=Nav.NAV_LIMITS.marks)return;const pos=current();if(!pos)return;
 const id='m-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,12);
 marks.unshift(Nav.makeBookmark(doc,pos,$('markLabel').value,id,Prefs.normalizeSaved));$('markLabel').value='';markIndex=0;persistMarks();renderMarks();
}
function selectNav(tab){navTab=tab;$('tocPanel').hidden=tab!=='toc';$('markPanel').hidden=tab!=='mark';for(const t of ['toc','mark']){$(t+'Tab').className=t===tab?'active':'';$(t+'Tab').setAttribute('aria-pressed',String(t===tab))}if(tab==='toc')renderToc();else renderMarks()}
function openNav(tab){if(!doc||busy)return;const pos=current();$('prefs').hidden=true;$('prefsToggle').setAttribute('aria-expanded','false');$('navsheet').hidden=false;selectNav(tab);if(pos){renderAt(pos);savePosition()}}
function closeNav(){const pos=current();$('navsheet').hidden=true;if(pos){renderAt(pos);savePosition()}}
function goFromNav(pos){$('navsheet').hidden=true;history=[];renderAt(pos);savePosition()}
$('tocOpen').onclick=()=>openNav('toc');$('markOpen').onclick=()=>openNav('mark');$('navClose').onclick=closeNav;
$('tocTab').onclick=()=>selectNav('toc');$('markTab').onclick=()=>selectNav('mark');$('tocSearch').oninput=()=>{tocIndex=0;renderToc()};$('tocPrev').onclick=()=>{tocIndex--;renderToc()};$('tocNext').onclick=()=>{tocIndex++;renderToc()};
$('markAdd').onclick=addBookmark;$('markPrev').onclick=()=>{markIndex--;renderMarks()};$('markNext').onclick=()=>{markIndex++;renderMarks()};
function openImage(url,dim,alt,trigger){
 viewer={url,dim,alt:alt||'',trigger};zoom=1;const d=$('imageViewer'),img=$('imageFull');img.alt=alt||'挿絵';img.src=url;$('imageDescription').textContent=alt||'';if(typeof d.showModal==='function')d.showModal();else d.setAttribute('open','');fitImage();$('imageClose').focus?.()
}
function fitImage(){if(!viewer)return;const v=$('imageViewport'),img=$('imageFull'),d=viewer.dim,scale=Math.min((v.clientWidth||320)/d.width,(v.clientHeight||300)/d.height,1);img.style.width=Math.max(1,Math.round(d.width*scale*zoom))+'px';img.style.height=Math.max(1,Math.round(d.height*scale*zoom))+'px';$('imageZoom').textContent=Math.round(zoom*100)+'%';$('imageMinus').disabled=zoom<=1;$('imagePlus').disabled=zoom>=3}
function closeImage(){if(!viewer)return;const trigger=viewer.trigger;viewer=null;const d=$('imageViewer');if(typeof d.close==='function')d.close();else d.removeAttribute?.('open');if(typeof $('imageFull').removeAttribute==='function')$('imageFull').removeAttribute('src');else $('imageFull').src='';trigger?.focus?.()}
$('imagePlus').onclick=()=>{zoom=Math.min(3,zoom+.5);fitImage()};$('imageMinus').onclick=()=>{zoom=Math.max(1,zoom-.5);fitImage()};$('imageFit').onclick=()=>{zoom=1;fitImage();$('imageViewport').scrollTop=0;$('imageViewport').scrollLeft=0};$('imageClose').onclick=closeImage;$('imageViewer').addEventListener('cancel',e=>{e.preventDefault();closeImage()});

window.addEventListener('resize',resized);document.fonts?.ready?.then(resized);window.addEventListener('pagehide',()=>savePosition());document.addEventListener?.('visibilitychange',()=>{if(document.hidden)savePosition()});applyPrefs();setModeCss();update();

if(typeof location!=='undefined'){const test=sampleFromQuery(['novel','novelvol','reflow','txt','docx','md']);if(test){$('open').disabled=true;say('テスト原稿を取得中…');getSample(test).then(openFile).catch(e=>{say(e.message);$('open').disabled=false})}}
