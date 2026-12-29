const $=id=>document.getElementById(id);
function element(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n}
const report=$('report');
let busy=false;
$('run').addEventListener('click',async()=>{
 if(busy)return;busy=true;$('run').disabled=true;$('results').replaceChildren();$('summary').textContent='検証中…';$('progress').value=0;report.value='';$('copyStatus').textContent='';
 try{
  const {runCommerceRegression,cases}=await import('./commerce-regression.mjs?v=0313');
  $('progress').max=cases.length;
  const results=await runCommerceRegression((row,done,total)=>{
   const box=element('div',null,'item'),heading=element('strong',(row.ok?'合格｜':'不合格｜')+row.name);
   box.append(heading,element('small',row.detail+(row.ok?'':'：'+row.error)));$('results').append(box);$('progress').value=done;$('summary').textContent=done+' / '+total+' 項目確認中';
  });
  const count=results.filter(r=>r.ok).length;
  $('summary').textContent=count===results.length?'全項目合格：'+count+' / '+results.length:'要確認：'+count+' / '+results.length+' 項目合格';
  report.value=['AH-03-13 模擬決済・権限回帰テスト',new Date().toLocaleString('ja-JP'),$('summary').textContent,...results.map(r=>(r.ok?'合格':'不合格')+'｜'+r.name+'（'+r.ms+'ms）'+(r.error?' '+r.error:'')),'本番決済・認証・永続DBは未接続。'].join('\n');
 }catch(e){
  $('summary').textContent='テストを開始・完了できませんでした。更新ファイルを確認してください。';report.value='AH-03-13 エラー：'+(e?.message||String(e));
 }finally{busy=false;$('run').disabled=false}
});
$('select').addEventListener('click',async()=>{
 if(!report.value){$('copyStatus').textContent='先に自動テストを実行してください。';return}
 try{await navigator.clipboard.writeText(report.value);$('copyStatus').textContent='結果をコピーしました。'}catch{report.focus();report.select();$('copyStatus').textContent='結果を選択しました。端末のコピー操作を行ってください。'}
});
