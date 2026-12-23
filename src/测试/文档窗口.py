"""离线加载独立文档界面，模拟桌面消息和文件内容，不读取任何用户文档。"""
import argparse
import os
import re
from pathlib import Path
from playwright.sync_api import sync_playwright

SOURCE = Path(__file__).resolve().parents[1]
QA = SOURCE.parent / '构建' / '验证' / '文档界面'
BRIDGE = r"""
window.chrome=window.chrome||{};
const mock=window.mock={
  disk:{path:'D:\\项目\\设计笔记.md',encoding:'UTF-8',newline:'CRLF',readOnly:false,text:
    '# 项目开发说明\n\n这是一个 **轻量** 的示例，支持 *Markdown* 排版。更多信息见 [项目主页](https://example.org)。\n\n'+
    '## 功能介绍\n\n- 多项目管理\n- [x] 支持 Markdown 编辑\n- [ ] 本地数据存储\n\n'+
    '> 内容保存到原文件，图片按文档相对路径加载。\n\n'+
    '## 代码示例\n\n```js\nfunction hello(name) {\n  return "Hello " + name;\n}\n```\n\n'+
    '## 参数说明\n\n| 参数 | 说明 |\n| --- | --- |\n| theme | 主题名称 |\n| name | 标题 |\n\n'+
    '## 参考资料\n\n'+'正文内容。\n'.repeat(30)+'\n## 结尾\n\n底部文字。\n'
  },log:[],dirty:false,closed:0,mode:''
};
window.chrome.webview={
  addEventListener(event,handler){this.receive=handler},
  postMessage({id,cmd,data}){
    const send=(value,error,code)=>queueMicrotask(()=>this.receive({data:{id,value,error,code}}));
    if(cmd==='themeFrame'){mock.frame=data;return}
    if(cmd==='readDocumentKeys')return send(mock.keys||null);
    if(cmd==='saveDocumentKeys'){mock.keys=data;return send(null)}
    mock.log.push(cmd);
    if(cmd==='ready'){mock.ready=true;return}
    if(cmd==='failed'){mock.failed=data;return}
    if(cmd==='dirty'){mock.dirty=data==='1';return}
    if(cmd==='close'){mock.closed++;return}
    if(cmd==='read'||cmd==='reload')return send({...mock.disk});
    if(cmd==='open')return send(null);
    if(cmd==='save'||cmd==='saveAs'){
      if(mock.mode==='conflict')return send(null,'文件已在别处修改','conflict');
      if(mock.mode==='error')return send(null,'存储错误');
      if(mock.mode==='cancel')return send(null);
      if(cmd==='saveAs')mock.disk.path='D:\\新目录\\另存文档.md';
      mock.disk.text=data;mock.disk.readOnly=false;
      const finish=()=>send({...mock.disk,text:null});
      if(mock.mode==='slow'){mock.finish=finish;return}
      return finish();
    }
    if(cmd==='pickImage')return send('D:\\项目\\images\\示例图 1.png');
    if(cmd==='imageStamp')return send(null);
    throw Error('unexpected message '+cmd);
  }
};
"""

def embedded(source):
    if source.name!='文档.html':
        return source
    def inline(m):
        tag='style' if m[1] else 'script'
        content=(source.parent/(m[1] or m[2])).read_text(encoding='utf-8-sig')
        return f'<{tag}>{content}</{tag}>'
    pattern=r'<link rel="stylesheet" href="([\w.-]+\.css)">|<script src="([\w.-]+\.js)"></script>'
    path=QA/'fixture.html'
    path.write_text(re.sub(pattern,inline,source.read_text(encoding='utf-8-sig')),encoding='utf-8')
    return path


