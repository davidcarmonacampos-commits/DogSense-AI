/* RTMPose AP-10K. All inference runs on the device. */
const ZIP='https://huggingface.co/Tau-J/RTMPose/resolve/cd4d7095f5cfc9cfc4f46289bee91ea4a1e1d9fd/rtmposev1/onnx_sdk/rtmpose-m_simcc-ap10k_pt-aic-coco_210e-256x256-7a041aa1_20230206.zip';
const SHA='2d75445331cf2f21d6e164430f96ffa765cd874872965ae1736932dda03987f0';
let session=null, loading=null;
async function initialize(){
  if(session)return;
  if(loading)return loading;
  loading=(async()=>{
    importScripts('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.wasm.min.js',
      'https://cdn.jsdelivr.net/npm/fflate@0.8.2/umd/index.js');
    ort.env.wasm.numThreads=1;
    ort.env.wasm.wasmPaths='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
    const response=await fetch(ZIP);
    if(!response.ok)throw Error('No se pudo descargar el modelo corporal.');
    const total=Number(response.headers.get('content-length'))||50709303;
    const reader=response.body?.getReader();
    let bytes;
    if(reader){
      const chunks=[];let n=0;
      while(true){const {done,value}=await reader.read();if(done)break;chunks.push(value);n+=value.length;postMessage({type:'progress',value:Math.min(99,Math.round(n/total*100))});}
      bytes=new Uint8Array(n);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
    }else bytes=new Uint8Array(await response.arrayBuffer());
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    const hex=Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('');
    if(hex!==SHA)throw Error('La integridad del modelo no coincide.');
    const files=fflate.unzipSync(bytes,{filter:f=>f.name.endsWith('/end2end.onnx')});
    const onnx=Object.values(files)[0];
    if(!onnx)throw Error('El modelo descargado no contiene ONNX.');
    session=await ort.InferenceSession.create(onnx,{executionProviders:['wasm']});
  })().catch(e=>{loading=null;throw e;});
  return loading;
}
function maximum(a,start,n){
  let index=0,score=-Infinity;
  for(let i=0;i<n;i++)if(a[start+i]>score){score=a[start+i];index=i;}
  return [index,score];
}
async function infer(rgba){
  await initialize();
  const pixels=new Uint8ClampedArray(rgba),n=256*256;
  if(pixels.length!==n*4)throw Error('Recorte de entrada inválido.');
  const input=new Float32Array(3*n),mean=[123.675,116.28,103.53],std=[58.395,57.12,57.375];
  for(let i=0;i<n;i++)for(let c=0;c<3;c++)input[c*n+i]=(pixels[i*4+c]-mean[c])/std[c];
  const out=await session.run({[session.inputNames[0]]:new ort.Tensor('float32',input,[1,3,256,256])});
  const x=out.simcc_x,y=out.simcc_y;
  if(!x||!y||x.dims[1]!==17||x.dims[2]!==512||y.dims[2]!==512)throw Error('Salida corporal inesperada.');
  return Array.from({length:17},(_,i)=>{
    const [ix,sx]=maximum(x.data,i*512,512),[iy,sy]=maximum(y.data,i*512,512);
    const score=Math.min(sx,sy);
    return {x:ix/2,y:iy/2,score};
  });
}
self.onmessage=async e=>{
  const {id,type,rgba}=e.data;
  try{
    if(type==='init'){await initialize();postMessage({id,type:'ready'});}
    else if(type==='infer'){postMessage({id,type:'result',points:await infer(rgba)});}
  }catch(err){postMessage({id,type:'error',error:String(err.message||err)});}
};
