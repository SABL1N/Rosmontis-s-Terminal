"""离线验证表格图片粘贴、预览、源码编辑及正文图片交互。"""
import argparse
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

import 文档窗口 as document
from 图片插入 import mock_picker, open_photo
from 表格交互 import BRIDGE


PHOTO = '![示意图](<./图示 01%231.png>)'
CHANGED = '![更新](./修改后.png)'
BODY = '![正文](./正文.png)'
SAMPLE = f"""# 插图测试

| 名称 | 图片 |
| --- | --- |
| 示例 | 原内容 |

{BODY}

尾段文字
"""


def paste(field, text):
    # 在键盘默认动作发生前以测试数据模拟浏览器的粘贴事件，不读写系统剪贴板。
    field.evaluate("""(input, text) => {
        function onKey(event) {
            if (!event.ctrlKey || event.key.toLowerCase() !== 'v') return;
            event.preventDefault();
            input.removeEventListener('keydown', onKey);
            const clipboardData = new DataTransfer();
            clipboardData.setData('text/plain', text);
            const options = {bubbles:true, cancelable:true, clipboardData};
            if (!input.dispatchEvent(new ClipboardEvent('paste', options))) return;
            const change = {bubbles:true, data:text, inputType:'insertFromPaste'};
            if (!input.dispatchEvent(new InputEvent('beforeinput', {...change, cancelable:true}))) return;
            input.setRangeText(text, input.selectionStart, input.selectionEnd, 'end');
            input.dispatchEvent(new InputEvent('input', change));
        }
        input.addEventListener('keydown', onKey);
    }""", text)
    field.press('Control+v')


