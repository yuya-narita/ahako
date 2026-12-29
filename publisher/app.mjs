import {readerPreview} from './reader-preview.mjs?v=03ui04';
import {wizardWorks,wizardTargets,wizardContentChoices,wizardEditInfo,wizardBuild} from './book-wizard.mjs?v=03ui03';
import {createRevisionProduct} from './model.mjs?v=0312';
import {issueInput,issueText} from './issue-limit.mjs?v=0312';
import {saleInput,saleText,trialSpec,unitLabel,formatUnit,purchaseReadiness,isCopyMode,fixedCopyPrice,offerPriceText} from './sales.mjs?v=0312';
import {typeLabel,editionContents,productAssortment,workAssortment,createMissingSingles,bundleSources,appendVolumeEntries} from './assortment.mjs?v=0312';
import {empty,createProduct,updateProduct,importData,products,editions,newSample} from './model.mjs?v=0312';
import {catalog,saveEntity,addEpisodeRange,attachSeries,detachSeries} from './catalog.mjs?v=0312';
import {openStore} from './storage.mjs?v=0312';
import {priceInput,priceText} from './pricing.mjs';
import {upgrade,trashItem,isTrashed,planFor,contentChoices,makeCover,savePlan,standardEdition,tableFor,blockedIds} from './draft-meta.mjs?v=0312';
const $=id=>document.getElementById(id),viewMode=new URLSearchParams(location.search).get('view'),admin=viewMode==='admin',simple=!admin&&viewMode!=='works';
let bookViewId=null,workOrigin=false,workContext=null,workPage=0,hubPages={episodes:0,volumes:0,books:0};
let store,record={revision:0,state:empty()},selected=null,busy=false,section='products',kind='work',catalogId=null,bulkWorkId=null,screen='productList',planVolume=null,planEdition=null,planEntries=[],coverChange=undefined,coverToken=0,assortWork=null,chosenSingles=new Set(),storedTrialUnit=null,priceReference=false,lastSaleMode="unset",previousEditablePrice=null;
const val=id=>$(id).value;
const stateLabel={draft:'下書き',archived:'保管済み',reference:'参照のみ'};
const kinds={work:'作品',series:'シリーズ',episode:'話',volume:'巻・合本'};
const groups={work:'works',series:'series',episode:'episodes',volume:'volumes'};
const kindId={work:'kindWork',series:'kindSeries',episode:'kindEpisode',volume:'kindVolume'};
$('surface').textContent=admin?'Admin':'Publisher';$('heading').textContent=admin?'商品管理':'作品と出版';$(admin?'adminNav':'pubNav').setAttribute('aria-current','page');
const status=(msg,err=false)=>{$('status').textContent=msg;$('status').classList.toggle('error',err)};
function show(name,focus=false){
 const changed=screen!==name;screen=name;for(const [id,caption] of [['cancel','‹ 商品一覧へ戻る'],['catalogBack','‹ 出版台帳へ戻る'],['bulkBack','‹ 出版台帳へ戻る'],['planBack','‹ 巻・合本一覧へ戻る'],['assortBack','‹ 作品の編集へ戻る']])$(id).textContent=workOrigin?(workContext?'‹ 作品詳細へ戻る':'‹ 作品一覧へ戻る'):caption;section=['productList','editor','bookView'].includes(name)?'products':'catalog';
 for(const id of ['authorHome','worksHome','workDetail','productList','bookView','editor','catalogList','catalogEditor','bulkEditor','planEditor','trashList','assortment','wizard'])$(id).hidden=id!==name;
 $('tabs').hidden=simple||!['worksHome','workDetail','productList','catalogList','trashList'].includes(name);
 $('intro').hidden=simple&&name!=='authorHome';$('publisherChecks').hidden=simple; $('worksToHome').hidden=$('booksToHome').hidden=$('trashToHome').hidden=!simple; $('workBackupArea').hidden=simple; $('new').hidden=simple; $('backupDetails').hidden=simple;
 $('tabWorks').classList.toggle('active',['worksHome','workDetail'].includes(name));$('tabProducts').classList.toggle('active',section==='products');$('tabCatalog').classList.toggle('active',section==='catalog'&&!['worksHome','workDetail','trashList'].includes(name));$('tabTrash').classList.toggle('active',name==='trashList');$('trashCount').textContent=(record.state.trash||[]).length||'';
 if(changed||focus)window.scrollTo({top:0,behavior:'auto'});
}
function options(id,items,selected='',placeholder=null){const el=$(id);el.replaceChildren();if(placeholder!==null){const o=document.createElement('option');o.value='';o.textContent=placeholder;el.append(o)}for(const x of items){const o=document.createElement('option');o.value=x.id;o.textContent=x.title;el.append(o)}if([...el.options].some(x=>x.value===selected))el.value=selected}
function item(title,sub,tag,click){const b=document.createElement('button');b.type='button';b.className='item';if(tag){const t=document.createElement('span');t.className='tag';t.textContent=tag;b.append(t)}const t=document.createElement('strong');t.textContent=title;const s=document.createElement('small');s.textContent=sub;b.append(t,s);b.onclick=click;return b}
function emptyList(id,msg){const el=document.createElement('div');el.className='empty';el.textContent=msg;$(id).append(el)}
// AH-03-UI-02: projections of the same local draft ledger. No new store or writes.
const workFormat={novel:'一般小説',manga:'一般漫画',scene:'Scene','dive-comic':'Dive Comic',audiobook:'オーディオブック','fixed-layout':'固定レイアウト書籍',unknown:'形式不明'};
const formatWork=w=>workFormat[w.data?.contentType]||'形式不明';
function node(tag,text='',cls=''){const n=document.createElement(tag);if(cls)n.className=cls;n.textContent=text;return n}
function hubButton(text,fn,cls=''){const b=node('button',text,cls);b.type='button';b.onclick=fn;return b}
function clearWorkRoute(){workOrigin=false;workContext=null}
function authorHome(){clearWorkRoute();const data=catalog(record.state);$('homeWorkCount').textContent=data.works.length+'作品 · 続きを追加・本を作る';$('homeBookCount').textContent=products(record.state).length+'冊 · 下書き・予定価格・読者表示';show('authorHome',true)}
function worksHome(){clearWorkRoute();workPage=0;renderWorks();show('worksHome',true)}
function pager(parent,page,total,size,on){const row=$(parent);row.replaceChildren();if(total<=size)return;const max=Math.ceil(total/size)-1,prev=hubButton('前へ',()=>on(page-1)),next=hubButton('次へ',()=>on(page+1));prev.disabled=page<=0;next.disabled=page>=max;row.append(prev,node('span',(page+1)+' / '+(max+1)),next)}
function renderWorks(){
 const data=catalog(record.state),all=productAssortment(record.state),q=val('workSearch').trim().toLowerCase(),counts=new Map(),episodes=new Map();
 for(const e of data.episodes)episodes.set(e.workId,(episodes.get(e.workId)||0)+1);
 for(const p of all)for(const id of p.workIds)counts.set(id,(counts.get(id)||0)+1);
 const list=data.works.filter(w=>[w.title,w.data?.authorDisplay,formatWork(w),w.seriesTitle].filter(Boolean).join(' ').toLowerCase().includes(q));
 const size=24;workPage=Math.min(workPage,Math.max(0,Math.ceil(list.length/size)-1));$('worksCount').textContent=list.length===data.works.length?list.length+'作品':list.length+' / '+data.works.length+'作品';$('worksRows').replaceChildren();
 if(!list.length)emptyList('worksRows',data.works.length?'該当する作品がありません。':'まだ作品がありません。「＋ 作品を登録」から始められます。');
 for(const w of list.slice(workPage*size,(workPage+1)*size)){
  const b=hubButton('',()=>openWorkHub(w.id),'work-tile'),cover=node('span','','work-thumb'),info=node('span','','work-tile-info');
  cover.append(node('small',formatWork(w)),node('strong',w.title));info.append(node('small',formatWork(w)+(w.locked?' · 参照のみ':''),'tag'),node('strong',w.title),node('small',(episodes.get(w.id)||0)+'話 · 本 '+(counts.get(w.id)||0)+'冊'),node('small',w.data?.authorDisplay||'著者未設定'));if(w.seriesTitle)info.append(node('small',w.seriesTitle));b.append(cover,info);$('worksRows').append(b);
 }
 pager('worksPager',workPage,list.length,size,i=>{workPage=i;renderWorks()});
}
function nextVolumeTitle(id){const set=new Set(catalog(record.state).volumes.filter(v=>v.scope?.type==='work'&&v.scope.id===id).map(v=>v.title));let n=1;while(set.has('第'+n+'巻'))n++;return '第'+n+'巻'}
function hubEntry(parent,title,sub,buttons){const row=node('div','','hub-entry'),caption=node('div','','hub-entry-caption');caption.append(node('strong',title),node('small',sub));const actions=node('div','','actions');actions.append(...buttons);row.append(caption,actions);$(parent).append(row)}
function hubList(key,parent,pagerId,list,paint,empty){const size=30;hubPages[key]=Math.min(hubPages[key],Math.max(0,Math.ceil(list.length/size)-1));const p=hubPages[key];$(parent).replaceChildren();if(!list.length)emptyList(parent,empty);for(const x of list.slice(p*size,(p+1)*size))paint(x);pager(pagerId,p,list.length,size,i=>{hubPages[key]=i;paintWorkHub()})}
function openWorkHub(id){if(!catalog(record.state).works.some(w=>w.id===id)){worksHome();return}if(workContext!==id){hubPages={episodes:0,volumes:0,books:0};for(const x of ['hubEpisodesPanel','hubBooksPanel','hubAdvanced'])$(x).open=!simple;}workOrigin=true;workContext=id;paintWorkHub();show('workDetail',true)}
function hubReturn(){if(workContext&&catalog(record.state).works.some(w=>w.id===workContext))openWorkHub(workContext);else worksHome()}
function openEditionFromHub(editionId){const all=record.state.registry.products.filter(p=>p.editionId===editionId),live=products(record.state).filter(p=>p.editionId===editionId);if(live.length===1)openBookRoute(live[0].id);else if(live.length>1){if(screen!=='workDetail'&&workContext)openWorkHub(workContext);status('登録済みの商品が複数あります。下の「この作品に関連する本」から選択してください。');$('hubBooksPanel').open=true;$('hubBookRows').scrollIntoView?.({block:'start'})}else if(all.length)showTrash();else if(simple)openWizard(workContext,editionId);else newProduct(editionId)}
function paintWorkHub(){
 const view=workAssortment(record.state,workContext),w=view.work,locked=w.locked;
 $('hubTitle').textContent=w.title;$('hubFormat').textContent=formatWork(w);$('hubMeta').textContent=[w.data?.authorDisplay||'著者未設定',w.seriesTitle,!simple&&w.data?.language?.primary&&'言語 '+w.data.language.primary].filter(Boolean).join(' · ');$('hubDescription').textContent=w.data?.description||'';$('hubDescription').hidden=!w.data?.description;
 $('hubReference').hidden=!locked;for(const id of ['hubAddEpisode','hubBulk','hubNewVolume','hubWizard','hubBatch','hubStandalone'])$(id).hidden=locked;
 $('hubNextEpisode').textContent=view.episodes.length?'第'+(Math.max(0,...view.episodes.map(e=>e.number||0))+1)+'話を追加する':'話を追加する'; $('hubBatch').disabled=!view.episodes.some(e=>e.eligible);$('hubStandalone').hidden=locked||view.episodes.length>0; // no inference that standalone includes all episodes
 const workEdition=record.state.registry.editions.find(e=>e.target.type==='work'&&e.target.id===w.id&&e.kind==='standard');
 $('hubStandalone').disabled=!workEdition;$('hubStandalone').onclick=()=>{if(workEdition&&!locked)openEditionFromHub(workEdition.id)};
 $('hubEdit').textContent=locked?'作品情報を見る':'作品情報を編集';
 $('hubEpisodeCount').textContent=view.episodes.length+'話';$('hubVolumeCount').textContent=view.volumes.length+'件';$('hubBookCount').textContent=view.products.length+'冊';
 hubList('episodes','hubEpisodeRows','hubEpisodePager',view.episodes,e=>{
   const bs=[hubButton(e.locked||locked?'話の情報':'編集',()=>openCatalog('episode',e.id))];
   if(e.products.length===1)bs.push(hubButton('本を開く',()=>openBookRoute(e.products[0].id)));
   else if(e.products.length>1)bs.push(hubButton('本一覧で確認',()=>openEditionFromHub(e.editionId)));
   else if(e.deletedCount)bs.push(hubButton('ごみ箱から復元',showTrash));
   else if(e.eligible&&!locked)bs.push(hubButton('単話にする',()=>simple?openWizard(workContext,e.editionId):newProduct(e.editionId),'primary'));
   hubEntry('hubEpisodeRows',e.title,e.locked||locked?'参照のみ':e.products.length?e.products.length+'冊登録済み':e.deletedCount?'削除済みの商品あり':'本は未作成',bs)
 },'まだ話がありません。作品単体の場合は話の登録は不要です。');
 hubList('volumes','hubVolumeRows','hubVolumePager',view.volumes,v=>{
   const editable=!v.locked&&!!standardEdition(record.state,v.id);
   hubEntry('hubVolumeRows',v.title,typeLabel[v.kind]+' · '+v.scopeTitle+' · 収録案 '+v.count+'件 · 本 '+v.products.length+'冊',[hubButton(editable?'表紙・収録を編集':'巻の情報',()=>editable?openPlan(v.id):openCatalog('volume',v.id))])
 },'巻・合本はまだ作成されていません。');
 hubList('books','hubBookRows','hubBookPager',view.products,p=>hubEntry('hubBookRows',p.label,typeLabel[p.saleKind]+' · '+stateLabel[p.state]+' · '+offerPriceText(p.price,p.sale,p.state==='reference')+(simple?'':' · '+saleText(p.sale,p.state==='reference')),[hubButton(simple?'本を開く':p.state==='reference'?'内容を見る':'編集',()=>openBookRoute(p.id)),...(!simple&&p.state!=='reference'?[hubButton('かんたん編集',()=>openWizardEdit(p.id),'primary')]:[])]),'まだ本が作成されていません。');
}
$('workNew').onclick=()=>{workOrigin=true;workContext=null;openCatalog('work')};
$('workSearch').oninput=()=>{workPage=0;renderWorks()};
$('workBack').onclick=worksHome;
$('workBackup').onclick=()=>{clearWorkRoute();productList();$('backupDetails').hidden=false;$('backupDetails').open=true;$('backupDetails').scrollIntoView?.({block:'start'})};
$('homeNew').onclick=()=>{workOrigin=true;workContext=null;openCatalog('work')};$('homeWorks').onclick=worksHome;$('homeBooks').onclick=()=>{clearWorkRoute();productList()};$('homeTrash').onclick=()=>{clearWorkRoute();showTrash()};$('homeBackup').onclick=$('workBackup').onclick;
for(const id of ['worksToHome','booksToHome','trashToHome'])$(id).onclick=authorHome;
$('hubViewBooks').onclick=()=>{$('hubBooksPanel').open=true;$('hubBooksPanel').scrollIntoView?.({block:'start'})};
$('hubEdit').onclick=()=>openCatalog('work',workContext);
$('hubAddEpisode').onclick=()=>{const data=catalog(record.state);openCatalog('episode',null,{workId:workContext,number:Math.max(0,...data.episodes.filter(e=>e.workId===workContext).map(e=>e.number||0))+1})};
$('hubBulk').onclick=()=>openBulk(workContext);
$('hubNewVolume').onclick=()=>openCatalog('volume',null,{scope:'work:'+workContext,title:nextVolumeTitle(workContext)});
$('hubBatch').onclick=()=>openAssortment(workContext);
function renderProducts(){
 const all=productAssortment(record.state),q=val('search').trim().toLowerCase(),f=val('filter'),k=val('saleKind')||'all',w=val('productWork');
 const list=all.filter(x=>(f==='all'||x.state===f||f==='unpriced'&&x.state==='draft'&&x.price===null)&&(k==='all'||x.saleKind===k)&&(!w||x.workIds.includes(w))&&[x.label,x.target,x.id,...x.contents.rows.map(c=>c.workTitle+' '+c.contentLabel)].join(' ').toLowerCase().includes(q));
 $('count').textContent=list.length===all.length?all.length+'件':list.length+' / '+all.length+'件';$('rows').replaceChildren();
 if(!list.length)emptyList('rows',all.length?'該当する商品がありません':'まだ商品がありません。「＋商品登録」から作成できます。');
 for(const p of list)$('rows').append(item(p.label,simple?typeLabel[p.saleKind]+' · '+(p.contents.rows.length?p.contents.rows.length+'件収録':'収録未設定'):p.target+' · '+typeLabel[p.saleKind]+' · '+(p.contents.rows.length?'収録案 '+p.contents.rows.length+'件':'収録未設定')+(p.sale&&!purchaseReadiness(record.state,p.id).ok?' · '+purchaseReadiness(record.state,p.id).reason:''),stateLabel[p.state]+' · '+offerPriceText(p.price,p.sale,p.state==='reference')+(simple?'':' · '+saleText(p.sale,p.state==='reference'))+(simple?'':' · '+issueText(p.issueLimit,p.state==='reference')),()=>openBookRoute(p.id)))
}
function paintComposition(editionId){
 $('composition').hidden=!editionId;$('compositionRows').replaceChildren();$('compositionDetails').open=false;if(!editionId)return;
 const c=editionContents(record.state,editionId);$('compositionTitle').textContent=typeLabel[c.kind]+' · '+(c.rows.length?'収録案 '+c.rows.length+'件':'収録未設定');
 $('compositionInfo').textContent=c.kind==='work'?'作品単体の原稿参照です。登録した全話を自動収録するものではありません。':'原稿IDへの参照のみ。実原稿・版固定・公開は未接続です。';
 $('compositionDetails').hidden=!c.rows.length;
 for(const x of c.rows){const li=document.createElement('li');li.textContent=x.workTitle+' / '+x.contentLabel+(x.label!==x.contentLabel?'（目次：'+x.label+'）':'');$('compositionRows').append(li)}
}
function syncPrice(){
 const copyFixed=!priceReference&&fixedCopyPrice(val('saleMode'));if(copyFixed){$('priceMode').value='fixed';$('priceAmount').value='100'}
 $('priceMode').disabled=priceReference||copyFixed;$('priceAmountField').hidden=val('priceMode')!=='fixed';$('priceAmount').required=!priceReference&&!copyFixed&&val('priceMode')==='fixed';$('priceAmount').disabled=priceReference||copyFixed||val('priceMode')!=='fixed';
 $('priceHint').textContent=priceReference?'既存の販売価格は未取得です。ここでは変更できません。':val('saleMode')==='my_copy_reader'?'100円は下限です。購入時に読者が100〜100,000円（100円刻み）で決定します。':copyFixed?'MY COPY発行料は100円固定です。閲覧自体は無料です。':'100〜100,000円（100円刻み）。実販売価格には反映されません。'
}
function syncIssue(){const ref=$('issueMode').disabled,limited=val('issueMode')==='limited';$('issueCountField').hidden=!limited;$('issueCount').disabled=ref||!limited;$('issueCount').required=!ref&&limited;$('issueHint').textContent=ref?'既存の発行数は未取得です。変更できません。':'限定数は商品単位の予定値です。MY COPYは購入・発行だけが対象で、無料閲覧は制限しません。'}
function showIssue(n,ref=false){$('issueMode').disabled=ref;$('issueMode').value=n===null||n===undefined?'unlimited':'limited';$('issueCount').value=n??'';syncIssue()}
function formIssue(){return issueInput(val('issueMode'),String(val('issueCount')))}
function showPrice(price,reference=false){priceReference=reference;$('priceMode').value=price?(price.amount===0?'free':'fixed'):'unset';$('priceAmount').value=price?.amount>0?String(price.amount):''}
function formTrialSpec(){
 const editionId=selected?products(record.state).find(p=>p.id===selected)?.editionId:val('mode')==='existing'?val('edition'):'';
 return editionId?trialSpec(record.state,editionId):{unit:val('mode')==='new'?formatUnit[val('contentType')]||null:null,total:null}
}
function showSale(sale,reference=false){
 $('saleMode').disabled=reference;$('saleMode').value=sale?.mode||'unset';lastSaleMode=$('saleMode').value;previousEditablePrice=null;$('trialMode').value=sale?.mode==='purchase'?sale.trial.kind:'none';$('copyAccess').value=isCopyMode(sale?.mode)?sale.trial.kind:'full';$('trialCount').value=sale?.trial.count?String(sale.trial.count):'';storedTrialUnit=sale?.trial.unit||null;syncSale()
}
function syncSale(){
 if(screen!=='editor')return;
 syncPrice();const mode=val('saleMode'),copy=isCopyMode(mode),purchase=mode==='purchase',prefix=val('trialMode')==='prefix',ref=$('saleMode').disabled,spec=formTrialSpec();
 $('copySettings').hidden=!copy;$('copyAccess').disabled=ref||mode==='my_copy_reader';if(mode==='my_copy_reader')$('copyAccess').value='full';
 $('copyHint').textContent=mode==='my_copy_reader'?'読者価格では何度でも無料閲覧できます。初読無料・再読制限は現行仕様に合わせて選べません。':val('copyAccess')==='first_read'?'読了後の再読はMY COPYで。既存方式は同じブラウザの読了記録を利用します。':'購入せず何度でも閲覧できます。MY COPYの取得は任意です。';
 $('readerEstimate').hidden=!(purchase||copy);$('trialSettings').hidden=!purchase;$('trialMode').disabled=ref||!purchase;$('trialCountField').hidden=!purchase||!prefix;$('trialCount').disabled=ref||!purchase||!prefix;$('trialCount').required=!ref&&purchase&&prefix;
 $('trialUnitLabel').textContent=spec.unit?unitLabel[spec.unit]+'数':'（形式の確認が必要）';
 const wrong=storedTrialUnit&&storedTrialUnit!==spec.unit;
 $('trialHint').textContent=wrong?'以前の試し読み単位が現在の形式と異なります。試し読み設定・範囲を変更してください。':spec.total!==null?'収録案 '+spec.total+'件。試し読みは収録数未満（1件の巻では試読なし）。':spec.unit?'実原稿の総数・正確な切り出しは後続工程で確認します。':'作品形式が確定していません。';
 let price;try{price=priceInput(val('priceMode'),val('priceAmount'))}catch{}
 const count=Number(val('trialCount')),validCount=Number.isInteger(count)&&count>=1&&count<=100000&&/^\d{1,6}$/.test(val('trialCount').trim());
 const preview=prefix?(validCount&&spec.unit?('先頭 '+count+' '+unitLabel[spec.unit]+'（予定）'):'試し読み範囲未設定'):'試し読みなし';
 $('readerEstimateText').textContent=(price?.amount>0?price.amount.toLocaleString('ja-JP')+'円で購入（予定）':'有料価格未設定')+' ／ '+preview;
 $('trialPreviewRows').replaceChildren();$('trialPreviewRows').hidden=true;
 if(purchase&&prefix&&spec.unit==='entry'&&validCount&&count<spec.total&&!wrong){
  const eid=selected?products(record.state).find(p=>p.id===selected)?.editionId:val('edition'),rows=editionContents(record.state,eid).rows.slice(0,count);
  for(const x of rows){const li=document.createElement('li');li.textContent=x.workTitle+' / '+x.contentLabel;$('trialPreviewRows').append(li)}
  $('trialPreviewRows').hidden=false
 }
 if(copy)$('readerEstimateText').textContent=(val('copyAccess')==='first_read'?'初読無料・再読はMY COPY':'最後まで無料・繰り返し閲覧可能')+' ／ '+(mode==='my_copy_reader'?'MY COPY 100円〜（読者が決定）':price?.amount>0?'MY COPY '+price.amount.toLocaleString('ja-JP')+'円（予定）':'MY COPY価格未設定');
 const issues=[];if(!price||price.amount===0)issues.push('有料価格を設定');if(spec.total===0)issues.push('収録案を設定');if(purchase&&prefix&&(wrong||!spec.unit||!validCount||spec.total!==null&&count>=spec.total))issues.push('試し読み範囲を確認');
 $('saleHint').textContent=ref?'既存販売方式は未取得です。':!(purchase||copy)?'未設定では販売方式は決まりません。':issues.length?issues.join('・')+'してください。':'設定内容は下書きです。実原稿の確認・公開・決済は未接続です。';
}
function formSale(){const spec=formTrialSpec();return saleInput(val('saleMode'),isCopyMode(val('saleMode'))?val('copyAccess'):val('trialMode'),storedTrialUnit||spec.unit,val('trialCount'))}
function productMode(){if(screen!=='editor')return;$('newFields').hidden=val('mode')!=='new';$('existingFields').hidden=val('mode')!=='existing';$('save').disabled=busy||(!selected&&val('mode')==='existing'&&!val('edition'));syncPrice();syncSale();paintComposition(selected?products(record.state).find(p=>p.id===selected)?.editionId:val('mode')==='existing'?val('edition'):'')}
function productList(){selected=null;options('productWork',catalog(record.state).works.map(w=>({id:w.id,title:w.title})),val('productWork'),'すべて');renderProducts();show('productList')}
function newProduct(editionId=''){
 $('editWizard').hidden=true;$('editorPreview').hidden=true;
 selected=null;$('revisionCreate').hidden=$('revisionPlan').hidden=true;$('form').reset();delete $('productLabel').dataset.manual;$('formTitle').textContent='新規商品';$('createFields').hidden=false;$('identity').hidden=true;$('archive').hidden=true;$('productDelete').hidden=true;$('productLabel').readOnly=false;$('note').readOnly=false;$('save').hidden=false;$('save').textContent='下書きを登録';showPrice(null);showSale(null);showIssue(null);
 options('edition',editions(record.state).map(e=>({id:e.id,title:e.label})),editionId,'版を選択');
 $('mode').disabled=workOrigin&&!!editionId;$('edition').disabled=workOrigin&&!!editionId;
 if(editionId){$('mode').value='existing';$('productLabel').value=editions(record.state).find(e=>e.id===editionId)?.label||''}
 show('editor',true);productMode()
}
function editProduct(id){const p=products(record.state).find(x=>x.id===id);if(!p)return;selected=id;$('editorPreview').hidden=false;$('editWizard').hidden=p.state==='reference';const ed=record.state.registry.editions.find(e=>e.id===p.editionId);const editable=p.state!=='reference'&&!blockedIds(record.state).has(ed.target.id);$('revisionCreate').hidden=!editable;$('revisionPlan').hidden=!editable||ed.target.type!=='volume';$('createFields').hidden=true;$('identity').hidden=false;$('identity').textContent=p.target+'\n商品ID：'+p.id+'\n版ID：'+p.editionId;$('formTitle').textContent=p.state==='reference'?'参照商品':'商品下書き';$('productLabel').value=p.label;$('note').value=p.note;$('productLabel').readOnly=p.state==='reference';$('note').readOnly=p.state==='reference';$('archive').hidden=p.state==='reference';$('productDelete').hidden=p.state==='reference';$('archive').textContent=p.state==='archived'?'下書きに戻す':'保管する';$('save').hidden=p.state==='reference';$('save').textContent='変更を保存';$('save').disabled=busy;showPrice(p.price,p.state==='reference');paintComposition(p.editionId);show('editor',true);showSale(p.sale,p.state==='reference');showIssue(p.issueLimit,p.state==='reference')}
function catalogList(k=kind,parent=''){
 kind=k;const data=catalog(record.state);$('catalogNew').textContent='＋ '+kinds[k]+'登録';
 for(const [key,id] of Object.entries(kindId))$(id).classList.toggle('active',k===key);
 const filtered=k==='episode'||k==='work'||k==='volume';$('catalogParentLabel').hidden=!filtered;
 if(filtered){const list=k==='episode'?data.works:k==='work'?data.series:[...data.works.map(x=>({...x,id:'work:'+x.id})),...data.series.map(x=>({...x,id:'series:'+x.id}))];options('catalogParent',list,parent,'すべて')}
 renderCatalog();show('catalogList')
}
function renderCatalog(){const data=catalog(record.state),q=val('catalogSearch').trim().toLowerCase(),parent=$('catalogParentLabel').hidden?'':val('catalogParent');const rows=data[groups[kind]].filter(x=>{
 const p=kind==='work'?x.seriesId:kind==='episode'?x.workId:kind==='volume'?(x.scope?x.scope.type+':'+x.scope.id:''):'';
 return (!parent||p===parent)&&[x.title,x.seriesTitle,x.workTitle,x.scopeTitle,x.id].filter(Boolean).join(' ').toLowerCase().includes(q)
 });$('catalogRows').replaceChildren();
 if(!rows.length)emptyList('catalogRows','登録されていません。「＋ '+kinds[kind]+'登録」から追加できます。');
 for(const x of rows){const sub=kind==='work'?(x.seriesTitle||'シリーズ未所属')+' · '+(x.data.authorDisplay||'著者未設定')+' · '+data.episodes.filter(e=>e.workId===x.id).length+'話':kind==='series'?data.works.filter(w=>w.seriesId===x.id).length+'作品':kind==='episode'?x.workTitle:x.scopeTitle+' · '+({volume:'単行本',anthology:'合本',magazine:'雑誌'}[x.kind])+' · 収録 '+(planFor(record.state,x.id)?.entries.length||0)+'件';$('catalogRows').append(item(x.title,sub,x.locked?'参照のみ':'',()=>kind==='volume'&&!x.locked&&standardEdition(record.state,x.id)?openPlan(x.id):openCatalog(kind,x.id)))}
}
function setDisabled(id,v){$(id).disabled=v}
function openCatalog(k,id=null,preset={}){
 kind=k;catalogId=id;const data=catalog(record.state),x=id?data[groups[k]].find(x=>x.id===id):null;if(id&&!x)return;
 $('catalogForm').reset();const locked=!!x?.locked;$('catalogDelete').hidden=!id||locked;
 $('catalogFormTitle').textContent=kinds[k]+(id?'編集':'登録');
 $('workSeriesField').hidden=k!=='work';$('workMeta').hidden=k!=='work';$('episodeFields').hidden=k!=='episode';$('volumeFields').hidden=k!=='volume';
 $('catalogTitleLabel').textContent=k==='episode'?'話のタイトル（任意）':k==='volume'?'巻・合本名':kinds[k]+'名';
 $('catalogTitle').required=k!=='episode';$('catalogTitle').maxLength=k==='episode'?160:200;$('catalogTitle').value=k==='episode'?(x?.episodeTitle||''):(x?.title||preset.title||'');
 options('workSeries',data.series.map(x=>({id:x.id,title:x.title})),x?.seriesId||preset.seriesId||'','所属なし');
 options('episodeWork',data.works.map(x=>({id:x.id,title:x.title})),x?.workId||preset.workId||'','作品を選択');
 $('episodeNumber').value=x?.number||preset.number||'';
 options('volumeScope',[...data.works.map(x=>({id:'work:'+x.id,title:'作品：'+x.title})),...data.series.map(x=>({id:'series:'+x.id,title:'シリーズ：'+x.title}))],x?.scope?x.scope.type+':'+x.scope.id:preset.scope||'','対象なし（合本・雑誌）');
 $('volumeKind').value=x?.kind||'volume';$('catalogFormat').value=x?.data?.contentType||'novel';$('catalogLanguage').value=x?.data?.language?.primary||'ja';$('catalogAuthor').value=x?.data?.authorDisplay||'';$('catalogDescription').value=x?.data?.description||'';
 for(const field of ['catalogTitle','catalogFormat','catalogLanguage','catalogAuthor','catalogDescription','episodeNumber'])setDisabled(field,locked);
 // Existing relations are immutable except explicit null -> series for a local draft-linked work.
 const mayAttach=!!(x&&k==='work'&&!x.seriesId&&!locked);
 setDisabled('workSeries',locked||!!id&&!mayAttach);setDisabled('episodeWork',locked||!!id||workOrigin&&k==='episode'&&!!preset.workId);setDisabled('volumeKind',locked||!!id);setDisabled('volumeScope',locked||!!id||workOrigin&&k==='volume'&&!!preset.scope);
 $('catalogIdentity').hidden=!id||simple; $('episodeWorkField').hidden=simple&&k==='episode'&&workOrigin; $('catalogLanguageField').hidden=simple&&k==='work'&&!id; $('workSeriesField').open=!simple;$('catalogIdentity').textContent=id?'ID：'+id:'';
 $('catalogHelp').textContent=simple&&!locked?(k==='work'?'作品登録は下書きです。原稿本体の取り込みは未接続です。':k==='episode'?'話の登録情報を保存します。':'') :locked?'旧公開・参照商品に関連するため閲覧のみです。':k==='volume'?'巻名と対象を登録し、続いて収録する話を選択します。':k==='work'&&id?(mayAttach?'未所属の作品にシリーズを設定できます。':'所属を変更する場合は、上の所属解除ボタンを使用してください。'):k==='episode'?'話を登録すると通常版が自動作成されます。':'通常版や商品は別々のIDで管理します。';
 $('catalogSave').hidden=locked;$('catalogSave').textContent=id?'変更を保存':'登録';
 $('catalogRelated').hidden=!id||simple&&workOrigin;$('relatedActions').replaceChildren();$('relatedRows').replaceChildren();
 if(id){const action=(label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;$('relatedActions').append(b)};
  const ed=editions(record.state).find(e=>e.type===k&&e.targetId===id&&e.kind==='standard');if(ed&&k!=='volume'&&!(workOrigin&&locked))action('この'+kinds[k]+'を商品にする',()=>workOrigin?openEditionFromHub(ed.id):newProduct(ed.id));if(ed&&k==='volume'&&!locked)action('表紙・収録・目次を設定',()=>openPlan(id));
  if(k==='series'&&!locked)action('＋ シリーズ内に作品登録',()=>openCatalog('work',null,{seriesId:id}));
  if(k==='work'&&!locked&&x.seriesId)action('シリーズ所属を解除',()=>{if(window.confirm('シリーズとの所属を解除しますか？作品と話は残ります。'))actionDetach(id)});
  if(k==='work')action('商品構成を見る',()=>openAssortment(id));
  if(k==='work'&&!locked){action('＋ 話を追加',()=>openCatalog('episode',null,{workId:id,number:Math.max(0,...data.episodes.filter(e=>e.workId===id).map(e=>e.number||0))+1}));action('話を一括登録',()=>openBulk(id));action('＋ 巻を追加',()=>openCatalog('volume',null,{scope:'work:'+id,title:'第1巻'}))}
  if(k==='series'&&!locked)action('＋ 巻を追加',()=>openCatalog('volume',null,{scope:'series:'+id,title:'第1巻'}));
  const children=k==='series'?data.works.filter(w=>w.seriesId===id).map(w=>({x:w,k:'work'})):k==='work'?[...data.episodes.filter(e=>e.workId===id).map(x=>({x,k:'episode'})),...data.volumes.filter(v=>v.scope?.type==='work'&&v.scope.id===id).map(x=>({x,k:'volume'}))]:[];
  for(const ch of children)$('relatedRows').append(item(ch.x.title,kinds[ch.k],null,()=>ch.k==='volume'&&!ch.x.locked&&standardEdition(record.state,ch.x.id)?openPlan(ch.x.id):openCatalog(ch.k,ch.x.id)))
 }
 show('catalogEditor',true)
}
function actionDetach(id){action(async()=>{await persist(detachSeries(record.state,id));if(workOrigin)openWorkHub(id);else openCatalog('work',id);status('シリーズの所属を解除しました。')})}
function openBulk(id){const data=catalog(record.state),w=data.works.find(x=>x.id===id);if(!w)return;bulkWorkId=id;const next=Math.max(0,...data.episodes.filter(e=>e.workId===id).map(e=>e.number||0))+1;$('bulkWorkLabel').textContent=w.title;$('bulkStart').value=next;$('bulkEnd').value=next;show('bulkEditor',true)}
async function action(fn){if(busy||!store)return;busy=true;$('workspace').inert=true;try{await fn()}catch(e){status(e.message||'処理できませんでした',true);window.scrollTo({top:0,behavior:'auto'})}finally{busy=false;$('workspace').inert=false;productMode()}}
async function persist(s){record=await store.write(record.revision,s)}
$('form').addEventListener('submit',e=>{e.preventDefault();action(async()=>{
 if(selected){const p=products(record.state).find(x=>x.id===selected);await persist(updateProduct(record.state,selected,{productLabel:val('productLabel'),note:val('note'),state:p.state,price:priceInput(val('priceMode'),val('priceAmount')),sale:formSale(),issueLimit:formIssue()}));status('商品名・予定価格・販売設定・発行数を保存しました。')}
 else{const x=createProduct(record.state,{mode:val('mode'),title:val('title'),author:val('author'),language:val('language'),description:val('description'),contentType:val('contentType'),editionId:val('edition'),productLabel:val('productLabel'),note:val('note'),price:priceInput(val('priceMode'),val('priceAmount')),sale:formSale(),issueLimit:formIssue()});await persist(x.state);status('商品を下書き登録しました。')}
 $('search').value='';$('filter').value='all';$('saleKind').value='all';$('productWork').value='';if(workOrigin)hubReturn();else productList()
})});
$('revisionCreate').onclick=()=>action(async()=>{
 if(!window.confirm('保存済みの内容から別の商品下書きを作成しますか？ 元の商品は変更せず、価格・販売方式・発行数は引き継ぎません。未保存の編集は含みません。'))return;
 const result=createRevisionProduct(record.state,selected);await persist(result.state);editProduct(result.productId);status('別の改訂版を作成しました。元の商品はそのままです。')
});
$('revisionPlan').onclick=()=>{const p=products(record.state).find(x=>x.id===selected),e=record.state.registry.editions.find(x=>x.id===p?.editionId);if(e?.target.type==='volume'&&window.confirm('収録案の編集へ移動しますか？ 未保存の入力は破棄されます。'))openPlan(e.target.id,e.id)};
$('archive').onclick=()=>action(async()=>{const p=products(record.state).find(x=>x.id===selected);await persist(updateProduct(record.state,selected,{productLabel:p.label,note:p.note,state:p.state==='archived'?'draft':'archived'}));$('filter').value='all';if(workOrigin)hubReturn();else productList();status('状態を変更しました。IDは保持されています。')});
$('catalogForm').addEventListener('submit',e=>{e.preventDefault();action(async()=>{
 const k=kind,id=catalogId;let state=record.state;
 const [scopeType,scopeId]=val('volumeScope').split(':');
 const input=k==='series'?{title:val('catalogTitle')}:k==='work'?{title:val('catalogTitle'),seriesId:val('workSeries'),author:val('catalogAuthor'),description:val('catalogDescription'),language:val('catalogLanguage'),contentType:val('catalogFormat')}:k==='episode'?{workId:val('episodeWork'),number:val('episodeNumber'),title:val('catalogTitle')}:{kind:val('volumeKind'),scopeType,scopeId,title:val('catalogTitle')};
 if(k==='work'&&id&&input.seriesId&&!catalog(state).works.find(x=>x.id===id).seriesId)state=attachSeries(state,id,input.seriesId);
 const result=saveEntity(state,k,input,id);await persist(result.state);$('catalogSearch').value='';if(k==='volume'&&standardEdition(record.state,result.id))openPlan(result.id);else if(workOrigin){if(k==='work')openWorkHub(result.id);else hubReturn()}else catalogList(k);status(kinds[k]+(id?'を更新しました。':'を登録しました。'))
})});
$('bulkForm').addEventListener('submit',e=>{e.preventDefault();action(async()=>{const x=addEpisodeRange(record.state,bulkWorkId,val('bulkStart'),val('bulkEnd'));await persist(x.state);$('catalogSearch').value='';if(workOrigin)hubReturn();else catalogList('episode',bulkWorkId);status(x.ids.length+'話を一括登録しました。')})});
$('new').onclick=()=>newProduct();$('cancel').onclick=()=>workOrigin?hubReturn():productList();$('tabWorks').onclick=worksHome;$('tabProducts').onclick=()=>{clearWorkRoute();productList()};$('tabCatalog').onclick=()=>{clearWorkRoute();catalogList('work')};$('catalogBack').onclick=()=>workOrigin?hubReturn():catalogList(kind);$('bulkBack').onclick=()=>workOrigin?hubReturn():openCatalog('work',bulkWorkId);
$('catalogNew').onclick=()=>{const p=$('catalogParentLabel').hidden?'':val('catalogParent');openCatalog(kind,null,kind==='work'?{seriesId:p}:kind==='episode'?{workId:p}:kind==='volume'?{scope:p}:{})};
for(const [k,id] of Object.entries(kindId))$(id).onclick=()=>{$('catalogSearch').value='';catalogList(k)};
$('issueMode').onchange=syncIssue;$('catalogSearch').oninput=renderCatalog;$('catalogParent').onchange=renderCatalog;$('mode').onchange=productMode;$('priceMode').onchange=()=>{syncPrice();syncSale()};$('priceAmount').oninput=syncSale;$('saleMode').onchange=()=>{const mode=val('saleMode');if(!fixedCopyPrice(lastSaleMode)&&fixedCopyPrice(mode))previousEditablePrice={mode:val('priceMode'),amount:val('priceAmount')};else if(fixedCopyPrice(lastSaleMode)&&!fixedCopyPrice(mode)&&previousEditablePrice){$('priceMode').value=previousEditablePrice.mode;$('priceAmount').value=previousEditablePrice.amount;previousEditablePrice=null}lastSaleMode=mode;syncSale()};$('copyAccess').onchange=syncSale;$('trialMode').onchange=()=>{storedTrialUnit=null;syncSale()};$('trialCount').oninput=()=>{storedTrialUnit=null;syncSale()};$('contentType').onchange=syncSale;$('edition').onchange=()=>{storedTrialUnit=null;if(val('edition')&&!$('productLabel').dataset.manual)$('productLabel').value=editions(record.state).find(x=>x.id===val('edition'))?.label||'';productMode()};$('search').oninput=renderProducts;$('filter').onchange=renderProducts;$('saleKind').onchange=renderProducts;$('productWork').onchange=renderProducts;
$('title').oninput=()=>{if(!$('productLabel').dataset.manual)$('productLabel').value=val('title')};$('productLabel').oninput=()=>{$('productLabel').dataset.manual='1'};
$('sample').onclick=()=>action(async()=>{await persist(importData(record.state,newSample()));productList();status('見本の2話・1巻の版を追加しました。「作品・シリーズ管理」で確認できます。')});
$('importFile').onchange=()=>{const f=$('importFile').files[0];$('importFile').value='';if(!f)return;action(async()=>{if(f.size>16*1024*1024)throw Error('JSON台帳は16MiBまでです');await persist(importData(record.state,JSON.parse(await f.text())));productList();status('台帳を取り込みました。既存IDは変更していません。')})};
function download(name,data){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
$('backup').onclick=()=>download('ahako-product-drafts.json',record.state);$('registry').onclick=()=>download('ahako-publication-registry.json',record.state.registry);

function openAssortment(id){assortWork=id;chosenSingles.clear();$('batchMode').value='unset';$('batchAmount').value='';paintAssortment();show('assortment',true)}
function paintBatch(){const mode=val('batchMode');$('batchAmountField').hidden=mode!=='fixed';$('assortCount').textContent=chosenSingles.size+'話を選択中';$('assortCreate').disabled=!chosenSingles.size}
function paintAssortment(){
 const v=workAssortment(record.state,assortWork);$('assortTitle').textContent=v.work.title+' の商品構成';
 $('assortSummary').textContent=v.episodes.length+'話 ／ '+v.volumes.length+'巻・合本等 ／ '+v.products.length+'関連商品（保管・参照を含む）';
 $('assortEpisodes').replaceChildren();$('assortVolumes').replaceChildren();$('assortProducts').replaceChildren();
 const eligible=v.episodes.filter(e=>e.eligible);const eligibleIds=new Set(eligible.map(e=>e.id));chosenSingles=new Set([...chosenSingles].filter(id=>eligibleIds.has(id)));
 $('assortSelect').disabled=!eligible.length;$('singleBatch').hidden=!eligible.length;
 const addProduct=(parent,p)=>$(parent).append(item(p.label,typeLabel[p.saleKind]+' · '+stateLabel[p.state],offerPriceText(p.price,p.sale,p.state==='reference'),()=>editProduct(p.id)));
 const btn=(label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;return b};
 if(!v.episodes.length)emptyList('assortEpisodes','話はまだ登録されていません。作品画面から話を追加できます。');
 for(const e of v.episodes){
  const row=document.createElement('div');row.className='assort-row';const caption=document.createElement('div'),title=document.createElement('strong');title.textContent=e.title;caption.append(title);
  const hint=document.createElement('small');hint.textContent=e.products.length?e.products.length+'商品登録済み':e.deletedCount?'削除した商品あり（ごみ箱から復元）':e.eligible?'商品未登録':'通常版未設定・参照のみ';caption.append(hint);row.append(caption);
  if(e.eligible){const label=document.createElement('label'),cb=document.createElement('input');cb.type='checkbox';cb.checked=chosenSingles.has(e.id);cb.onchange=()=>{if(cb.checked&&chosenSingles.size>=100){cb.checked=false;status('一括登録は100話までです。',true);return}if(cb.checked)chosenSingles.add(e.id);else chosenSingles.delete(e.id);paintBatch()};label.append(cb,document.createTextNode('選択'));row.append(label);row.append(btn('個別登録',()=>newProduct(e.editionId)))}
  else if(e.products.length===1)row.append(btn('商品を開く',()=>openBookRoute(e.products[0].id)));
  else if(e.deletedCount&&!e.products.length)row.append(btn('ごみ箱',showTrash));
  $('assortEpisodes').append(row)
 }
 if(!v.volumes.length)emptyList('assortVolumes','巻・合本はまだありません。作品画面から巻を追加できます。');
 for(const vol of v.volumes)$('assortVolumes').append(item(vol.title,vol.scopeTitle+' · 収録案 '+vol.count+'件 · '+vol.products.length+'商品',typeLabel[vol.kind],()=>vol.locked?openCatalog('volume',vol.id):openPlan(vol.id)));
 if(!v.products.length)emptyList('assortProducts','関連商品はまだありません。');
 for(const p of v.products)addProduct('assortProducts',p);
 paintBatch()
}
$('assortBack').onclick=()=>workOrigin?hubReturn():openCatalog('work',assortWork);
$('assortSelect').onclick=()=>{chosenSingles=new Set(workAssortment(record.state,assortWork).episodes.filter(e=>e.eligible).slice(0,100).map(e=>e.id));paintAssortment()};
$('assortClear').onclick=()=>{chosenSingles.clear();paintAssortment()};
$('batchMode').onchange=paintBatch;
$('assortCreate').onclick=()=>action(async()=>{const price=priceInput(val('batchMode'),val('batchAmount')),ids=[...chosenSingles];if(!window.confirm(ids.length+'話の商品下書きを登録しますか？ 既存商品は変更しません。'))return;const result=createMissingSingles(record.state,assortWork,ids,price);await persist(result.state);chosenSingles.clear();paintAssortment();status(result.ids.length+'件の商品を登録しました。原稿・版IDはそのままです。')});
function paintVolumeProducts(){
 const ed=record.state.registry.editions.find(e=>e.id===planEdition),list=products(record.state).filter(p=>p.editionId===ed?.id);$('volumeProducts').hidden=!list.length;$('volumeProductRows').replaceChildren();
 for(const p of list)$('volumeProductRows').append(item(p.label,offerPriceText(p.price,p.sale,p.state==='reference'),stateLabel[p.state],()=>action(async()=>{await persist(savePlan(record.state,planVolume,planEntries,coverChange,planEdition));editProduct(p.id);status('巻の設定を保存しました。商品名・予定価格を編集できます。')})));
 $('planProduct').textContent=list.length?'保存して別の商品を作る':'保存して商品にする'
}
function currentCover(){
 const plan=planFor(record.state,planVolume,planEdition);
 return coverChange===undefined?record.state.covers.find(x=>x.digest===plan?.coverDigest):coverChange
}
function paintCover(){
 const cover=currentCover();$('coverPreview').hidden=!cover;$('coverEmpty').hidden=!!cover;$('coverRemove').hidden=!cover;
 if(cover)$('coverPreview').src='data:'+cover.mime+';base64,'+cover.base64;else $('coverPreview').removeAttribute('src')
}
function paintToc(){
 $('tocPreview').replaceChildren();const visible=planEntries.filter(x=>x.toc);
 for(const x of visible){const li=document.createElement('li');li.textContent=x.label||'（タイトル未入力）';$('tocPreview').append(li)}
 $('tocEmpty').hidden=visible.length>0
}
function paintPlan(){
 const src=bundleSources(record.state,planVolume);$('bundleSource').hidden=!src.length;options('bundleChoice',src.map(s=>({id:s.id,title:s.title+'（'+s.entries.length+'件）'})),val('bundleChoice'),'収録を追加する巻');$('bundleAdd').disabled=!val('bundleChoice');
 const choices=contentChoices(record.state,planVolume),available=choices.filter(x=>!planEntries.some(p=>p.contentId===x.id)&&!x.hasEpisodes);
 options('planChoice',available.map(x=>({id:x.id,title:x.workTitle+' / '+x.label})),'','話・作品を選択');
 $('planAdd').disabled=!available.length;$('planAll').disabled=!available.length;$('planCount').textContent=planEntries.length+'件';$('planRows').replaceChildren();
 if(!planEntries.length)emptyList('planRows','まだ収録話がありません。上の「対象話をすべて追加」または「＋追加」を押してください。');
 for(const [i,x] of planEntries.entries()){
  const choice=choices.find(c=>c.id===x.contentId),block=document.createElement('div');block.className='plan-entry';const fields=document.createElement('div');
  const small=document.createElement('small');small.textContent=(i+1)+'. '+(choice?.workTitle||'作品')+' / '+(choice?.label||x.contentId);fields.append(small);
  const label=document.createElement('input');label.type='text';label.value=x.label;label.maxLength=200;label.setAttribute('aria-label','目次タイトル '+(i+1));label.oninput=()=>{x.label=label.value;paintToc()};fields.append(label);
  const flag=document.createElement('label'),cb=document.createElement('input');cb.type='checkbox';cb.checked=x.toc;cb.onchange=()=>{x.toc=cb.checked;paintToc()};flag.append(cb,document.createTextNode('目次に表示'));fields.append(flag);block.append(fields);
  const buttons=document.createElement('div');buttons.className='actions';
  const b=(txt,fn,disabled=false)=>{const btn=document.createElement('button');btn.type='button';btn.textContent=txt;btn.disabled=disabled;btn.onclick=fn;buttons.append(btn)};
  b('↑',()=>{[planEntries[i-1],planEntries[i]]=[planEntries[i],planEntries[i-1]];paintPlan()},i===0);
  b('↓',()=>{[planEntries[i+1],planEntries[i]]=[planEntries[i],planEntries[i+1]];paintPlan()},i===planEntries.length-1);
  b('外す',()=>{planEntries.splice(i,1);paintPlan()});block.append(buttons);$('planRows').append(block)
 }
 paintToc()
}
function openPlan(id,editionId=null){
 const v=catalog(record.state).volumes.find(x=>x.id===id),p=planFor(record.state,id,editionId);
 if(!v||!p||v.locked){status('編集できる通常版がありません。',true);return}
 planVolume=id;planEdition=p.editionId;planEntries=structuredClone(p.entries);coverChange=undefined;coverToken++;
 const ed=record.state.registry.editions.find(e=>e.id===planEdition),revised=ed.kind==='revised';$('planNameEdit').hidden=$('planDelete').hidden=revised;$('planTitle').textContent=v.title+(revised?' / '+ed.label:'');$('planScope').textContent=v.scopeTitle;$('coverFile').value='';paintCover();paintPlan();paintVolumeProducts();show('planEditor',true)
}
function leavePlan(){return coverChange===undefined&&JSON.stringify(planEntries)===JSON.stringify(planFor(record.state,planVolume,planEdition)?.entries)||window.confirm('保存していない巻の設定を破棄しますか？')}
$('planBack').onclick=()=>{if(leavePlan()){coverToken++;if(workOrigin)hubReturn();else if(record.state.registry.editions.find(e=>e.id===planEdition)?.kind==='revised')productList();else catalogList('volume')}};
$('planNameEdit').onclick=()=>{if(leavePlan()){coverToken++;openCatalog('volume',planVolume)}};
$('planAdd').onclick=()=>{const c=contentChoices(record.state,planVolume).find(x=>x.id===val('planChoice'));if(planEntries.length>=1000){status('1巻の収録案は1000件までです',true);return}if(c&&!planEntries.some(p=>p.contentId===c.id)){planEntries.push({contentId:c.id,label:c.label,toc:true});paintPlan()}};
$('bundleChoice').onchange=()=>{$('bundleAdd').disabled=!val('bundleChoice')};
$('bundleAdd').onclick=()=>action(async()=>{const result=appendVolumeEntries(record.state,planVolume,planEntries,val('bundleChoice'));planEntries=result.entries;paintPlan();status(result.added+'件追加、同じ原稿ID '+result.skipped+'件は追加しませんでした。保存すると反映されます。')});
$('planAll').onclick=()=>{const remaining=contentChoices(record.state,planVolume).filter(c=>!c.hasEpisodes&&!planEntries.some(p=>p.contentId===c.id));if(planEntries.length+remaining.length>1000){status('1巻の収録案は1000件までです。個別に追加してください。',true);return}for(const c of remaining)planEntries.push({contentId:c.id,label:c.label,toc:true});paintPlan()};
$('coverFile').onchange=()=>{const f=$('coverFile').files[0];$('coverFile').value='';if(!f)return;const token=++coverToken;action(async()=>{
 if(f.size>1024*1024)throw Error('表紙画像は1MiBまでです');const a=await makeCover(await f.arrayBuffer());
 const url='data:'+a.mime+';base64,'+a.base64;
 await new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>image.naturalWidth<=4096&&image.naturalHeight<=4096?resolve():reject(Error('表紙は縦横4096px以内です'));image.onerror=()=>reject(Error('画像を開けません'));image.src=url});
 if(token===coverToken&&screen==='planEditor'){coverChange=a;paintCover();status('表紙を選択しました。巻の設定を保存してください。')}
 })};
