// 从上传的 Spine 3.8 骨骼读取 IK、路径约束、网格变形、换装与绘制顺序。
// 仅构建时需要 Node 与依赖。原始 WebP 直接对应 atlas 内同名 PNG 页。
const R=require('@pixi-spine/runtime-3.8'),base=require('@pixi-spine/base'),fs=require('fs');
const path=require('node:path'),sharp=require('sharp'),zlib=require('node:zlib');
const src=path.join(__dirname,fs.readdirSync(__dirname).find(n=>n.endsWith('.skel')).slice(0,-5))
const atlas={};
for(const m of fs.readFileSync(src+'.atlas','utf8').replace(/\r/g,'').matchAll(/^(\S+)\n  rotate: (true|false)\n  xy: (\d+), (\d+)\n  size: (\d+), (\d+)\n  orig: (\d+), (\d+)\n  offset: (\d+), (\d+)/gm)){
 const [_,name,rot,...z]=m,[x,y,w,h,ow,oh,ox,oy]=z.map(Number);
 atlas[name]={name,rotate:rot==='true',x,y,width:w,height:h,originalWidth:ow,originalHeight:oh,offsetX:ox,offsetY:oy,u:x/736,v:y/736,u2:(x+(rot==='true'?h:w))/736,v2:(y+(rot==='true'?w:h))/736};
}
base.settings.yDown=false;
const loader=new R.AtlasAttachmentLoader({findRegion:name=>atlas[name]});
const d=new R.SkeletonBinary(loader).readSkeletonData(new Uint8Array(fs.readFileSync(src+'.skel')));
const s=new R.Skeleton(d);
// Move 原动作带有闭眼附件。只取 Relax 睁眼帧的局部骨骼和网格，仍由行走的头部带动。
const openEyes=new R.Skeleton(d);
d.findAnimation('Relax').apply(openEyes,0,.25,false,[],1,base.MixBlend.setup,base.MixDirection.mixIn);
const eyePart=/^F_[LR]_(Eye|Brow)/;
const eyeBones=openEyes.bones.filter(b=>eyePart.test(b.data.name));
const eyeSlots=openEyes.slots.filter(p=>eyePart.test(p.data.name));
function openWalkingEyes(){
  for(const source of eyeBones){
    const dest=s.bones[source.data.index];
    for(const key of ['x','y','rotation','scaleX','scaleY','shearX','shearY'])dest[key]=source[key];
  }
  for(const source of eyeSlots){
    const dest=s.slots[source.data.index];
    dest.setAttachment(source.attachment);
    dest.color.setFromColor(source.color);
    dest.deform.length=source.deform.length;
    for(let i=0;i<source.deform.length;i++)dest.deform[i]=source.deform[i];
  }
}
function set(name,t){
  s.setToSetupPose();
  d.findAnimation(name).apply(s,0,t,false,[],1,base.MixBlend.setup,base.MixDirection.mixIn);
  // 头部与肩膀反向轻倾，避免贴边时视线跟着身体一起偏转。
  const tilt=name==='Relax'?Math.sin(t*Math.PI):5*Math.min(1,t/.55);
  if(name==='Move')openWalkingEyes();
  else s.findBone('F_Head').rotation+=3+tilt;
  s.updateWorldTransform();
  if(skin&&name==='Interact'){
    // 手腕向脸侧抬起，露出衬衫正中的领结或领带。前臂挂件以新的腕点为终点。
    const wrist=s.findBone('F_R_Hand');
    const u=Math.min(1,Math.max(0,(t-.20)/.35));
    const k=u*u*(3-2*u);
    wrist.matrix.tx+=k*22;wrist.matrix.ty+=k*13;
  }
}
const out=Buffer.alloc(32*1024*1024);
let pos=0,skin=null;
function byte(v){out.writeUInt8(v,pos++)}
function word(v){out.writeUInt16LE(v,pos);pos+=2}
function short(v){out.writeInt16LE(Math.round(v*32),pos);pos+=2}
function uv(region,u,v,mesh){
  const r=region;
  const x=mesh ? u*r.originalWidth-r.offsetX : u*r.width;
  const y=mesh ? v*r.originalHeight-(r.originalHeight-r.offsetY-r.height) : v*r.height;
  return r.rotate?[r.x+y,r.y+r.width-x]:[r.x+x,r.y+y];
}
function piece(slot){
  const a=slot.attachment;
  if(!a||![0,2,6].includes(a.type)||slot.color.a<=.001||!slot.bone.active)return;
  const mesh=a.type===2,cut=a.type===6;
  const xy=new Float32Array(a.worldVerticesLength||8);
  if(a.type===0){
    a.updateOffset();a.computeWorldVertices(slot.bone,xy,0,2);
  }else a.computeWorldVertices(slot,0,xy.length,xy,0,2);
  const uvs=mesh?a.regionUVs:[0,1,0,0,1,0,1,1];
  const indices=cut?[]:mesh?a.triangles:[0,1,2,0,2,3];
  return {xy,uvs,cut,mesh,indices,r:a.region,alpha:slot.color.a*(a.color?.a??1)};
}
function emit(item){
  const {xy,uvs,cut,mesh,indices,r,alpha}=item;
  byte((cut?1:0)|(item.full?4:0));
  byte(Math.min(255,Math.round(255*alpha)));word(xy.length/2);word(indices.length);
  for(let i=0;i<xy.length;i+=2){
    const [u,v]=cut?[0,0]:uv(r,uvs[i],uvs[i+1],mesh);
    short(xy[i]);short(xy[i+1]);short(u/2);short(v/2);
  }
  for(const i of indices)byte(i);
}
function frame(name,t){
  set(name,t);
  const at=pos;word(0);
  let count=0,stop=null,last=0;
  for(const slot of s.drawOrder){
    if(!slot.data.name.startsWith('F_'))continue;
    const key=slot.data.name;
    const full=/^F_(Tail$|(?:[LR]_)?(?:Dress|Bow_Back|Shoes|Calf|Leg))/.test(key);
    // 同一插槽可派生多个部件（例如一对发结）。不能靠绘制顺序或纹理坐标区分左右。
    const pieces=skin?skin.replace(key,name,t):['original'];
    if(pieces.length>8||slot.data.index>=8191)throw Error('部件编号超出范围');
    for(const [sub,entry] of pieces.entries()){
      const a=entry==='original'?piece(slot):entry;
      if(!a)continue;
      if(entry==='original')a.full=full;
      if(a.cut)stop=slot.attachment.endSlot.name;
      if(a.xy.length>512||a.cut&&![26,30].includes(a.xy.length))throw Error('网格超出绘制范围');
      word(1+slot.data.index*8+sub);
      last=pos;emit(a);count++;
    }
    // 即使最后一个眼部图层不可见，也要结束眼睑遮罩。
    if(stop===slot.data.name){out[last]|=2;stop=null;}
  }
  out.writeUInt16LE(count,at);
}
async function bake(style){
  pos=0;
  const image=fs.readFileSync(src+'.webp');
  const {data,info}=await sharp(image).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  if(info.width!==736||info.height!==736||d.version!=='3.8.99')throw Error('本构建脚本针对随附的 3.8.99 贴图');
  skin=style==='collab'?null:await require('./wardrobe.cjs')(style,s,image);
  const p=skin?skin.texture:data;

  for(let i=0;i<p.length;i+=4){
    const a=p[i+3]/255,r=p[i];p[i]=Math.round(p[i+2]*a);p[i+1]=Math.round(p[i+1]*a);p[i+2]=Math.round(r*a);
  }
  word(0xb019); // 内置动作含稳定部件编号
  word(skin?.width??info.width);word(skin?.height??info.height);p.copy(out,pos);pos+=p.length;
  word(72);
  for(let i=0;i<72;i++)frame('Relax',i/18);
  word(28);
  for(let i=0;i<28;i++)frame('Interact',i/20);
  const move=d.findAnimation('Move');
  const count=Math.ceil(move.duration*30);
  word(Math.round(move.duration*1000));word(count);
  for(let i=0;i<count;i++)frame(move.name,i*move.duration/count);
  const packed=zlib.gzipSync(out.subarray(0,pos),{level:9});
  fs.writeFileSync(path.join(__dirname,style+'.motion'),packed);
  console.log('Spine',d.version,'bones',d.bones.length,'slots',d.slots.length,'raw',pos,style,'compressed',packed.length);
}
async function run(){
  for(const name of ['collab','school','casual'])await bake(name);
}
run().catch(error=>{console.error(error);process.exitCode=1});
