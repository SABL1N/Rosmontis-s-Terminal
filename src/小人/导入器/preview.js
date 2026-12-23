// 全身与三个贴边视图共用一次三角形遍历。裁剪版只额外做一次像素混合。
const size=288,scale=size/480,half=size/2,top=150*scale,bottom=size-top;
function surface(w){
 const canvas=new OffscreenCanvas(w,size),ctx=canvas.getContext('2d');
 return {canvas,ctx,frame:ctx.createImageData(w,size)};
}
const full=surface(size),both=surface(size*2);
function inside(v,x,y){
 let yes=false;
 for(let i=0,j=v.length-4;i<v.length;j=i,i+=4){
  const a=v[i+1],b=v[j+1];
  if((a>y)!==(b>y)&&x<(v[j]-v[i])*(y-a)/(b-a)+v[i])yes=!yes;
 }
 return yes;
}
function blend(buf,to,r,g,b,alpha){
 if(alpha===1||buf[to+3]===0){
  buf[to]=r;buf[to+1]=g;buf[to+2]=b;buf[to+3]=255*alpha;return;
 }
 const remain=buf[to+3]/255*(1-alpha),sum=alpha+remain,w=alpha/sum;
 buf[to]+=(r-buf[to])*w;buf[to+1]+=(g-buf[to+1])*w;buf[to+2]+=(b-buf[to+2])*w;
 buf[to+3]=255*sum;
}
export function preview(parts,cfg){
 const trim=cfg.trim&&parts.some(p=>p.flags&4);
 const {canvas,ctx,frame}=trim?both:full;
 const buf=frame.data,stride=canvas.width;buf.fill(0);let mask=null;
 for(const {verts:v,tri,page,flags,color} of parts){
  // 顶点由当前预览帧独占，纹理坐标仍为原图像素。
  for(let i=0;i<v.length;i+=4){v[i]*=scale;v[i+1]*=scale}
  if(flags&1){mask=flags&2?null:v;continue}
  const src=page.data,w=page.w,h=page.h,copy=trim&&!(flags&4);
  const cr=color[0]/255,cg=color[1]/255,cb=color[2]/255,ca=color[3]/65025;
  for(let i=0;i<tri.length;i+=3){
   const a=tri[i]*4,b=tri[i+1]*4,c=tri[i+2]*4;
   const x0=v[a],y0=v[a+1],dx=v[b]-x0,dy=v[b+1]-y0,ex=v[c]-x0,ey=v[c+1]-y0,det=dx*ey-dy*ex;
   if(Math.abs(det)<.00001)continue;
   const l=Math.max(-half,Math.floor(Math.min(x0,v[b],v[c]))),r=Math.min(half,Math.ceil(Math.max(x0,v[b],v[c])));
   const t=Math.max(-top,Math.floor(Math.min(y0,v[b+1],v[c+1]))),bt=Math.min(bottom,Math.ceil(Math.max(y0,v[b+1],v[c+1])));
   const ux=ey/det,zx=-dy/det,uy=-ex/det,zy=dx/det;
   for(let y=t;y<bt;y++)for(let x=l;x<r;x++){
    const u=(x+.5-x0)*ux+(y+.5-y0)*uy,z=(x+.5-x0)*zx+(y+.5-y0)*zy;
    if(u<0||z<0||z+u>1||mask&&!inside(mask,x+.5,y+.5))continue;
    const ix=Math.floor(v[a+2]*(1-u-z)+v[b+2]*u+v[c+2]*z),iy=Math.floor(v[a+3]*(1-u-z)+v[b+3]*u+v[c+3]*z);
    if(ix<0||ix>=w||iy<0||iy>=h)continue;
    const from=(iy*w+ix)*4,to=((y+top)*stride+x+half)*4,alpha=src[from+3]*ca;
    if(!alpha)continue;
    const red=src[from]*cr,green=src[from+1]*cg,blue=src[from+2]*cb;
    blend(buf,to,red,green,blue,alpha);
    if(copy)blend(buf,to+size*4,red,green,blue,alpha);
   }
  }
  if(flags&2)mask=null;
 }
 ctx.putImageData(frame,0,0);
 return canvas.transferToImageBitmap();
}
