// Test build only: fixed, public synthetic samples. No arbitrary URL accepted.
const samples=Object.freeze({manga:'manga.scene',mangavol:'manga-volume.ahvol',pdf:'sample.pdf',fixed:'fixed.epub',novel:'sample.novel.json',novelvol:'novel-volume.ahvol',reflow:'reflow.epub',txt:'sample.txt',docx:'sample.docx',md:'sample.md'});
export async function getSample(key,signal){
 if(!Object.hasOwn(samples,key))throw Error('未登録のテスト原稿です。');
 const name=samples[key],res=await fetch(new URL('./samples/'+name,import.meta.url),{signal,cache:'default'});
 if(!res.ok)throw Error('テスト原稿が見つかりません：'+name);
 return new File([await res.blob()],name,{lastModified:0});
}
export function sampleFromQuery(allowed){const key=new URLSearchParams(location.search).get('sample');return allowed.includes(key)?key:null}
