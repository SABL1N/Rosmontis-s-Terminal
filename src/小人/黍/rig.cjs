const R=require('@pixi-spine/runtime-3.8'),base=require('@pixi-spine/base'),fs=require('fs');
const path=require('node:path');
const src=process.argv[2]||path.join(__dirname,'原素材','build_char_2025_shu_nlc#1');
const atlas={};
for(const m of fs.readFileSync(src+'.atlas','utf8').replace(/\r/g,'').matchAll(/^(\S+)\n  rotate: (true|false)\n  xy: (\d+), (\d+)\n  size: (\d+), (\d+)\n  orig: (\d+), (\d+)\n  offset: (\d+), (\d+)/gm)){
 const [_,name,rot,...z]=m,[x,y,w,h,ow,oh,ox,oy]=z.map(Number);
 atlas[name]={name,rotate:rot==='true',x,y,width:w,height:h,originalWidth:ow,originalHeight:oh,offsetX:ox,offsetY:oy,u:x/996,v:y/996,u2:(x+(rot==='true'?h:w))/996,v2:(y+(rot==='true'?w:h))/996};
}
base.settings.yDown=false;
const loader=new R.AtlasAttachmentLoader({findRegion:name=>atlas[name]});
const bin=fs.readFileSync(src+'.skel'),anim={},reader=new R.SkeletonBinary(loader),read=reader.readAnimation;
let table;
reader.readAnimation=function(i,n,d){const start=i.index;table=i.strings;let a=read.call(this,i,n,d);anim[n]={begin:start-1-n.length,start,end:i.index};return a}
const d=reader.readSkeletonData(new Uint8Array(bin));
module.exports={atlas,R,base,d,bin,anim,table,src};