$('coverRemove').onclick=()=>{coverToken++;coverChange=null;paintCover()};
async function commitPlan(product){await persist(savePlan(record.state,planVolume,planEntries,coverChange,planEdition));status('表紙・収録案・目次を保存しました。');if(product)newProduct(planEdition);else if(workOrigin)hubReturn();else if(record.state.registry.editions.find(e=>e.id===planEdition)?.kind==='revised')productList();else catalogList('volume')}
$('planSave').onclick=()=>action(()=>commitPlan(false));$('planProduct').onclick=()=>action(()=>commitPlan(true));
function trashName(type,x){if(type==='product'||type==='episode'||type==='volume')return x.label;return record.state.registry.bibliographies.find(b=>b.id===x.bibliographyId)?.data.title||'名称未設定'}
function showTrash(){
 $('trashRows').replaceChildren();const ids=record.state.trash||[];
 if(!ids.length)emptyList('trashRows','ごみ箱は空です。');
 for(const [type,table] of Object.entries(tableFor))for(const x of record.state.registry[table])if(ids.includes(x.id)){
 const row=document.createElement('div');row.className='trash-row';const left=document.createElement('div');const title=document.createElement('strong');title.textContent=trashName(type,x);const small=document.createElement('small');small.textContent=type==='product'?'商品':kinds[type];left.append(title,small);const restore=document.createElement('button');restore.type='button';restore.textContent='復元';restore.onclick=()=>action(async()=>{await persist(trashItem(record.state,type,x.id,true));showTrash();status('復元しました。')});row.append(left,restore);$('trashRows').append(row)
 }show('trashList')
}
function moveTrash(type,id,after){
 const x=record.state.registry[tableFor[type]]?.find(x=>x.id===id);if(!x)return;
 if(!window.confirm('「'+trashName(type,x)+'」をごみ箱に移しますか？ 後から復元できます。'))return;
 return action(async()=>{await persist(trashItem(record.state,type,id));coverToken++;after();status('ごみ箱に移しました。')})
}
$('tabTrash').onclick=()=>{clearWorkRoute();showTrash()};
$('productDelete').onclick=()=>moveTrash('product',selected,()=>workOrigin?hubReturn():productList());
$('catalogDelete').onclick=()=>moveTrash(kind,catalogId,()=>workOrigin?hubReturn():catalogList(kind));
$('planDelete').onclick=()=>moveTrash('volume',planVolume,()=>workOrigin?hubReturn():catalogList('volume'));

