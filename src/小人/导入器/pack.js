// 仅在内存中读取素材。归档内的文件名不会用作磁盘路径。
const MB=1048576,valid=/\.(skel|atlas|png|webp|json)$/i;
function check(ok,text){if(!ok)throw Error(text)}
const utf=new TextDecoder(),base=s=>s.split(/[\\/]/).pop(),key=s=>base(s).toLowerCase().replace(/\.[^.]+$/,'');
async function zip(bytes){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.length),u16=i=>v.getUint16(i,true),u32=i=>v.getUint32(i,true);
 let end=bytes.length-22;
 while(end>=Math.max(0,bytes.length-65557)&&u32(end)!==0x06054b50)end--;
 check(end>=Math.max(0,bytes.length-65557)&&u16(end+4)===0&&u16(end+6)===0,'无法读取 ZIP，请使用普通、非分卷的 ZIP。');
 const n=u16(end+10);let p=u32(end+16),total=0,items=[];
 check(n<=512,'ZIP 中的文件过多，请仅打包一个模型。');
 for(let i=0;i<n;i++){
  check(u32(p)===0x02014b50,'ZIP 目录已损坏。');
  const alg=u16(p+10),flags=u16(p+8),packed=u32(p+20),len=u32(p+24),k=u32(p+42);
  const name=utf.decode(bytes.subarray(p+46,p+46+u16(p+28)));
  const crc=u32(p+16);p+=46+u16(p+28)+u16(p+30)+u16(p+32);
  if(!valid.test(name)||/(^|\/)__MACOSX\/|(^|\/)\._/.test(name))continue;
  check(!(flags&1)&&(alg===8||alg===0),'请解密 ZIP 或改用标准 Deflate 压缩。');
  check(u32(k)===0x04034b50&&(total+=len)<=32*MB&&items.length<64,'ZIP 文件损坏或素材解压后超过 32 MB。');
  const off=k+30+u16(k+26)+u16(k+28);
  check(off+packed<=bytes.length,'ZIP 文件不完整。');
  let data=bytes.slice(off,off+packed);
  if(alg===8){
   const reader=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
   data=new Uint8Array(len);
   let pos=0;
   for(;;){
    const {done,value}=await reader.read();if(done)break;
    if(pos+value.length>len){reader.cancel();throw Error('ZIP 文件大小异常。')}
    data.set(value,pos);pos+=value.length;
   }
   check(pos===len,'ZIP 文件不完整。');
  }
  let c=-1;
  for(const b of data)c=(c>>>8)^crcTable[(c^b)&255];
  check(len===data.length&&((c^-1)>>>0)===crc,'ZIP 校验失败，请重新打包。');
  items.push({name:base(name),data});
 }
 return items;
}
const crcTable=Uint32Array.from({length:256},(_,c)=>{for(let i=0;i<8;i++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c});
export async function unpack(files){
 check(files.length<=64&&files.reduce((n,f)=>n+f.size,0)<=32*MB,'每次请导入一个模型，总大小不超过 32 MB。');
 const items=files.length===1&&/\.zip$/i.test(files[0].name)?await zip(new Uint8Array(await files[0].arrayBuffer())):
  await Promise.all(files.filter(f=>valid.test(f.name)).map(async f=>({name:base(f.name),data:new Uint8Array(await f.arrayBuffer())})));
 const find=re=>items.filter(f=>re.test(f.name));
 const skels=find(/\.skel$/i),skeletons=skels.length?skels:find(/\.json$/i).filter(f=>/"bones"\s*:/.test(utf.decode(f.data)));
 const atlases=find(/\.atlas$/i),pictures=find(/\.(webp|png)$/i);
 check(skeletons.length&&atlases.length&&pictures.length,'请一次选中骨骼（.skel 或 .json）、.atlas 和对应的 PNG / WebP 贴图，也可以选择包含它们的 ZIP。');
 check(skeletons.length===1,'发现多个骨骼，请为每个角色单独导入一组素材。');
 const rig=skeletons[0],atlas=atlases.length===1?atlases[0]:atlases.find(a=>key(a.name)===key(rig.name));
 check(atlas&&atlas.data.length<2*MB&&rig.data.length<=12*MB,'骨骼或图集过大，或找不到同名的 .atlas。');
 const pages=utf.decode(atlas.data).replace(/\r/g,'').trim().split(/\n\s*\n/);
 const regions=new Map();let pixels=0;
 for(const block of pages){
  const lines=block.trim().split('\n').map(s=>s.trim()),pageName=lines.shift();
  const meta=()=>{const obj=Object.create(null);while(lines.length&&lines[0].includes(':')){const l=lines.shift(),i=l.indexOf(':');obj[l.slice(0,i)]=l.slice(i+1).trim()}return obj};
  const header=meta(),pair=s=>s?.split(',').map(Number);
  const matches=pictures.filter(f=>key(f.name)===key(pageName));
  const picture=matches.length===1?matches[0]:pages.length===1&&pictures.length===1?pictures[0]:null;
  check(picture,'缺少贴图或名称重复 · '+pageName);
  const sig=picture.data;
  check(sig[0]===137&&sig[1]===80&&sig[2]===78&&sig[3]===71||utf.decode(sig.slice(8,12))==='WEBP','贴图格式须为 PNG 或 WebP。');
  let img;
  try{img=await createImageBitmap(new Blob([picture.data]))}
  catch{throw Error('无法解码贴图，请检查文件 · '+pageName)}
  const w=img.width,h=img.height;
  check(w<=4096&&h<=4096&&(pixels+=w*h)<=12*1024*1024,'贴图尺寸过大，单边上限 4096，总计不超过 1200 万像素。');
  const size=pair(header.size);
  check(!size||!size[0]||size[0]===w&&size[1]===h,'图集尺寸和贴图不符 · '+pageName);
  const ctx=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true});
  ctx.drawImage(img,0,0);img.close();
  const page={data:ctx.getImageData(0,0,w,h).data,w,h};
  while(lines.length){
   const name=lines.shift(),m=meta(),rotate=/^(true|90)$/.test(m.rotate);
   const [x,y,width,height]=pair(m.bounds)||[...pair(m.xy)||[],...pair(m.size)||[]];
   const [offsetX,offsetY,originalWidth,originalHeight]=pair(m.offsets)||[...pair(m.offset)||[0,0],...pair(m.orig)||[width,height]];
   check(width>0&&height>0&&x>=0&&y>=0&&x+(rotate?height:width)<=w&&y+(rotate?width:height)<=h,'图集区域不匹配 · '+name);
   regions.set(name,{x,y,width,height,originalWidth:originalWidth||width,originalHeight:originalHeight||height,offsetX,offsetY,rotate,page});
  }
 }
 return {rig,regions,pages:pages.length};
}
