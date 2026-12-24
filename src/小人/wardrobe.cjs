// 两套服装的骨骼挂件。各部件在局部坐标中绘制，朝下为正，动作采样时再转到 Spine 世界坐标。
const sharp=require('sharp');
const fill=(d,c,stroke='#332e40',w=1.8)=>`<path d="${d}" fill="${c}" stroke="${stroke}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const shape=(d,c)=>fill(d,c,'none',0);
const line=(d,c,w=1.4)=>fill(d,'none',c,w);
const button=(x,y,r=3)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="url(#gold)" stroke="#79502e" stroke-width="1"/><circle cx="${x-.6}" cy="${y-1}" r="${r/3}" fill="white"/>`;
const gradient=(name,stops,vertical=false)=>`<linearGradient id="${name}" x2="${vertical?0:1}" y2="${vertical?1:0}">${stops.map((c,i)=>`<stop offset="${i/(stops.length-1)}" stop-color="${c}"/>`).join('')}</linearGradient>`;
const defs=`<defs>
${gradient('gold',['#fff2ad','#e9b85b','#875732'],true)}
${gradient('jacket',['#a59caa','#d3cad0','#f0e8e4','#c4bac5'])}
${gradient('blouse',['#c8b7c6','#f8e8e4','#fff9f3','#fceee7','#dfd0d7'])}
${gradient('sock',['#2d2b40','#544f70','#5d5875','#403d59','#2b293c'])}
${gradient('stocking',['#c1bdd3','#f2eff7','#fffdfb','#fdfbff','#cbc7d8'])}
${gradient('sandal',['#25222e','#56505e','#28242e'],true)}
${gradient('leather',['#77564d','#50342e','#2f2125'],true)}
${gradient('strand',['#b5cbe1','#92a6cb','#747fa2','#696b8d'],true)}
${gradient('tie',['#152e28','#3f6652','#1d3b35'])}
<pattern id="checks" patternUnits="userSpaceOnUse" width="34" height="32" patternTransform="rotate(-6)">
 <rect width="34" height="32" fill="#49634f"/>
 <path d="M8 0V32M0 10H34" stroke="#213a36" stroke-width="13" opacity=".8"/>
 <path d="M0 23H34M25 0V32" stroke="#a9ab83" stroke-width="2.5"/>
 <path d="M0 27H34M29 0V32" stroke="#dad1ad" stroke-width=".9"/>
</pattern>
<pattern id="diamonds" patternUnits="userSpaceOnUse" width="32" height="44">
 <rect width="32" height="44" fill="#bcbec9"/>
 <path d="M0 22L16 0 32 22 16 44Z" fill="#b0b1bf" stroke="#797989" stroke-width="1.25"/>
 <path d="M0 0L32 44M32 0L0 44" stroke="#f5f1ed" stroke-width="2.3"/>
</pattern>
</defs>`;

