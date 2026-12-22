export class AudioClassifier{
  constructor(){this.worker=null;this.pending=new Map();this.next=0;this.ready=null;}
  request(type,pcm){
    if(!this.worker){
      this.worker=new Worker(new URL('./audio-worker.js?v=0.31',import.meta.url));
      this.worker.onmessage=({data})=>{
        const p=this.pending.get(data.id);if(!p)return;
        clearTimeout(p.timer);this.pending.delete(data.id);
        if(data.type==='error')p.reject(Error(data.error));else p.resolve(data);
      };
      this.worker.onerror=()=>this.close(Error('Falló el proceso acústico.'));
    }
    const id=++this.next;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>this.close(Error('Tiempo de espera acústico agotado.')),120000);
      this.pending.set(id,{resolve,reject,timer});
      try{this.worker.postMessage({id,type,pcm},pcm?[pcm]:[]);}
      catch(e){clearTimeout(timer);this.pending.delete(id);reject(e);}
    });
  }
  load(){if(!this.ready)this.ready=this.request('init').catch(e=>{this.close(e);throw e;});return this.ready;}
  async classify(buffer,time){
    await this.load();
    const length=15600,pcm=new Float32Array(length),rate=buffer.sampleRate;
    const channels=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i));
    const start=Math.max(0,time-.4875)*rate;
    for(let i=0;i<length;i++){
      const p=start+i*rate/16000,j=Math.floor(p),f=p-j;
      if(j>=buffer.length)break;
      for(const c of channels)pcm[i]+=((c[j]||0)*(1-f)+(c[j+1]||0)*f)/channels.length;
    }
    return (await this.request('infer',pcm.buffer)).tags;
  }
  close(error=Error('Clasificación acústica cancelada.')){
    this.worker?.terminate();this.worker=null;this.ready=null;
    for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(error);}this.pending.clear();
  }
}
export const audioClassifier=new AudioClassifier();
