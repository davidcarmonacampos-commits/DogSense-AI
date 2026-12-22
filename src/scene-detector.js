class SceneDetector{
  constructor(){this.worker=null;this.pending=new Map();this.next=0;this.ready=null;this.canvas=null;this.progress=()=>{};}
  request(type,rgba,width,height){
    if(!this.worker){
      this.worker=new Worker(new URL('./scene-worker.js?v=0.32',import.meta.url));
      this.worker.onmessage=({data})=>{
        if(data.type==='progress'){this.progress(data.value);return;}
        const p=this.pending.get(data.id);if(!p)return;
        clearTimeout(p.timer);this.pending.delete(data.id);
        if(data.type==='error')p.reject(Error(data.error));else p.resolve(data);
      };
      this.worker.onerror=()=>this.close(Error('Falló el análisis del entorno.'));
    }
    const id=++this.next;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>this.close(Error('El modelo del entorno tardó demasiado.')),300000);
      this.pending.set(id,{resolve,reject,timer});
      try{this.worker.postMessage({id,type,rgba,width,height},rgba?[rgba]:[]);}
      catch(e){clearTimeout(timer);this.pending.delete(id);reject(e);}
    });
  }
  load(progress){
    if(progress)this.progress=progress;
    if(!this.ready)this.ready=this.request('init').catch(e=>{this.close(e);throw e;});
    return this.ready;
  }
  async detect(source,width,height){
    await this.load();
    const w=source.videoWidth||source.naturalWidth||source.width,h=source.videoHeight||source.naturalHeight||source.height;
    if(!w||!h)throw Error('La imagen todavía no está disponible.');
    if(!this.canvas){this.canvas=document.createElement('canvas');this.canvas.width=this.canvas.height=768;}
    const g=this.canvas.getContext('2d',{willReadFrequently:true});g.drawImage(source,0,0,768,768);
    const rgba=g.getImageData(0,0,768,768).data;
    return (await this.request('infer',rgba.buffer,width,height)).objects;
  }
  close(error=Error('Análisis del entorno cancelado.')){
    this.worker?.terminate();this.worker=null;this.ready=null;this.canvas=null;
    for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(error);}this.pending.clear();
  }
}
export const sceneDetector=new SceneDetector();