function wardrobe(school){
 const suit=school?'url(#jacket)':'url(#blouse)';
 const coat=school?
  fill('M-12 0L-31 9Q-34 28-27 45L-34 88 -8 94 2 80 10 94 37 85 30 52Q32 35 28 10L12 1Z',suit)+
  shape('M-25 13L-15 53 -29 81 -23 55 -29 32ZM17 59L29 51 31 69Z','#b4a7b3')+
  fill('M-16 3L14 3 3 55Z','#fffefd','#a29ba8',1.2)+
  fill('M-8 8L10 8 6 18 12 41 4 55 -6 42 -2 18Z','url(#tie)','#2e3b37',1.6)+
  line('M-3 18L7 14 M-3 30L7 25M-4 40L9 34','#d6c999',2.4)+
  fill('M-13 2L-6 4 1 9 -9 18 -19 6 M15 1L7 4 1 9 13 17 20 6','#ffffff','#8a8191',1.1)+
  fill('M-12 1L-25 14 -18 18 -25 23 3 57 -9 18Z M13 3L24 13 19 18 25 22 3 57 12 19Z','#d8cfd3','#827885',1.2)+
  line('M-21 24L3 57 22 23 M2 57L-4 82 -10 91 -30 85 M6 81L11 91 34 84','#fffaf7',2.5)+
  fill('M13 69L31 63 32 70 15 75Z','#e0d8d8','#8b818a',1)+button(2,58,3.6)+button(0,74,3.5)
 :
  fill('M-10 -2L-32 10Q-31 36-25 54L-28 72Q0 79 29 71L27 54Q36 30 30 10L13 0Z',suit)+
  shape('M-27 33Q-19 55-4 62L-21 58 -14 68 -26 65ZM26 42L14 65 23 61 27 68Z','#e5d2d6')+
  fill('M-21 11L22 10 17 48Q11 54 1 57Q-9 54-17 47Z','#fffafa','#d1c2c6',1.2)+
  [-14,-10,-6,7,11,15].map(x=>line('M'+x+' 18l0 29','#e3d8d8',1.1)).join('')+
  fill('M-19 2L0 7 19 2 25 11Q20 25 1 14Q-14 24-24 10Z','#fffdfa','#b5a6ae',1.3)+
  fill('M0 15C-31 -1-37 30-17 25L-1 17 -11 44 -5 46 1 19 11 45 16 42 4 17Q35 33 28 16Q23 5 0 15Z','#292332','#211b28',1.2)+
  line('M-5 16Q-23 9-24 19Q-23 23-5 16M7 16Q22 10 24 20Q21 22 7 16','#eee6e5',2.7)+
  fill('M-3 13L4 13 5 19 -4 19Z','#514659')+button(1,27,2)+button(1,37,2)+button(1,47,2);
 const skirt=school?
  fill('M-28 0L29 0Q45 22 61 54L47 60 36 59 24 64 9 63 -4 67 -22 65 -39 65 -51 60 -64 56Q-51 23-28 0Z','url(#checks)')+
  shape('M-21 5L-49 60 -35 64ZM-9 0L-20 64 -11 66ZM13 1L21 64 31 60ZM26 3L45 59 55 56Z','#18272c98')+
  line('M-15 17L-30 61M6 22L10 60M27 19L44 56','#d7d5a572',1.5)
 :
  fill('M-29 1L30 0Q54 39 69 105Q58 114 39 115Q2 127-40 118Q-60 114-70 104Q-56 42-29 1Z','url(#diamonds)')+
  shape('M-14 14L-47 115 -34 119ZM18 9L31 116 46 114ZM-2 27L-6 121 4 121Z','#615e7c65')+
  line('M-18 16L-50 110 M23 19L50 108','#efedec99',1.8)+
  fill('M-31 0Q0 5 31 0L33 13Q0 18-33 13Z','#3f394b')+line('M-29 4Q0 9 29 4','#776f83',1.8);
 const arm=fill(school?'M-13 5Q-13-12 0-13Q15-12 14 4L12 44Q3 51-12 45Z':'M-13 7Q-15-13-2-14Q12-15 14 3Q18 24 13 43Q3 52-15 43Q-19 26-13 7Z',suit)+
    line('M-7 24Q-1 32 10 36M-9 6L-9 20',school?'#ac9faa':'#d8c7ce',1.5);
 const sleeve=school?
   fill('M-12 0Q-11-8 0-8Q11-8 12 0L15 40Q1 46-15 40Z',suit)+line('M-13 36Q0 40 13 36','#fff8f4',2.7)+button(-8,29,2.1)+button(-8,22,2.1)
 :
   fill('M-15 0Q-10-10 3-8Q16-9 16 3Q21 15 11 22L11 41Q0 45-12 41L-12 23Q-20 19-15 0Z',suit)+
   line('M-12 23Q0 26 11 22M-6 13L-4 23M5 16L4 22','#bfaeb9',1.4)+button(-6,28,1.7)+button(-6,34,1.7)+button(-6,39,1.7);
 // 联动皮的小腿随高度向下逐渐拓宽，宽度在踝部趋稳。长裙把最宽的一段留在下摆以下。
 const thigh=fill('M-10 74L-10 58Q-8 37-9-6L9-6Q8 33 10 59L10 74','#fff0e7')+
    shape('M-9 23L9 23 9 63Q-1 59-9 61Z','#efc3c2')+
    shape('M-9 59L-6 61 -5 72 -9 72Z','#e0aeb0');
 // 校服袜口移到膝下，常服保留靠近鞋帮的花边。两种都沿用上窄下宽的轮廓。
 const sock=school?
    fill('M-10-3L10-3Q10 6 13 20H-13Q-10 8-10-3Z','#fff0e7','#352e3c',1.8)+
    shape('M-9 -1L-6 13 -10 16Z','#e7b4b8')+
    fill('M-12 14Q-2 17 12 14C14 27 18 41 18.5 57L18.5 75H-18.5L-18.5 58C-17 40-14 27-12 14Z','url(#sock)','#262435',2)+
    shape('M-11 15Q0 18 11 15L12 21Q1 24-12 21Z','#37364d')+
    line('M-11 19Q1 22 11 19','#908ba1',1.6)+
    shape('M-12 27Q-10 25-7 25L-10 42 -13 51Z','#87809d88')+
    shape('M13 24Q13 40 10 52L16 57Q16 42 13 24Z','#1d1b308a')+
    shape('M-17 58Q-4 63 17 58L18 71H-18Z','#28263d')+
    line('M-16 58Q-2 61 15 58','#65617c',1.5)
 :
    fill('M-9-2L9-2Q9 29 14 59L-14 59Q-9 27-9-2Z','#fff0e7','#352e3c',1.8)+
    shape('M-10 18L10 18 11 46Q-3 43-11 46Z','#eebfc0')+
    shape('M-11 44L-8 47 -10 54 -12 54Z','#e7b4b8')+
    fill('M-14 54Q0 56 14 54C15 59 18 63 18 69L18 75H-18V69Q-17 60-14 54Z','url(#stocking)','#383444',2)+
    shape('M-14 59L-8 60 -13 66 -16 67Z','#b5b4ca')+
    shape('M12 59L15 65 10 64Z','#e0deeb')+
    fill('M-14 53Q-10 50-6 53Q-3 51 0 54Q4 51 7 53Q11 51 14 53L15 59Q1 63-15 59Z','#fffdfe','#423d50',1.65)+
    line('M-11 55L-11 57 M-5 55L-5 58 M0 56V59 M5 55L6 58 M10 55L11 57','#bebacc',1.35);
 // 固定鞋底落点。鞋帮覆盖踝关节，保证小腿倾斜时也能连成完整的轮廓。
 const shoe=fill('M-19 0Q-4 5 18 1L20 8Q32 11 33 19L33 24Q27 29 7 28L-6 26 -7 28 -19 27Q-21 16-19 0Z',school?'url(#leather)':'url(#sandal)','#211e2c',2.1)+
   shape('M-18 4L-13 6 -13 19Q-2 22 13 21L32 19 31 24 -18 24Z',school?'#37232a':'#1c1b29')+
   fill('M-19 20Q9 24 33 20L33 25Q23 29 7 28L-6 26 -6 28 -19 27Z','#25212c','#191822',1.6)+
   line('M-16 23L-8 24M3 24Q18 26 29 23',school?'#ab805d':'#82788c',1.5)+
   (school?
     fill('M-17-1Q4 3 17-1L18 6Q8 10-17 5Z','#59392f','#30212a',1.5)+
     fill('M-1 9L18 4 23 10 4 15Z','#86594a','#342328',1.5)+
     line('M5 10L17 7','#d6ac85',1.65)+
     shape('M17 14Q23 11 28 16L23 16Z','#d0a684')+line('M-14 8L-15 16','#987565',1.8)
   :
     fill('M-12-1Q0 3 17-1L20 10Q5 9-6 16Z','url(#stocking)','#272536',1.6)+
     fill('M-13 6Q4 1 18 1L19 6Q7 6-11 12Z','#383344','#1c1b2b',1.4)+
     button(-10,8,2.25)+shape('M13 14Q22 10 27 16Q23 14 17 17Z','#998fa9')+
     line('M-15 13L-15 17','#6a6578',1.6));
 const bow=school?
   fill('M-1 0Q24-15 30 2L13 8 25 25 4 16 4 35 -6 7Z','#344158')+
    line('M4 2Q21-6 25 1 M9 8L18 18','#77869f',2.4)+button(0,3,3.6)
 :
   fill('M1 3Q16-24 25-4L9 13 23 52 16 56 2 20 -2 63 -9 59 -5 12Q-25-9-18-13Q-12-17 1 3Z','#292836')+
   line('M1 6Q21-17 19-4L7 11 20 51M-4 18L-5 54M-13-8L0 9','#b89960',1.7)+button(1,10,2.8);
 const wave=fill('M-10-6Q14-18 19 20C21 62 53 70 42 104Q36 119 46 130C58 147 33 156 38 167Q24 161 32 145C41 126 21 128 21 107Q25 79 12 73Q-16 43-10-6Z','url(#strand)','#373a52',1.45)+
   shape('M2 19Q18 50 31 73Q18 57 20 65Q4 49 2 19ZM33 85Q37 95 33 114Q31 101 29 100Z','#ced9e8')+
   line('M13 18C20 66 48 73 39 105Q35 121 41 129','#9cafd1',2.5);
 const hand=fill('M-10 -4Q0 -1 10 -4L12 5Q17 8 13 15Q13 21 6 23Q1 27-9 23Q-15 19-13 10Z','#ffede7','#332d3a',1.7)+
    line('M11 6Q6 8 6 15M0 19L0 24M-6 19L-6 23','#c48c8c',1.2)+
    shape('M-12 11Q-10 20 8 21Q-11 30-12 11Z','#efb7b8');
 const fringe=shape('M-17 16Q-10 4-1 2Q12 4 23 23Q11 14 9 16Q-1 12-17 26Z','#c2d4e0')+
   line('M-19 24Q-7 7 1 4Q12 8 17 17','#9baac0',1)+shape('M-8 15L0 8 3 10 -3 12 -7 18Z','#e7edf5');
 const mane=fill('M-23-10C-5-26 11-10 16 12C15 41 26 44 33 66Q48 95 30 118Q25 140 43 134Q36 145 22 145L25 155Q5 144 14 126Q-2 137-14 130Q2 112-8 95Q-23 77-23-10Z','url(#strand)','#373950',1.4)+
   shape('M2 35Q31 71 27 94Q18 71 15 78Q17 83 16 86Q7 64 2 35ZM21 128Q22 143 36 137Q27 146 21 139Z','#b7c9df')+
   line('M-1 57Q27 111 13 125M9 30C14 47 39 73 29 103','#6b769b',1.3);
 return {
   jacket:[-40,-6,80,106,coat],skirt:[-76,-4,152,132,skirt],
   arm:[-22,-18,44,72,arm],sleeve:[-22,-15,44,64,sleeve],
   thigh:[-14,-10,28,92,thigh],sock:[-24,-8,48,90,sock],shoe:[-24,-8,62,42,shoe],
   hand:[-20,-10,40,44,hand],fringe:[-24,-2,52,34,fringe],mane:[-30,-25,84,186,mane],
   bow:[-24,-21,60,90,bow],wave:[-18,-17,78,190,wave]
 };
}

