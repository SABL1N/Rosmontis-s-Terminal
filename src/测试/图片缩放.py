"""离线验证正文和表格图片的边缘拖动、撤销、预览与保存重开。"""
import argparse
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

import 文档窗口 as document
from 图片插入 import mock_picker, open_photo
from 表格交互 import BRIDGE


BODY = '![正文](<./正文 图.png> "保留标题")'
CELL = '![表图](./表图.png)'
LINKED = '![缩略图](./缩略图.png)'
SAMPLE = f"""# 图片尺寸测试

前文 {BODY} 后文

| 名称 | 图片 | 备注 |
| --- | :---: | --- |
| 示例 | {CELL} [{LINKED}](./原图.png) | 保留这一列 |

尾段文字
"""


def check(page, file):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(3500)
    page.add_init_script(BRIDGE)
    page.goto(file.as_uri())
    page.wait_for_function('mock.ready || mock.failed')
    assert not errors and not page.evaluate('mock.failed'), errors
    mock_picker(page)
    js, press, mouse = page.evaluate, page.keyboard.press, page.mouse
    js('s=>{mock.disk.text=s;return load(true)}', SAMPLE)
    viewer = page.locator('#photoViewer')
    field = page.locator('.md-table textarea')
    body = page.locator('.cm-line .md-photo img')
    cell = page.locator('td .md-photo img').first
    linked = page.locator('td .md-link .md-photo img')
    for image in (body, cell, linked):
        expect(image).to_be_visible()

    def source():
        return js('editor.state.doc.toString()')

    def verify(image, expected, width):
        assert not errors, errors
        expect(viewer).to_be_hidden()
        expect(field).to_have_count(0)
        expect(page.locator('th')).to_have_count(3)
        expect(page.locator('td')).to_have_count(3)
        expect(page.locator('td').last).to_have_text('保留这一列')
        expect(image).to_be_visible()
        assert not js('mock.links.length')
        assert source() == expected, source()
        rect = image.bounding_box()
        assert abs(rect['width'] - width) < 1, rect
        assert abs(rect['height'] - rect['width'] * 46 / 84) < 1, rect

    def resize(image, original, in_table, corner=None, change=40):
        # 拖动预览不得写入文本，松手后只生成一步修改。
        before = source()
        image.scroll_into_view_if_needed()
        box = image.bounding_box()
        x = box['x'] + box['width'] - 2
        direction = {'top': -1, None: 0, 'bottom': 1}[corner]
        y = box['y'] + box['height']/2 + direction*(box['height']/2 - 2)
        mouse.move(x, y)
        mouse.down()
        try:
            mouse.move(x + change, y + direction * change * 46 / 84, steps=9)
            assert source() == before
            preview = image.bounding_box()
            width = round(preview['width'])
            assert abs(width - box['width'] - change) <= 2, (original, box, preview)
        finally:
            mouse.up()

        # 第 2 次调节应替换已有宽度，不能叠加标记或多出表格列。
        separator = r'\|' if in_table else '|'
        label, tail = original.split('](', 1)
        updated = label.split(separator)[0] + separator + str(width) + '](' + tail
        assert before.count(original) == 1
        expected = before.replace(original, updated)
        verify(image, expected, width)
        press('Control+z')
        verify(image, before, box['width'])
        press('Control+y')
        verify(image, expected, width)
        return updated, width

    body_ref, _ = resize(body, BODY, False)
    body_ref, _ = resize(body, body_ref, False, corner='top')
    body_ref, body_width = resize(body, body_ref, False, corner='bottom', change=-18)
    print('PASS 正文图片右边缘、右上角与右下角拖动、单步撤销与重做')

    js('mock.shown = Array.from(document.querySelectorAll("td .md-photo img"))')
    cell_ref, _ = resize(cell, CELL, True, change=116)
    cell_ref, cell_width = resize(cell, cell_ref, True, corner='bottom', change=-18)
    linked_ref, linked_width = resize(linked, LINKED, True, corner='bottom')
    assert js("mock.shown.every(img=>img.isConnected&&!img.hidden)")
    print('PASS 单元格多图和链接缩略图缩放，保留转义竖线、列数、标题及上下文')

    saved = source()
    press('Control+s')
    page.wait_for_function("mock.log.includes('save')&&!file.dirty&&!busy")
    assert js('mock.disk.text') == saved
    js('load(true)')
    for image, width in ((body, body_width), (cell, cell_width), (linked, linked_width)):
        verify(image, saved, width)
        open_photo(page, image)
        assert not js('mock.links.length')
        expect(page.locator('#photoStage img')).to_have_attribute('src', image.get_attribute('src'))
        page.click('#photoClose')
        expect(viewer).to_be_hidden()
    print('PASS 保存重开后尺寸保留，单击中央不放大，放大图标打开对应图片且不触发外层链接')

    body.click(modifiers=['Alt'])
    expect(page.locator('.cm-line').filter(has_text=body_ref)).to_be_visible()
    page.get_by_text('尾段文字', exact=True).click()
    expect(body).to_be_visible()
    for image in (cell, linked):
        image.click(modifiers=['Alt'])
        expect(field).to_have_value(cell_ref + ' [' + linked_ref + '](./原图.png)')
        press('Escape')
        expect(field).to_have_count(0)
    assert not errors, errors
    assert source() == saved and not js('file.dirty || photos.viewer.open || mock.links.length')
    print('PASS Alt 单击仍能查看正文及表格图片原文，未触发链接跳转')

    # HTML 和简写引用保留原始属性及引用目标。连续调整不重复追加宽度。
    for raw,expected in [
        ('<img src="a.png" width="80px" alt="图">','<img src="a.png" width="{}px" alt="图">'),
        ('<img src="a.png" />','<img src="a.png" width="{}" />'),
        ('![图][]',r'![图\|{}][图]'),
    ]:
        original=SAMPLE.replace(CELL,raw)+'\n[图]: ./示例.png\n'
        js('s=>{mock.disk.text=s;return load(true)}',original)
        expect(cell).to_be_visible()
        for step in [40,-12]:
            rect=cell.bounding_box()
            x,y=rect['x']+2,rect['y']+rect['height']/2
            mouse.move(x,y)
            mouse.down()
            mouse.move(x-step,y,steps=4)
            mouse.up()
            width=round(rect['width']+step)
            verify(cell,original.replace(raw,expected.format(width)),width)
    assert not errors,errors
    print('PASS 左侧边缘连续缩放，保留 HTML 属性及引用式图片的路径')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('file', nargs='?', type=Path, default=document.SOURCE/'文档.html')
    args = parser.parse_args()
    document.QA = document.QA.parent/'图片缩放'
    document.QA.mkdir(exist_ok=True, parents=True)
    for key in ('TEMP', 'TMP', 'TMPDIR'):
        os.environ[key] = str(document.QA)
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(headless=True)
        try:
            check(browser.new_page(offline=True, viewport=dict(width=960, height=800), locale='zh-CN'),
                  document.embedded(args.file.resolve()))
        finally:
            browser.close()