// AH-03-UI-03 — a single, transient editing session. Only the last button writes.
let wiz=null,wizStep=1,wizCandidate=null,wizToken=0,wizPreviousPrice=null,wizLastSale='unset';
const wizModes=['volume','anthology','magazine'];
function wizError(msg=''){$('wizError').textContent=msg;$('wizError').hidden=!msg;if(msg)$('wizError').scrollIntoView?.({block:'nearest'})}
function wizRun(fn){try{wizError();fn()}catch(e){wizError(e.message||String(e))}}
function wizardDefaultFields(){
 for(const [id,v] of Object.entries({wizTitle:'',wizVolumeName:'',wizNote:'',wizSale:'unset',wizPrice:'unset',wizAmount:'',wizTrial:'none',wizTrialCount:'',wizCopy:'full',wizIssue:'unlimited',wizIssueCount:''}))$(id).value=v;
 wizPreviousPrice=null;wizLastSale='unset';$('wizCoverFile').value='';$('wizVolumeNameField').open=false;$('wizPriceOptions').open=false;
}
function nextWizVolumeName(workId,kind){
 const prefix=kind==='volume'?'巻':kind==='anthology'?'合本':'号',names=new Set(record.state.registry.volumes.filter(v=>v.scope?.type==='work'&&v.scope.id===workId&&v.kind===kind).map(v=>v.label));let n=1;while(names.has('第'+n+prefix))n++;return '第'+n+prefix
}
function openWizard(workId='',targetEditionId=''){
 const list=wizardWorks(record.state);
 if(!list.length){status('先に「作品」から作品を登録してください。',true);return}
 wizToken++;wizardDefaultFields();wiz={workId:workId||list[0].id,productId:null,entries:[],cover:undefined,initialCover:null,canChangePlan:false,kind:'',editionId:'',volumeKind:'',choices:[]};
 options('wizWork',list.map(w=>({id:w.id,title:w.title})),wiz.workId);$('wizWork').disabled=!!workId;$('wizWorkField').hidden=!!workId;$('wizKindField').hidden=false;$('wizHeading').textContent='本を作る';
 show('wizard',true);wizRun(()=>{wizChooseWork();if(targetEditionId){const t=wiz.targets.find(x=>x.editionId===targetEditionId);if(t){$('wizKind').value=t.type==='volume'?'existing-volume':t.type;wizChooseKind();$('wizTarget').value=t.editionId;wizChooseTarget()}}wizShow(1)})
}
function wizChooseWork(){
 wiz.workId=val('wizWork');const targets=wizardTargets(record.state,wiz.workId),choices=wizardContentChoices(record.state,wiz.workId);wiz.targets=targets;
 const kinds=[...(targets.some(t=>t.type==='episode')?[{id:'episode',title:'単話'}]:[]),...(choices.length?[{id:'volume',title:'単行本'},{id:'anthology',title:'合本'},{id:'magazine',title:'雑誌'}]:[]),...(targets.some(t=>t.type==='work')?[{id:'work',title:'作品単体'}]:[]),...(targets.some(t=>t.type==='volume')?[{id:'existing-volume',title:'登録済みの巻から作る'}]:[])];
 // Prefer a standalone edition for works without episodes; otherwise a volume.
 const preferred=targets.some(t=>t.type==='work')?'work':choices.length?'volume':kinds[0]?.id;
 options('wizKind',kinds,preferred);wizChooseKind();
}
function wizChooseKind(){
 const k=val('wizKind');wiz.kind=wizModes.includes(k)?'new-volume':'existing';wiz.volumeKind=wizModes.includes(k)?k:'';wiz.editionId='';wiz.entries=[];wiz.cover=undefined;wiz.initialCover=null;wiz.canChangePlan=wiz.kind==='new-volume';wiz.choices=[];wizToken++;
 const targets=wiz.targets.filter(t=>t.type===(k==='existing-volume'?'volume':k));
 $('wizTargetField').hidden=wiz.kind==='new-volume';options('wizTarget',targets.map(t=>({id:t.editionId,title:t.title})),targets[0]?.editionId||'','選択してください');
 if(wiz.kind==='new-volume'){
  wiz.choices=wizardContentChoices(record.state,wiz.workId);$('wizVolumeName').value=nextWizVolumeName(wiz.workId,k);$('wizTitle').value=wizWork().title+' '+val('wizVolumeName');wizPaint();
 }else wizChooseTarget()
}
function wizWork(){return wizardWorks(record.state).find(w=>w.id===wiz.workId)}
function wizChooseTarget(){
 wiz.editionId=val('wizTarget');wiz.entries=[];wiz.cover=undefined;wiz.initialCover=null;wiz.canChangePlan=false;wiz.choices=[];wizToken++;
 const t=wiz.targets.find(t=>t.editionId===wiz.editionId);
 if(t){const c=editionContents(record.state,t.editionId);wiz.entries=c.rows.map(({contentId,label,toc})=>({contentId,label,toc}));wiz.canChangePlan=t.type==='volume';if(wiz.canChangePlan){wiz.choices=contentChoices(record.state,t.id).filter(x=>!x.hasEpisodes&&!blockedIds(record.state).has(x.workId)&&!blockedIds(record.state).has(x.episodeId));wiz.initialCover=record.state.covers.find(x=>x.digest===c.coverDigest)||null} $('wizTitle').value=t.type==='work'?wizWork().title:wizWork().title+' '+t.title} else $('wizTitle').value='';
 wizPaint()
}
function openWizardEdit(id){
 let info;try{info=wizardEditInfo(record.state,id)}catch(e){status(e.message,true);return}
 wizToken++;wizardDefaultFields();
 const {p,e,v,w,c,plan,canChangePlan}=info;
 wiz={workId:w.id,productId:id,editionId:e.id,kind:'edit',entries:c.rows.map(({contentId,label,toc})=>({contentId,label,toc})),canChangePlan,originalTrialUnit:p.sale?.trial.unit||null,cover:undefined,initialCover:record.state.covers.find(x=>x.digest===plan?.coverDigest)||null,choices:canChangePlan?contentChoices(record.state,v.id).filter(x=>!x.hasEpisodes&&!blockedIds(record.state).has(x.workId)&&!blockedIds(record.state).has(x.episodeId)):[]};
 $('wizHeading').textContent='本を編集する';$('wizWorkField').hidden=$('wizKindField').hidden=$('wizTargetField').hidden=true;
 $('wizTitle').value=p.label;$('wizNote').value=p.note;$('wizPrice').value=p.price?(p.price.amount?'fixed':'free'):'unset';$('wizAmount').value=p.price?.amount?String(p.price.amount):'';$('wizSale').value=p.sale?.mode||'unset';wizLastSale=val('wizSale');$('wizTrial').value=p.sale?.trial.kind==='prefix'?'prefix':'none';$('wizTrialCount').value=p.sale?.trial.count?String(p.sale.trial.count):'';$('wizCopy').value=p.sale?.trial.kind==='first_read'?'first_read':'full';$('wizIssue').value=p.issueLimit===null?'unlimited':'limited';$('wizIssueCount').value=p.issueLimit??'';
 show('wizard',true);wizPaint();wizShow(1)
}
function wizCover(){return wiz.cover===undefined?wiz.initialCover:wiz.cover}
function wizPaintCover(){
 const cover=wizCover();$('wizCoverArea').hidden=!wiz.canChangePlan&&!cover;$('wizCoverSelect').hidden=!wiz.canChangePlan;$('wizCoverRemove').hidden=!wiz.canChangePlan||!cover;$('wizCoverEmpty').hidden=!!cover;$('wizCoverPreview').hidden=!cover;
 if(cover)$('wizCoverPreview').src='data:'+cover.mime+';base64,'+cover.base64;else $('wizCoverPreview').removeAttribute('src')
}
function wizPaint(){
 const w=wizWork();$('wizWorkInfo').textContent=w.title+' · '+formatWork(w);$('wizAuthor').textContent='著者：'+(w.data?.authorDisplay||'未設定')+'（作品情報を使用）';$('wizDescription').textContent=w.data?.description||'';$('wizDescription').hidden=!w.data?.description;
 $('wizPick').hidden=!wiz.canChangePlan;$('wizVolumeNameField').hidden=wiz.kind!=='new-volume';$('wizContentHint').textContent=wiz.canChangePlan?'追加・順番変更・収録解除ができます。元の原稿は削除されません。':wiz.productId?'既存の収録内容を保持します。共有版や単話の収録変更は詳細管理を利用してください。':'単話・作品単体では収録対象を選びます。既に作成した本は一覧またはごみ箱から開いてください。';
 const choices=wiz.choices.filter(c=>!wiz.entries.some(e=>e.contentId===c.id));options('wizChoice',choices.map(c=>({id:c.id,title:c.label})),val('wizChoice'),'話を選択');$('wizAdd').disabled=!val('wizChoice');$('wizAll').disabled=!choices.length;$('wizClear').disabled=!wiz.entries.length;
 $('wizEntryCount').textContent=wiz.entries.length+'件';$('wizEntries').replaceChildren();
 if(!wiz.entries.length)emptyList('wizEntries','収録内容が未設定です。');
 for(const [i,e] of wiz.entries.entries()){
  const row=node('div','','hub-entry'),left=node('div','','hub-entry-caption');left.append(node('strong',(i+1)+'. '+e.label));
  if(wiz.canChangePlan){const details=node('details');details.append(node('summary','目次設定'));const label=node('label','目次タイトル'),input=node('input');input.value=e.label;input.maxLength=200;input.oninput=()=>{e.label=input.value;left.children[0].textContent=(i+1)+'. '+e.label};label.append(input);const cb=node('input');cb.type='checkbox';cb.checked=e.toc;cb.onchange=()=>{e.toc=cb.checked};const flag=node('label');flag.append(cb,document.createTextNode('目次に掲載'));details.append(label,flag);left.append(details)}
  row.append(left);
  if(wiz.canChangePlan){const a=node('div','','actions'),up=hubButton('↑',()=>{[wiz.entries[i-1],wiz.entries[i]]=[wiz.entries[i],wiz.entries[i-1]];wizPaint()}),down=hubButton('↓',()=>{[wiz.entries[i+1],wiz.entries[i]]=[wiz.entries[i],wiz.entries[i+1]];wizPaint()});up.disabled=i===0;down.disabled=i===wiz.entries.length-1;a.append(up,down,hubButton('外す',()=>{wiz.entries.splice(i,1);wizPaint()}));row.append(a)}
  $('wizEntries').append(row)
 }
 wizPaintCover();wizSalePaint()
}
function wizUnit(){return wiz.kind==='new-volume'||wiz.canChangePlan?'entry':wiz.editionId?trialSpec(record.state,wiz.editionId).unit:formatUnit[wizWork().data?.contentType]}
function wizSalePaint(){
 const mode=val('wizSale'),fixed=fixedCopyPrice(mode),purchase=mode==='purchase',copy=isCopyMode(mode);
 if(fixed){$('wizPrice').value='fixed';$('wizAmount').value='100'}$('wizPrice').disabled=fixed;$('wizAmount').disabled=fixed;$('wizAmountField').hidden=val('wizPrice')!=='fixed';$('wizPriceOptions').hidden=fixed;
 $('wizPriceHint').textContent=fixed?(mode==='my_copy_reader'?'100円から読者が決定します。':'MY COPYは100円固定です。'):'100〜100,000円（100円刻み）。未設定のままでも下書き保存できます。';
 $('wizTrialField').hidden=!purchase;$('wizTrialCountField').hidden=!purchase||val('wizTrial')!=='prefix';$('wizUnit').textContent=unitLabel[wizUnit()]||'（未確定）';
 $('wizCopyField').hidden=!copy;$('wizCopy').disabled=mode==='my_copy_reader';if(mode==='my_copy_reader')$('wizCopy').value='full';$('wizIssueCountField').hidden=val('wizIssue')!=='limited';
}
function wizInput(){return {...wiz,volumeName:val('wizVolumeName'),title:val('wizTitle'),note:val('wizNote'),saleMode:val('wizSale'),priceMode:val('wizPrice'),priceAmount:String(val('wizAmount')),trialMode:val('wizTrial'),trialCount:String(val('wizTrialCount')),copyAccess:val('wizCopy'),issueMode:val('wizIssue'),issueCount:String(val('wizIssueCount'))}}
function wizReview(){
 const c=wizCandidate;paintReaderPreview('wizReview',readerPreview(c.state,c.productId));$('wizReadiness').textContent='内容を確認して下書きを保存してください。';
}
function wizShow(n){
 wizStep=n;for(let i=1;i<=4;i++){$('wizPane'+i).hidden=i!==n;$('wizStep'+i).classList.toggle('active',i===n);$('wizStep'+i).setAttribute('aria-current',i===n?'step':'false')}
 $('wizPrev').hidden=n===1;$('wizNext').hidden=n===4;$('wizSave').hidden=n!==4;wizError();window.scrollTo({top:0,behavior:'auto'});
 if(n===4){try{wizReview()}catch(e){wizCandidate=null;wizShow(3);throw e}}
}
$('hubWizard').onclick=()=>openWizard(workContext);$('newWizard').onclick=()=>{clearWorkRoute();openWizard()};$('editWizard').onclick=()=>openWizardEdit(selected);
$('wizWork').onchange=()=>wizRun(wizChooseWork);$('wizKind').onchange=()=>wizRun(wizChooseKind);$('wizTarget').onchange=()=>wizRun(wizChooseTarget);
$('wizAll').onclick=()=>wizRun(()=>{const next=wiz.choices.filter(c=>!wiz.entries.some(e=>e.contentId===c.id));if(wiz.entries.length+next.length>1000)throw Error('1000件までです');wiz.entries.push(...next.map(c=>({contentId:c.id,label:c.label,toc:true})));wizPaint()});
$('wizChoice').onchange=()=>{$('wizAdd').disabled=!val('wizChoice')};
$('wizAdd').onclick=()=>wizRun(()=>{const c=wiz.choices.find(c=>c.id===val('wizChoice'));if(c&&!wiz.entries.some(e=>e.contentId===c.id)){if(wiz.entries.length>=1000)throw Error('1000件までです');wiz.entries.push({contentId:c.id,label:c.label,toc:true});wizPaint()}});
$('wizClear').onclick=()=>{wiz.entries=[];wizPaint()};
$('wizCoverFile').onchange=()=>{const f=$('wizCoverFile').files[0];$('wizCoverFile').value='';if(!f||!wiz.canChangePlan)return;const token=++wizToken;return action(async()=>{try{if(f.size>1024*1024)throw Error('表紙画像は1MiBまでです');const a=await makeCover(await f.arrayBuffer());await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>img.naturalWidth<=4096&&img.naturalHeight<=4096?resolve():reject(Error('表紙は縦横4096px以内です'));img.onerror=()=>reject(Error('画像を開けません'));img.src='data:'+a.mime+';base64,'+a.base64});if(token===wizToken&&screen==='wizard'){wiz.cover=a;wizPaintCover();wizError()}}catch(e){wizError(e.message)}})};
$('wizCoverRemove').onclick=()=>{if(wiz.canChangePlan){wizToken++;wiz.cover=null;wizPaintCover()}};
$('wizSale').onchange=()=>{const mode=val('wizSale');if(!fixedCopyPrice(wizLastSale)&&fixedCopyPrice(mode))wizPreviousPrice={mode:val('wizPrice'),amount:val('wizAmount')};else if(fixedCopyPrice(wizLastSale)&&!fixedCopyPrice(mode)&&wizPreviousPrice){$('wizPrice').value=wizPreviousPrice.mode;$('wizAmount').value=wizPreviousPrice.amount;wizPreviousPrice=null}if(simple&&(mode==='purchase'||mode==='my_copy_author')&&val('wizPrice')==='unset'){$('wizPrice').value='fixed';$('wizAmount').value=''}wizLastSale=mode;wizSalePaint()};
for(const id of ['wizPrice','wizCopy','wizIssue'])$(id).onchange=wizSalePaint;
$('wizTrial').onchange=()=>{wiz.originalTrialUnit=null;wizSalePaint()};$('wizTrialCount').oninput=()=>{wiz.originalTrialUnit=null};
$('wizPrev').onclick=()=>{if(wizStep>1){wizCandidate=null;wizShow(wizStep-1)}};
$('wizNext').onclick=()=>wizRun(()=>{
 if(wizStep===1){if(!wiz.productId&&!wiz.entries.length)throw Error('収録する話・作品を選択してください');if(wiz.entries.some(x=>!x.label.trim()))throw Error('目次タイトルを入力してください');wizShow(2)}
 else if(wizStep===2){if(!val('wizTitle').trim()||val('wizTitle').length>200||wiz.kind==='new-volume'&&!val('wizVolumeName').trim())throw Error('本のタイトル・巻名を入力してください');wizSalePaint();wizShow(3)}
 else if(wizStep===3){wizCandidate=wizardBuild(record.state,wizInput());wizShow(4)}
});
$('wizCancel').onclick=()=>{if(!window.confirm('未保存の入力を破棄しますか？ 台帳は変更されません。'))return;wizToken++;wiz=null;wizCandidate=null;if(workOrigin)hubReturn();else productList()};
$('wizSave').onclick=()=>action(async()=>{if(wizStep!==4||!wizCandidate)return;try{await persist(wizCandidate.state)}catch(e){wizError(e.message);return}wizToken++;wiz=null;wizCandidate=null;if(workOrigin)hubReturn();else productList();status('本の下書きを保存しました。公開・決済は行っていません。')});

