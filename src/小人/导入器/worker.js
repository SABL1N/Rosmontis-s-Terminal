import {AtlasAttachmentLoader,Skeleton,SkeletonJson,SkeletonBinary} from '@pixi-spine/runtime-3.8';
import {settings,MixBlend,MixDirection,BinaryInput} from '@pixi-spine/base';
import {unpack} from './pack.js';
import {preview} from './preview.js';
settings.yDown=false;
// 在动画运行库分配数组之前拦截异常的大数组。绘制顺序允许负偏移。
const readInt=BinaryInput.prototype.readInt;
BinaryInput.prototype.readInt=function(positive){
 const n=readInt.call(this,positive);
 if(positive&&(n< -4096||n>1048576))throw Error('骨骼数据长度或索引异常。');
 return n;
};
let rig,data,pages,skin,anchors;
// 部分基建模型带长尾或大型裙摆。仅给具备这些插槽的模型提供贴边裁减选项。
const lower=/^F_(Tail$|(?:[LR]_)?(?:Dress|Bow_Back|Shoes|Calf|Leg))/;
const fail=message=>{throw Error(message)};
async function open(files){
 const model=await unpack(files);
 const {rig:file,regions}=model;
 const loader=new AtlasAttachmentLoader({findRegion:name=>regions.get(name)});
 const binary=/\.skel$/i.test(file.name);
 let json,version;
 if(binary){
  const input=new BinaryInput(file.data);input.readString();version=input.readString();
 }else{
  json=JSON.parse(new TextDecoder().decode(file.data));version=json.skeleton?.spine;
 }
 if(!/^3\.8(?:\.|$)/.test(version)||version==='3.8.75')fail('该模型的 Spine 版本为 '+String(version||'未知').slice(0,24)+'。请使用 Spine 3.8 导出的素材（不含 3.8.75）。');
 try{data=binary?new SkeletonBinary(loader).readSkeletonData(file.data):new SkeletonJson(loader).readSkeletonData(json)}
 catch(e){fail('骨骼与图集无法配对，请检查版本和区域名称。'+String(e.message).slice(0,100))}
 if(!data.bones.length||data.bones.length>2048||data.slots.length>2048||data.animations.length>512)fail('骨骼、插槽或动画数量异常。');
 pages=[...new Set([...regions.values()].map(r=>r.page))];
 let y=0;for(const p of pages){p.y=y;y+=p.h}
 if(y>8191||y*Math.max(...pages.map(p=>p.w))>12*1024*1024)fail('图集拼合后超过可用尺寸。');
 skin=null;refKey="";extents.clear();
 const animations=data.animations.map(a=>({name:a.name,seconds:a.duration}));
 if(!animations.length||animations.some(a=>!Number.isFinite(a.seconds)||a.seconds<0||a.seconds>180))fail('没有可以播放的动作，或单段动作超过 180 秒。');
 return {name:file.name.replace(/\.[^.]+$/,''),version,animations,bones:data.bones.length,canTrim:data.slots.some(x=>lower.test(x.name)),skins:data.skins.map(a=>a.name),pages:model.pages};
}
function choose(name){
 if(skin===name)return;
 rig=new Skeleton(data);
 if(name)rig.setSkinByName(name);
 skin=name;anchors=new Map();
}
const quad=[0,1,2,0,2,3],uv=[0,1,0,0,1,0,1,1];
function pose(name,t,from){
 const animation=data.findAnimation(name);
 if(!animation)fail('未找到所选动作。');
 rig.setToSetupPose();
 if(from)data.findAnimation(from.name).apply(rig,0,from.time,false,[],1,MixBlend.setup,MixDirection.mixIn);
 animation.apply(rig,0,t,false,[],from?from.weight:1,from?MixBlend.replace:MixBlend.setup,MixDirection.mixIn);
 rig.updateWorldTransform();
 const parts=[];let maskEnd=null,total=0;
 for(const slot of rig.drawOrder){
  const a=slot.attachment;
  if(a&&[0,2,6].includes(a.type)&&slot.color.a>.001&&slot.bone.active){
   const mask=a.type===6,mesh=a.type===2,r=a.region,count=a.worldVerticesLength||8;
   if(count>8192||count%2||count<6||(total+=count)>70000)fail('网格顶点过多或顶点数量异常。');
   const xy=new Float32Array(count);
   if(a.type===0){a.updateOffset();a.computeWorldVertices(slot.bone,xy,0,2)}
   else a.computeWorldVertices(slot,0,count,xy,0,2);
   if(mask)maskEnd=a.endSlot;
   const uvs=mesh?a.regionUVs:uv,verts=new Float32Array(count*2);
   for(let i=0;i<count;i+=2){
    if(!Number.isFinite(xy[i]+xy[i+1]))fail('骨骼变换异常，请检查模型。');
    verts[2*i]=xy[i];verts[2*i+1]=xy[i+1];
    if(mask)continue;
    const x=mesh?uvs[i]*r.originalWidth-r.offsetX:uvs[i]*r.width;
    const y=mesh?uvs[i+1]*r.originalHeight-(r.originalHeight-r.offsetY-r.height):uvs[i+1]*r.height;
    verts[2*i+2]=r.x+(r.rotate?y:x);
    verts[2*i+3]=r.y+(r.rotate?r.width-x:y);
   }
   const tri=mask?[]:mesh?a.triangles:quad;
   if(tri.length>32000||tri.length%3)fail('网格三角形超出限制。');
   const color=['r','g','b','a'].map(k=>Math.max(0,Math.min(255,Math.round(255*slot.color[k]*(a.color?.[k]??1)))));
   parts.push({slotId:slot.data.index+1,verts,tri,page:r?.page,flags:mask?1:lower.test(slot.data.name)?4:0,color});
  }
  if(maskEnd&&maskEnd===slot.data){if(parts.length)parts.at(-1).flags|=2;maskEnd=null}
 }
 return parts;
}
function anchor(name){
 if(anchors.has(name))return anchors.get(name);
 const d=data.findAnimation(name).duration;
 let l=Infinity,r=-Infinity,top=-Infinity,bottom=Infinity;
 for(const f of [0,.12,.33,.58,.8,.96]){
  for(const {verts:v,flags,color} of pose(name,d*f)){
   if((flags&1)||color[3]<12)continue;
   for(let i=0;i<v.length;i+=4){
    l=Math.min(v[i],l);r=Math.max(v[i],r);top=Math.max(v[i+1],top);bottom=Math.min(v[i+1],bottom);
   }
  }
 }
 if(!(top>bottom&&r>l))fail('所选皮肤在该动作下没有可见图层，请换一个动作或皮肤。');
 // 以头部附近为旋转中心，保留动作本身的位移。
 const k=Math.min(380/(top-bottom),375/(r-l));
 const a={cx:(l+r)/2,cy:top-105/k,k};anchors.set(name,a);return a;
}
// 旧缓存的互动坐标以各自动作的范围归一化。换算到待机坐标，保持位移与比例。
function legacyMap(cfg){
 const base=anchor(cfg.actions[0]);
 return cfg.actions.slice(1).flatMap(name=>{
  if(!name||name===cfg.actions[0])return [1,0,0];
  const old=anchor(name);
  return [base.k/old.k,(old.cx-base.cx)*base.k,(base.cy-old.cy)*base.k];
 });
}
function at(cfg,name,t,from){
 const {cx,cy,k}=anchor(cfg.actions[0]),parts=pose(name,t,from);
 for(const {verts:v} of parts)for(let i=0;i<v.length;i+=4){
   v[i]=(v[i]-cx)*k;v[i+1]=(cy-v[i+1])*k;
 }
 return parts;
}
// 控制层只传动作的局部时间。对 1.6 的配置默认取完整时间轴。
function range(cfg,index){
 const name=cfg.actions[index],d=name?data.findAnimation(name).duration:0;
 const start=Math.min(d,Math.max(0,(cfg.starts?.[index]||0)/1000));
 const end=Math.min(d,cfg.ends?.[index]?cfg.ends[index]/1000:d);
 if(d&&end<=start)fail('动作结束时间需要大于起始时间。');
 return {name,start,end,d:end-start};
}
function sample(cfg,index,time){
 const r=range(cfg,index);
 return at(cfg,r.name,Math.min(r.end,r.start+Math.max(0,time)));
}
// 每个插槽都有稳定编号，使换图、绘制顺序和不同动作间的混合相互独立。
function sizeOf(parts){return 2+parts.reduce((s,p)=>s+11+3*p.verts.length+2*p.tri.length,0)}
function encodePose(parts){
 const bytes=new Uint8Array(sizeOf(parts)),dv=new DataView(bytes.buffer);
 let i=0;
 const u=n=>{dv.setUint16(i,n,true);i+=2};
 u(parts.length);
 for(const {slotId,verts:v,tri,page,flags,color} of parts){
  u(slotId);bytes[i++]=flags;bytes.set(color,i);i+=4;u(v.length/4);u(tri.length);
  for(let j=0;j<v.length;j+=4){
   dv.setFloat32(i,v[j],true);dv.setFloat32(i+4,v[j+1],true);i+=8;
   u(Math.round(Math.max(0,v[j+2])*8));u(Math.round(Math.max(0,v[j+3]+(page?.y||0))*8));
  }
  for(const j of tri)u(j);
 }
 return bytes;
}
// 桌面按需预取一小段，在原始 Spine 曲线上直接求值。逐段传送，不加载整条高帧率动作。
function segment({cfg,index,offset,total,amount}){
 const {name,d,start}=range(cfg,index);
 if(!name||![amount,total,offset].every(Number.isSafeInteger)||!(amount>=1&&amount<=12&&total>=1&&offset>=0&&offset<total))fail('动作段参数无效');
 const denom=cfg.loop[index]?total:Math.max(1,total-1);
 let n=0,len=2;
 const frames=[];
 for(;n<Math.min(amount,total-offset);n++){
  const b=encodePose(at(cfg,name,start+d*(offset+n)/denom));
  if(n&&len+b.length>490000)break;
  frames.push(b);len+=b.length;
 }
 const bytes=new Uint8Array(len);new DataView(bytes.buffer).setUint16(0,n,true);
 let j=2;
 for(const b of frames){bytes.set(b,j);j+=b.length}
 return bytes.buffer;
}
// 启动时可立即显示的基础网格，按各动作的时长和网格复杂度分配内存。
// 高刷新率使用 segment，不受这里的采样密度限制。
async function bake(cfg){
 const w=Math.max(...pages.map(p=>p.w)),h=pages.reduce((s,p)=>s+p.h,0);
 const rgba=new Uint8Array(w*h*4);
 for(const p of pages){
  const src=p.data;
  for(let y=0;y<p.h;y++)for(let x=0;x<p.w;x++){
   const s=(y*p.w+x)*4,j=((y+p.y)*w+x)*4,a=src[s+3]/255;
   rgba[j]=Math.round(src[s+2]*a);rgba[j+1]=Math.round(src[s+1]*a);
   rgba[j+2]=Math.round(src[s]*a);rgba[j+3]=src[s+3];
  }
 }
 const ranges=cfg.actions.map((_,i)=>range(cfg,i)),limit=32*1048576;
 const plan=ranges.map(({name,d,start},i)=>{
  if(!name)return {count:0,est:0};
  const est=Math.max(...[0,.27,.5,.76,.96].map(t=>sizeOf(at(cfg,name,start+d*t))));
  return {count:d?Math.ceil(d*30)+(cfg.loop[i]?0:1):1,est};
 });
 const ratio=Math.min(1,limit*.86/Math.max(1,plan.reduce((n,a)=>n+a.est*a.count,0)));
 for(let pass=0;pass<4;pass++){
  const chunks=[new Uint16Array([0x4d33,w,h]),rgba];
  let used=0;
  for(let i=0;i<3&&used<=limit;i++){
   const {name,d,start}=ranges[i];
   const count=name?Math.max(d>0?2:1,Math.floor(plan[i].count*ratio*Math.pow(.65,pass))):0;
   chunks.push(new Uint32Array([Math.round(d*1000),count]));
   for(let f=0;f<count&&used<=limit;f++){
    const t=d*f/(cfg.loop[i]?count:Math.max(1,count-1));
    const bytes=encodePose(at(cfg,name,start+t));
    used+=bytes.length;chunks.push(bytes);
   }
  }
  if(used<=limit)return new Response(new Blob(chunks).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
 }
 fail('动作网格超出缓存预算，请缩短片段或换用较简单的动作。');
}
function mixed(cfg,index,time,from){
 if(!from||from.weight>=1)return sample(cfg,index,time);
 const r=range(cfg,index),q=range(cfg,from.index);
 return at(cfg,r.name,r.start+Math.min(time,r.d),{name:q.name,time:q.start+Math.min(q.d,from.time),weight:from.weight});
}
// 对选段内所有可见网格取凸包，旋转任意角度后可直接求出外接框。
// 保存和实时求姿势仍沿用旧坐标系。仅在送到预览栅格器之前调整摄影范围。
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
function hull(points){
 if(points.length<3)return points;
 points.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 const top=[],bottom=[];
 function append(list,p){
  while(list.length>1&&cross(list.at(-2),list.at(-1),p)<=0)list.pop();
  list.push(p);
 }
 for(let i=0;i<points.length;i++){
  append(top,points[i]);append(bottom,points[points.length-1-i]);
 }
 top.pop();bottom.pop();return top.concat(bottom);
}
function collect(parts,points){
 for(const {verts:v,flags,color} of parts){
  if((flags&1)||!color[3])continue;
  for(let i=0;i<v.length;i+=4)points.push([v[i],v[i+1]]);
 }
}
let refKey='',reference=[],extents=new Map();
function measure(cfg){
 const key=JSON.stringify([cfg.skin,cfg.actions,cfg.starts,cfg.ends]);
 if(refKey===key)return reference;
 const combined=[];
 for(let i=0;i<3;i++){
  const {name,start,d}=range(cfg,i);if(!name)continue;
  const id=JSON.stringify([cfg.skin,cfg.actions[0],name,start,d]);
  if(!extents.has(id)){
   const n=d?Math.min(180,Math.max(16,Math.ceil(d*20))):1;
   let pts=[];
   for(let j=0;j<=n;j++){
    collect(at(cfg,name,start+d*j/n),pts);
    if(pts.length>5000)pts=hull(pts);
   }
   if(extents.size>=12)extents.delete(extents.keys().next().value);
   extents.set(id,hull(pts));
  }
  for(const p of extents.get(id))combined.push(p);
 }
 reference=hull(combined);refKey=key;return reference;
}
function framedPreview(m){
 const cfg=m.cfg;
 const outline=measure(cfg),pts=outline.slice(),parts=mixed(cfg,m.index,m.time,m.from);
 // 逐帧兜底，包含短暂出现的道具和混合姿势，首轮抽样无法预见的动作也不截断。
 collect(parts,pts);

 let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
 for(const [x,y] of pts){l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)}
 if(!Number.isFinite(l+r+t+b))fail('该选段没有可见图层。');
 const span=Math.max(1,r-l,b-t)*1.035,cx=(l+r)/2,cy=(t+b)/2;
 const k=480/span;
 for(const {verts:v} of parts)for(let i=0;i<v.length;i+=4){
  v[i]=(v[i]-cx)*k;v[i+1]=(v[i+1]-cy)*k+90;
 }
 const bitmap=preview(parts,{trim:cfg.whole===false&&cfg.trim});
 return {bitmap,outline,span,cx,cy};
}

onmessage=async({data:m})=>{
 try{
  let value;
  if(m.op==='open')value=await open(m.files);
  else{
   choose(m.cfg.skin);
   if(m.op==='legacyMap')value=legacyMap(m.cfg);
   else if(m.op==='bake')value=await bake(m.cfg);
   else if(m.op==='segment')value=segment(m);
   else if(m.op==='frame'&&m.framed)value=framedPreview(m);
   else value=preview(mixed(m.cfg,m.index,m.time,m.from),m.cfg);
  }
  postMessage({id:m.id,value},value instanceof ArrayBuffer?[value]:value instanceof ImageBitmap?[value]:value?.bitmap?[value.bitmap]:[]);
 }catch(e){postMessage({id:m.id,error:String(e.message||e).slice(0,220)})}
};
