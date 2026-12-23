"""验证多标签切换、长文档字数和稀疏及密集查找。所有数据在离线页内生成。"""
import argparse
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
import 文档标签 as tabs
import 文档窗口 as document


def measure(page, sample):
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_default_timeout(6000)
    # 代理对跨 32768 个 UTF-16 码元的分片边界。只统计非空白 Unicode 码点。
    page.add_init_script(tabs.BRIDGE+r"""
        mock.text='首行'+'a'.repeat(32765)+'😀\n'+('1234567890'.repeat(20)+'\u3000 \t\n').repeat(10000)+'稀疏命中';
        mock.count=32768+200*10000+4;
    """)
    page.goto(sample.as_uri())
    js,wait=page.evaluate,page.wait_for_function
    def counted():
        wait("()=>!busy&&!openQueue.length&&$('#words').textContent===mock.count+' 字'")
        assert not errors,errors
    wait('()=>mock.ready')
    counted()
    js("mock.open('D:/项目/另一份.md')")
    wait("()=>files.length===2&&!busy")
    counted()
    measurements=js(r"""async()=>{
      const values=[],frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
      for(let i=0;i<12;i++){
        await frame();
        const start=performance.now();
        nextTab(1);
        void editor.dom.offsetHeight;
        if(i>1)values.push(performance.now()-start);
      }
      const source=searchableContent(editor);
      const rare=keywordMatches(source,'首行');
      const start=performance.now();
      let n=0;
      for(let i=0;i<50;i++)rare.visible(0,32600,()=>n++);
      if(n!==50)throw Error('稀疏查找结果不完整');
      const time=performance.now()-start;
      const hits=keywordMatches(source,'1');
      if(hits.total!==200000)throw Error('密集查找总数错误');
      for(const i of [0,1,16383,16384,32767,32768,131071,131072,hits.total-1]){
        const pos=32770+Math.floor(i/20)*204+10*(i%20);
        const range=hits.at(i);
        if(range.from!==pos||range.to!==pos+1)throw Error('查找位置错误 '+i);
        const found=[];
        hits.visible(pos-1,pos+2,(from,to)=>found.push([from,to]));
        if(found.length!==1||found[0][0]!==pos||found[0][1]!==pos+1)throw Error('滚动查找错误 '+i);
      }
      values.sort((a,b)=>a-b);
      return {tab_ms:+((values[4]+values[5])/2).toFixed(2),rare_50_ms:+time.toFixed(2)};
    }""")
    counted()
    js("editor.dispatch({changes:{from:0,insert:'🙂 新\\t'}});mock.count+=2")
    counted()
    js("mock.count-=2;nextTab(1)")
    counted()
    js("mock.count+=2;nextTab(1)")
    counted()
    page.keyboard.press('Control+z')
    js('mock.count-=2')
    counted()
    assert js("!file.dirty&&!mock.dirty")
    print(json.dumps(measurements),flush=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('files',nargs='*',type=Path,default=[document.SOURCE/'文档.html'])
    args=parser.parse_args()
    document.QA=document.QA.parent/'文档加速'
    document.QA.mkdir(exist_ok=True,parents=True)
    for key in ('TEMP','TMP','TMPDIR'):os.environ[key]=str(document.QA)
    with sync_playwright() as runtime:
        browser=runtime.chromium.launch(headless=True)
        try:
            for sample in args.files:
                print(sample.name,flush=True)
                page=browser.new_page(offline=True,viewport=dict(width=900,height=720),locale='zh-CN')
                try:measure(page,document.embedded(sample.resolve()))
                finally:page.close()
        finally:browser.close()
