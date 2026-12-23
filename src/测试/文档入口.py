"""备忘录侧栏的文档入口，使用模拟系统命令，不修改实际文件关联。"""
from 桌面模拟 import run_pages, setup, SOURCE


def check(page, file):
    errors = setup(page, file, count=0)
    js,click=page.evaluate,page.click
    js("""()=>{
      const bridge=window.chrome.webview,old=bridge.postMessage.bind(bridge);
      mock.commands=[];
      bridge.postMessage=m=>{
        if(!['openMarkdown','associateMarkdown'].includes(m.cmd))return old(m);
        mock.commands.push(m.cmd);
        queueMicrotask(()=>bridge.receive({data:{id:m.id,value:mock.answer}}));
      };
      mock.original=JSON.stringify(db);
    }""")
    click('#openRail')
    for height in (753,530,425,330):
        page.set_viewport_size(dict(width=416,height=height))
        assert js("$('#rail footer').scrollWidth<=$('#rail footer').clientWidth")
        assert js("$('#markdownButton').getBoundingClientRect().bottom<=innerHeight")
    page.set_viewport_size(dict(width=416,height=753))
    click('#markdownButton')
    assert js('mock.commands.length===0 && modal.open')
    directory=SOURCE.parent/'构建'/'验证'/'文档入口'
    page.screenshot(path=directory/'入口.png')
    click('#openMarkdown')
    assert js("mock.commands.join()==='openMarkdown' && modal.open")
    js("mock.answer='ok'")
    click('#openMarkdown')
    assert js("!modal.open&&root.classList.contains('drawer')")
    click('#markdownButton')
    click('#associateMarkdown')
    assert js("mock.commands.join()==='openMarkdown,openMarkdown,associateMarkdown' && !modal.open")
    assert js("!mock.writes && mock.original===JSON.stringify(db)")
    assert not errors, errors
    print('PASS 文档入口、取消选择、显式请求默认设置，不影响备忘录数据和当前视图')


if __name__=='__main__':
    run_pages(check,'文档入口')
