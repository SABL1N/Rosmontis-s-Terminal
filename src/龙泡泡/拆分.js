// 由导出.py 装入随包的 3.8 解码器。禁用角色外的所有图层，保留网格、变形及原曲线。
const dragon = s => s.name.startsWith('F_BU_');
const selected = pt.slots.filter(dragon);
const lineage = new Set();
for(const bone of pt.bones)if(dragon(bone))lineage.add(bone);
for(const slot of selected)for(let b=slot.boneData;b;b=b.parent)lineage.add(b);
const bones=pt.bones.filter(b=>lineage.has(b));
const keep = b => lineage.has(b);
if(pt.ikConstraints.concat(pt.transformConstraints,pt.pathConstraints).some(c=>c.bones.some(keep)))
  throw Error('原始骨骼含有外部约束');
if(selected.length!==19)throw Error('图层数不匹配');
const properties=(o,fields)=>Object.fromEntries(fields.split(' ').map(k=>[k,o[k]]));
function hex(...v){return v.map(n=>Math.round(n*255).toString(16).padStart(2,'0')).join('')}
const attachments={};
const rig={skeleton:{spine:info.version,images:'./'},bones:bones.map(b=>({
 name:b.name,parent:b.parent?.name,...properties(b,'length x y rotation scaleX scaleY shearX shearY')
})),slots:selected.map(s=>({name:s.name,bone:s.boneData.name,attachment:s.attachmentName||undefined})),
skins:[{name:'default',attachments}],animations:{}};
// 仅打包龙泡泡的像素。在小图集上保留原始旋转与修边偏移。
const W=320,H=256, pixels=new Uint8ClampedArray(W*H*4);
let px=2,py=2,row=0;
let atlas='Dragon.png\nsize: '+W+','+H+'\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\n';
const pieces=selected.map(s=>pt.defaultSkin.getAttachment(s.index,s.name))
pieces.sort((a,b)=>height(b.region)-height(a.region));
function height(r){return r.rotate?r.width:r.height}
for(const a of pieces){
 const r=a.region,w=r.rotate?r.height:r.width,h=height(r);
 if(px+w+2>W){px=2;py+=row+4;row=0}
 if(py+h+2>H)throw Error('图集空间不足');
 for(let y=0;y<h;y++){
   const s=(r.x+r.page.w*(r.y+y))*4;
   pixels.set(r.page.data.subarray(s,s+4*w),4*((py+y)*W+px));
 }
 atlas+=a.name+'\n  rotate: '+r.rotate+'\n  xy: '+px+', '+py+'\n  size: '+r.width+', '+r.height+
  '\n  orig: '+r.originalWidth+', '+r.originalHeight+'\n  offset: '+r.offsetX+', '+r.offsetY+'\n  index: -1\n';
 px+=w+4;row=Math.max(row,h);
 let part;
 if(a.type===0)part={type:'region',...properties(a,'x y rotation scaleX scaleY width height')};
 else {
   if(a.type!==2)throw Error(a.name);
   const vertices=[];
   if(a.bones){
     let k=0,j=0;
     while(k<a.bones.length){
       let n=a.bones[k++];vertices.push(n);
       while(n--){const id=bones.indexOf(pt.bones[a.bones[k++]]);
          if(id<0)throw Error('未映射的权重骨骼');
          vertices.push(id,a.vertices[j++],a.vertices[j++],a.vertices[j++]);}
     }
   }else vertices.push(...a.vertices);
   part={type:'mesh',uvs:[...a.regionUVs],triangles:[...a.triangles],vertices,hull:a.hullLength/2,
         width:r.originalWidth,height:r.originalHeight};
 }
 attachments[a.name]={[a.name]:part};
}
const canvas=new OffscreenCanvas(W,H);
canvas.getContext('2d').putImageData(new ImageData(pixels,W,H),0,0);
const png=await canvas.convertToBlob();
// 3.8 运行库为三次贝塞尔保留 9 个等参采样点。取 t=.2、.8 解出两控制点。
function curve(t,j){
 const k=19*j,v=t.curves;
 if(!v||!v[k])return {};
 if(v[k]===1)return {curve:'stepped'};
 function pair(i){const u=v[k+3+i]-.008,w=v[k+15+i]-.512;
    return [(4*u-w)/1.44,(4*w-u)/1.44].map(x=>Math.round(x*1e6)/1e6)}
 const [curve,c3]=pair(0),[c2,c4]=pair(1);return {curve,c2,c3,c4};
}
for(const action of pt.animations){
 if(action.duration===0)continue;
 const slots={},channels={},deform={},drawOrder=[];
 for(const t of action.timelines){
   const slot=pt.slots[t.slotIndex],bone=pt.bones[t.boneIndex];
   const f=t.frames,kind=t.getPropertyId()>>>24;
   if(t.drawOrders){
     for(const [j,order] of t.drawOrders.entries()){
       const dest=(order||pt.slots.map(s=>s.index)).filter(n=>dragon(pt.slots[n]));
       drawOrder.push({time:f[j],offsets:selected.map((s,k)=>({slot:s.name,offset:dest.indexOf(s.index)-k})).filter(x=>x.offset)});
     }
     continue;
   }
   if(!keep(bone)&&!selected.includes(slot))continue;
   if(t.frameVertices){
     const mesh=t.attachment;
     const frames=[...f].map((time,j)=>{
       let vertices=Array.from(t.frameVertices[j],(v,i)=>v-(mesh.bones?0:mesh.vertices[i]));
       while(vertices.length&&vertices.at(-1)===0)vertices.pop();
       return {time,...curve(t,j),vertices:vertices.length?vertices:undefined};
     });
     (deform[slot.name]??={})[mesh.name]=frames;
     continue;
   }
   const key=['rotate','translate','scale','shear','attachment','color'][kind];
   const size=[2,3,3,3,1,5][kind];
   if(!key)throw Error('未支持的关键帧 '+kind);
   const keys=[];
   for(let i=0,j=0;i<f.length;i+=size,j++){
     const frame={time:f[i],...curve(t,j)};
     if(kind===0)frame.angle=f[i+1];
     else if(kind<4){frame.x=f[i+1];frame.y=f[i+2]}
     else if(kind===4)frame.name=t.attachmentNames[j]||null;
     else frame.color=hex(...f.slice(i+1,i+5));
     keys.push(frame);
   }
   const dest=bone?(channels[bone.name]??={}):(slots[slot.name]??={});
   dest[key]=keys;
 }
 rig.animations[action.name]={bones:channels,slots,deform:{default:deform},drawOrder};
}
// 同一个解码器重新导入拆分结果，对照原动作每帧所有可见顶点及颜色。
const clips=info.animations.filter(a=>a.seconds);
const reference=clips.map(a=>Array.from({length:Math.ceil(a.seconds*30)+1},(_,i)=>
  is(a.name,Math.min(i/30,a.seconds)).filter(p=>dragon(pt.slots[p.slotId-1])).map(p=>
    ({name:pt.slots[p.slotId-1].name,v:p.verts,tri:p.tri,c:p.color}))));
