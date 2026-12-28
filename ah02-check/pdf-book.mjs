import {packBook,checkLimit,newPageId} from './packer-book.mjs';
export const PDF_LIMIT=100*1024*1024, PAGE_LIMIT=300;
export function renderSpec(page,edge=1800){
 if(!Number.isFinite(page.width)||!Number.isFinite(page.height)||page.width<=0||page.height<=0)throw Error('PDFのページ寸法が不正です。');
 const scale=Math.min(edge/Math.max(page.width,page.height),Math.sqrt(8000000/(page.width*page.height)));
 return {scale,width:Math.max(1,Math.ceil(page.width*scale)),height:Math.max(1,Math.ceil(page.height*scale))};
}
export function validateRange(start,end,n){
 if(!Number.isInteger(start)||!Number.isInteger(end)||start<1||end<start||end>n)throw Error('変換するページ範囲を確認してください。');
 return Array.from({length:end-start+1},(_,i)=>start-1+i);
}
export async function openPdf(file,pdfjs,options={},onProgress=()=>{}){
 if(file.size<8||file.size>PDF_LIMIT)throw Error('PDFは100 MiB以下を選んでください。');
 const header=new TextDecoder().decode(await file.slice(0,1024).arrayBuffer());
 if(!/%PDF-\d\.\d/.test(header))throw Error('PDFファイルではありません。');
 const task=pdfjs.getDocument({...options,data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,enableXfa:false,stopAtErrors:true,fontExtraProperties:true,canvasMaxAreaInBytes:32*1024*1024});
 try{
  const doc=await task.promise;
  if(doc.numPages<1||doc.numPages>PAGE_LIMIT)throw Error('PDFは1〜300ページまでです。分割して開いてください。');
  const pages=[];
  for(let i=1;i<=doc.numPages;i++){
   const p=await doc.getPage(i),v=p.getViewport({scale:1});
   renderSpec(v);pages.push({id:'pdf-'+i,title:i+'ページ',width:v.width,height:v.height});p.cleanup();
   if(i%10===0||i===doc.numPages)onProgress(i,doc.numPages);
  }
  let info={};try{info=(await doc.getMetadata()).info||{}}catch{}
  const title=(typeof info.Title==='string'&&info.Title.trim()?info.Title:file.name.replace(/\.pdf$/i,'')).slice(0,200);
  const author=(typeof info.Author==='string'?info.Author:'').slice(0,120);
  const book={kind:'pdf',title,author,direction:'ltr',pages,key:'ahako-pdf-v1:'+JSON.stringify([doc.fingerprints[0],file.name,file.size,file.lastModified]),closed:false,
   async close(){if(!this.closed){this.closed=true;await task.destroy()}},
   async raster(index,edge,createCanvas,signal){
    if(this.closed||signal?.aborted)throw Error('処理を中止しました。');
    const p=await doc.getPage(index+1),dim=renderSpec(pages[index],edge);let canvas,job,abort;
    try{
     if(signal?.aborted||this.closed)throw Error('処理を中止しました。');
     const v=p.getViewport({scale:dim.scale});canvas=createCanvas(dim.width,dim.height);
     const context=canvas.getContext('2d',{alpha:false});
     job=p.render({canvas,canvasContext:context,viewport:v,background:'rgb(255,255,255)'});
     abort=()=>job.cancel();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
     await job.promise;if(signal?.aborted)throw Error('処理を中止しました。');
     // PDF.js version is pinned. Inspect fonts used by the page after rendering;
     // base-14 fonts have standard substitutes, other missing fonts are flagged.
     const fontWarnings=new Set(),ops=await p.getOperatorList(),ids=new Set();
     for(let i=0;i<ops.fnArray.length;i++)if(ops.fnArray[i]===pdfjs.OPS.setFont)ids.add(ops.argsArray[i][0]);
     for(const id of ids){try{const f=p.commonObjs.get(id),name=String(f.name||'不明なフォント').replace(/^[A-Z]{6}\+/,'');
      if(f.isInvalidPDFjsFont||(f.missingFile&&!/^(Helvetica|Times-Roman|Times-Bold|Times-Italic|Times-BoldItalic|Courier|Symbol|ZapfDingbats)([-,].*)?$/i.test(name)))fontWarnings.add(name)
     }catch{fontWarnings.add('確認できないフォント')}}
     if(signal?.aborted)throw Error('処理を中止しました。');
     return {canvas,width:dim.width,height:dim.height,fontWarnings:[...fontWarnings],release(){canvas.width=0;canvas.height=0;p.cleanup()}};
    }catch(e){if(canvas){canvas.width=0;canvas.height=0}p.cleanup();throw e}
    finally{if(abort)signal?.removeEventListener('abort',abort)}
   }
  };
  return book;
 }catch(e){await task.destroy().catch(()=>{});if(e?.name==='PasswordException')throw Error('パスワード保護されたPDFには未対応です。');throw e}
}
export async function toScene(book,{start=1,end=book.pages.length,title=book.title,author=book.author,direction='ltr',edge=2400,format='png',allowFallback=false}={},renderBlob,onProgress=()=>{},signal){
 const indices=validateRange(start,end,book.pages.length),pages=[];let bytes=0;
 if(![1600,2400,3600].includes(edge)||!['png','jpeg'].includes(format))throw Error('変換設定が不正です。');
 for(const [i,index] of indices.entries()){
  if(signal?.aborted)throw Error('変換を中止しました。');
  const result=await renderBlob(book,index,edge,format,signal);
  if(signal?.aborted)throw Error('変換を中止しました。');
  if(result.fontWarnings?.length&&!allowFallback)throw Error('PDF '+(index+1)+'ページ：未埋め込み・不明なフォントがあります（'+result.fontWarnings.join('、')+'）。フォントを埋め込んだPDFを使うか、確認後に代替フォントを許可してください。');
  bytes+=result.blob.size;checkLimit(i+1,bytes);
  if(result.blob.size>32*1024*1024)throw Error('1ページの画像が32 MiBを超えました。解像度を下げてください。');
  const id=newPageId();pages.push({...result,id,assetId:id,type:format,name:(book.kind==='epub-fixed'?'EPUB ':'PDF ')+String(index+1).padStart(3,'0')+'ページ'});
  onProgress(i+1,indices.length,'render');
 }
 if(signal?.aborted)throw Error('変換を中止しました。');
 const result=await packBook(pages,pages[0],{title,author,direction},(i,n)=>onProgress(i,n,'pack'));
 if(signal?.aborted)throw Error('変換を中止しました。');
 return result;
}
