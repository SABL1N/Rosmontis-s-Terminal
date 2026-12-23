"""使用两个隔离页面对比备忘录和 Markdown 配色，不打开个人文件。"""
import argparse
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
import 文档窗口 as document
import 桌面模拟 as memo

QA = document.SOURCE.parent/'构建'/'验证'/'主题同步'
COLORS = """()=>[document.documentElement.dataset.theme,document.documentElement.dataset.period,
    getComputedStyle(document.documentElement).colorScheme,
    ...themeColors.values('surface','field','ink','link','accent','line','section','selected')]"""


def check(browser, page_path, doc_path):
    panel=browser.new_page(offline=True,viewport=dict(width=416,height=753))
    errors=memo.setup(panel,page_path,count=0)
    page=browser.new_page(offline=True,viewport=dict(width=870,height=675),color_scheme='dark')
    page.set_default_timeout(4000)
    page.on('pageerror',lambda err: errors.append(str(err)))
    page.add_init_script(document.BRIDGE+"""
        const nativeHours=Date.prototype.getHours;
        Date.prototype.getHours=function(){return mock.hour??nativeHours.call(this)};
    """)
    page.goto(doc_path.as_uri())
    page.wait_for_function('()=>mock.ready')
    js=page.evaluate

    def compare(label):
        expected=panel.evaluate(COLORS)
        assert js(COLORS)==expected, (label,expected,js(COLORS))
        assert js('mock.frame')==expected[3]
        assert js("""()=>{
          const probe=document.createElement('span');
          probe.className='syntax-keyword';
          $('#editor').append(probe);
          const color=getComputedStyle(probe).color;
          probe.remove();
          const dark=getComputedStyle(document.documentElement).colorScheme==='dark';
          return color===(dark?'rgb(237, 172, 217)':'rgb(152, 64, 122)');
        }"""),label
        assert js("!file.dirty&&!mock.dirty"),label
        page.screenshot(path=QA/(label+'.png'))

    def sync():
        name=panel.evaluate('mock.theme')
        colors=panel.evaluate("mock.colors.split(',')")
        assert len(colors)==7 and colors[5:]==panel.evaluate("themeColors.values('surface','ink')")
        js("theme=>chrome.webview.receive({data:{cmd:'theme',theme}})",name)

    panel.click('#openRail')
    page.click('#toggleOutline')
    for name in ['forest','lake','apricot','lilac','midnight','graphite']:
        panel.click('#themeButton')
        panel.click('[data-choice="'+name+'"]')
        sync()
        assert js('documentTheme')==name
        page.emulate_media(color_scheme='light' if name in ('graphite','midnight') else 'dark')
        compare(name)

    panel.click('#themeButton')
    panel.click('#dynamicTheme')
    for hour in (5,7,11,14,17,19,21,1):
        panel.evaluate('h=>appearance.setHour(h)',hour)
        js('h=>mock.hour=h',hour)
        if hour==5:sync()
        else:js("chrome.webview.receive({data:{cmd:'activated'}})")
        compare('时段'+str(hour))

    # 模拟独立窗口跨整点运行，时段刷新不能影响文档编辑状态或用户焦点。
    js("""()=>{
      editor.dispatch({changes:{from:0,insert:'编辑未完成'},selection:{anchor:3,head:5}});
      editor.focus();editor.scrollDOM.scrollTop=130;
    }""")
    page.wait_for_timeout(100)
    snapshot="""()=>[editor.state.doc.toString(),editor.state.selection.toJSON(),
        editor.scrollDOM.scrollTop,editor.hasFocus,file.dirty,mock.dirty]"""
    before=js(snapshot)
    assert before[-3:]==[True,True,True]
    panel.click('[data-choice="lilac"]')
    sync()
    page.wait_for_timeout(100)
    assert js(snapshot)==before
    assert js("!document.documentElement.dataset.period&&getComputedStyle(document.documentElement).colorScheme==='light'")
    page.keyboard.press('Control+z')
    assert js("!file.dirty")
    # 署名只随使用说明滚动。主界面、快捷键面板及背景没有额外的落款。
    def credit(view, area, name):
        box=view.locator(area)
        mark=box.locator('.guideCredit')
        assert mark.locator('span[lang=en]').inner_text()=='AncientPot × GPT'
        assert mark.locator('span:last-child').inner_text()=='共同设计与开发'
        assert mark.evaluate('n=>n===n.parentElement.lastElementChild')
        assert box.evaluate('n=>n.scrollWidth<=n.clientWidth+1')
        assert not box.evaluate('n=>n.querySelector(".guideCredit").getBoundingClientRect().top<n.getBoundingClientRect().bottom')
        box.evaluate('n=>n.scrollTop=n.scrollHeight')
        view.wait_for_timeout(150)
        assert box.evaluate("""n=>{
          const rect=n.getBoundingClientRect(),credit=n.querySelector('.guideCredit').getBoundingClientRect();
          return rect.top<credit.top&&credit.bottom<=rect.bottom+1&&Math.abs(rect.x+rect.width/2-credit.x-credit.width/2)<10;
        }""")
        view.screenshot(path=QA/(name+'.png'))

    assert not panel.locator('.guideCredit:visible').count() and not page.locator('.guideCredit:visible').count()
    panel.set_viewport_size(dict(width=350,height=600))
    panel.click('#helpButton')
    credit(panel,'.manual .guideBody:visible','备忘录说明')
    panel.click('#guideTab3')
    credit(panel,'.manual .guideBody:visible','备忘录数据说明')
    panel.keyboard.press('Escape')
    panel.click('#shortcutButton')
    assert not panel.locator('.guideCredit:visible').count()
    js("chrome.webview.receive({data:{cmd:'theme',theme:'midnight'}})")
    page.keyboard.press('F1')
    credit(page,'#docGuide','文档说明')
    page.click('#docKeysTab')
    assert not page.locator('.guideCredit:visible').count()
    assert not errors,errors
    print('PASS 两个窗口的说明署名、滚动和快捷键面板')
    print('PASS 六款固定主题、七个动态时段、跨午夜及切回固定配色，保留正文、选区、滚动位置和撤销栈')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('doc',nargs='?',type=Path,default=document.SOURCE/'文档.html')
    parser.add_argument('memo',nargs='?',type=Path,default=document.SOURCE/'团子备忘录.html')
    args=parser.parse_args()
    document.QA=QA/'doc'
    document.QA.mkdir(exist_ok=True,parents=True)
    (QA/'memo').mkdir(exist_ok=True)
    for key in ['TEMP','TMP','TMPDIR']:os.environ[key]=str(QA)
    with sync_playwright() as runtime:
        browser=runtime.chromium.launch(headless=True)
        try:
            check(browser,memo.fixture(args.memo.resolve(),QA/'memo'),document.embedded(args.doc.resolve()))
        finally:browser.close()
