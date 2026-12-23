"""使用离线图片和模拟桌面接口，测量长表格滚动后的图片驻留与查询并发。"""
import argparse
import os
from pathlib import Path

from playwright.sync_api import sync_playwright
import 文档窗口 as document


def check(page, file, baseline):
    errors=[]
    page.on('pageerror',lambda error: errors.append(str(error)))
    page.set_default_timeout(4800)
    page.add_init_script(document.BRIDGE)
    page.route('https://memo-image.invalid/**',lambda route:route.fulfill(
        content_type='image/svg+xml',headers={'Access-Control-Allow-Origin':'*'},
        body='<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"/>'))
    page.goto(file.as_uri())
    page.wait_for_function('()=>mock.ready')
    js=page.evaluate
    js("""()=>{
      mock.peak=mock.pending=mock.checks=0;
      mock.version=1;
      desktopApp.imageStamp=async path=>{
        mock.checks++;mock.peak=Math.max(mock.peak,++mock.pending);
        await new Promise(done=>setTimeout(done,12));
        --mock.pending;
        return mock.version;
      };
      mock.photos=()=>Array.from(editor.dom.querySelectorAll('td img'));
      mock.scroll=i=>mock.photos()[i].closest('tr').scrollIntoView({block:'center'});
      mock.disk.text='| 编号 | 图示 |\\n|---|---|\\n'+Array.from({length:72},(_,i)=>'| '+i+' | ![图片](./'+i+'.png) |').join('\\n');
      return load(true);
    }""")
    page.wait_for_function('()=>mock.photos().length===72')
    # 以小于一屏的步长加载每个条目，避免浏览器滚动锚定影响结果。
    for i in range(0,72,3):
        js('i=>mock.scroll(i)',i)
        page.wait_for_function('i=>mock.photos()[i].naturalWidth===1920',arg=i)
    js('mock.scroll(71)')
    page.wait_for_function('()=>mock.photos()[71].naturalWidth===1920')
    page.wait_for_timeout(180)
    stats=js("""()=>({
      mounted:mock.photos().length,
      loaded:mock.photos().filter(img=>img.hasAttribute('src')).length,
      peak:mock.peak,
      checks:mock.checks
    })""")
    print(stats,flush=True)
    if not baseline:
        assert stats['loaded']<=15 and stats['peak']<=4,stats
        assert js('!mock.photos()[0].hasAttribute("src")')
        # 预览被释放后仍应保持原有列宽与行高。移回时重新检查对应文件。
        initial=js("mock.photos()[0].closest('tr').offsetHeight")
        js("mock.version=2;mock.scroll(0)")
        page.wait_for_function('()=>mock.photos()[0].naturalWidth===1920&&mock.photos()[0].src.endsWith("v=2")')
        assert abs(js("mock.photos()[0].closest('tr').offsetHeight")-initial)<2,initial
        js('mock.version=null;window.dispatchEvent(new Event("focus"))')
        page.wait_for_function("()=>mock.photos()[0].hidden&&mock.photos()[0].parentElement.textContent.includes('资源丢失')")
        assert js('!file.dirty&&mock.disk.text===editor.state.doc.toString()')
        # 用合成文件验证 WebP 分支，直接截取桥接消息，不接触系统剪贴板。
        assert js("""async()=>{
          mock.version=3;
          desktopApp.copyImages=async parts=>{mock.sent=parts};
          let calls=0;
          const encode=HTMLCanvasElement.prototype.toBlob;
          HTMLCanvasElement.prototype.toBlob=function(...args){calls++;return encode.apply(this,args)};
          const path='D:/示例.webp';
          if(!await photos.copy([{path},{path}]))return false;
          const [first,second]=mock.sent;
          if(calls!==1||!first.png.startsWith('data:image/png;base64,')||first.png!==second.png)return false;
          const image=new Image();
          image.src=first.png;
          await image.decode();
          return image.naturalWidth===1920&&image.naturalHeight===1080;
        }""")
        # 含重复引用的旧文档被切换走时，迟到的结果不能恢复已销毁的图像或阻塞新文档。
        js(r"""()=>{
          mock.waiting=[];
          desktopApp.imageStamp=path=>new Promise(resolve=>mock.waiting.push(resolve));
          mock.disk.text='| 图片 |\n| --- |\n'+('| ![图](./same.png) |\n').repeat(20);
          return load(true);
        }""")
        page.wait_for_function('()=>mock.waiting.length>0')
        js('window.dispatchEvent(new Event("focus"))')
        assert js('mock.waiting.length===1')
        js("""async()=>{
          mock.previous=mock.photos();
          mock.disk.text='干净的正文';
          await load(true);
          for(const resolve of mock.waiting) resolve(5);
        }""")
        assert js("mock.previous.every(img=>!img.isConnected&&!img.hasAttribute('src'))")
        assert js("!file.dirty&&editor.state.doc.toString()==='干净的正文'")
        print('PASS 离屏尺寸与重载、缺图状态、WebP 异步复制、合并请求与丢弃过期响应')
    assert not errors,errors


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('file',nargs='?',type=Path,default=document.SOURCE/'文档.html')
    parser.add_argument('--baseline',action='store_true')
    args=parser.parse_args()
    document.QA=document.QA.parent/'图片调度'
    document.QA.mkdir(exist_ok=True,parents=True)
    for key in ['TEMP','TMP','TMPDIR']:os.environ[key]=str(document.QA)
    with sync_playwright() as runtime:
        browser=runtime.chromium.launch(headless=True)
        try:
            check(browser.new_page(offline=True,viewport=dict(width=900,height=680),locale='zh-CN'),
                  document.embedded(args.file.resolve()),args.baseline)
        finally:browser.close()
