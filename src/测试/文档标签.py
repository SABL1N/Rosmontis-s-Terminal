"""离线模拟桌面文件表和来自其他进程的打开请求。不访问用户的实际文档。"""
import argparse
import os
from pathlib import Path
from playwright.sync_api import expect,sync_playwright
import 文档窗口 as document

BRIDGE=document.BRIDGE+r"""
Object.assign(mock,{
  records:new Map(),released:[],current:'',n:0,mode:'',
  first:'D:/项目/设计笔记.md',
  text:'# 资产说明\n\n## 路径与索引\n\n| 位置 | 用途 | 配套文件 |\n| --- | --- | --- |\n'+
       '| [backgrounds/](../assets/backgrounds/) | 地面和工作台的材质 | [目录元数据](../assets/backgrounds/catalog.json) · [预览](../assets/backgrounds/) |\n'+
       '| [boxes/](../assets/boxes/) | 料框及专属材质 | [目录元数据](../assets/boxes/catalog.json) · [内腔测量](../assets/cavities.json) |\n'+
       '| [parts/](../assets/parts/) | 工件模板及专属材质与纹理 | [材质说明](./材质说明.md) · [工件测量](../assets/parts/measure.json) |\n\n'+
       '## 车间地面与工作台\n\n查看 [项目说明](./项目说明.md) 了解如何生成资源。\n\n'+'更多内容。\n\n'.repeat(130),
  open(...paths){chrome.webview.receive({data:{cmd:'openPaths',paths}})}
});
chrome.webview.postMessage=function({id,tab,cmd,data}){
  const reply=(value,error,code)=>queueMicrotask(()=>this.receive({data:{id,value,error,code}}));
  if(cmd==='themeFrame'){mock.frame=data;return}
  if(cmd==='readDocumentKeys')return reply(mock.keys||null);
  if(cmd==='saveDocumentKeys'){mock.keys=data;return reply(null)}
  const doc=mock.records.get(tab);
  if(cmd==='read'){
    const path=data||mock.first;
    if(path.includes('无效'))return reply(null,'找不到文档');
    for(const item of mock.records.values())if(item.path===path)return reply({...item,text:null});
    const item={tab:String(++mock.n),path,text:mock.text,encoding:'UTF-8',newline:'LF'};
    mock.records.set(item.tab,item);
    return reply({...item});
  }
  if(cmd==='ready'){mock.ready=true;return}
  if(cmd==='close'){mock.closed++;return}
  if(cmd==='failed'){mock.failed=data;return}
  if(!doc)throw Error('未关联的标签 '+tab+' '+cmd);
  if(cmd==='dirty'){mock.current=tab;mock.dirty=data==='1';return}
  if(cmd==='release'){mock.records.delete(tab);mock.released.push(tab);return reply(null)}
  if(cmd==='save'||cmd==='saveAs'){
    if(mock.mode==='cancel')return reply(null);
    if(mock.mode==='conflict')return reply(null,'已更改','conflict');
    if(cmd==='saveAs')doc.path='D:/测试/另存副本.md';
    doc.text=data;
    const finish=()=>reply({...doc,text:null});
    if(mock.mode==='slow'){mock.finish=finish;return}
    return finish();
  }
  if(cmd==='reload')return reply({...doc});
  if(cmd==='openLocalLink'){mock.open('D:/项目/'+data.slice(2));return reply(null)}
  if(cmd==='open'){mock.open('D:/项目/项目说明.md','D:/项目/资产说明.md');return reply(null)}
  throw Error('unexpected '+cmd)
};
"""

