"""只用模拟文件验证外部修改、跨文件跳转、各标签查找和重开。"""
import argparse
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
import 文档标签 as tabs
import 文档窗口 as document


BRIDGE = tabs.BRIDGE + r"""
mock.text='# 目录\n\n[部署](./使用.md#%E9%83%A8%E7%BD%B2)\n\n'+'定位测试\n\n'.repeat(90);
mock.pages=new Map([[mock.first,mock.text],['D:/项目/使用.md','# 使用\n\n'+
    '示例\n\n'.repeat(90)+'## 部署\n\n安装流程\n\n## 其他\n\n'+'尾行\n\n'.repeat(80)]]);
mock.closedTabs=[];
mock.activate=()=>chrome.webview.receive({data:{cmd:'activated'}});
mock.checks=0;
const basePost=chrome.webview.postMessage.bind(chrome.webview);
chrome.webview.postMessage=function(message){
  const {id,tab,cmd,data}=message,doc=mock.records.get(tab);
  const reply=(value,error)=>queueMicrotask(()=>this.receive({data:{id,value,error}}));
  if(cmd==='read'){
    const path=data||mock.first;
    for(const d of mock.records.values())if(d.path===path)return reply({...d,text:null});
    const d={tab:String(++mock.n),path,monitor:true,encoding:'UTF-8',newline:'LF',text:mock.pages.get(path)};
    mock.records.set(d.tab,d);return reply({...d});
  }
  if(cmd==='openLocalLink'){
    const [url,fragment]=data.split('#');
    this.receive({data:{cmd:'openPaths',paths:['D:/项目/'+url.slice(2)],fragment,origin:tab}});
    return reply(null);
  }
  if(cmd==='release')mock.closedTabs.push(doc.path);
  if(cmd==='reopen'){
    const path=mock.closedTabs.pop();
    if(path)mock.open(path);
    return reply(!!path);
  }
  if(cmd==='checkDisk'){
    mock.checks++;
    if(!mock.pages.has(doc.path))return reply(null,'找不到该文档');
    const check=()=>reply(mock.pages.get(doc.path)===doc.text);
    if(mock.waitCheck){mock.finishCheck=check;return}
    return check();
  }
  if(cmd==='previewDisk'){
    if(!mock.pages.has(doc.path))return reply(null,'找不到该文档');
    return reply(mock.pages.get(doc.path));
  }
  if(cmd==='reload')doc.text=mock.pages.get(doc.path);
  basePost(message);
};
"""


