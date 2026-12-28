import {empty,createProduct,updateProduct,importData,products,editions,newSample} from './model.mjs?v=0302';
import {catalog,saveEntity,addEpisodeRange,attachSeries} from './catalog.mjs?v=0302';
import {openStore} from './storage.mjs';
const $=id=>document.getElementById(id),admin=new URLSearchParams(location.search).get('view')==='admin';
let store,record={revision:0,state:empty()},selected=null,busy=false,section='products',kind='work',catalogId=null,bulkWorkId=null,screen='productList';
const val=id=>$(id).value;
const stateLabel={draft:'下書き',archived:'保管済み',reference:'参照のみ'};
const kinds={work:'作品',series:'シリーズ',episode:'話',volume:'巻・合本'};
const groups={work:'works',series:'series',episode:'episodes',volume:'volumes'};
const kindId={work:'kindWork',series:'kindSeries',episode:'kindEpisode',volume:'kindVolume'};
$('surface').textContent=admin?'Admin':'Publisher';$('heading').textContent=admin?'商品管理':'出版・商品管理';$(admin?'adminNav':'pubNav').setAttribute('aria-current','page');
const status=(msg,err=false)=>{$('status').textContent=msg;$('status').classList.toggle('error',err)};
function show(name,focus=false){
 const changed=screen!==name;screen=name;section=['productList','editor'].includes(name)?'products':'catalog';
 for(const id of ['productList','editor','catalogList','catalogEditor','bulkEditor'])$(id).hidden=id!==name;
 $('tabs').hidden=!['productList','catalogList'].includes(name);
 $('tabProducts').classList.toggle('active',section==='products');$('tabCatalog').classList.toggle('active',section==='catalog');
 if(changed||focus)window.scrollTo({top:0,behavior:'auto'});
}
function options(id,items,selected='',placeholder=null){const el=$(id);el.replaceChildren();if(placeholder!==null){const o=document.createElement('option');o.value='';o.textContent=placeholder;el.append(o)}for(const x of items){const o=document.createElement('option');o.value=x.id;o.textContent=x.title;el.append(o)}if([...el.options].some(x=>x.value===selected))el.value=selected}
function item(title,sub,tag,click){const b=document.createElement('button');b.type='button';b.className='item';if(tag){const t=document.createElement('span');t.className='tag';t.textContent=tag;b.append(t)}const t=document.createElement('strong');t.textContent=title;const s=document.createElement('small');s.textContent=sub;b.append(t,s);b.onclick=click;return b}
function emptyList(id,msg){const el=document.createElement('div');el.className='empty';el.textContent=msg;$(id).append(el)}
function renderProducts(){const all=products(record.state),q=val('search').trim().toLowerCase(),f=val('filter'),list=all.filter(x=>(f==='all'||x.state===f)&&[x.label,x.target,x.id].join(' ').toLowerCase().includes(q));$('count').textContent=all.length+'件';$('rows').replaceChildren();if(!list.length)emptyList('rows',all.length?'該当する商品がありません':'まだ商品がありません。「＋商品登録」から作成できます。');for(const p of list)$('rows').append(item(p.label,p.target,stateLabel[p.state],()=>editProduct(p.id)))}
function productMode(){$('newFields').hidden=val('mode')!=='new';$('existingFields').hidden=val('mode')!=='existing';$('save').disabled=busy||(!selected&&val('mode')==='existing'&&!val('edition'))}
function productList(){selected=null;renderProducts();show('productList')}
function newProduct(editionId=''){
 selected=null;$('form').reset();delete $('productLabel').dataset.manual;$('formTitle').textContent='新規商品';$('createFields').hidden=false;$('identity').hidden=true;$('archive').hidden=true;$('productLabel').readOnly=false;$('note').readOnly=false;$('save').hidden=false;$('save').textContent='下書きを登録';
 options('edition',editions(record.state).map(e=>({id:e.id,title:e.label})),editionId,'版を選択');
 if(editionId){$('mode').value='existing';$('productLabel').value=editions(record.state).find(e=>e.id===editionId)?.label||''}
 show('editor',true);productMode()
}
function editProduct(id){const p=products(record.state).find(x=>x.id===id);if(!p)return;selected=id;$('createFields').hidden=true;$('identity').hidden=false;$('identity').textContent=p.target+'\n商品ID：'+p.id+'\n版ID：'+p.editionId;$('formTitle').textContent=p.state==='reference'?'参照商品':'商品下書き';$('productLabel').value=p.label;$('note').value=p.note;$('productLabel').readOnly=p.state==='reference';$('note').readOnly=p.state==='reference';$('archive').hidden=p.state==='reference';$('archive').textContent=p.state==='archived'?'下書きに戻す':'保管する';$('save').hidden=p.state==='reference';$('save').textContent='変更を保存';$('save').disabled=busy;show('editor',true)}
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
 for(const x of rows){const sub=kind==='work'?(x.seriesTitle||'シリーズ未所属')+' · '+(x.data.authorDisplay||'著者未設定')+' · '+data.episodes.filter(e=>e.workId===x.id).length+'話':kind==='series'?data.works.filter(w=>w.seriesId===x.id).length+'作品':kind==='episode'?x.workTitle:x.scopeTitle+' · '+({volume:'単行本',anthology:'合本',magazine:'雑誌'}[x.kind]);$('catalogRows').append(item(x.title,sub,x.locked?'参照のみ':'',()=>openCatalog(kind,x.id)))}
}
function setDisabled(id,v){$(id).disabled=v}
function openCatalog(k,id=null,preset={}){
 kind=k;catalogId=id;const data=catalog(record.state),x=id?data[groups[k]].find(x=>x.id===id):null;if(id&&!x)return;
 $('catalogForm').reset();const locked=!!x?.locked;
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
 const mayAttach=!!(x&&k==='work'&&!x.seriesId&&!locked&&record.state.registry.editions.some(e=>e.target.type==='work'&&e.target.id===x.id&&record.state.registry.products.some(p=>p.editionId===e.id&&record.state.drafts.some(d=>d.productId===p.id))));
 setDisabled('workSeries',locked||!!id&&!mayAttach);setDisabled('episodeWork',locked||!!id);setDisabled('volumeKind',locked||!!id);setDisabled('volumeScope',locked||!!id);
 $('catalogIdentity').hidden=!id;$('catalogIdentity').textContent=id?'ID：'+id:'';
 $('catalogHelp').textContent=locked?'旧公開・参照商品に関連するため閲覧のみです。':k==='volume'?'巻名と対象を登録します。収録話の指定は次工程で行います。':k==='work'&&id?(mayAttach?'未所属のローカル作品にシリーズを設定できます（一度だけ）。':'既存の所属は固定されています。'):k==='episode'?'話を登録すると通常版が自動作成されます。':'通常版や商品は別々のIDで管理します。';
 $('catalogSave').hidden=locked;$('catalogSave').textContent=id?'変更を保存':'登録';
 $('catalogRelated').hidden=!id;$('relatedActions').replaceChildren();$('relatedRows').replaceChildren();
 if(id){const action=(label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;$('relatedActions').append(b)};
  const ed=editions(record.state).find(e=>e.type===k&&e.targetId===id&&e.kind==='standard');if(ed)action('この'+kinds[k]+'を商品にする',()=>newProduct(ed.id));
  if(k==='series'&&!locked)action('＋ シリーズ内に作品登録',()=>openCatalog('work',null,{seriesId:id}));
  if(k==='work'&&!locked){action('＋ 話を追加',()=>openCatalog('episode',null,{workId:id,number:Math.max(0,...data.episodes.filter(e=>e.workId===id).map(e=>e.number||0))+1}));action('話を一括登録',()=>openBulk(id));action('＋ 巻を追加',()=>openCatalog('volume',null,{scope:'work:'+id,title:'第1巻'}))}
  if(k==='series'&&!locked)action('＋ 巻を追加',()=>openCatalog('volume',null,{scope:'series:'+id,title:'第1巻'}));
  const children=k==='series'?data.works.filter(w=>w.seriesId===id).map(w=>({x:w,k:'work'})):k==='work'?[...data.episodes.filter(e=>e.workId===id).map(x=>({x,k:'episode'})),...data.volumes.filter(v=>v.scope?.type==='work'&&v.scope.id===id).map(x=>({x,k:'volume'}))]:[];
  for(const ch of children)$('relatedRows').append(item(ch.x.title,kinds[ch.k],null,()=>openCatalog(ch.k,ch.x.id)))
 }
 show('catalogEditor',true)
}
function openBulk(id){const data=catalog(record.state),w=data.works.find(x=>x.id===id);if(!w)return;bulkWorkId=id;const next=Math.max(0,...data.episodes.filter(e=>e.workId===id).map(e=>e.number||0))+1;$('bulkWorkLabel').textContent=w.title;$('bulkStart').value=next;$('bulkEnd').value=next;show('bulkEditor',true)}
async function action(fn){if(busy||!store)return;busy=true;$('workspace').inert=true;try{await fn()}catch(e){status(e.message||'処理できませんでした',true);window.scrollTo({top:0,behavior:'auto'})}finally{busy=false;$('workspace').inert=false;productMode()}}
async function persist(s){record=await store.write(record.revision,s)}
$('form').addEventListener('submit',e=>{e.preventDefault();action(async()=>{
 if(selected){const p=products(record.state).find(x=>x.id===selected);await persist(updateProduct(record.state,selected,{productLabel:val('productLabel'),note:val('note'),state:p.state}));status('変更を保存しました。')}
 else{const x=createProduct(record.state,{mode:val('mode'),title:val('title'),author:val('author'),language:val('language'),description:val('description'),contentType:val('contentType'),editionId:val('edition'),productLabel:val('productLabel'),note:val('note')});await persist(x.state);status('商品を下書き登録しました。')}
 $('search').value='';$('filter').value='all';productList()
})});
$('archive').onclick=()=>action(async()=>{const p=products(record.state).find(x=>x.id===selected);await persist(updateProduct(record.state,selected,{productLabel:p.label,note:p.note,state:p.state==='archived'?'draft':'archived'}));$('filter').value='all';productList();status('状態を変更しました。IDは保持されています。')});
$('catalogForm').addEventListener('submit',e=>{e.preventDefault();action(async()=>{
 const k=kind,id=catalogId;let state=record.state;
 const [scopeType,scopeId]=val('volumeScope').split(':');
 const input=k==='series'?{title:val('catalogTitle')}:k==='work'?{title:val('catalogTitle'),seriesId:val('workSeries'),author:val('catalogAuthor'),description:val('catalogDescription'),language:val('catalogLanguage'),contentType:val('catalogFormat')}:k==='episode'?{workId:val('episodeWork'),number:val('episodeNumber'),title:val('catalogTitle')}:{kind:val('volumeKind'),scopeType,scopeId,title:val('catalogTitle')};
 if(k==='work'&&id&&input.seriesId&&!catalog(state).works.find(x=>x.id===id).seriesId)state=attachSeries(state,id,input.seriesId);
 const result=saveEntity(state,k,input,id);await persist(result.state);$('catalogSearch').value='';catalogList(k);status(kinds[k]+(id?'を更新しました。':'を登録しました。'))
})});
$('bulkForm').addEventListener('submit',e=>{e.preventDefault();action(async()=>{const x=addEpisodeRange(record.state,bulkWorkId,val('bulkStart'),val('bulkEnd'));await persist(x.state);$('catalogSearch').value='';catalogList('episode',bulkWorkId);status(x.ids.length+'話を一括登録しました。')})});
$('new').onclick=()=>newProduct();$('cancel').onclick=productList;$('tabProducts').onclick=productList;$('tabCatalog').onclick=()=>catalogList('work');$('catalogBack').onclick=()=>catalogList(kind);$('bulkBack').onclick=()=>openCatalog('work',bulkWorkId);
$('catalogNew').onclick=()=>{const p=$('catalogParentLabel').hidden?'':val('catalogParent');openCatalog(kind,null,kind==='work'?{seriesId:p}:kind==='episode'?{workId:p}:kind==='volume'?{scope:p}:{})};
for(const [k,id] of Object.entries(kindId))$(id).onclick=()=>{$('catalogSearch').value='';catalogList(k)};
$('catalogSearch').oninput=renderCatalog;$('catalogParent').onchange=renderCatalog;$('mode').onchange=productMode;$('edition').onchange=()=>{if(val('edition')&&!$('productLabel').dataset.manual)$('productLabel').value=editions(record.state).find(x=>x.id===val('edition'))?.label||'';productMode()};$('search').oninput=renderProducts;$('filter').onchange=renderProducts;
$('title').oninput=()=>{if(!$('productLabel').dataset.manual)$('productLabel').value=val('title')};$('productLabel').oninput=()=>{$('productLabel').dataset.manual='1'};
$('sample').onclick=()=>action(async()=>{await persist(importData(record.state,newSample()));productList();status('見本の2話・1巻の版を追加しました。「作品・シリーズ管理」で確認できます。')});
$('importFile').onchange=()=>{const f=$('importFile').files[0];$('importFile').value='';if(!f)return;action(async()=>{if(f.size>10*1024*1024)throw Error('JSON台帳は10MiBまでです');await persist(importData(record.state,JSON.parse(await f.text())));productList();status('台帳を取り込みました。既存IDは変更していません。')})};
function download(name,data){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
$('backup').onclick=()=>download('ahako-product-drafts.json',record.state);$('registry').onclick=()=>download('ahako-publication-registry.json',record.state.registry);
try{store=await openStore();record=await store.read();productList();$('workspace').inert=false;status('端末内の台帳を読み込みました。')}catch(e){status('端末内の保存を利用できません。HTTPSまたはローカルサーバーで開いてください。 '+e.message,true)}
