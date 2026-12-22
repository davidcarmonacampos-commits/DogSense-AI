// Estimate a common translation from textured background patches. Reject scenes
// with too little evidence or inconsistent motion (cuts, rotation, zoom, etc.).
const median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)];
const inside=(x,y,b,m=3)=>x>=b[0]-m&&y>=b[1]-m&&x<=b[0]+b[2]+m&&y<=b[1]+b[3]+m;
function patchValues(p,w,x,y,r=2){
  const v=[];let sum=0,sq=0;
  for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++){
    const a=p[(y+j)*w+x+i];v.push(a);sum+=a;sq+=a*a;
  }
  const mean=sum/v.length,energy=sq-sum*mean;
  return {v:v.map(a=>a-mean),energy};
}
function match(a,p,w,x,y,rad){
  const options=[];
  for(let dy=-rad;dy<=rad;dy++)for(let dx=-rad;dx<=rad;dx++){
    const b=patchValues(p,w,x+dx,y+dy);
    if(b.energy<100)continue;
    let dot=0;for(let i=0;i<a.v.length;i++)dot+=a.v[i]*b.v[i];
    options.push({dx,dy,score:dot/Math.sqrt(a.energy*b.energy)});
  }
  options.sort((a,b)=>b.score-a.score);
  const best=options[0];
  if(!best||best.score<.78)return null;
  const alternative=options.find(q=>Math.abs(q.dx-best.dx)>2||Math.abs(q.dy-best.dy)>2);
  if(alternative&&best.score-alternative.score<.035)return null;
  return best;
}
export function estimateSceneShift(a,b,width,height,oldBoxes=[],newBoxes=[]){
  const rad=6,pad=rad+3,points=[];
  if(!a||!b||width<40||height<30||a.length!==width*height||b.length!==a.length)return null;
  for(const fy of [.18,.39,.61,.82])for(const fx of [.12,.27,.42,.58,.73,.88]){
    const x=Math.round(fx*width),y=Math.round(fy*height);
    if(x<pad||y<pad||x>=width-pad||y>=height-pad||oldBoxes.some(b=>inside(x,y,b,4)))continue;
    const p=patchValues(a,width,x,y);if(p.energy<100)continue;
    const m=match(p,b,width,x,y,rad);
    if(m&&!newBoxes.some(b=>inside(x+m.dx,y+m.dy,b,4)))points.push({...m,x,y});
  }
  if(points.length<5)return null;
  let cluster=[];
  for(const p of points){
    const c=points.filter(q=>Math.hypot(p.dx-q.dx,p.dy-q.dy)<=1.5);
    if(c.length>cluster.length)cluster=c;
  }
  if(cluster.length<5||cluster.length<points.length*.6||
    new Set(cluster.map(p=>Math.round(p.x/width*5))).size<2||
    new Set(cluster.map(p=>Math.round(p.y/height*4))).size<2)return null;
  return {dx:median(cluster.map(p=>p.dx)),dy:median(cluster.map(p=>p.dy)),support:cluster.length};
}

