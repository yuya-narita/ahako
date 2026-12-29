// IndexedDB serializes read/write transactions across tabs. One atomic record.
import {empty,validate} from './model.mjs?v=0308';
import {upgrade,verifyCovers} from './draft-meta.mjs?v=0308';
const DB='ahako-publisher-drafts-v1',KEY='catalog';
export async function openStore(){
 const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>r.result.createObjectStore('records');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('別のタブを閉じてください'))});
 db.onversionchange=()=>db.close();
 return {
  read:()=>new Promise((resolve,reject)=>{const t=db.transaction('records','readonly'),r=t.objectStore('records').get(KEY);t.oncomplete=async()=>{try{const result=r.result||{revision:0,state:empty()};result.state=upgrade(validate(result.state));await verifyCovers(result.state);resolve(result)}catch(e){reject(e)}};t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error)}),
  write:async(expected,state)=>{state=upgrade(validate(state));await verifyCovers(state);return new Promise((resolve,reject)=>{const t=db.transaction('records','readwrite'),store=t.objectStore('records'),r=store.get(KEY);let error=null;
   r.onsuccess=()=>{const current=r.result?.revision||0;if(current!==expected){error=Error('別のタブで保存されました。再読み込みしてから操作してください。');t.abort();return}store.put({revision:expected+1,state},KEY)};
   t.oncomplete=()=>resolve({revision:expected+1,state});t.onabort=()=>reject(error||t.error||Error('保存できませんでした'));t.onerror=()=>reject(t.error);
  })}
 };
}
