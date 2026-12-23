"""只读入指定界面和合成数据。桌面消息、保存和复制全程在离线测试页内完成。"""
import argparse
import os
import re
from pathlib import Path

from playwright.sync_api import sync_playwright

SOURCE = Path(__file__).resolve().parents[1]


def fixture(file, cache):
    """按构建时的引用顺序内联脚本和样式，保持应用原有内容安全策略。"""
    if file.name != '团子备忘录.html':
        return file
    def inline(match):
        content = (file.parent / (match[1] or match[2])).read_text(encoding='utf-8-sig')
        tag = 'style' if match[1] else 'script'
        return f'<{tag}>{content}</{tag}>'
    pattern = r'<link rel="stylesheet" href="([\w.-]+\.css)">|<script src="([\w.-]+\.js)"></script>'
    output = cache / 'fixture.html'
    output.write_text(re.sub(pattern,inline,file.read_text(encoding='utf-8-sig')),encoding='utf-8')
    return output

BRIDGE = """
window.chrome = window.chrome || {};
window.mock = {peak:0, pending:0, reads:0, writes:0};
window.chrome.webview = {
  addEventListener(name, handler) {this.receive=handler},
  postMessage({id,cmd,data,theme}) {
    if(cmd==='theme'){mock.theme=theme;mock.colors=data}
    if(cmd==='hideOnFullscreen')mock.hideOnFullscreen=data;
    if(cmd==='show'){mock.ready=true;mock.initialHideOnFullscreen=mock.hideOnFullscreen}
    if(cmd==='exit') mock.exit=true;
    if(!id)return;
    const send=value=>this.receive({data:{id,value}});
    if(cmd==='describeCredential'||cmd==='describeVault'){
      const batch=cmd==='describeVault';
      const boxes=batch?JSON.parse(data):[data];
      mock.reads+=boxes.length;
      mock.batches=(mock.batches||0)+1;
      mock.peak=Math.max(mock.peak,++mock.pending);
      const respond=()=>{
        mock.pending--;
        const rows=boxes.map(box=>{
          if(box.startsWith('group1:'))return {title:'分类'+box.slice(7)};
          const n=Number(box.split(':')[1]);
          return {
            title:'站点'+n,account:n%3===0?'测试标识'+n:'',url:'https://example.org/'+n,
            hasPassword:n%3!==2,hideAccount:false
          };
        });
        send(JSON.stringify(batch?rows:rows[0]));
      };
      if(mock.slow) setTimeout(respond, mock.slow);
      else queueMicrotask(respond);
      return;
    }
    if(cmd==='write') {mock.writes++;mock.saved=data}
    if(cmd==='writeText')mock.clip=data;
    if(cmd==='revealCredential')return queueMicrotask(()=>send('样例'.repeat(60)));
    const reply=cmd==='read'?mock.start:cmd==='open'?mock.openFile:cmd==='readGroupName'?'分类'+data.slice(7):null;
    queueMicrotask(()=>send(reply));
  }
};
"""


def setup(page, file, count=1000):
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.set_default_timeout(6000)
    page.add_init_script(BRIDGE + """
    const rows=n=>Array.from({length:n},(_,i)=>i);
    const project={id:'one',name:'测试',items:[],draft:'',target:'inbox'};
    project.items=rows(3000).map(i=>({
      id:'t'+i,state:['open','open','open','done','archive'][i%5],priority:'P'+i%3,
      text:'测试 '+i+' '+(i%2?'检索':'其他')+'标题和正文'.repeat(16),createdAt:i,updatedAt:i
    }));
    mock.start=JSON.stringify({
      format:'shinian',version:1,activeId:'one',projects:[project],trash:[],prompts:[],
      credentials:rows(""" + str(count) + """).map(i=>({id:'c'+i,box:'dpapi1:'+i})),
      documentDraft:''
    });
    """)
    page.goto(file.as_uri())
    page.wait_for_function("() => mock.ready")
    assert page.locator('#notice').is_hidden() and not errors, errors
    return errors



def run_pages(check, name):
    parser = argparse.ArgumentParser(description='离线测试'+name)
    parser.add_argument('files', nargs='*', type=Path, default=[SOURCE/'团子备忘录.html'])
    args = parser.parse_args()
    cache = SOURCE.parent / '构建' / '验证' / name
    cache.mkdir(parents=True,exist_ok=True)
    for key in ('TEMP','TMP','TMPDIR'):
        os.environ[key] = str(cache)
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            for file in args.files:
                page = browser.new_page(viewport={'width':416,'height':753},locale='zh-CN',offline=True)
                try:
                    print(file, flush=True)
                    check(page,fixture(file.resolve(),cache))
                finally:
                    page.close()
        finally:
            browser.close()
