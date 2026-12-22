const DB='dogsense-recordings';
let opening=null;
function database(){
  if(!opening)opening=new Promise((resolve,reject)=>{
    if(!globalThis.indexedDB){reject(Error('Almacenamiento local no disponible.'));return;}
    const r=indexedDB.open(DB,3);
    r.onupgradeneeded=()=>{
      const db=r.result;
      if(!db.objectStoreNames.contains('clips'))db.createObjectStore('clips',{keyPath:'id'});
      if(!db.objectStoreNames.contains('drafts'))db.createObjectStore('drafts',{keyPath:'id'});
      if(!db.objectStoreNames.contains('chunks'))db.createObjectStore('chunks',{keyPath:['id','index']});
      if(!db.objectStoreNames.contains('profiles'))db.createObjectStore('profiles',{keyPath:'id'});
    };
    r.onsuccess=()=>{r.result.onversionchange=()=>{r.result.close();opening=null;};resolve(r.result);};
    r.onerror=()=>reject(r.error);
    r.onblocked=()=>reject(Error('Cierra otras pestañas de DogSense para abrir el diario.'));
  }).catch(e=>{opening=null;throw e;});
  return opening;
}
async function transaction(stores,mode,fn){
  const db=await database();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(stores,mode);let value;
    try{value=fn(tx);}catch(e){tx.abort();reject(e);return;}
    tx.oncomplete=()=>resolve(value?.result);
    tx.onerror=()=>reject(tx.error||Error('Error de almacenamiento.'));
    tx.onabort=()=>reject(tx.error||Error('Operación interrumpida.'));
  });
}
export const putClip=item=>transaction(['clips'],'readwrite',t=>t.objectStore('clips').put(item));
export const getProfiles=()=>transaction(['profiles'],'readonly',t=>t.objectStore('profiles').getAll());
export const putProfile=item=>transaction(['profiles'],'readwrite',t=>t.objectStore('profiles').put(item));
export const getClips=()=>transaction(['clips'],'readonly',t=>t.objectStore('clips').getAll());
export const getDrafts=()=>transaction(['drafts'],'readonly',t=>t.objectStore('drafts').getAll());
export const putDraft=item=>transaction(['drafts'],'readwrite',t=>t.objectStore('drafts').put(item));
export const putChunk=(id,index,blob)=>transaction(['chunks'],'readwrite',t=>t.objectStore('chunks').put({id,index,blob}));
const range=id=>IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER]);
export const getChunks=id=>transaction(['chunks'],'readonly',t=>t.objectStore('chunks').getAll(range(id)));
export const finishDraft=item=>transaction(['clips','drafts','chunks'],'readwrite',t=>{
  t.objectStore('clips').put(item);t.objectStore('drafts').delete(item.id);t.objectStore('chunks').delete(range(item.id));
});
export const deleteClip=id=>transaction(['clips'],'readwrite',t=>t.objectStore('clips').delete(id));
export const deleteDraft=id=>transaction(['drafts','chunks'],'readwrite',t=>{
  t.objectStore('drafts').delete(id);t.objectStore('chunks').delete(range(id));
});
export async function recoverDraft(draft){
  const chunks=await getChunks(draft.id);
  if(!chunks.length)throw Error('El borrador no contiene fragmentos recuperables.');
  const blob=new Blob(chunks.map(x=>x.blob),{type:draft.mime||chunks[0].blob.type});
  const item={id:draft.id,date:draft.date,name:draft.name,context:draft.context,marks:draft.marks||[],observation:draft.observation||null,blob,recovered:true};
  await finishDraft(item);return item;
}
export async function patchClip(id,patch){
  const db=await database();
  return new Promise((resolve,reject)=>{
    const t=db.transaction('clips','readwrite'),s=t.objectStore('clips'),r=s.get(id);
    r.onsuccess=()=>{if(!r.result){t.abort();return;}s.put({...r.result,...patch,id});};
    t.oncomplete=resolve;t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error||Error('Grabación no encontrada.'));
  });
}
export function makeId(){return globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random().toString(36).slice(2);}
