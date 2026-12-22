/* YOLOX-S, official Megvii checkpoint, mirrored with a fixed revision. */
const URL_MODEL='https://huggingface.co/skillsafe-ai/yolox-s/resolve/c8b79235d7c82ebc57cd6a26b29b1f59f4f08dd9/yolox_s.onnx';
const HASH='c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063';
let session=null,loading=null,decode=null;
async function init(){
  if(session)return;
  if(!loading)loading=(async()=>{
    importScripts('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.wasm.min.js');
    ort.env.wasm.numThreads=1;
    ort.env.wasm.wasmPaths='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
    decode=(await import('./yolox.js?v=0.27')).decodeYoloX;
    const r=await fetch(URL_MODEL);if(!r.ok)throw Error('No se pudo descargar el detector.');
    const total=Number(r.headers.get('content-length'))||35858002;
    let bytes;
    if(r.body?.getReader){
      const reader=r.body.getReader(),chunks=[];let n=0;
      while(true){const {done,value}=await reader.read();if(done)break;chunks.push(value);n+=value.length;
        postMessage({type:'progress',value:Math.min(99,Math.round(n/total*100))});}
      bytes=new Uint8Array(n);let i=0;for(const c of chunks){bytes.set(c,i);i+=c.length;}
    }else bytes=new Uint8Array(await r.arrayBuffer());
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    if(Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('')!==HASH)throw Error('La integridad del detector no coincide.');
    session=await ort.InferenceSession.create(bytes,{executionProviders:['wasm']});
  })().catch(e=>{loading=null;throw e;});
  await loading;
}
self.onmessage=async({data:{id,type,rgba,threshold,limit}})=>{
  try{
    await init();if(type==='init'){postMessage({id,type:'ready'});return;}
    const pixels=new Uint8ClampedArray(rgba),n=640*640;
    if(pixels.length!==n*4)throw Error('Imagen de entrada inválida.');
    const input=new Float32Array(3*n);
    for(let i=0;i<n;i++){input[i]=pixels[4*i+2];input[n+i]=pixels[4*i+1];input[2*n+i]=pixels[4*i];}
    const out=await session.run({[session.inputNames[0]]:new ort.Tensor('float32',input,[1,3,640,640])});
    const result=out[session.outputNames[0]];
    postMessage({id,type:'result',detections:decode(result.data,{threshold,limit})});
  }catch(e){postMessage({id,type:'error',error:String(e.message||e)});}
};
