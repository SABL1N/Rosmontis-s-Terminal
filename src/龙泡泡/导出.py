"""用随包的 Spine 3.8 引擎读取素材。Python 只负责启动浏览器、传入文件和保存返回值。"""
from pathlib import Path
import base64,os
from playwright.sync_api import sync_playwright
here=Path(__file__).resolve().parent
with sync_playwright() as p:
    with p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH')) as browser:
        page=browser.new_page()
        page.set_content('<input type="file" multiple>')
        page.set_input_files('input',[str(f) for f in (here/'原素材').glob('build*')])
        engine=(here.parent/'模型引擎.js').read_text(encoding='utf8')
        script=(here/'拆分.js').read_text(encoding='utf8')
        src=engine[:engine.rindex('onmessage=async')]+"""onmessage=async({data})=>{
         try{const info=await ps(data);xs('default');const result=await(async()=>{
        """+script+"""
         })();postMessage(result)}catch(e){postMessage({error:e.stack})}};})();}
         memoModelEngine();"""
        out=page.evaluate("""s=>new Promise((res,rej)=>{
          const w=new Worker(URL.createObjectURL(new Blob([s])));
          w.onmessage=e=>res(e.data);w.onerror=e=>rej(e.message);
          w.postMessage([...document.querySelector('input').files]);
        })""",src)
        if 'error' in out: raise RuntimeError(out['error'])
        print(out['stats'])
        dest=here/'独立骨骼'
        dest.mkdir(exist_ok=True)
        for k in ('atlas','json'):(dest/('Dragon.'+k)).write_bytes(out[k].encode('utf-8'))
        (dest/'Dragon.png').write_bytes(base64.b64decode(out['png']))
        if 'motion' in out:(here/'dragon.motion').write_bytes(base64.b64decode(out['motion']))