def check(page, file):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(3500)
    page.add_init_script(BRIDGE)
    page.goto(file.as_uri())
    page.wait_for_function('mock.ready || mock.failed')
    assert not errors and not page.evaluate('mock.failed'), errors
    mock_picker(page)
    page.evaluate('text => {mock.disk.text=text; return load(true)}', SAMPLE)
    press, insert = page.keyboard.press, page.keyboard.insert_text
    cell = page.locator('.md-table td').last
    field = cell.locator('textarea')
    photo = cell.locator('.md-photo img')
    viewer = page.locator('#photoViewer')

    def hint(target, label, keys):
        target.hover()
        tip = page.locator('#hoverHint[aria-hidden="false"]')
        expect(tip.locator('.hintLabel')).to_have_text(label)
        expect(tip.locator('kbd')).to_have_text(keys)

    hint(page.locator('#saveCopy'), '另存为', ['Ctrl', 'Shift', 'S'])
    hint(page.locator('.md-row-handle').first, '选择第 1 行', ['Delete'])
    cell.click()
    expect(field).to_be_focused()
    press('Control+a')
    paste(field, '普通文本')
    expect(field).to_have_value('普通文本')
    expect(field).to_be_focused()
    press('Escape')
    expect(cell).to_have_text('原内容')
    print('PASS 粘贴普通文字时保留单元格编辑状态')

    cell.click()
    press('Control+a')
    paste(field, PHOTO)
    expect(photo).to_be_visible()
    expect(field).to_have_count(0)
    assert page.evaluate('editor.state.doc.toString()') == SAMPLE.replace('原内容', PHOTO)
    assert not page.evaluate('mock.links.length')
    press('Control+z')
    expect(cell).to_have_text('原内容')
    press('Control+y')
    expect(photo).to_be_visible()
    hint(photo, '图示 01#1.png', ['Alt', '单击'])
    print('PASS 单元格 Ctrl+V 粘贴本地图片引用后无需回车即显示，可撤销和重做')

    photo.click(modifiers=['Alt'])
    expect(viewer).to_be_hidden()
    expect(field).to_have_value(PHOTO)
    expect(field).to_be_focused()
    press('Control+a')
    insert(CHANGED)
    press('Enter')
    expect(photo).to_be_visible()
    assert page.evaluate('editor.state.doc.toString()') == SAMPLE.replace('原内容', CHANGED)
    photo.click(modifiers=['Alt'])
    expect(field).to_have_value(CHANGED)
    press('Control+a')
    insert('不保留的内容')
    press('Escape')
    expect(photo).to_be_visible()
    assert page.evaluate('editor.state.doc.toString()') == SAMPLE.replace('原内容', CHANGED)
    open_photo(page, photo)
    expect(page.locator('#photoName')).to_have_text('修改后.png')
    page.click('#photoClose')
    expect(viewer).to_be_hidden()
    print('PASS Alt+单击表格图片编辑原文，Enter 更新、Esc 取消，点击放大图标查看大图')

    body = page.locator('#editor .cm-line .md-photo img')
    expect(body).to_be_visible()
    body.click(modifiers=['Alt'])
    expect(viewer).to_be_hidden()
    expect(page.locator('#editor .cm-line').filter(has_text=BODY)).to_be_visible()
    page.get_by_text('尾段文字', exact=True).click()
    expect(body).to_be_visible()
    assert page.evaluate('editor.state.doc.toString()') == SAMPLE.replace('原内容', CHANGED)
    assert not errors, errors
    print('PASS Alt+单击正文图片显示原文，点击其他段落后恢复图片')

    linked = SAMPLE.replace('示例 | 原内容', '[文件](./附录.md) | '+PHOTO+' '+CHANGED)
    page.evaluate('s=>{mock.disk.text=s;return load(true)}',linked)
    source=page.locator('.md-table-source')
    close=page.locator('#returnTable')
    page.locator('.md-table').hover()
    source.click()
    expect(close).to_be_visible()
    expect(page.locator('.md-table')).to_have_count(0)
    raw=page.locator('.cm-line.md-block').all_text_contents()
    assert any('[文件](./附录.md)' in row and PHOTO in row and CHANGED in row for row in raw),raw
    assert not page.evaluate('file.dirty')
    press('Escape')
    expect(photo).to_have_count(2)
    press('Control+Shift+e')
    expect(close).to_be_visible()
    page.evaluate("s=>editor.dispatch({selection:{anchor:editor.state.doc.toString().indexOf(s)+s.length}})", PHOTO)
    press('Delete')
    assert page.evaluate('editor.state.doc.toString()')==linked.replace(PHOTO,'')
    press('Control+z')
    assert page.evaluate('editor.state.doc.toString()')==linked
    close.click()
    expect(photo).to_have_count(2)
    photo.last.click(modifiers=['Alt'])
    assert field.evaluate('n=>n.selectionStart')==len(PHOTO)+3
    press('End')
    press('Delete')
    expect(field).to_have_value(PHOTO+' ')
    press('Control+z')
    expect(field).to_have_value(PHOTO+' '+CHANGED)
    press('Escape')
    # 等待表格恢复两张缩略图并完成布局，再测量下一段的图片坐标。
    expect(photo.last).to_be_visible()
    body.scroll_into_view_if_needed()
    box=body.bounding_box()
    page.mouse.click(box['x']+box['width']+3,box['y']+box['height']/2)
    press('Delete')
    assert page.evaluate('editor.state.doc.toString()')==linked.replace(BODY,'')
    press('Control+z')
    assert page.evaluate('editor.state.doc.toString()')==linked
    print('PASS 整表原文保留链接和图片，表格、单元格与正文 Delete 删除引用及撤销')

    press('F1')
    expect(page.locator('#docGuide')).to_be_visible()
    expect(page.locator('#docGuide .keyCombo').filter(has_text='单击').locator('kbd')).to_have_text(['Alt', '单击'])
    page.click('#docKeysTab')
    page.click('[data-doc-key=tableSource]')
    expect(page.locator('#docKeyHint kbd')).to_have_text('Esc')
    press('Control+s')
    expect(page.locator('#docKeySave')).to_be_disabled()
    page.click('[data-doc-key=tableSource]')
    press('F6')
    page.select_option('[data-doc-key=source]','Ctrl+Click')
    page.click('#docKeySave')
    expect(page.locator('#docSettings')).to_be_hidden()
    saved=page.evaluate('mock.keys')
    assert saved
    page.evaluate("docSettings.init(async()=>'{}')")
    assert page.evaluate("docSettings.get('tableSource')==='Ctrl+Shift+E'")
    page.evaluate('docSettings.init(request)')
    hint(photo.first, '图示 01#1.png', ['Ctrl', '单击'])
    hint(page.locator('.md-table .md-link').first, '打开文档', ['Ctrl', '单击'])
    hint(source, '查看表格原文', ['F6'])
    page.locator('.md-table').hover()
    press('F6')
    expect(close).to_be_visible()
    hint(close, '返回表格', ['Esc'])
    press('Escape')
    photo.first.click(modifiers=['Control'])
    expect(field).to_be_visible()
    press('Escape')
    page.click('#docHelp')
    expect(page.locator('#docGuide .keyCombo').filter(has_text='单击').locator('kbd')).to_have_text(['Ctrl', '单击'])
    page.click('#docKeysTab')
    page.click('#docKeyReset')
    page.click('#docKeySave')
    expect(page.locator('#docSettings')).to_be_hidden()
    assert page.evaluate('mock.keys')=='{}'
    assert page.evaluate("docSettings.get('tableSource')==='Ctrl+Shift+E' && docSettings.get('source')==='Alt+Click'")
    hint(photo.first, '图示 01#1.png', ['Alt', '单击'])
    assert not errors, errors
    print('PASS 使用说明、键位冲突、修改键盘和鼠标组合、读取配置与恢复默认')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('file', nargs='?', type=Path, default=document.SOURCE/'文档.html')
    args = parser.parse_args()
    document.QA = document.QA.parent/'表格图片'
    document.QA.mkdir(exist_ok=True, parents=True)
    for key in ['TEMP', 'TMP', 'TMPDIR']:
        os.environ[key] = str(document.QA)
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(headless=True)
        try:
            check(browser.new_page(offline=True, viewport=dict(width=900, height=750), locale='zh-CN'),
                  document.embedded(args.file.resolve()))
        finally:
            browser.close()