// Map a point from the previous image into the current image. Older reports
// contain translation only, so they remain readable.
export function mapScenePoint(p,shift){
  if(shift?.matrix){
    const [a,b,c,d,tx,ty]=shift.matrix;
    return {x:a*p.x+c*p.y+tx,y:b*p.x+d*p.y+ty};
  }
  return {x:p.x+(shift?.dx||0),y:p.y+(shift?.dy||0)};
}
function halfImage(p,w,h){
  const width=Math.floor(w/2),height=Math.floor(h/2),pixels=new Float32Array(width*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=2*y*w+2*x;
    pixels[y*width+x]=(p[i]+p[i+1]+p[i+w]+p[i+w+1])/4;
  }
  return {pixels,width,height};
}
function localMatch(a,b,x,y,cx,cy,radius){
  const pad=2;
  if(x<pad||y<pad||x>=a.width-pad||y>=a.height-pad)return null;
  const ref=patchValues(a.pixels,a.width,x,y,pad);
  if(ref.energy<100)return null;
  let best=null,second=-Infinity;
  const found=[];
  for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++){
    const xx=cx+dx,yy=cy+dy;
    if(xx<pad||yy<pad||xx>=b.width-pad||yy>=b.height-pad)continue;
    const v=patchValues(b.pixels,b.width,xx,yy,pad);
    if(v.energy<100)continue;
    let dot=0;for(let i=0;i<ref.v.length;i++)dot+=ref.v[i]*v.v[i];
    const score=dot/Math.sqrt(ref.energy*v.energy);
    found.push({x:xx,y:yy,score});
    if(!best||score>best.score)best=found.at(-1);
  }
  if(!best)return null;
  for(const q of found)if(Math.hypot(q.x-best.x,q.y-best.y)>2)second=Math.max(second,q.score);
  return {...best,margin:best.score-second};
}
function similarityFromPair(p,q){
  const x=q.x-p.x,y=q.y-p.y,u=q.u-p.u,v=q.v-p.v,s=x*x+y*y;
  if(s<100)return null;
  const a=(u*x+v*y)/s,b=(v*x-u*y)/s;
  if(Math.hypot(a,b)<.72||Math.hypot(a,b)>1.38||Math.abs(Math.atan2(b,a))>.48)return null;
  return {a,b,tx:p.u-a*p.x+b*p.y,ty:p.v-b*p.x-a*p.y};
}
function residual(p,m){return Math.hypot(m.a*p.x-m.b*p.y+m.tx-p.u,m.b*p.x+m.a*p.y+m.ty-p.v);}
function fitSimilarity(points){
  const n=points.length;
  const mean=k=>points.reduce((s,p)=>s+p[k],0)/n;
  const x=mean('x'),y=mean('y'),u=mean('u'),v=mean('v');
  let den=0,re=0,im=0;
  for(const p of points){
    const dx=p.x-x,dy=p.y-y,du=p.u-u,dv=p.v-v;
    den+=dx*dx+dy*dy;re+=dx*du+dy*dv;im+=dx*dv-dy*du;
  }
  if(den<100)return null;
  const a=re/den,b=im/den;
  return {a,b,tx:u-a*x+b*y,ty:v-b*x-a*y};
}
// Coarse-to-fine background matching permits moderate pan, roll and zoom.
// The consensus is deliberately rejected on cuts and poorly spread features.
export function estimateSceneTransform(a,b,width,height,oldBoxes=[],newBoxes=[]){
  if(!a||!b||width<80||height<64||a.length!==width*height||b.length!==a.length)return null;
  const first=[{pixels:a,width,height}],second=[{pixels:b,width,height}];
  for(let i=0;i<2;i++){
    const f=first.at(-1),s=second.at(-1);
    first.push(halfImage(f.pixels,f.width,f.height));second.push(halfImage(s.pixels,s.width,s.height));
  }
  const points=[];
  for(const fy of [.12,.27,.42,.58,.73,.88])for(const fx of [.10,.23,.36,.50,.64,.77,.90]){
    const x=Math.round(fx*width),y=Math.round(fy*height);
    if(oldBoxes.some(box=>inside(x,y,box,5)))continue;
    let pos=null,match=null;
    for(let level=2;level>=0;level--){
      const factor=2**level,px=Math.round(x/factor),py=Math.round(y/factor);
      const cx=pos?Math.round(pos.x*2):px,cy=pos?Math.round(pos.y*2):py;
      match=localMatch(first[level],second[level],px,py,cx,cy,level===2?5:2);
      if(!match)break;
      pos=match;
    }
    if(!match||match.score<.80||match.margin<.025||newBoxes.some(box=>inside(match.x,match.y,box,5)))continue;
    points.push({x,y,u:match.x,v:match.y});
  }
  if(points.length<7)return null;
  let best=[];
  for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++){
    const m=similarityFromPair(points[i],points[j]);if(!m)continue;
    const inliers=points.filter(p=>residual(p,m)<=2);
    if(inliers.length>best.length)best=inliers;
  }
  if(best.length<7||best.length<points.length*.55)return null;
  const model=fitSimilarity(best);
  if(!model||Math.hypot(model.a,model.b)<.72||Math.hypot(model.a,model.b)>1.38||
    Math.abs(Math.atan2(model.b,model.a))>.48)return null;
  best=points.filter(p=>residual(p,model)<=2);
  if(best.length<7||Math.max(...best.map(p=>p.x))-Math.min(...best.map(p=>p.x))<width*.35||
    Math.max(...best.map(p=>p.y))-Math.min(...best.map(p=>p.y))<height*.35)return null;
  const {a:aa,b:bb,tx,ty}=model,cx=width/2,cy=height/2;
  return {matrix:[aa,bb,-bb,aa,tx,ty],dx:aa*cx-bb*cy+tx-cx,dy:bb*cx+aa*cy+ty-cy,
    support:best.length};
}
export class SceneMotion{
  constructor(){this.previous=null;this.canvas=null;}
  update(source,time,boxes){
    const width=160,height=Math.max(32,Math.round(160*source.height/source.width));
    if(!this.canvas)this.canvas=document.createElement('canvas');
    const c=this.canvas;c.width=width;c.height=height;
    const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(source,0,0,width,height);
    const rgba=g.getImageData(0,0,width,height).data,pixels=new Float32Array(width*height);
    for(let i=0;i<pixels.length;i++)pixels[i]=.299*rgba[i*4]+.587*rgba[i*4+1]+.114*rgba[i*4+2];
    const sx=width/source.width,sy=height/source.height;
    const small=boxes.map(([x,y,w,h])=>[x*sx,y*sy,w*sx,h*sy]);
    const old=this.previous;this.previous={pixels,boxes:small,time,width,height};
    if(!old||old.width!==width||old.height!==height||time<=old.time||time-old.time>2.5)return null;
    const shift=estimateSceneTransform(old.pixels,pixels,width,height,old.boxes,small)||
      estimateSceneShift(old.pixels,pixels,width,height,old.boxes,small);
    if(!shift)return null;
    const result={dx:shift.dx/sx,dy:shift.dy/sy,support:shift.support,from:old.time};
    if(shift.matrix){
      const [a,b,c,d,tx,ty]=shift.matrix;
      result.matrix=[a,b*sx/sy,c*sy/sx,d,tx/sx,ty/sy];
    }
    return result;
  }
}
