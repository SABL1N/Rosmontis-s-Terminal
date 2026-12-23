// 将用户提供的黍 Spine 3.8.99 文件的原互动保留在独立动作中。
// node smile.cjs 使用原素材目录，生成的三个文件输出到当前目录下的 shu。
const {atlas,R,base,d,bin,anim,table,src}=require('./rig.cjs');
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const dest=path.join(process.argv[3]||'shu','Shu_Smile');
assert(d.version==='3.8.99' && d.bones.length===321 && anim.Default && anim.Interact);
const change={},attach={};
function keys(b,k,frames){
 assert(d.findBone(b),b);change[b+'#'+k]=frames;
}
const rot=(b,...f)=>keys(b,0,f), pos=(b,...f)=>keys(b,1,f),scale=(b,...f)=>keys(b,2,f);
// 0–15 帧视线先到，头跟着转，17–40 帧合眼，再睁开。30 帧时间轴，Spine 曲线连续插值。
const front=[[0,0],[3,0],[12,1],[16,1],[26,1.05],[40,1.02],[48,1],[61,0]];
const move=(name,x,y)=>pos(name,...front.map(([t,w])=>[t,w*x,w*y]));
rot('F_Head',[0,0],[6,-1.5],[14,1.6],[18,1.1],[27,6.8],[35,5.9],[41,5.2],[49,1.8],[57,-.55],[64,0]);
pos('F_Head2',[0,0,0],[3,0,0],[12,-14,4],[16,-14,3],[21,-15,-3],[28,-15,2.7],[37,-14.4,1.9],[47,-14,3.8],[61,0,0]);
rot('F_Chest',[0,0],[8,.7],[15,.3],[22,-1.9],[29,-1.05],[40,-1.15],[50,.35],[63,0]);
pos('F_Chest',[0,0,0],[11,2.2,0],[20,-1.2,0],[27,2.65,0],[37,1,0],[47,2,0],[62,0,0]);
pos('F_Hip',[0,0,0],[12,-1,1.4],[21,-1.7,-1.85],[28,-1.8,.9],[39,-1,.25],[49,-.8,1],[62,0,0]);
rot('F_R_Arm',[0,0],[14,.9],[24,-2.5],[32,-.9],[45,-1.1],[60,0]);
rot('F_L_Arm',[0,0],[13,1.2],[23,4],[34,2.5],[47,1.8],[61,0]);
for(const [side,v] of [['L',-1],['R',1]]){
 const stem='F_'+side+'_',eye=stem+'Eye_',p=v<0;
 move(eye+'All',p?-8.2:-5.8,1.15);
 move(stem+'Eyeblow_All',p?-8.2:-5.8,1.15);
 scale(eye+'All',...front.map(([t,w])=>[t,w*(p?-.07:.27),0]));
 pos(stem+'Eyeball',[0,0,0],[2,0,0],[6,p?-5.6:-2.8,.45],[13,p?-5.1:-2.3,.7],[16,p?-5.1:-2.3,.65],[19,-3,-3],[38,-3,-3],[42,p?-5.1:-2.3,.8],[51,p?-5.1:-2.3,.4],[58,0,0]);
 scale(stem+'Eyelash',[0,0,0],[12,0,.06],[16,0,.01],[19,0,-1],[39,0,-1],[43,0,.055],[48,0,0],[64,0,0]);
 pos(stem+'Eyeblow',[0,0,0],[11,0,2.5],[16,0,1.9],[21,0,-.6],[28,0,.8],[39,0,.2],[44,0,1.5],[59,0,0]);
 rot(stem+'Eyeblow',[0,0],[10,-v*2],[16,0],[24,v*5],[39,v*3.5],[49,-v],[60,0]);
 attach[eye+'4']=[[0,eye+'4'],[18,eye+'3'],[41,eye+'4']];
 attach[eye+'1']=[[0,eye+'1'],[18,null],[41,eye+'1']];
}
// 拉出柔和的向上弧度，避免换成说话口型。
move('F_Mouth',-6.45,-.55);
scale('F_Mouth',[0,0,0],[12,.04,.18],[16,.08,.5],[23,.43,1.01],[29,.38,.95],[37,.37,.91],[44,.23,.68],[51,.14,.26],[62,0,0]);
for (const [b,factor,delay] of [['F_L_Earring',-1.3,2],['F_L_Earring2',-.66,4],['F_L_Hair_Superlong',-.42,4],['F_R_Hair_Long',-.55,2],['F_R_Hair_Long2',-.36,3],['F_Hair',-.33,2],['F_Tail_1',.65,0],['F_Tail_3',.42,3],['F_Tail_6',.54,5],['F_Tail_8',.65,7],['F_L_Ear',.66,0],['F_R_Ear',-.62,1]]){
 const vals=[[0,0],[7,1.4],[13,-1.3],[18,0],[25,5.4],[32,2.1],[38,3.1],[47,-2.0],[54,1.1],[58,0]];
 rot(b,...vals.map(([t,v])=>[t===0?0:t+delay,v*factor]));
}
const input=new base.BinaryInput(new Uint8Array(bin),table,anim.Default.start);
const out=[];
const u=n=>{assert(n>=0);while(n>127){out.push((n&127)|128);n>>>=7}out.push(n)};
const fl=v=>{assert(Number.isFinite(v));const f=Buffer.alloc(4);f.writeFloatBE(v);out.push(...f)};
const count=()=>{const v=input.readInt(true);u(v);return v};
for(let i=count();i>0;i--){
 const slot=d.slots[count()].name;
 for(let j=count();j>0;j--){
  const type=input.readByte();out.push(type);assert.equal(input.readInt(true),1);assert.equal(input.readFloat(),0);
  if(type===0){
   const orig=input.readStringRef(),frames=attach[slot]||[[0,orig]];
   u(frames.length);
   for(const [t,a] of frames){fl(t/30);if(a)assert(table.includes(a));u(a?table.indexOf(a)+1:0)}
  }else{assert.equal(type,1);u(1);fl(0);for(let k=0;k<4;k++)out.push(input.readUnsignedByte())}
 }
}
for(let i=count();i>0;i--){
 const b=d.bones[count()].name;
 for(let j=count();j>0;j--){
  const type=input.readByte();out.push(type);assert.equal(input.readInt(true),1);assert.equal(input.readFloat(),0);
  const a=[input.readFloat()];if(type!==0)a.push(input.readFloat());
  const frames=change[b+'#'+type]||[[0,...a.map(()=>0)]];
  u(frames.length);
  frames.forEach(([t,...values],idx)=>{
    fl(t/30);a.forEach((v,k)=>fl(v+values[k]));
    if(idx+1<frames.length){out.push(2);[.36,0,.64,1].forEach(fl)}
  });
 }
}
// 保持默认姿势的 IK、约束、网格变形和图层顺序。所有其他动作字节原样复制。
const tag=n=>Buffer.concat([Buffer.from([n.length+1]),Buffer.from(n)]);
const start=anim.Default.begin-1;
assert.equal(bin[start],Object.keys(anim).length);
const result=Buffer.concat([bin.subarray(0,start),Buffer.from([bin[start]+1]),bin.subarray(start+1,anim.Interact.start),
 Buffer.from(out),bin.subarray(input.index,anim.Default.end),tag('Interact_Original'),bin.subarray(anim.Interact.start)]);
const test=new R.SkeletonBinary(new R.AtlasAttachmentLoader({findRegion:n=>atlas[n]})).readSkeletonData(new Uint8Array(result));
console.log(test.animations.map(a=>[a.name,a.duration]));
assert.equal(test.animations.length,8);
fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest+'.skel',result);
fs.copyFileSync(src+'.webp',dest+'.webp');
fs.writeFileSync(dest+'.atlas',fs.readFileSync(src+'.atlas','utf8').replace(/^\S+\.png/m,'Shu_Smile.webp'));
