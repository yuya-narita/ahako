// AH-03-10: planned issue cap per product, not live inventory.
export const validIssueLimit=n=>Number.isSafeInteger(n)&&n>=1&&n<=100000;
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
export function issueInput(mode,raw){
 if(mode==='unlimited')return null;
 check(mode==='limited'&&typeof raw==='string'&&/^\d{1,6}$/.test(raw.trim())&&validIssueLimit(Number(raw.trim())),'発行数は1〜100,000の整数で指定してください');
 return Number(raw.trim());
}
export function issueLimitFor(s,id){return (s.issueLimits||[]).find(x=>x.productId===id)?.limit??null}
export function issueText(n,reference=false){return reference?'発行数未取得':n===null?'上限なし（予定）':n.toLocaleString('ja-JP')+'部限定（予定）'}
export function validateIssueLimits(s){
 check(Array.isArray(s.issueLimits),'発行数台帳が不正です');const seen=new Set(),ids=new Set(s.drafts.map(d=>d.productId));
 for(const row of s.issueLimits){check(row&&Object.keys(row).length===2&&Object.hasOwn(row,'productId')&&Object.hasOwn(row,'limit')&&ids.has(row.productId)&&!seen.has(row.productId)&&validIssueLimit(row.limit),'発行数または商品IDが不正です');seen.add(row.productId)}
 return s;
}
export function writeIssueLimit(s,id,limit){
 check(s.version===6&&s.drafts.some(d=>d.productId===id)&&!s.trash.includes(id),'参照商品・削除済み商品の発行数は変更できません');
 check(limit===null||validIssueLimit(limit),'発行数は1〜100,000の整数で指定してください');
 s.issueLimits=s.issueLimits.filter(x=>x.productId!==id);if(limit!==null)s.issueLimits.push({productId:id,limit});return validateIssueLimits(s);
}
