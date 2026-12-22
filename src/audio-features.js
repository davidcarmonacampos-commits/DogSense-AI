/* Log-mel features for YAMNet. Based on TensorFlow YAMNet features.py and
   the Apache-2.0 audiojs/neural implementation. See README for attribution. */
(function(root){
  const N=512,WIN=400,HOP=160,FRAMES=96,BANDS=64,SPAN=15600;
  const hann=Float64Array.from({length:WIN},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/WIN));
  const reverse=new Uint16Array(N),cos=new Float64Array(N/2),sin=new Float64Array(N/2);
  for(let i=0;i<N;i++){let x=i,r=0;for(let j=0;j<9;j++){r=(r<<1)|(x&1);x>>=1;}reverse[i]=r;}
  for(let i=0;i<N/2;i++){cos[i]=Math.cos(2*Math.PI*i/N);sin[i]=-Math.sin(2*Math.PI*i/N);}
  const mel=f=>1127*Math.log(1+f/700),lo=mel(125),hi=mel(7500),edge=i=>lo+(hi-lo)*i/65;
  const banks=Array.from({length:BANDS},(_,m)=>{
    const a=edge(m),b=edge(m+1),c=edge(m+2),weights=new Float64Array(257);
    for(let k=1;k<=256;k++){const z=mel(k*16000/N);weights[k]=Math.max(0,Math.min((z-a)/(b-a),(c-z)/(c-b)));}
    return weights;
  });
  function features(samples){
    const out=new Float32Array(FRAMES*BANDS),re=new Float64Array(N),im=new Float64Array(N),mag=new Float64Array(257);
    for(let frame=0;frame<FRAMES;frame++){
      re.fill(0);im.fill(0);
      for(let j=0;j<WIN;j++)re[reverse[j]]=(samples[frame*HOP+j]||0)*hann[j];
      for(let size=2;size<=N;size*=2){
        const half=size/2,step=N/size;
        for(let base=0;base<N;base+=size)for(let k=0;k<half;k++){
          const a=base+k,b=a+half,c=cos[k*step],s=sin[k*step];
          const tr=re[b]*c-im[b]*s,ti=re[b]*s+im[b]*c;
          re[b]=re[a]-tr;im[b]=im[a]-ti;re[a]+=tr;im[a]+=ti;
        }
      }
      for(let k=0;k<=256;k++)mag[k]=Math.hypot(re[k],im[k]);
      for(let m=0;m<BANDS;m++){
        let sum=0;const w=banks[m];
        for(let k=1;k<=256;k++)sum+=w[k]*mag[k];
        out[frame*BANDS+m]=Math.log(sum+.001);
      }
    }
    return out;
  }
  root.DogSenseAudioFeatures={features,SPAN};
})(globalThis);
