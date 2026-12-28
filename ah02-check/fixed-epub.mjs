import {readArchive,maxBytes} from './archive.mjs';
import {inspectHeader} from './image.mjs';
import {renderSpec,PAGE_LIMIT} from './pdf-book.mjs';
const fail=s=>{throw Error('固定EPUB：'+s)};
const NS='http://www.w3.org/1999/xhtml',SVG='http://www.w3.org/2000/svg',OPF='http://www.idpf.org/2007/opf',XL='http://www.w3.org/1999/xlink';
const at=(n,k)=>n.getAttribute(k),children=n=>Array.from(n.children||[]),all=(n,ns,k)=>Array.from(n.getElementsByTagNameNS(ns,k));
const one=(n,ns,k)=>all(n,ns,k)[0];
const rasterType=t=>['image/png','image/jpeg','image/webp'].includes(t);
const die=()=>fail('未対応のページ構造・CSSがあります。PDFまたは画像に変換してから開いてください。');
const abort=(b,s)=>{if(b.closed||s?.aborted)fail('処理を中止しました。')};
function resolve(base,href){
 if(!href||/[?#\\:\x00-\x20]/.test(href)||href.startsWith('/'))fail('外部・不正な参照です。');
 const out=base.split('/').slice(0,-1);
 for(const raw of href.split('/')){let x;try{x=decodeURIComponent(raw)}catch{fail('参照の文字コードが不正です。')}
  if(/[\\/:?#\x00-\x1f]/.test(x)||!x)fail('不正な参照です。');
  if(x==='..'){if(!out.length)fail('ZIP外の参照です。');out.pop()}else if(x!=='.')out.push(x)}
 return out.join('/');
}
function xml(s){
 // XML is never attached to the live DOM. No entities or network-loaded DTD.
 if(/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(s))fail('外部実体・DTDの内部定義には未対応です。');
 s=s.replace(/<!DOCTYPE[^>]*>/gi,'');
 if(/<!DOCTYPE|<\?xml-stylesheet/i.test(s))die();
 const doc=new DOMParser().parseFromString(s,'application/xml');
 if(!doc.documentElement||doc.querySelector('parsererror'))fail('XMLの形式が不正です。');
 return doc.documentElement;
}
const num=(v,def)=>{if(v==null||v==='')return def;if(!/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:px)?$/.test(String(v).trim()))die();const n=parseFloat(v);if(!Number.isFinite(n)||Math.abs(n)>100000)die();return n};
const length=(v,total,def)=>v&&/^\d+(?:\.\d+)?%$/.test(v)?parseFloat(v)*total/100:num(v,def);
function dims(w,h){if(!(w>0&&h>0&&w<=16384&&h<=16384&&w*h<=20000000))fail('ページ寸法が上限を超えるか不正です。');return {width:w,height:h}}
function color(v,def='white'){if(!v)return def;if(!/^(?:#[\da-f]{3,8}|black|white|gray|grey|red|blue|green|yellow|transparent)$/i.test(v))die();return v}
function attrCheck(n,allowed){
 const names=n.attributes?Array.from(n.attributes,a=>a.name):Object.keys(n.raw?.attributes||{});
 for(const k of names)if(!/^xmlns(?::|$)/.test(k)&&!['id','class','xml:lang','lang','xml:space','epub:type'].includes(k)&&!allowed.includes(k))die();
}
function fit(v){if(!v||v==='xMidYMid meet'||v==='xMidYMid')return {mode:'contain',ax:.5,ay:.5};
 if(v==='none')return {mode:'fill'};const m=/^x(Min|Mid|Max)Y(Min|Mid|Max)(?: (meet|slice))?$/.exec(v);if(!m)die();const align={Min:0,Mid:.5,Max:1};return {mode:m[3]==='slice'?'cover':'contain',ax:align[m[1]],ay:align[m[2]]}}
function declarations(s){
 const o={};for(const raw of (s||'').split(';')){if(!raw.trim())continue;const p=raw.indexOf(':');if(p<1)die();const k=raw.slice(0,p).trim().toLowerCase(),v=raw.slice(p+1).trim();
 if(!['position','left','top','width','height','margin','padding','border','overflow','display','object-fit','background','background-color','max-width','max-height'].includes(k)||/[!{}()]/.test(v))die();
 if(['margin','padding','border'].includes(k)&&! /^(?:0(?:px)?|none)(?:\s+0(?:px)?){0,3}$/.test(v))die();
 if(k==='overflow'&&!['hidden','visible'].includes(v)||k==='position'&&!['absolute','relative','static'].includes(v)||k==='display'&&!['block','inline','inline-block'].includes(v)||k==='object-fit'&&!['contain','cover','fill'].includes(v)||['max-width','max-height'].includes(k)&&v!=='100%')die();
 o[k]=v}return o;
}
function cssRules(s){
 const result=[];s=s.replace(/\/\*[\s\S]*?\*\//g,'').trim();while(s){const m=/^([^{}]+)\{([^{}]*)\}/.exec(s);if(!m)die();
 for(const sel of m[1].split(',').map(x=>x.trim())){if(!/^(?:html|body|img|svg|div|\*|[.#][\w-]+)$/.test(sel))die();result.push({sel,props:declarations(m[2]),weight:sel.startsWith('#')?100:sel.startsWith('.')?10:sel==='*'?0:1})}s=s.slice(m[0].length).trim()}return result;
}
function style(n,rules){const match=s=>s==='*'||s===n.localName||s.startsWith('#')&&at(n,'id')===s.slice(1)||s.startsWith('.')&&(at(n,'class')||'').split(/\s+/).includes(s.slice(1));
 return Object.assign({},...rules.filter(r=>match(r.sel)).sort((a,b)=>a.weight-b.weight).map(r=>r.props),declarations(at(n,'style')));
}
export async function openFixedEpub(file,progress=()=>{}){
 if(file.size>maxBytes)fail('160 MiB以下のEPUBを選んでください。');
 const entries=await readArchive(file);
 const bytes=async path=>{if(!entries.has(path))fail('素材が見つかりません：'+path);return entries.get(path)()};
 const txt=async path=>{const b=await bytes(path);if(b.length>2*1024*1024)fail('XML/CSSが2 MiBを超えています。');return new TextDecoder('utf-8',{fatal:true}).decode(b)};
 if(await txt('mimetype')!=='application/epub+zip')fail('EPUBではありません。');
 if(entries.has('META-INF/encryption.xml'))fail('暗号化・フォント難読化されたEPUBは未対応です。');
 const container=xml(await txt('META-INF/container.xml')),roots=all(container,'urn:oasis:names:tc:opendocument:xmlns:container','rootfile');
 if(roots.length!==1)fail('複数の出版ルートには未対応です。');
 const opfPath=resolve('',at(roots[0],'full-path')),opf=xml(await txt(opfPath));
 if(opf.namespaceURI!==OPF||opf.localName!=='package')fail('OPFが不正です。');
 const meta=one(opf,OPF,'metadata'),spine=one(opf,OPF,'spine'),manifest=one(opf,OPF,'manifest');
 if(!meta||!spine||!manifest)fail('書誌またはページ順がありません。');
 const metadata=all(meta,OPF,'meta'),noSpread=metadata.some(m=>at(m,'property')==='rendition:spread'&&m.textContent.trim()==='none'),layouts=metadata.filter(m=>at(m,'property')==='rendition:layout').map(m=>m.textContent.trim());
 let fixed=layouts.length===1&&layouts[0]==='pre-paginated';
 if(!layouts.length&&entries.has('META-INF/com.apple.ibooks.display-options.xml')){
  const apple=xml(await txt('META-INF/com.apple.ibooks.display-options.xml'));fixed=all(apple,'*','option').some(n=>at(n,'name')==='fixed-layout'&&n.textContent.trim()==='true');
 }
 if(layouts.length&&!fixed)fail('リフロー型はNovel Playerで開いてください。混在型も未対応です。');
 const refs=new Map();for(const n of children(manifest)){if(n.localName!=='item')continue;const id=at(n,'id'),href=at(n,'href');if(!id||refs.has(id))fail('manifest IDが不正です。');refs.set(id,{path:resolve(opfPath,href),type:at(n,'media-type'),props:at(n,'properties')||''})}
 const byPath=new Map([...refs.values()].map(x=>[x.path,x]));
 const order=children(spine).filter(n=>n.localName==='itemref'&&at(n,'linear')!=='no');
 if(!order.length||order.length>PAGE_LIMIT)fail('1〜300ページまで対応します。');
 const dp=at(spine,'page-progression-direction'),direction=dp==='rtl'?'rtl':'ltr';
 const getRaster=async path=>{const b=await bytes(path),h=inspectHeader(path,b);if(byPath.get(path)?.type!=='image/'+h.type)fail('画像の形式がmanifestと一致しません。');return {b,...h}};
 const imageItem=(base,href,rect,aspect)=>{const path=resolve(base,href);if(!rasterType(byPath.get(path)?.type)||!entries.has(path))fail('PNG/JPEG/WebP以外の画像または未登録画像があります。');if(!(rect.w>0&&rect.h>0))die();return {type:'image',path,...rect,...aspect}};
 function svgItems(node,base,outer=null){
  if(node.namespaceURI!==SVG||node.localName!=='svg')die();
  attrCheck(node,['viewBox','width','height','version','preserveAspectRatio','x','y','role','aria-label','style']);
  if(at(node,'style'))die();
  const vb=at(node,'viewBox')?.trim().split(/[ ,]+/).map(v=>num(v));
  const size=vb?.length===4?dims(vb[2],vb[3]):dims(num(at(node,'width')),num(at(node,'height')));
  if(vb&&vb.length!==4)die();
  if(vb&&at(node,'width')&&!at(node,'width').endsWith('%')&&at(node,'height')&&!at(node,'height').endsWith('%')&&Math.abs(num(at(node,'width'))/num(at(node,'height'))-size.width/size.height)>.001)die();
  const ox=vb?.[0]||0,oy=vb?.[1]||0;
  const items=[];function visit(n){if(n.namespaceURI!==SVG)die();const k=n.localName;
   if(['title','desc'].includes(k))return;
   if(k==='g'){attrCheck(n,[]);children(n).forEach(visit);return}
   const rect={x:num(at(n,'x'),0)-ox,y:num(at(n,'y'),0)-oy,w:length(at(n,'width'),size.width),h:length(at(n,'height'),size.height)};
   if(k==='image'){attrCheck(n,['x','y','width','height','href','xlink:href','preserveAspectRatio']);items.push(imageItem(base,at(n,'href')||n.getAttributeNS(XL,'href'),rect,fit(at(n,'preserveAspectRatio'))))}
   else if(k==='rect'){attrCheck(n,['x','y','width','height','fill']);if(!(rect.w>0&&rect.h>0))die();items.push({type:'rect',...rect,color:color(at(n,'fill'),'black')})}
   else if(k==='text'){attrCheck(n,['x','y','fill','font-size','font-family','text-anchor']);const family=at(n,'font-family')||'sans-serif',anchor=at(n,'text-anchor')||'start';if(children(n).length||!['serif','sans-serif','monospace'].includes(family)||!['start','middle','end'].includes(anchor))die();const font=num(at(n,'font-size'),16);if(font<=0||font>1000)die();items.push({type:'text',x:rect.x,y:rect.y,font,family,anchor,text:n.textContent,color:color(at(n,'fill'),'black')})}
   else die();
   if(items.length>64)fail('1ページのレイヤー数が上限（64）を超えています。');
  }children(node).forEach(visit);
  return {...size,items,aspect:fit(at(node,'preserveAspectRatio'))};
 }
 const pages=[];
 for(const [index,n] of order.entries()){
  const r=refs.get(at(n,'idref'));if(!r)fail('spineの参照がありません。');
  const props=(at(n,'properties')||'').split(/\s+/);
  if(props.includes('rendition:layout-reflowable')||!fixed&&!props.includes('rendition:layout-pre-paginated'))fail('リフロー型または混在型です。Novel Playerをご利用ください。');
  if(r.props.split(/\s+/).some(x=>['scripted','remote-resources','mathml','switch'].includes(x)))die();
  let page;
  if(rasterType(r.type)){const h=await getRaster(r.path);page={...dims(h.width,h.height),items:[{type:'image',path:r.path,x:0,y:0,w:h.width,h:h.height,mode:'fill'}]}}
  else if(r.type==='image/svg+xml'){page=svgItems(xml(await txt(r.path)),r.path)}
  else if(r.type==='application/xhtml+xml'){
   const root=xml(await txt(r.path));if(root.namespaceURI!==NS||root.localName!=='html')die();
   const head=one(root,NS,'head'),body=one(root,NS,'body');if(!head||!body)die();
   const rules=[];let view;
   for(const h of children(head)){
    if(h.localName==='meta'){if(at(h,'name')==='viewport'){const v=Object.fromEntries((at(h,'content')||'').split(',').map(t=>t.trim().split(/\s*=\s*/)));view=dims(num(v.width),num(v.height))}}
    else if(h.localName==='style')rules.push(...cssRules(h.textContent));
    else if(h.localName==='link'&&at(h,'rel')==='stylesheet'){const p=resolve(r.path,at(h,'href'));if(byPath.get(p)?.type!=='text/css')die();rules.push(...cssRules(await txt(p)))}
    else if(!['title','link'].includes(h.localName))die();
   }
   if(!view)fail('XHTMLのviewport寸法がありません。');
   attrCheck(root,['style','dir']);attrCheck(body,['style','dir']);
   const bs=style(body,rules),hs=style(root,rules),items=[];
   for(const k of ['width','height'])for(const st of [hs,bs])if(st[k]&&length(st[k],view[k])!==view[k])die();
   const bg=color(bs['background-color']||bs.background||hs['background-color']||hs.background);
   function walk(node,offset={x:0,y:0,w:view.width,h:view.height},single=false){
    if(node.namespaceURI===SVG&&node.localName==='svg'){
     const st=style(node,rules);if(at(node,'style'))die();
     const sub=svgItems(node,r.path);
     const rect={x:offset.x+length(st.left||at(node,'x'),offset.w,0),y:offset.y+length(st.top||at(node,'y'),offset.h,0),w:length(st.width||at(node,'width'),offset.w,offset.w),h:length(st.height||at(node,'height'),offset.h,offset.h)};
     if(rect.w<=0||rect.h<=0)die();items.push({type:'svg',...rect,sub});return;
    }
    if(node.namespaceURI!==NS)die();const k=node.localName,st=style(node,rules);
    if(node.childNodes&&Array.from(node.childNodes).some(t=>[3,4].includes(t.nodeType)&&t.textContent.trim()))die();
    attrCheck(node,k==='img'?['style','src','alt','width','height']:['style']);
    if(k!=='img'&&k!=='div')die();
    if(!single&&st.position!=='absolute')die();
    const rect={x:offset.x+length(st.left,offset.w,0),y:offset.y+length(st.top,offset.h,0),w:length(st.width||at(node,'width'),offset.w,k==='div'?offset.w:undefined),h:length(st.height||at(node,'height'),offset.h,k==='div'?offset.h:undefined)};
    if(k==='img'){if(!(rect.w>0&&rect.h>0))die();items.push(imageItem(r.path,at(node,'src'),rect,{mode:st['object-fit']||'fill',ax:.5,ay:.5}))}
    else {if(rect.w<=0||rect.h<=0)die();if(st.background||st['background-color'])items.push({type:'rect',...rect,color:color(st['background-color']||st.background)});const c=children(node);c.forEach(t=>walk(t,rect,c.length===1))}
    if(items.length>64)die();
   }
   if(Array.from(body.childNodes||[]).some(t=>[3,4].includes(t.nodeType)&&t.textContent.trim()))die();
   const c=children(body);if(!c.length&&!bs.background&&!bs['background-color'])die();c.forEach(t=>walk(t,undefined,c.length===1));page={...view,items,bg};
  }else die();
  if(!page.items.length&&!page.bg)die();
  const spreads=props.filter(p=>['page-spread-left','page-spread-right','rendition:page-spread-center','page-spread-center','rendition:spread-none'].includes(p));
  if(spreads.length>1)fail('見開き指定が競合しています。');
  pages.push({...page,id:'fixed-'+index,title:(index+1)+'ページ',spread:noSpread?'center':spreads[0]?.includes('left')?'left':spreads[0]?.includes('right')?'right':spreads.length?'center':undefined});
  progress(index+1,order.length);
 }
 const title=(one(meta,'http://purl.org/dc/elements/1.1/','title')?.textContent.trim()||file.name.replace(/\.epub$/i,'')).slice(0,200),author=(one(meta,'http://purl.org/dc/elements/1.1/','creator')?.textContent.trim()||'').slice(0,120);
 const b={kind:'epub-fixed',title,author,direction,pages,closed:false,key:'ahako-fixed-epub-v1:'+JSON.stringify([file.name,file.size,file.lastModified,title,pages.length]),async close(){this.closed=true;entries.clear()},
 async raster(index,edge,createCanvas,signal,loadImage=browserImage){
  abort(this,signal);const page=pages[index],dim=renderSpec(page,edge),canvas=createCanvas(dim.width,dim.height),ctx=canvas.getContext('2d');
  try{
   ctx.fillStyle=page.bg||'white';ctx.fillRect(0,0,dim.width,dim.height);ctx.scale(dim.scale,dim.scale);
   const place=(w,h,r)=>{if(r.mode==='fill')return [r.x,r.y,r.w,r.h];const s=(r.mode==='cover'?Math.max:Math.min)(r.w/w,r.h/h),dw=w*s,dh=h*s;return [r.x+(r.w-dw)*(r.ax??.5),r.y+(r.h-dh)*(r.ay??.5),dw,dh]};
   async function paint(items){for(const item of items){abort(b,signal);ctx.save();try{
     if(item.type==='image'){const h=await getRaster(item.path);abort(b,signal);const im=await loadImage(h.b,h.type);try{abort(b,signal);if(im.width!==h.width||im.height!==h.height)fail('画像寸法が一致しません。');ctx.beginPath();ctx.rect(item.x,item.y,item.w,item.h);ctx.clip();ctx.drawImage(im.image,...place(im.width,im.height,item))}finally{im.release?.()}}
     else if(item.type==='rect'){ctx.fillStyle=item.color;ctx.fillRect(item.x,item.y,item.w,item.h)}
     else if(item.type==='text'){ctx.fillStyle=item.color;ctx.font=item.font+'px '+item.family;ctx.textAlign={start:'left',middle:'center',end:'right'}[item.anchor];ctx.fillText(item.text,item.x,item.y)}
     else if(item.type==='svg'){const s=item.sub;ctx.beginPath();ctx.rect(item.x,item.y,item.w,item.h);ctx.clip();const [x,y,w,h]=place(s.width,s.height,{...item,...s.aspect});ctx.translate(x,y);ctx.scale(w/s.width,h/s.height);await paint(s.items)}
    }finally{ctx.restore()}}}
   await paint(page.items);abort(b,signal);return {canvas,width:dim.width,height:dim.height,fontWarnings:[],release(){canvas.width=0;canvas.height=0}};
  }catch(e){canvas.width=0;canvas.height=0;throw e}
 }};return b;
}
async function browserImage(bytes,type){
 const url=URL.createObjectURL(new Blob([bytes],{type:'image/'+type})),im=new Image();
 try{im.src=url;await im.decode();return {image:im,width:im.naturalWidth,height:im.naturalHeight,release(){im.removeAttribute('src');URL.revokeObjectURL(url)}}}catch(e){URL.revokeObjectURL(url);throw e}
}
