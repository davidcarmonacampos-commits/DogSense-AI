class DetectorEngine{
  constructor(){this.worker=null;this.pending=new Map();this.next=0;this.ready=null;this.name='YOLOX-S';this.progress=()=>{};this.canvas=document.createElement('canvas');}
  request(type,rgba,threshold=.23,limit=30){
    if(!this.worker){
      this.worker=new Worker(new URL('./detector-worker.js?v=0.27',import.meta.url));
      this.worker.onmessage=({data})=>{
        if(data.type==='progress'){this.progress(data.value);return;}
        const p=this.pending.get(data.id);if(!p)return;
        clearTimeout(p.timer);this.pending.delete(data.id);
        if(data.type==='error')p.reject(Error(data.error));else p.resolve(data);
      };
      this.worker.onerror=()=>this.close(Error('Falló el detector visual.'));
    }
    const id=++this.next;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>this.close(Error('El detector tardó demasiado.')),180000);
      this.pending.set(id,{resolve,reject,timer});
      try{this.worker.postMessage({id,type,rgba,threshold,limit},rgba?[rgba]:[]);}
      catch(e){clearTimeout(timer);this.pending.delete(id);reject(e);}
    });
  }
  load(progress){
    if(progress)this.progress=progress;
    if(!this.ready)this.ready=this.request('init').catch(e=>{this.close(e);throw e;});
    return this.ready;
  }
  async detect(source,limit=30,threshold=.23){
    await this.load();
    const w=source.videoWidth||source.naturalWidth||source.width,h=source.videoHeight||source.naturalHeight||source.height;
    const scale=Math.min(640/w,640/h),c=this.canvas;c.width=c.height=640;
    const g=c.getContext('2d',{willReadFrequently:true});g.fillStyle='rgb(114,114,114)';g.fillRect(0,0,640,640);
    g.drawImage(source,0,0,Math.floor(w*scale),Math.floor(h*scale));
    const rgba=g.getImageData(0,0,640,640).data;
    const result=await this.request('infer',rgba.buffer,threshold,limit);
    const detections=[];
    for(const d of result.detections){
      const [x,y,bw,bh]=d.bbox,left=Math.max(0,x/scale),top=Math.max(0,y/scale);
      const right=Math.min(w,(x+bw)/scale),bottom=Math.min(h,(y+bh)/scale);
      if(right>left&&bottom>top)detections.push({...d,bbox:[left,top,right-left,bottom-top]});
    }
    return detections;
  }
  close(error){
    this.worker?.terminate();this.worker=null;this.ready=null;
    for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(error);}this.pending.clear();
  }
}
export const detectorEngine=new DetectorEngine();
