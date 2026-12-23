"""模拟异步文件选择器，验证取消、失焦、单元格及切换标签时的插图位置。"""
import argparse
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
import 文档窗口 as document
import 文档标签 as tabs
import 桌面模拟 as memo

QA=document.SOURCE.parent/'构建'/'验证'/'图片插入'
PHOTO='D:/项目/图示 01#1.png'
REL='![图片](<./图示 01%231.png>)'
ABS='![图片](<'+PHOTO+'>)'


def open_photo(page, image):
    """检查常驻图标在图片右上角，点击图片中央不会打开查看器。"""
    viewer = page.locator('#photoViewer')
    box = image.locator('xpath=ancestor::*[contains(@class,"md-photo")][1]')
    zoom = box.locator('button.photoZoom[aria-label="查看大图"]')
    page.mouse.move(1, 1)
    expect(zoom).to_be_visible()
    assert zoom.evaluate('el=>Number(getComputedStyle(el).opacity)') > 0
    pic, button = image.bounding_box(), zoom.bounding_box()
    right = pic['x'] + pic['width'] - button['x'] - button['width']
    assert 0 < right <= 9 and 0 < button['y'] - pic['y'] <= 9, (pic, button)
    assert button['x'] > pic['x'] + pic['width']/2
    assert button['y'] + button['height'] <= pic['y'] + pic['height']
    image.click()
    expect(viewer).to_be_hidden()
    expect(page.locator('.md-table textarea')).to_have_count(0)
    zoom.click()
    expect(viewer).to_be_visible()
    expect(page.locator('#photoStage img')).to_be_visible()


def mock_picker(page):
    page.route('https://memo-image.invalid/**',lambda route:route.fulfill(
        content_type='image/svg+xml',
        body='<svg xmlns="http://www.w3.org/2000/svg" width="84" height="46"><rect width="84" height="46" fill="#acd"/></svg>'))
    page.evaluate("""()=>{
      desktopApp.pickImage=()=>new Promise(done=>{mock.finishPhoto=done});
      desktopApp.imageStamp=async()=>'synthetic';
    }""")

    def finish(path=PHOTO):
        page.evaluate('path=>{const done=mock.finishPhoto;mock.finishPhoto=null;done(path)}',path)
        page.wait_for_timeout(65)
    return finish


def check_doc(page,source):
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_default_timeout(3500)
    page.add_init_script(tabs.BRIDGE+r"""
      mock.text='段首段尾\n\n| 目录 | 内容 |\n| --- | --- |\n| 项目 | 示例文字 |\n';
    """)
    page.goto(source.as_uri())
    page.wait_for_function('mock.ready||mock.failed')
    js,press,click=page.evaluate,page.keyboard.press,page.click
    finish=mock_picker(page)

    def select(a,b=None):
        js('([anchor,head])=>{editor.focus();editor.dispatch({selection:{anchor,head}})}',[a,a if b is None else b])

    original=js('editor.state.doc.toString()')
    select(2)
    click('#insertPhoto')
    assert js('editor.hasFocus&&!!mock.finishPhoto')
    # 模拟对话框带走焦点且选区意外回到起点。
    js("editor.contentDOM.blur();editor.dispatch({selection:{anchor:0}})")
    finish()
    assert js("editor.state.doc.toString()")==original[:2]+REL+original[2:]
    assert js("editor.hasFocus&&editor.state.selection.main.head")==2+len(REL)
    expect(page.locator('.md-photo')).to_have_count(1)
    press('Control+z')
    assert js('editor.state.doc.toString()')==original
    assert js('!file.dirty&&editor.state.selection.main.head===2')
    select(3,1)
    click('#insertPhoto')
    js("editor.contentDOM.blur();editor.dispatch({selection:{anchor:0}})")
    finish(None)
    assert js('editor.hasFocus&&editor.state.selection.main.anchor===3&&editor.state.selection.main.head===1')
    assert js('!file.dirty')
    print('PASS 正文光标原位插入、恢复焦点、单步撤销、取消后保留反向选区')

    page.locator('td').last.click()
    field=page.locator('td textarea')
    field.evaluate('node=>node.setSelectionRange(2,2)')
    click('#insertPhoto')
    expect(field).to_be_focused()
    field.evaluate("node=>{node.blur();node.setSelectionRange(0,0)}")
    finish(None)
    expect(field).to_be_focused()
    assert field.evaluate('input=>input.selectionStart')==2
    click('#insertPhoto')
    field.evaluate("node=>{node.blur();node.setSelectionRange(0,0)}")
    finish()
    expect(field).to_have_count(0)
    assert js('editor.hasFocus')
    expect(page.locator('td .md-inline-photo img')).to_be_visible()
    press('Control+z')
    assert js('editor.state.doc.toString()')==original
    press('Control+y')
    expect(page.locator('td')).to_have_count(2)
    assert js("editor.state.doc.toString()")==original.replace('示例文字','示例'+REL+'文字')
    photo=page.locator('td .md-inline-photo')
    expect(photo).to_have_count(1)
    expect(photo.locator('img')).to_be_visible()
    open_photo(page,photo.locator('img'))
    expect(page.locator('#photoName')).to_have_text('图示 01#1.png')
    expect(field).to_have_count(0)
    click('#photoClose')
    expect(page.locator('#photoViewer')).to_be_hidden()
    assert js('editor.hasFocus')
    press('Control+z')
    assert js('editor.state.doc.toString()')==original
    expect(photo).to_have_count(0)
    print('PASS 单元格原位插图、点击放大图标、关闭恢复焦点、单步撤销与表格结构')

    select(1)
    click('#insertPhoto')
    js("mock.open('D:/项目/其他.md')")
    page.wait_for_function('files.length===2&&!busy')
    finish()
    assert js("file.path.endsWith('其他.md')&&!file.dirty&&editor.state.doc.toString()===mock.text")
    press('Control+Tab')
    assert js("file.path===mock.first&&!file.dirty&&editor.state.doc.toString()===mock.text")
    assert not errors,errors
    print('PASS 选择期间切换标签不插错文档')


