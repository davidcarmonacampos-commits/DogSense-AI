// Optional real-model smoke test. See README for the required environment variables.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import '../src/audio-features.js';
const require=createRequire(import.meta.url);
const ort=require(process.env.DOGSENSE_ORT_MODULE||'onnxruntime-web');
ort.env.wasm.numThreads=1;
if(process.env.DOGSENSE_WASM_DIR)ort.env.wasm.wasmPaths=path.resolve(process.env.DOGSENSE_WASM_DIR)+'/';
async function open(variable){
  if(!process.env[variable])throw Error('Falta '+variable);
  return ort.InferenceSession.create(await fs.readFile(process.env[variable]),{executionProviders:['wasm']});
}
const pose=await open('DOGSENSE_POSE_ONNX');
try{
  const result=await pose.run({[pose.inputNames[0]]:new ort.Tensor('float32',new Float32Array(3*256*256),[1,3,256,256])});
  assert.deepEqual(result.simcc_x.dims,[1,17,512]);assert.deepEqual(result.simcc_y.dims,[1,17,512]);
  console.log('RTMPose: 17 puntos, salida válida.');
}finally{await pose.release();}
const audio=await open('DOGSENSE_YAMNET_ONNX');
try{
  const features=DogSenseAudioFeatures.features(new Float32Array(15600));
  const result=await audio.run({[audio.inputNames[0]]:new ort.Tensor('float32',features,[1,96,64])});
  const scores=result[audio.outputNames[0]].data;
  assert.equal(scores.length,521);
  const best=Array.from(scores).reduce((a,v,i)=>v>scores[a]?i:a,0);
  assert.equal(best,494);
  console.log('YAMNet: 521 clases, silencio reconocido.');
}finally{await audio.release();}