def check(page, file):
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_default_timeout(4500)
    page.add_init_script(BRIDGE)
    page.goto(file.as_uri())
    js,click,press=page.evaluate,page.click,page.keyboard.press
    def wait():
        page.wait_for_timeout(85)
        assert not errors,errors
    wait()
    assert js("!mock.failed"),js("mock.failed")
    page.wait_for_function("()=>mock.ready")
    assert js("mock.log.join(',')==='read,ready' && !file.dirty && !mock.dirty")
    assert js("document.querySelector('.md-h1').innerText==='项目开发说明'")
    assert page.locator('.md-table').count()==1
    page.screenshot(path=QA/'主页.png')
    click('#toggleOutline')
    wait()
    assert page.locator('#headings button').count()==6
    page.screenshot(path=QA/'大纲.png')
    click('#headings button:last-child')
    wait()
    assert js("editor.scrollDOM.scrollTop>100 && editor.state.doc.lineAt(editor.state.selection.main.head).text==='## 结尾'")
    press('Control+f')
    page.fill('#findText','功能')
    wait()
    assert js("counter.textContent==='1 / 1' && editor.scrollDOM.scrollTop<250")
    assert page.locator('.md-hit').count()>=1
    page.fill('#findText','内容')
    wait()
    press('Enter')
    assert js("counter.textContent==='2 / 31'")
    press('Shift+Enter')
    assert js("counter.textContent==='1 / 31'")
    page.screenshot(path=QA/'搜索.png')
    page.fill('#findText',"'.+[]\\")
    wait()
    assert js("counter.textContent==='无结果'")
    for width in [300,340,360,420,540,541,730,900,1310]:
        page.set_viewport_size(dict(width=width,height=490))
        for active in [True,False]:
            if not active:press('Escape')
            js("document.body.offsetWidth")
            assert js("[$('#toolbar'),$('#status'),root].every(s=>s.scrollWidth<=s.clientWidth+1)"),(width,active)
        press('Control+f')
    press('Escape')
    page.set_viewport_size(dict(width=900,height=720))
    js("chrome.webview.receive({data:{cmd:'theme',theme:'graphite'}})")
    assert js("getComputedStyle(document.documentElement).colorScheme==='dark'")
    wait()
    page.screenshot(path=QA/'深色.png')
    press('Control+o')
    assert js("mock.log.includes('open')")
    js("window.dispatchEvent(new WheelEvent('wheel',{ctrlKey:true,deltaY:-100,cancelable:true}))")
    assert js("zoom===110")
    press('Control+0')
    assert js("zoom===100")
    assert not js("file.dirty")
    print('PASS 文档排版、大纲、查找、缩放、尺寸与主题')
    page.locator('.cm-content').focus()
    press('Control+End')
    page.keyboard.insert_text('新增内容')
    wait()
    assert js("file.dirty && mock.dirty && mock.disk.text!==editor.state.doc.toString()")
    press('Control+z')
    assert js("!file.dirty && !mock.dirty")
    press('Control+y')
    press('Control+s')
    wait()
    assert js("!mock.dirty && mock.disk.text.endsWith('新增内容')")
    click('#insertPhoto')
    wait()
    assert js("editor.state.doc.toString().includes('./images/示例图 1.png')")
    assert js("file.dirty")
    press('Control+Shift+s')
    wait()
    assert js("!file.dirty && file.path.endsWith('另存文档.md')")
    assert js("imageReferences(editor.state.doc.toString(),editor)[0].path.includes('新目录')")
    print('PASS 撤销、重做、保存、插图、另存为及重定位')
    js("mock.mode='slow';editor.dispatch({changes:{from:0,insert:'改动一'}})")
    press('Control+s')
    js("editor.dispatch({changes:{from:0,insert:'改动二'}});mock.finish()")
    wait()
    assert js("file.dirty && mock.disk.text.startsWith('改动一')")
    press('Control+w')
    click('#promptBox button:first-child')
    assert js("!mock.closed && file.dirty")
    js("mock.mode='conflict';mock.disk.text='# 外部改动'")
    press('Control+s')
    wait()
    assert js("promptBox.open && file.dirty && mock.disk.text==='# 外部改动'")
    click('#promptBox button:nth-child(2)')
    click('#promptBox button:last-child')
    wait()
    assert js("!file.dirty && editor.state.doc.toString()==='# 外部改动'")
    js("mock.mode='cancel';editor.dispatch({changes:{from:0,insert:'留下'}})")
    press('Control+Shift+s')
    wait()
    assert js("file.dirty && !mock.closed")
    js("mock.mode='error'")
    press('Control+s')
    wait()
    assert js("file.dirty && promptBox.open && !mock.closed")
    press('Escape')
    js("mock.mode='';bridge.receive({data:{cmd:'requestClose'}})")
    click('#promptBox button:last-child')
    wait()
    assert js("!file.dirty && mock.closed===1 && mock.disk.text.startsWith('留下')")
    print('PASS 异步保存、取消、文件冲突、重新加载与关闭确认')

    # 长文档简化显示，搜索仍能跨多批结果回环，文档和撤销状态保持完整。
    js("""async()=>{
      mock.disk.text='内容。\\n'.repeat(7000);
      mock.disk.readOnly=true;
      await load(true);
    }""")
    assert js("markdownPlain(editor)&&!$('#plain').hidden&&$('#state').textContent==='只读'")
    press('Control+f')
    page.fill('#findText','内容')
    page.wait_for_function("()=>counter.textContent==='1 / 7000'")
    press('Shift+Enter')
    assert js("counter.textContent==='7000 / 7000'&&editor.state.selection.main.from===6999*4")
    press('Enter')
    assert js("counter.textContent==='1 / 7000'")
    press('Escape')
    js("mock.mode='cancel';editor.dispatch({changes:{from:0,insert:'新内容'}})")
    press('Control+s')
    wait()
    assert js("file.dirty && mock.log.at(-1)==='saveAs'")
    press('Control+w')
    click('#promptBox button:last-child')
    wait()
    assert js("file.dirty && mock.closed===1 && !closeAfter")
    js("mock.mode='slow';mock.finish=null")
    press('Control+s')
    press('Control+w')
    js("editor.dispatch({changes:{from:0,insert:'保存期间的新内容'}});mock.finish()")
    wait()
    assert js("file.dirty && mock.closed===1 && promptBox.open")
    click('#promptBox button:first-child')
    js("mock.mode=''")
    press('Control+s')
    wait()
    assert js("!file.dirty && !file.readOnly && mock.disk.text===editor.state.doc.toString()")
    press('Control+w')
    assert js("mock.closed===2")
    print('PASS 大文件查找、只读文件另存、关闭取消及并发保存保护')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('file',nargs='?',type=Path,default=SOURCE/'文档.html')
    args=parser.parse_args()
    QA.mkdir(exist_ok=True,parents=True)
    for key in ['TEMP','TMP','TMPDIR']:os.environ[key]=str(QA)
    with sync_playwright() as runtime:
        browser=runtime.chromium.launch(headless=True)
        try:
            check(browser.new_page(offline=True,viewport=dict(width=900,height=720),locale='zh-CN'),
                  embedded(args.file.resolve()))
        finally:browser.close()
