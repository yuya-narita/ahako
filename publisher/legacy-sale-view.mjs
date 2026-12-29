// Read-only interpretation of explicitly supplied legacy server commerce + published gate.
// Does not mutate legacy records, issue rights, convert a product, or authorize any sale.
const known=new Set(['free','copy','purchase','reader_price','support']);
const normalized=x=>x==='support'?'reader_price':x;
const paidAmount=x=>Number.isSafeInteger(x)&&x>=100&&x<=100000&&x%100===0;
const unavailable=reason=>({status:'review',reason,editable:false});
export function inspectLegacySale(commerce,scene){
 const raw=scene?.commerce?.ownCopyGate,mode=commerce?.mode,gate=raw?.mode;
 if(!commerce){return unavailable('正規の販売情報未取得。旧FREEを推測して移行しません。')}
 if(!known.has(mode)||!known.has(gate)||normalized(mode)!==normalized(gate)||commerce.currency!=='JPY'||commerce.status!=='active')return unavailable('販売情報・公開ゲートの不一致または非公開');
 const m=normalized(mode),access=raw?.access;
 if(access!==undefined&&access!=='full'&&access!=='preview_lock')return unavailable('不明な公開条件');
 const first=scene?.sharing?.firstReadFree===true;
 if(first&&(scene?.sharing?.ownCopy?.enabled!==true||!['copy','purchase'].includes(m)||access==='preview_lock'))return unavailable('初読無料条件を要確認');
 if(m==='free'){if(access==='preview_lock'||commerce.amount!=null&&commerce.amount!==0)return unavailable('旧FREE条件を要確認');return {status:'reference',legacyMode:m,kind:'legacy_free',firstReadFree:false,editable:false}}
 if(m==='copy'&&commerce.amount!==100||m!=='copy'&&!paidAmount(commerce.amount))return unavailable('正規の価格を要確認');
 if(access==='preview_lock'){
  if(m!=='purchase'||!Number.isSafeInteger(raw.lockScene)||raw.lockScene<2)return unavailable('旧有料ロック条件を要確認');
  return {status:'reference',legacyMode:m,kind:'legacy_locked',amount:commerce.amount,lockScene:raw.lockScene,editable:false};
 }
 return {status:'reference',legacyMode:m,kind:m==='copy'?'my_copy':m==='purchase'?'my_copy_author':'my_copy_reader',amount:m==='reader_price'?100:commerce.amount,firstReadFree:first,editable:false};
}
