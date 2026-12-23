// 从现有构建依赖打包纯骨骼计算部分，避免在工作线程引入 PIXI 浏览器渲染器。
const esbuild=require('esbuild'),fs=require('fs'),path=require('path');
const lib=mod=>path.dirname(require.resolve(mod));
const r=lib('@pixi-spine/runtime-3.8'),base=lib('@pixi-spine/base');
const reexport=(folder,items)=>items.map(s=>'export * from '+JSON.stringify(path.join(folder,s+'.mjs'))+';').join('\n');
esbuild.build({
  entryPoints:[path.join(__dirname,'worker.js')],bundle:true,minify:true,format:'iife',target:'chrome110',
  outfile:path.join(__dirname,'../../模型引擎.js'),
  banner:{js:'/* '+fs.readFileSync(path.join(__dirname,'NOTICE.txt'),'utf8')+' */\nfunction memoModelEngine(){'},
  footer:{js:'}'},
  plugins:[{name:'spine-core',setup(build){
    build.onResolve({filter:/^(@pixi-spine\/(runtime-3\.8|base)|@pixi\/core)$/},a=>({path:a.path,namespace:'pure'}));
    build.onLoad({filter:/.*/,namespace:'pure'},a=>({resolveDir:__dirname,contents:a.path==='@pixi/core'?
      'export {Matrix} from '+JSON.stringify(path.join(lib('@pixi/math'),'Matrix.mjs'))+';export const BLEND_MODES={NORMAL:0,ADD:1,MULTIPLY:2,SCREEN:3};':
      a.path.endsWith('base')?reexport(base,['settings','core/Utils','core/ISkeleton','core/IAnimation','core/IConstraint','core/BinaryInput','core/AttachmentType']):
      reexport(r,['core/Skeleton','core/AtlasAttachmentLoader','core/SkeletonBinary','core/SkeletonJson'])}));
  }}]
}).catch(()=>process.exitCode=1);