def check(page, source):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(3500)
    page.add_init_script(BRIDGE)
    page.goto(source.as_uri())
    js, press = page.evaluate, page.keyboard.press
    loc = page.locator
    def wait(condition):
        page.wait_for_function('()=>('+condition+')')
    wait('mock.ready')
    page.click('.md-link')
    wait('files.length===2&&!busy')
    assert js('editor.state.doc.lineAt(editor.state.selection.main.head).text') == '## 部署'
    press('Alt+ArrowLeft')
    assert js('file.path===mock.first')
    press('Alt+ArrowRight')
    assert js('editor.state.doc.lineAt(editor.state.selection.main.head).text') == '## 部署'
    press('Control+Shift+o')
    loc('#headings button').last.click()
    assert js('editor.state.doc.lineAt(editor.state.selection.main.head).text') == '## 其他'
    press('Alt+ArrowLeft')
    assert js('editor.state.doc.lineAt(editor.state.selection.main.head).text') == '## 部署'
    press('Control+Shift+o')
    print('PASS 跨文件中文标题、前进后退、大纲跳转')

    press('Control+f')
    page.fill('#findText','示例')
    expect(loc('#matches')).to_have_text('1 / 90')
    press('Enter')
    press('Control+Tab')
    expect(loc('#findBar')).to_be_hidden()
    press('Control+f')
    page.fill('#findText','定位测试')
    expect(loc('#matches')).to_have_text('1 / 90')
    press('Control+Tab')
    expect(loc('#findText')).to_have_value('示例')
    expect(loc('#findText')).to_be_focused()
    expect(loc('#matches')).to_have_text('2 / 90')
    press('Control+f')
    expect(loc('#matches')).to_have_text('2 / 90')
    press('Enter')
    expect(loc('#matches')).to_have_text('3 / 90')
    press('Control+w')
    wait('files.length===1&&!busy')
    expect(loc('#findText')).to_have_value('定位测试')
    press('Control+Shift+t')
    wait('files.length===2&&!busy')
    assert js('file.path.endsWith("使用.md")')
    press('Control+Tab')
    press('Escape')
    print('PASS 各标签独立恢复查找与重开已关闭文档')

    js('editor.scrollDOM.scrollTop=1380')
    page.wait_for_timeout(120)
    before=js('editor.scrollDOM.scrollTop')
    js("mock.pages.set(mock.first,mock.text+'来自外部');mock.activate()")
    wait('editor.state.doc.toString().endsWith("来自外部")&&!busy')
    page.wait_for_timeout(130)
    assert abs(js('editor.scrollDOM.scrollTop')-before)<10
    assert js('!file.dirty&&external.hidden')
    js("mock.pages.set(mock.first,mock.text+'再次打开');mock.open(mock.first)")
    wait('editor.state.doc.toString().endsWith("再次打开")&&!busy')
    assert js('files.length===2&&!file.dirty')
    press('F1')
    js("mock.pages.set(mock.first,mock.text+'打开设置中');mock.activate()")
    wait('deferredCheck')
    assert js('editor.state.doc.toString().endsWith("再次打开")')
    press('Escape')
    wait('editor.state.doc.toString().endsWith("打开设置中")&&!busy')
    print('PASS 切回窗口或重新打开，未编辑时刷新且保留原阅读位置')

    js("mock.waitCheck=true;mock.pages.set(mock.first,'磁盘新内容');mock.activate()")
    wait('!!mock.finishCheck')
    js("editor.dispatch({changes:{from:0,insert:'未保存'}});mock.waitCheck=false;mock.finishCheck()")
    expect(loc('#externalChange')).to_be_visible()
    assert js('file.dirty&&editor.state.doc.toString().startsWith("未保存")')
    page.click('#externalChange')
    expect(loc('#comparison')).to_be_visible()
    expect(loc('#theirs mark')).to_have_text('磁盘新内容')
    assert loc('#mine').text_content().startswith('未保存')
    page.screenshot(path=document.QA/'外部改动.png')
    page.set_viewport_size({'width':350,'height':500})
    assert js('comparison.scrollWidth<=comparison.clientWidth+1&&$("#status").scrollWidth<=$("#status").clientWidth+1')
    page.click('#loadChanges')
    page.click('#promptBox button:first-child')
    assert js('file.dirty')
    page.click('#externalChange')
    page.click('#loadChanges')
    page.click('#promptBox button:last-child')
    wait('!busy&&!file.dirty')
    assert js('editor.state.doc.toString()==="磁盘新内容"')
    expect(loc('.docTab.modified')).to_have_count(0)
    js("mock.pages.delete(mock.first);mock.activate()")
    expect(loc('#externalChange')).to_have_text('原文件不可用')
    assert js('editor.state.doc.toString()==="磁盘新内容"')
    assert not errors,errors
    print('PASS 异步探测期间继续输入、版本对比、取消、重新加载、移走文件')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('file',nargs='?',type=Path,default=document.SOURCE/'文档.html')
    args=parser.parse_args()
    document.QA=document.QA.parent/'文档导航校验'
    document.QA.mkdir(exist_ok=True,parents=True)
    for name in ['TEMP','TMP','TMPDIR']:
        os.environ[name]=str(document.QA)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True)
        try:
            check(browser.new_page(offline=True,viewport={'width':900,'height':710},locale='zh-CN'),
                  document.embedded(args.file.resolve()))
        finally:
            browser.close()
