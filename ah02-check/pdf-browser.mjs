import {openPdf} from './pdf-book.mjs';
const base=new URL('./vendor/pdfjs/',import.meta.url);
let loading;
async function getPdfJs(){
 try{const pdfjs=await (loading ||= import('./vendor/pdfjs/pdf.min.mjs'));pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdf.worker.min.mjs',base).href;return pdfjs}
 catch(e){loading=null;throw Error('PDF表示用モジュールを起動できません。ブラウザの更新・通信状態を確認してください。'+(e?.message?' ('+e.message+')':''))}
}
const opts={cMapUrl:new URL('cmaps/',base).href,cMapPacked:true,standardFontDataUrl:new URL('standard_fonts/',base).href,wasmUrl:new URL('wasm/',base).href,iccUrl:new URL('iccs/',base).href,useSystemFonts:true};
export const openBrowserPdf=async(file,progress)=>openPdf(file,await getPdfJs(),opts,progress);
export async function renderBlob(book,index,edge,format='png',signal){
 const raster=await book.raster(index,edge,(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c},signal);
 try{
  const blob=await new Promise((resolve,reject)=>raster.canvas.toBlob(b=>b?resolve(b):reject(Error('画像化できませんでした。')),'image/'+format,.94));
  if(signal?.aborted)throw Error('処理を中止しました。');
  return {blob,width:raster.width,height:raster.height,fontWarnings:raster.fontWarnings};
 }finally{raster.release()}
}
