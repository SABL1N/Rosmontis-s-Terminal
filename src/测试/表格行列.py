"""独立文档的表格选择、删除、撤销与保护。只使用离线页面和合成 Markdown。"""
import argparse
import json
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
import 文档窗口 as document


SAMPLE = r"""# 资产目录

| 资源 | 用途 | 位置 |
| :--- | :---: | ---: |
| 车间 |  | [预览](../assets/) |
| 工件 | 铝\|合金 | **仓库** |

表格下方的文字。
"""


def check(page, file):
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_default_timeout(2700)
    page.add_init_script(document.BRIDGE+'\nmock.disk.text='+json.dumps(SAMPLE)+';')
    page.goto(file.as_uri())
    page.wait_for_function('mock.ready||mock.failed')
    js,press=page.evaluate,page.keyboard.press
    row=page.locator('.md-row-handle')
    col=page.locator('.md-col-handle')
    selected=page.locator('.md-picked')
    wrap=page.locator('.md-table')

    def load(text):
        js('text=>{mock.disk.text=text;return load(true)}',text)

    def text():
        return js('editor.state.doc.toString()')

    def delete(handle):
        handle.click()
        expect(handle).to_have_attribute('aria-pressed','true')
        press('Delete')
        expect(selected).to_have_count(0)

    def undo(original):
        press('Control+z')
        assert text()==original,text()
        assert not errors,errors

    expect(row).to_have_count(3)
    expect(col).to_have_count(3)
    before=wrap.bounding_box()
    row.nth(1).click()
    expect(selected).to_have_count(3)
    assert selected.all_text_contents()==['车间','','预览']
    assert wrap.bounding_box()==before
    col.last.click()
    assert selected.all_text_contents()==['位置','预览','仓库']
    press('Escape')
    expect(selected).to_have_count(0)
    row.nth(1).click()
    page.locator('.md-link').first.dispatch_event('pointerdown')
    expect(selected).to_have_count(0)
    col.first.click()
    page.locator('.cm-line').filter(has_text='表格下方').click()
    expect(selected).to_have_count(0)
    assert text()==SAMPLE
    print('PASS 行列高亮、切换、Esc 及点击表格外取消，布局稳定')

    delete(row.nth(1))
    assert text()==SAMPLE.replace('| 车间 |  | [预览](../assets/) |\n','')
    undo(SAMPLE)
    delete(row.first)
    assert text().splitlines()[2:5]==[SAMPLE.splitlines()[i] for i in (4,3,5)]
    expect(page.locator('th')).to_have_count(3)
    undo(SAMPLE)
    delete(col.first)
    assert text().splitlines()[2:6]==[
        '| 用途 | 位置 |','| :---: | ---: |','|  | [预览](../assets/) |',r'| 铝\|合金 | **仓库** |']
    undo(SAMPLE)
    delete(col.nth(1))
    assert text().splitlines()[2:6]==[
        '| 资源 | 位置 |','| :--- | ---: |','| 车间 | [预览](../assets/) |','| 工件 | **仓库** |']
    expect(page.locator('td').nth(1)).to_have_css('text-align','right')
    undo(SAMPLE)
    print('PASS 删除表头、数据行与整列，保留对齐、链接、转义竖线和空格，单步撤销')

    page.locator('td').first.click()
    press('Home')
    press('Delete')
    press('Enter')
    assert text()==SAMPLE.replace('车间','间')
    undo(SAMPLE)
    page.locator('td').first.click()
    press('Control+a')
    page.keyboard.insert_text('新车间')
    delete(row.nth(1))
    undo(SAMPLE.replace('车间','新车间'))
    undo(SAMPLE)
    print('PASS 单元格中的 Delete 只删除文字，未完成的编辑先提交再执行删除')

    simple='甲 | 乙\n--- | ---:\n第一 | 第二\n'
    load(simple)
    delete(col.first)
    remaining=text()
    assert '甲' not in remaining and '第二' in remaining
    expect(col).to_have_count(1)
    expect(row).to_have_count(2)
    delete(col.first)
    assert text()==remaining
    delete(row.last)
    header=text()
    expect(row).to_have_count(1)
    delete(row.first)
    assert text()==header
    undo(remaining)
    undo(simple)
    print('PASS 省略外边线的表格保留正确列数，防止误删唯一列或表头')

    quoted='> |甲|乙|丙|\n> |---|---|---|\n> |一|二|三|\n> |上|中|下|\n'
    load(quoted)
    delete(col.last)
    assert text()=='> |甲|乙|\n> |---|---|\n> |一|二|\n> |上|中|\n'
    undo(quoted)
    delete(row.last)
    assert text()==quoted.replace('> |上|中|下|\n','')
    undo(quoted)

    page.set_viewport_size(dict(width=360,height=650))
    page.emulate_media(color_scheme='dark')
    wide='# 窄屏\n\n|A|B|C|D|E|F|G|H|I|\n'+'|---'*9+'|\n'+('|'+('素材|'*9)+'\n')*4
    load(wide)
    wrap.evaluate('w=>w.scrollLeft=190')
    expect(row.nth(2)).to_be_in_viewport()
    delete(row.nth(2))
    assert wrap.evaluate('w=>w.scrollLeft')>0
    expect(row).to_have_count(4)
    undo(wide)
    print('PASS 引用块表格、深色窄屏和横向滚动后的手柄定位')

    long='# 长表\n\n|资源|说明|\n|---|---|\n'+''.join(f'|{i}|资源 {i}|\n' for i in range(130))
    load(long)
    target=row.nth(90)
    target.scroll_into_view_if_needed()
    delete(target)
    assert '|89|资源 89|' not in text()
    expect(target).to_be_in_viewport()
    undo(long)
    expect(target).to_be_in_viewport()
    assert not errors,errors
    print('PASS 长表格删除与撤销保持编辑行可见')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('file',nargs='?',type=Path,default=document.SOURCE/'文档.html')
    args=parser.parse_args()
    document.QA=document.QA.parent/'行列'
    document.QA.mkdir(exist_ok=True,parents=True)
    for key in ['TEMP','TMP','TMPDIR']:os.environ[key]=str(document.QA)
    with sync_playwright() as runtime:
        browser=runtime.chromium.launch(headless=True)
        try:
            check(browser.new_page(offline=True,viewport=dict(width=900,height=720),locale='zh-CN'),
                  document.embedded(args.file.resolve()))
        finally:browser.close()
