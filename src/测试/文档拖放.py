"""使用模拟剪贴板与图片桥接，验证拖动、工作表粘贴和丢图修复。"""
import argparse
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
import 文档窗口 as document
from 表格交互 import BRIDGE
from 图片插入 import mock_picker


def check(page, file):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(3500)
    page.add_init_script(BRIDGE)
    page.goto(file.as_uri())
    page.wait_for_function("mock.ready||mock.failed")
    finish = mock_picker(page)
    js, loc, press = page.evaluate, page.locator, page.keyboard.press

    def load(text):
        js('t=>{mock.disk.text=t;return load(true)}', text)

    def doc():
        return js('editor.state.doc.toString()')

    def undo(before):
        press('Control+z')
        assert doc() == before, doc()
        assert not errors, errors

    def drag(source, target, x=.5, y=.5, cancel=False):
        source.hover()
        page.mouse.down()
        try:
            rect = target.bounding_box()
            page.mouse.move(rect['x']+rect['width']*x, rect['y']+rect['height']*y, steps=7)
            expect(loc('.md-drop-marker')).to_be_visible()
            if cancel:
                press('Escape')
        finally:
            page.mouse.up()
        expect(loc('.md-drop-marker')).to_have_count(0)

    def paste(target, text):
        assert target.evaluate("""(el,text)=>{
            const data=new DataTransfer();
            data.setData('text/plain',text);
            data.setData('text/html','<table></table>');
            return !el.dispatchEvent(new ClipboardEvent('paste',{
                bubbles:true,cancelable:true,clipboardData:data
            }));
        }""", text)

    sample = '# 标题\n\n| A | B | C |\n| :--- | --- | ---: |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |\n\n尾段\n'
    load(sample)
    row, col = loc('.md-row-handle'), loc('.md-col-handle')
    drag(row.nth(1), row.last, y=.75, cancel=True)
    assert doc() == sample
    drag(row.nth(1), row.last, y=.75)
    assert '| 4 | 5 | 6 |\n| 1 | 2 | 3 |' in doc()
    undo(sample)
    drag(col.last, col.first, x=.25)
    assert '| C | A | B |\n| ---: | :--- | --- |\n| 3 | 1 | 2 |' in doc()
    undo(sample)
    print('PASS 手柄拖动排序、保留对齐、取消与撤销')

    loc('td').last.click()
    paste(loc('td textarea'), 'a\tb\r\nc|x\t"first\nsecond"\r\n')
    assert '| 4 | 5 | a | b |\n|  |  | c\\|x | first second |' in doc(), doc()
    expect(loc('th')).to_have_count(4)
    expect(loc('td')).to_have_count(12)
    undo(sample)
    load('')
    paste(loc('#editor .cm-content'), '区域\t材质\r\n工件\t铜\r\n')
    expect(loc('th')).to_have_text(['区域', '材质'])
    expect(loc('td')).to_have_text(['工件', '铜'])
    undo('')
    print('PASS Excel 跨行列粘贴、转义、嵌入换行、扩展表格与新建')

    ref = '![图|88](<./示例.png> "名称")'
    linked = '[![图](./可点.png)](./链接.md)'
    sample = f'# 标题\n\n前文 {ref} 末尾\n\n目标段落\n\n| A | B |\n| --- | --- |\n| {linked} | 空白 |\n\n尾段'
    load(sample)
    image = loc('.cm-line .md-photo img')
    target = loc('.cm-line').filter(has_text='目标段落')
    drag(image, target)
    assert '目标段落'+ref in doc() and doc().count(ref) == 1
    undo(sample)
    drag(image, loc('td').last, x=.78)
    assert r'空白![图\|88]' in doc()
    expect(loc('td img')).to_have_count(2)
    undo(sample)
    drag(loc('td img'), target)
    assert '目标段落'+linked in doc() and not js('mock.links.length')
    undo(sample)
    js('desktopApp.imageStamp=async()=>null;window.dispatchEvent(new Event("focus"))')
    loc('.photoChoose').first.click()
    finish('D:/项目/测试 #1.png')
    assert doc() == sample.replace('示例.png','测试 %231.png'), doc()
    undo(sample)
    print('PASS 正文与表格互拖、图文链接、丢图重新选择、标题与宽度保留')

    js("""()=>{
        desktopApp.imageStamp=async p=>p.endsWith('lost.png')?null:'1';
        desktopApp.copyImages=async parts=>{
          if(parts.some(x=>x.path?.endsWith('lost.png')))throw new Error('图片丢失或无法读取');
          mock.copy=parts;
        };
        desktopApp.writeText=async text=>mock.text=text;
        mock.run=()=>{mock.done=photos.copy([{text:'示意图'},{path:'D:/lost.png'},{path:'D:/ok.png'}])};
    }""")
    for choice in ('取消', '仅复制文字', '跳过缺图'):
        js('mock.run()')
        expect(loc('.photoFallback p')).to_contain_text('lost.png')
        loc('.photoFallback button').filter(has_text=choice).click()
        assert js('mock.done') == (choice != '取消')
        if choice == '取消':
            assert js('!mock.text&&!mock.copy')
        elif choice == '仅复制文字':
            assert js('mock.text==="示意图"&&!mock.copy')
        else:
            assert js('mock.copy') == [{'text':'示意图'}, {'path':'D:/ok.png'}]
    assert not errors, errors
    print('PASS 缺图时取消、仅文字、跳过缺图三种选择与复制结果')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('file', nargs='?', type=Path, default=document.SOURCE/'文档.html')
    args = parser.parse_args()
    document.QA = document.QA.parent/'文档拖放'
    document.QA.mkdir(exist_ok=True, parents=True)
    for key in ('TEMP', 'TMP', 'TMPDIR'):
        os.environ[key] = str(document.QA)
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(headless=True)
        try:
            check(browser.new_page(offline=True, viewport=dict(width=940,height=780), locale='zh-CN'),
                  document.embedded(args.file.resolve()))
        finally:
            browser.close()