const json=JSON.stringify(rig);
const report=await ps([new File([json],'Dragon.json'),new File([atlas],'Dragon.atlas'),new File([png],'Dragon.png')]);
xs('default');
let maxError=0,frames=0,vertices=0;
for(const [a,clip] of clips.entries()){
 if(Math.abs(clip.seconds-pt.findAnimation(clip.name).duration)>.0001)throw Error('时长不一致 '+clip.name);
 for(const [j,original] of reference[a].entries()){
   const pose=is(clip.name,Math.min(j/30,clip.seconds));frames++;
   const key=clip.name+' '+j;
   if(original.length!==pose.length)throw Error('层数 '+key+' '+original.length+' '+pose.length);
   for(const [i,p] of pose.entries()){
     const r=original[i],name=pt.slots[p.slotId-1].name;
     if(r.name!==name||String(r.tri)!==String(p.tri)||String(r.c)!==String(p.color))throw Error('图层 '+key+' '+r.name+' '+name);
     for(let n=0;n<r.v.length;n+=4){
       const e=Math.hypot(r.v[n]-p.verts[n],r.v[n+1]-p.verts[n+1]);
       if(!(e<.04))throw Error('顶点误差 '+key+' '+name+' '+e);
       maxError=Math.max(maxError,e);vertices++;
     }
   }
 }
}
const to64=async b=>{const r=new FileReaderSync();return r.readAsDataURL(b).split(',')[1]};
// 生成桌面用的精简网格流。共用一个相机，位置、大小不因动作或表情变化。
// 保存原始 Spine 坐标，Y 轴在这里转换一次，与 ReadLocalFrame 的输入一致。
const clipsUsed=['Move','Relax','Interact'];
// 桌面纹理按三倍密度重建，保留原骨骼和 UV 边界。预乘后做三次插值，透明像素不会带入黑色。
// 独立 Spine 素材仍保留原图集分辨率。运行时再按实际窗口尺寸做覆盖采样。
const D=3,bytes=new Uint8Array(12*1024*1024),dv=new DataView(bytes.buffer);
let next=0;
function u16(n){dv.setUint16(next,n,true);next+=2}
function real(n){dv.setFloat32(next,n,true);next+=4}
u16(0x4443);u16(W*D);u16(H*D);
const weight=q=>{const x=Math.abs(q);return x<1?1-2.5*x*x+1.5*x*x*x:x<2?2-4*x+2.5*x*x-.5*x*x*x:0};
for(let j=0;j<H*D;j++)for(let i=0;i<W*D;i++){
 const tx=(i+.5)/D-.5,ty=(j+.5)/D-.5;
 let r=0,g=0,b=0,a=0;
 for(let y=Math.floor(ty)-1;y<=Math.floor(ty)+2;y++)for(let x=Math.floor(tx)-1;x<=Math.floor(tx)+2;x++){
  if(x<0||y<0||x>=W||y>=H)continue;
  const k=4*(x+y*W),q=weight(x-tx)*weight(y-ty)*pixels[k+3];
  a+=q;r+=q*pixels[k];g+=q*pixels[k+1];b+=q*pixels[k+2];
 }
 const alpha=Math.min(255,Math.max(0,Math.round((a-127.5)*1.12+127.5)));
 const mul=a>0?alpha/(a*255):0;
 for(const ch of [b,g,r])bytes[next++]=Math.max(0,Math.min(alpha,Math.round(ch*mul)));
 bytes[next++]=alpha;
}
const center=-106;
let half=0,lo=0,hi=0;
for(const name of clipsUsed){
 const duration=pt.findAnimation(name).duration;
 const count=Math.round(duration*120);
 u16(count);
 for(let i=0;i<count;i++){
   const parts=is(name,i/120);u16(parts.length);
   for(const p of parts){
     u16(p.slotId);bytes[next++]=p.flags;bytes.set(p.color,next);next+=4;
     const v=p.verts;u16(v.length/4);u16(p.tri.length);
     for(let j=0;j<v.length;j+=4){
       const x=v[j]-center,y=v[j+1];
       half=Math.max(half,Math.abs(x));lo=Math.min(lo,y);hi=Math.max(hi,y);
       real(x);real(-y);u16(Math.round(v[j+2]*D*8));u16(Math.round(v[j+3]*D*8));
     }
     for(const j of p.tri)u16(j);
   }
 }
}
real(half+3);real(lo-3);real(hi+3);
const stream=new Blob([bytes.subarray(0,next)]).stream().pipeThrough(new CompressionStream('gzip'));
const motion=await to64(await new Response(stream).blob());
return {json,atlas,png:await to64(png),motion,stats:{report,frames,vertices,maxError,half,lo,hi}};
