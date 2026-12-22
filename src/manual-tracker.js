// Local image matching for a user-selected region. A match does not establish identity.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function grayPixels(rgba){
  const out=new Float32Array(rgba.length/4);
  for(let i=0;i<out.length;i++)out[i]=.299*rgba[4*i]+.587*rgba[4*i+1]+.114*rgba[4*i+2];
  return out;
}
function patch(image,width,height,box,n=12){
  const [x,y,w,h]=box,out=new Float32Array(n*n);
  let sum=0;
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const xx=clamp(Math.round(x+(i+.5)*w/n),0,width-1),yy=clamp(Math.round(y+(j+.5)*h/n),0,height-1);
    const v=image[yy*width+xx];out[j*n+i]=v;sum+=v;
  }
  const mean=sum/out.length;let energy=0;
  for(let i=0;i<out.length;i++){out[i]-=mean;energy+=out[i]*out[i];}
  return {values:out,energy};
}
function similarity(a,b){
  if(a.energy< a.values.length*16||b.energy<b.values.length*16)return -1;
  let dot=0;for(let i=0;i<a.values.length;i++)dot+=a.values[i]*b.values[i];
  return dot/Math.sqrt(a.energy*b.energy);
}
export class ManualTracker{
  constructor(){this.box=null;this.template=null;this.time=0;}
  seed(image,width,height,box,time){
    this.box=box.slice();this.time=time;this.template=patch(image,width,height,box);
    return this.template.energy>=this.template.values.length*16;
  }
  update(image,width,height,time){
    if(!this.box||!this.template||time<this.time||time-this.time>3)return null;
    if(time===this.time)return {box:this.box.slice(),similarity:1};
    const [x,y,w,h]=this.box,cx=x+w/2,cy=y+h/2;
    const radius=Math.min(40,Math.max(8,Math.ceil(Math.max(w,h)*1.25)));
    const tv=this.template.values,indices=[];
    let tsum=0,tsq=0;
    for(let j=1;j<12;j+=2)for(let i=1;i<12;i+=2){
      const k=j*12+i;indices.push([i,j,tv[k]]);tsum+=tv[k];tsq+=tv[k]*tv[k];
    }
    const tn=indices.length,te=tsq-tsum*tsum/tn;
    let best=null;
    const consider=(xx,yy,ww,hh)=>{
      if(xx<0||yy<0||xx+ww>width||yy+hh>height||ww<5||hh<5)return;
      let sum=0,sq=0,dot=0;
      for(const [i,j,t] of indices){
        const px=clamp(Math.round(xx+(i+.5)*ww/12),0,width-1);
        const py=clamp(Math.round(yy+(j+.5)*hh/12),0,height-1),v=image[py*width+px];
        sum+=v;sq+=v*v;dot+=v*t;
      }
      const energy=sq-sum*sum/tn;
      const score=energy>tn*16&&te>tn*16?(dot-sum*tsum/tn)/Math.sqrt(energy*te):-1;
      if(!best||score>best.score)best={box:[xx,yy,ww,hh],score};
    };
    for(const scale of [1,.8,1.25]){
      const ww=w*scale,hh=h*scale;
      for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++)
        consider(cx+dx-ww/2,cy+dy-hh/2,ww,hh);
    }
    if(!best)return null;
    const p=patch(image,width,height,best.box);
    best.score=similarity(this.template,p);best.patch=p;
    if(best.score<.60)return null;
    this.box=best.box;this.time=time;
    if(best.score>.78){
      const a=this.template.values,b=best.patch.values;
      let energy=0;for(let i=0;i<a.length;i++){a[i]=.85*a[i]+.15*b[i];energy+=a[i]*a[i];}
      this.template.energy=energy;
    }
    return {box:best.box,similarity:best.score};
  }
}
