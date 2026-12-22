// YOLOX grid decoding follows the Apache-2.0 Megvii YOLOX ONNX demo.
export function boxIou(a,b){
  const n=Math.max(0,Math.min(a[0]+a[2],b[0]+b[2])-Math.max(a[0],b[0]))*
    Math.max(0,Math.min(a[1]+a[3],b[1]+b[3])-Math.max(a[1],b[1]));
  const u=a[2]*a[3]+b[2]*b[3]-n;return u>0?n/u:0;
}
export function decodeYoloX(data,{size=640,threshold=.23,limit=30}={}){
  const expected=[8,16,32].reduce((n,s)=>n+(size/s)**2,0);
  if(data.length!==expected*85)throw Error('Salida YOLOX inesperada.');
  const found=[];let offset=0;
  for(const stride of [8,16,32]){
    const side=size/stride;
    for(let y=0;y<side;y++)for(let x=0;x<side;x++,offset+=85){
      const objectness=data[offset+4];
      if(!Number.isFinite(objectness)||objectness<threshold)continue;
      let best=0;
      for(let k=1;k<80;k++)if(data[offset+5+k]>data[offset+5+best])best=k;
      // A dog can be the second class on a small or partially visible box.
      // Admit close alternatives for temporal confirmation, while rejecting
      // boxes dominated by a different class.
      let cls=best;
      if(best!==0&&best!==16){
        if(data[offset+5+16]*1.3<data[offset+5+best])continue;
        cls=16;
      }else if(best===0&&data[offset+5+16]>data[offset+5]*.85){
        cls=16;
      }
      const score=objectness*data[offset+5+cls];
      if(!Number.isFinite(score)||score<threshold)continue;
      const cx=(data[offset]+x)*stride,cy=(data[offset+1]+y)*stride;
      const w=Math.exp(Math.min(12,data[offset+2]))*stride,h=Math.exp(Math.min(12,data[offset+3]))*stride;
      if(![cx,cy,w,h].every(Number.isFinite)||w<=0||h<=0)continue;
      found.push({class:cls===16?'dog':'person',score,bbox:[cx-w/2,cy-h/2,w,h]});
    }
  }
  const kept=[];
  for(const d of found.sort((a,b)=>b.score-a.score)){
    if(!kept.some(k=>k.class===d.class&&boxIou(k.bbox,d.bbox)>.45))kept.push(d);
    if(kept.length>=limit)break;
  }
  return kept;
}
