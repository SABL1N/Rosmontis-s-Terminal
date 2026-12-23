// 从龙泡泡导帧程序的透明输出帧，打包界面用的缩略图和动作预览。仅开发时需要 Node 与 FFmpeg。
const {execFileSync}=require('child_process'),path=require('path'),fs=require('fs');
const dir=process.argv[2];
if(!dir)throw Error('请传入龙泡泡导帧程序的帧目录');
const file=s=>path.join(dir,s+'.png');
const still=(s,filter)=>'data:image/webp;base64,'+execFileSync('ffmpeg',['-v','error','-i',file(s),'-vf',filter,'-frames:v','1','-c:v','libwebp','-quality','94','-f','webp','pipe:1']).toString('base64');
const root=path.dirname(__dirname);
const badge=still('0-005','crop=150:118:40:40,scale=116:-2:flags=lanczos');
const naps=still('3-040','crop=180:160:22:4,scale=110:-2:flags=lanczos');
const entry=path.join(root,'记忆终端.html');
const markup=fs.readFileSync(entry,'utf8').replaceAll('%BADGE%',badge).replaceAll('%NAP%',naps)
 .replace(/(class="terminalMark"[^>]*?src=")[^"]*/,'$1'+badge)
 .replace(/(id="dragonBadge"[^>]*?href=")[^"]*/,'$1'+badge)
 .replace(/(id="dragonNap"[^>]*?href=")[^"]*/,'$1'+naps);
fs.writeFileSync(entry,markup);
const credits=path.join(root,'操作反馈.js');
fs.writeFileSync(credits,fs.readFileSync(credits,'utf8').replace(/(class="creditDragon"[^>]*?src=")[^"]*/,'$1'+badge));
const rules=['.dragonSide','.dragonTop','.dragonDemo'].map((s,i)=>s+'{background-image:url("'+still(['p0-000','p1-000','0-005'][i],'scale=136:-2:flags=lanczos')+'")}');
fs.writeFileSync(path.join(root,'龙泡泡预览.css'),rules.join('\n')+'\n');
for(const [c,name] of [[0,'walk'],[3,'nap'],[4,'spice']]){
  execFileSync('ffmpeg',['-v','error','-y','-framerate','20','-i',file(c+'-%03d'),'-vf','scale=160:-2:flags=lanczos','-c:v','libwebp_anim','-loop','0','-quality','86',path.join(__dirname,'dragon.'+name+'.webp')]);
}