// 构建一个纹理页，左上角由原始脸部和发丝网格使用。每个服装部件保留独立 UV。
async function makeSkin(style,s,baseImage){
 const school=style==='school',parts=wardrobe(school);
 const atlas={},density=2.5,width=1536,height=1408;
 let x=744,y=4,row=0;
 const layers=[{input:baseImage,top:0,left:0}];
 for(const [name,[l,t,w,h,body]] of Object.entries(parts)){
    const W=w*density,H=h*density;
    if(x+W>=width){x=744;y+=row+4;row=0}
    if(y+H>height)throw Error('贴图页空间不足 '+name+' '+y+' '+H);
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${l} ${t} ${w} ${h}">${defs}${body}</svg>`;
    layers.push({input:Buffer.from(svg),left:x,top:y});
    atlas[name]={x,y,width:W,height:H,originalWidth:W,originalHeight:H,offsetX:0,offsetY:0};
    row=Math.max(row,H);x+=W+4;
 }
 const texture=await sharp({create:{width,height,channels:4,background:'#00000000'}}).composite(layers).raw().toBuffer();
 const bone=n=>s.findBone('F_'+n);
 // 局部坐标系的纵轴朝向下一个关节。袖口跟随手腕，手从脸旁移到胸前时仍和衣袖衔接。
 function piece(name,origin,dx=0,dy=0,angle=0,scaleY=1,flip=1,full=false){
   const [l,t,w,h]=parts[name],c=Math.cos(angle),z=Math.sin(angle);
   const xy=[];
   for(const [u,v] of [[l,t],[l+w,t],[l+w,t+h],[l,t+h]]){
      const xx=dx+u*flip,yy=dy+v*scaleY;
      xy.push(origin.worldX+xx*c-yy*z,origin.worldY-xx*z-yy*c);
   }
   return {xy,uvs:[0,0,1,0,1,1,0,1],r:atlas[name],alpha:1,indices:[0,1,2,0,2,3],full};
 }
 function segment(name,a,b,len,full=false){
   const start=bone(a),end=bone(b),dx=end.worldX-start.worldX,dy=start.worldY-end.worldY;
   return piece(name,start,0,0,Math.atan2(-dx,dy),Math.hypot(dx,dy)/len,1,full);
 }
 // 让每一行网格的中心跟随腿骨，而袜口、膝线和鞋口保持水平。
 // 这样脚掌在地面上固定时，腿部摆动不会把袜口从鞋帮里转出来。
 function legMesh(name,from,to,length){
   const a=bone(from),b=bone(to),[l,t,w,h]=parts[name];
   const xy=[],uvs=[],indices=[];
   const steps=8;
   for(let i=0;i<=steps;i++){
     const v=i/steps;
     const k=(t+h*v)/length;
     const x=a.worldX+(b.worldX-a.worldX)*k;
     const y=a.worldY+(b.worldY-a.worldY)*k;
     xy.push(x+l,y,x+l+w,y);
     uvs.push(0,v,1,v);
     const j=i*2;
     if(i<steps)indices.push(j,j+1,j+3,j,j+3,j+2);
   }
   return {xy,uvs,indices,r:atlas[name],alpha:1,full:true};
 }
 const rad=Math.PI/180;
 function replace(key,name,t){
   const waist=bone('Waist'),chest=bone('Chest'),head=bone('Head');
   const lean=(66-head.getWorldRotationX())*rad;
   const sway=name==='Move'?Math.sin(t*Math.PI*2.4):Math.sin(t*Math.PI+(name==='Relax'?0:1));
   switch(key){
     case 'F_Hair':
       if(school)return ['original',piece('mane',bone('R_Tail'),-4,-5,-.045+.04*sway),
             piece('mane',bone('L_Tail'),16,-4,.09-.04*sway,1,-1)];
       return ['original',piece('wave',bone('R_Tail'),6,-4,-.01+.055*sway,school?1:.94),
               piece('wave',bone('L_Tail'),6,-1,.035-.055*sway,school?1:.96,-1)];
     case 'F_L_Hand':return [piece('hand',bone('L_Hand'),0,0,(-90-bone('L_Hand').getWorldRotationX())*rad)];
     case 'F_M_Bangs':return ['original',piece('fringe',bone('Hair_F'),1,0,lean)];
     case 'F_Dress_A':return [piece('skirt',waist,0,-8,(5-waist.getWorldRotationX())*rad+.022*sway)];
     case 'F_Chest':return [piece('jacket',chest,0,-45,(93-chest.getWorldRotationX())*rad)];
     case 'F_L_HairBand_A':
       if(school)return [piece('bow',bone('R_Tail'),4,-9,lean+.04*sway)];
       return [piece('bow',bone('L_Tail'),2,-4,lean-.04*sway,1,-1),piece('bow',bone('R_Tail'),4,-5,lean+.05*sway)];
   }
   const limb=/^F_([LR])_(Arm|Forearm|Leg|Calf|Shoes)$/.exec(key);
   if(limb){
      const p=limb[1]+'_';
      switch(limb[2]){
         case 'Arm':return [segment('arm',p+'Arm',p+'Forearm',42)];
         case 'Forearm':return [segment('sleeve',p+'Forearm',p+'Hand',40)];
         case 'Leg':return [legMesh('thigh',p+'Leg',p+'Calf',74)];
         case 'Calf':return [legMesh('sock',p+'Calf',p+'Shoe',70)];
         case 'Shoes':return [piece('shoe',bone(p+'Shoe'),0,-3,0,1,1,true)];
      }
   }
   if(/^F_(Head|[LR]_Brow|Hair_Top|[LRM]_Bangs|[LR]_Ear|[LR]_Hair|[LR]_Eye.*|Mouth|[LR]_Hand)$/.test(key))return ['original'];
   return [];
 }
 return {width,height,texture,replace};
}
module.exports=makeSkin;
