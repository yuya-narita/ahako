// AH-03-UI-04: read-only metadata preview, never a purchase or a manuscript reader.
import {products} from './model.mjs?v=0312';
import {editionContents,typeLabel} from './assortment.mjs?v=0312';
import {catalog} from './catalog.mjs?v=0312';
import {offerPriceText,saleText,trialSpec,unitLabel,isCopyMode,purchaseReadiness} from './sales.mjs?v=0312';
import {issueText} from './issue-limit.mjs?v=0312';
export function readerPreview(s,id){
 const p=products(s).find(x=>x.id===id);if(!p)throw Error('本が見つかりません。ごみ箱をご確認ください。');
 const c=editionContents(s,p.editionId),r=s.registry,ed=r.editions.find(x=>x.id===p.editionId);
 const ids=[...new Set([...c.workScope,...c.rows.map(x=>x.workId)])],works=catalog(s).works.filter(w=>ids.includes(w.id));
 const bib=r.bibliographies.find(b=>b.id===ed.bibliographyId)?.data;
 const authors=[...new Set(works.map(w=>w.data?.authorDisplay).filter(Boolean))];
 const author=bib?.authorDisplay||authors.join(' / ')||'著者未設定';
 const description=bib?.description||(works.length===1?works[0].data?.description||'':'');
 const ref=p.state==='reference',readiness=purchaseReadiness(s,p.id),spec=trialSpec(s,p.editionId);
 let access='販売方法未設定',cta='販売設定未確定',trialRows=[],trialNote='';
 if(ref){access='現行の販売条件は未取得';cta='参照のみ'}
 else if(p.sale?.mode==='purchase'){
  const t=p.sale.trial;cta=p.price?.amount>0?'購入（予定）':'予定価格未設定';
  if(t.kind==='none')access='試し読みなし';
  else if(t.unit!==spec.unit||spec.total!==null&&t.count>=spec.total){access='試し読み範囲の再設定が必要';cta='販売設定要確認'}
  else {access='先頭 '+t.count+' '+(unitLabel[t.unit]||'単位')+' を試し読み（予定）';if(t.unit==='entry')trialRows=c.rows.slice(0,t.count).map(x=>x.label);else trialNote='実原稿の総数と試し読み本文は未確認です。'}
 }else if(isCopyMode(p.sale?.mode)){
  access=p.sale.trial.kind==='first_read'?'初読無料・再読はMY COPY':'何度でも無料閲覧';cta='MY COPYを取得（予定）';
 }
 if(p.state==='archived')cta='保管済み（販売操作不可）';else if(!ref&&!readiness.ok)cta='販売準備中';
 return {title:p.label,author,description,kind:typeLabel[c.kind]||'本',state:p.state,price:offerPriceText(p.price,p.sale,ref),sale:saleText(p.sale,ref),issue:issueText(p.issueLimit,ref),access,cta,trialRows,trialNote,cover:s.covers.find(a=>a.digest===c.coverDigest)||null,contents:c.rows.map(x=>({label:x.label,toc:x.toc,workTitle:x.workTitle})),readiness:ref?'現行の価格・本文・購入条件は未取得です。':readiness.ok?'販売設定の下書きです。実原稿・公開・決済は未接続です。':readiness.reason+'。下書きのまま保存できます。'}
}
