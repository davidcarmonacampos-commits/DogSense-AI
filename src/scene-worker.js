// OWL-ViT base patch32, quantized. No video frames leave this device.
const MODEL='https://huggingface.co/Xenova/owlvit-base-patch32/resolve/b75f4e52949639c3bb0b96546ea4149482f6e7ef/onnx/model_quantized.onnx';
const SHA='06af49bd5db977936bcddad2b45d0031072673517579d15b8cb42bf015a94156';
let session=null,loading=null,prompts=null,decode=null,ids=null,mask=null;
async function init(){
  if(session)return;
  if(!loading)loading=(async()=>{
    importScripts('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.wasm.min.js');
    ort.env.wasm.numThreads=1;
    ort.env.wasm.wasmPaths='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
    prompts=(await import('./scene-prompts.js?v=0.32')).SCENE_PROMPTS;
    decode=(await import('./scene-evidence.js?v=0.32')).decodeScene;
    const n=prompts.length*16,tokenIds=new BigInt64Array(n),attention=new BigInt64Array(n);
    prompts.forEach((p,i)=>p.ids.forEach((id,j)=>{tokenIds[i*16+j]=BigInt(id);attention[i*16+j]=1n;}));
    ids=new ort.Tensor('int64',tokenIds,[prompts.length,16]);
    mask=new ort.Tensor('int64',attention,[prompts.length,16]);
    let cache=null,response=null;
    try{cache=await caches.open('dogsense-scene-v1');response=await cache.match(MODEL);}catch{}
    if(!response)response=await fetch(MODEL);
    if(!response.ok)throw Error('No se pudo descargar el modelo del entorno.');
    const total=Number(response.headers.get('content-length'))||155431700;
    let bytes;
    if(response.body?.getReader){
      const reader=response.body.getReader(),buffer=new Uint8Array(total);let offset=0;
      while(true){
        const {done,value}=await reader.read();if(done)break;
        if(offset+value.length>buffer.length)throw Error('Tamaño de modelo inesperado.');
        buffer.set(value,offset);offset+=value.length;
        postMessage({type:'progress',value:Math.min(99,Math.round(offset/total*100))});
      }
      bytes=buffer.subarray(0,offset);
    }else bytes=new Uint8Array(await response.arrayBuffer());
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    if(Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('')!==SHA){
      try{await cache?.delete(MODEL);}catch{}
      throw Error('La integridad del modelo del entorno no coincide.');
    }
    session=await ort.InferenceSession.create(bytes,{executionProviders:['wasm']});
    if(cache){try{await cache.put(MODEL,new Response(bytes));}catch{}}
  })().catch(e=>{loading=null;throw e;});
  await loading;
}
async function infer(rgba,width,height){
  await init();
  const pixels=new Uint8ClampedArray(rgba),n=768*768;
  if(pixels.length!==n*4)throw Error('Imagen de entorno inválida.');
  const input=new Float32Array(3*n),mean=[.48145466,.4578275,.40821073],std=[.26862954,.26130258,.27577711];
  for(let i=0;i<n;i++)for(let c=0;c<3;c++)input[c*n+i]=(pixels[4*i+c]/255-mean[c])/std[c];
  const output=await session.run({input_ids:ids,attention_mask:mask,
    pixel_values:new ort.Tensor('float32',input,[1,3,768,768])},['logits','pred_boxes']);
  return decode(output.logits.data,output.pred_boxes.data,width,height,prompts);
}
self.onmessage=async({data:{id,type,rgba,width,height}})=>{
  try{
    if(type==='init'){await init();postMessage({id,type:'ready'});}
    else if(type==='infer')postMessage({id,type:'result',objects:await infer(rgba,width,height)});
  }catch(e){postMessage({id,type:'error',error:String(e.message||e)});}
};