def check_memo(page,source):
    errors=memo.setup(page,source,count=0)
    js,click=page.evaluate,page.click
    finish=mock_picker(page)
    page.fill('#capture','P2 左右')
    js('$capture.setSelectionRange(1,1)')
    click('#captureImage')
    assert js('document.activeElement===$capture')
    js('$capture.blur();$capture.setSelectionRange(0,0)')
    finish(None)
    assert js('document.activeElement===$capture&&$capture.selectionStart===1&&!modal.open')
    click('#captureImage')
    finish()
    assert js('editing.editor.state.doc.toString()')=='左'+ABS+'右'
    assert js('editing.editor.hasFocus')
    js("editing.editor.dispatch({selection:{anchor:0}})")
    click('#editImage')
    assert js("editing.editor.hasFocus")
    finish()
    assert js('editing.editor.state.doc.toString()')==ABS+'左'+ABS+'右'
    js("""()=>new Promise(done=>{
      modal.addEventListener('close',()=>done(),{once:true})
      modal.close()
    })""")
    assert js('!editing')
    js("db.documentDraft='草稿内容';go('draft');draftEditor.focus();draftEditor.dispatch({selection:{anchor:2}})")
    click('#draftImage')
    assert js("draftEditor.hasFocus")
    js("draftEditor.contentDOM.blur();draftEditor.dispatch({selection:{anchor:0}})")
    finish()
    assert js('db.documentDraft')=='草稿'+ABS+'内容'
    assert js('draftEditor.hasFocus')
    assert not errors,errors
    print('PASS 备忘录快速输入、编辑窗口、临时草稿均保留插图位置')

    js(r"""s=>{
      const v=draftEditor, grid='| 表格 | 图片 |\n|---|---|\n| 示例 | 测试 |\n';
      v.dispatch({changes:{from:0,to:v.state.doc.length,insert:grid}});
      const at=grid.indexOf('测试');
      v.dispatch({changes:{from:at,insert:s},selection:{anchor:at+s.length},userEvent:'input.paste'});
    }""",ABS)
    picture=page.locator('#documentDraft td .md-inline-photo img')
    expect(picture).to_be_visible()
    picture.click(modifiers=['Alt'])
    expect(page.locator('#documentDraft .md-table')).to_have_count(0)
    assert ABS in js('draftEditor.state.doc.toString()')
    js('draftEditor.dispatch({selection:{anchor:0}})')
    expect(picture).to_be_visible()
    open_photo(page,picture)
    assert not errors,errors
    print('PASS 临时草稿表格中粘贴图片、查看原文和放大')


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
            check_doc(browser.new_page(offline=True,viewport=dict(width=900,height=720),locale='zh-CN'),
                      document.embedded(args.doc.resolve()))
            check_memo(browser.new_page(offline=True,viewport=dict(width=420,height=760),locale='zh-CN'),
                       memo.fixture(args.memo.resolve(),QA/'memo'))
        finally:browser.close()
