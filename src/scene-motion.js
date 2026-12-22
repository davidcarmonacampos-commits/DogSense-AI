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
    const shift=estimateSceneShift(old.pixels,pixels,width,height,old.boxes,small);
    return shift?{dx:shift.dx/sx,dy:shift.dy/sy,support:shift.support,from:old.time}:null;
  }
}
