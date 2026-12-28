import {createVolume,LIMITS} from './volume.mjs';
const $=id=>document.getElementById(id);let files=[],busy=false,ctl;
const kind=f=>/\.scene$/i.test(f.name)?'manga':/\.novel\.json$/i.test(f.name)?'novel':null;
function render(){
 $('list').replaceChildren();files.forEach((f,i)=>{const row=document.createElement('div');row.className='row';const name=document.createElement('span');name.textContent=(i+1)+'. '+f.name+' （'+(f.size/1048576).toFixed(1)+' MiB）';row.append(name);
 for(const [label,action,disabled] of [['↑',()=>{[files[i-1],files[i]]=[files[i],files[i-1]]},i===0],['↓',()=>{[files[i+1],files[i]]=[files[i],files[i+1]]},i===files.length-1],['削除',()=>files.splice(i,1),false]]){const b=document.createElement('button');b.textContent=label;b.disabled=busy||disabled;b.onclick=()=>{action();render()};row.append(b)}$('list').append(row)});
 $('summary').textContent=files.length?files.length+'原稿 ／ '+(files.reduce((n,f)=>n+f.size,0)/1048576).toFixed(1)+' MiB':'原稿はまだありません。';
 $('directionField').hidden=files.length>0&&kind(files[0])==='novel';$('make').disabled=busy||!files.length;for(const id of ['files','title','author','direction'])$(id).disabled=busy;$('cancel').hidden=!busy;
}
$('files').onchange=()=>{const added=[...$('files').files];$('files').value='';if(busy||!added.length)return;const type=kind(files[0]||added[0]);if(!type||added.some(f=>kind(f)!==type)){ $('status').textContent='漫画と小説は同じ巻に混在できません。';return}if(files.length+added.length>LIMITS.files){$('status').textContent='1巻100原稿までです。';return}files.push(...added);$('status').textContent='収録順を確認してください。';render()};
$('cancel').onclick=()=>{ctl?.abort();$('status').textContent='中止しています…'};
$('make').onclick=async()=>{if(busy||!files.length)return;busy=true;ctl=new AbortController;render();$('progress').hidden=false;
 try{const f=await createVolume(files,{title:$('title').value,author:$('author').value,direction:$('direction').value,signal:ctl.signal,progress:(i,n,label)=>{$('progress').max=n;$('progress').value=i;$('status').textContent=label+' '+i+' / '+n}});
 const u=URL.createObjectURL(f),a=document.createElement('a');a.href=u;a.download=f.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);$('status').textContent='保存を開始しました。ダウンロードが終わったら対応Playerで開いてください。'
 }catch(e){$('status').textContent=ctl.signal.aborted?'中止しました。':'保存できませんでした：'+e.message}finally{busy=false;ctl=null;$('progress').hidden=true;render()}
};render();