def check(page,source):
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_default_timeout(3500)
    page.add_init_script(BRIDGE)
    page.goto(source.as_uri())
    js,press,insert=page.evaluate,page.keyboard.press,page.keyboard.insert_text
    loc,wait=page.locator,page.wait_for_function
    def idle():
        wait("!busy&&!openQueue.length")
        page.wait_for_timeout(65)
        assert not errors,errors
    def current(suffix):
        idle()
        assert js('s=>file.path.endsWith(s)',suffix),js('file.path')
        assert js('mock.current===file.tab')
        expect(loc('#editor .cm-editor')).to_have_count(1)

    wait('mock.ready||mock.failed')
    expect(loc('#tabStrip')).to_be_hidden()
    js("editor.dispatch({changes:{from:0,insert:'草稿一'}});editor.scrollDOM.scrollTop=1800")
    idle()
    y=js('editor.scrollDOM.scrollTop')
    press('Control+o')
    current('资产说明.md')
    expect(loc('[role=tab]')).to_have_count(3)
    expect(loc('.docTab.modified')).to_have_count(1)
    page.click('#toggleOutline')
    loc('td').nth(4).hover()
    page.wait_for_timeout(115)
    page.screenshot(path=document.QA/'多文档.png')
    loc('.md-col-handle').nth(1).click()
    expect(loc('.md-picked')).to_have_count(4)
    press('Delete')
    expect(loc('th')).to_have_count(2)
    press('Control+Tab')
    current('设计笔记.md')
    assert abs(js('editor.scrollDOM.scrollTop')-y)<5,js('editor.scrollDOM.scrollTop')
    assert js("file.dirty&&editor.state.doc.toString().startsWith('草稿一')")
    press('Control+z')
    assert js("!file.dirty&&editor.state.doc.toString()===mock.text")
    press('Control+y')
    press('Control+Shift+Tab')
    current('资产说明.md')
    expect(loc('th')).to_have_count(2)
    press('Control+z')
    expect(loc('th')).to_have_count(3)
    assert js("!file.dirty&&editor.state.doc.toString()===mock.text")
    page.get_by_text('材质说明',exact=True).click()
    current('材质说明.md')
    js("mock.open('D:/项目/设计笔记.md')")
    current('设计笔记.md')
    assert js("file.dirty&&editor.state.doc.toString().startsWith('草稿一')")
    expect(loc('[role=tab]')).to_have_count(4)
    print('PASS 批量打开、链接、重复打开、阅读位置与独立撤销')

    js("mock.open('D:/无效.md','D:/另一个项目/设计笔记.md')")
    current('另一个项目/设计笔记.md')
    expect(loc('.tabFolder')).to_have_count(2)
    loc('td').nth(1).click()
    press('Control+a')
    insert('单元格草稿')
    loc('[role=tab]').first.click()
    current('D:/项目/设计笔记.md')
    loc('[role=tab]').last.click()
    current('另一个项目/设计笔记.md')
    assert js("file.dirty&&editor.state.doc.toString().includes('单元格草稿')")
    press('Control+s')
    idle()
    assert js("mock.records.get(file.tab).text.includes('单元格草稿')&&!file.dirty")
    press('Control+Shift+s')
    current('另存副本.md')
    expect(loc('.tabFolder')).to_have_count(0)
    js("mock.mode='slow';editor.dispatch({changes:{from:0,insert:'正在保存'}})")
    press('Control+s')
    js("mock.open('D:/验证/等待.md');editor.dispatch({changes:{from:0,insert:'后续编辑'}});mock.mode='';mock.finish()")
    current('等待.md')
    press('Control+w')
    current('另存副本.md')
    assert js("file.dirty&&editor.state.doc.toString().startsWith('后续编辑正在保存')")
    assert js("mock.records.get(file.tab).text.startsWith('正在保存')")
    print('PASS 同名目录、单元格切换、另存为、并发保存与读取失败隔离')

    loc('.docTab .icon').nth(1).click()
    current('另存副本.md')
    expect(loc('[role=tab]')).to_have_count(4)
    loc('.docTab').nth(1).click(button='middle')
    current('另存副本.md')
    expect(loc('[role=tab]')).to_have_count(3)
    js("chrome.webview.receive({data:{cmd:'requestClose'}})")
    page.click('#promptBox button:nth-child(2)')
    expect(loc('#detail')).to_have_text('设计笔记.md')
    press('Escape')
    idle()
    assert js('!mock.closed&&files.length===3&&files.filter(f=>f.dirty).length===2')
    press('Control+w')
    page.click('#promptBox button:last-child')
    current('材质说明.md')
    expect(loc('[role=tab]')).to_have_count(2)
    press('Control+w')
    current('另存副本.md')
    expect(loc('#tabStrip')).to_be_hidden()
    print('PASS 后台标签关闭、中键关闭、窗口退出确认中途取消与仅存单标签')

    page.set_viewport_size(dict(width=386,height=590))
    js("chrome.webview.receive({data:{cmd:'theme',theme:'midnight'}})")
    js("mock.open(...Array.from({length:12},(_,i)=>'D:/项目/这是名称比较长的说明资料'+i+'.md'))")
    current('11.md')
    expect(loc('#tabsLeft')).to_be_visible()
    expect(loc('.docTab.current')).to_be_in_viewport()
    page.screenshot(path=document.QA/'窄屏.png')
    press('Control+Tab')
    current('另存副本.md')
    expect(loc('.docTab.current')).to_be_in_viewport()
    assert js("root.scrollWidth<=root.clientWidth+1")
    js("chrome.webview.receive({data:{cmd:'requestClose'}})")
    page.click('#promptBox button:last-child')
    idle()
    assert js("mock.closed===1&&mock.records.get(file.tab).text.startsWith('后续编辑')")
    print('PASS 窄屏多标签滚动、深色模式、整窗关闭与未保存确认')

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('file',nargs='?',type=Path,default=document.SOURCE/'文档.html')
    args=parser.parse_args()
    document.QA=document.QA.parent/'文档标签'
    document.QA.mkdir(exist_ok=True,parents=True)
    for key in ['TEMP','TMP','TMPDIR']:os.environ[key]=str(document.QA)
    with sync_playwright() as runtime:
        browser=runtime.chromium.launch(headless=True)
        try:check(browser.new_page(offline=True,viewport=dict(width=980,height=740),locale='zh-CN'),document.embedded(args.file.resolve()))
        finally:browser.close()