// Reader-facing metadata view, derived exclusively from the saved ledger or confirmed draft candidate.
function paintReaderPreview(parent,p){
 const root=$(parent);root.replaceChildren();
 const header=node('div','','preview-hero'),cover=p.cover?node('img'):node('div','','preview-cover-placeholder'),info=node('div','','preview-info');
 if(p.cover){cover.src='data:'+p.cover.mime+';base64,'+p.cover.base64;cover.alt='登録表紙';cover.className='preview-cover'}else{cover.append(node('small',p.kind),node('strong',p.title),node('small','表紙未設定'))}
 info.append(node('small',p.kind+' · '+stateLabel[p.state],'tag'),node('h3',p.title),node('p',p.author),node('strong',p.price,'preview-price'),node('p',p.access),node('p',p.cta,'preview-cta'));header.append(cover,info);root.append(header);
 if(p.description)root.append(node('p',p.description,'preview-description'));
 const conditions=node('div','','preview-conditions');conditions.append(node('p',p.sale),node('p',p.issue));root.append(conditions);
 if(p.trialRows.length){const block=node('div','','preview-trial');block.append(node('h3','試し読みの範囲（予定）'));const list=node('ol');for(const t of p.trialRows)list.append(node('li',t));block.append(list);root.append(block)}
 if(p.trialNote)root.append(node('p',p.trialNote,'muted'));
 const details=node('details');details.append(node('summary','収録内容（'+p.contents.length+'件）'));const list=node('ol');for(const c of p.contents)list.append(node('li',c.label+(c.toc?'':'（目次非掲載）')));details.append(list);root.append(details,node('p',p.readiness,'notice'),node('p','読者表示の見本です。本文・購入ボタンは動作しません。','muted'));
}
function openBookRoute(id){if(simple)openBookView(id);else editProduct(id)}
function backFromBook(){if(workOrigin)hubReturn();else productList()}
function openBookView(id){
 const p=products(record.state).find(x=>x.id===id);if(!p){status('本が見つかりません。ごみ箱を確認してください。',true);return}
 bookViewId=id;paintReaderPreview('bookPreview',readerPreview(record.state,id));
 $('bookBack').textContent=workOrigin?'‹ 作品詳細へ戻る':'‹ 本の一覧へ戻る';$('bookAdvanced').open=false;
 let editable=false;try{wizardEditInfo(record.state,id);editable=true}catch{}
 $('bookEdit').hidden=p.state==='reference';$('bookEdit').textContent=editable?'本を編集する':'詳細編集';
 $('bookEdit').onclick=()=>editable?openWizardEdit(id):editProduct(id);
 $('bookDetailEdit').onclick=()=>editProduct(id);$('bookArchive').hidden=$('bookDelete').hidden=p.state==='reference';
 $('bookArchive').textContent=p.state==='archived'?'下書きに戻す':'保管する';show('bookView',true);
}
$('bookBack').onclick=backFromBook;
$('editorPreview').onclick=()=>{if(selected&&window.confirm('保存済みの本を表示します。未保存の入力は破棄されます。'))openBookView(selected)};
$('bookArchive').onclick=()=>action(async()=>{const p=products(record.state).find(x=>x.id===bookViewId);if(!p||p.state==='reference')return;await persist(updateProduct(record.state,p.id,{productLabel:p.label,note:p.note,state:p.state==='archived'?'draft':'archived'}));openBookView(p.id);status('保管状態を変更しました。')});
$('bookDelete').onclick=()=>moveTrash('product',bookViewId,backFromBook);

window.addEventListener?.('beforeunload',e=>{if(screen==='wizard'&&wiz){e.preventDefault();e.returnValue=''}});
try{store=await openStore();record=await store.read();record.state=upgrade(record.state);if(admin)productList();else if(simple)authorHome();else worksHome();$('workspace').inert=false;status('端末内の台帳を読み込みました。')}catch(e){status('端末内の保存を利用できません。HTTPSまたはローカルサーバーで開いてください。 '+e.message,true)}
