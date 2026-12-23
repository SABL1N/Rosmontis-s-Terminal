"""用合成 Markdown 验证追加、按位置插入、单步撤销和保存重载。"""
import argparse
import json
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
import 文档窗口 as document


SAMPLE = r"""# 目录

| 目录 | 存放内容 | 详细说明 |
| :--- | :---: | ---: |
| 资料 |  | [说明](./说明.md) |
| 素材 | 灯光\|纹理 | **场景** |

表格下方。
"""


def check(page, file):
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_default_timeout(3500)
    page.add_init_script(document.BRIDGE+'\nmock.disk.text='+json.dumps(SAMPLE)+';')
    page.goto(file.as_uri())
    page.wait_for_function('mock.ready||mock.failed')
    assert not page.evaluate('mock.failed'),errors
    js,press,write=page.evaluate,page.keyboard.press,page.keyboard.insert_text
    wrap=page.locator('.md-table')
    rows=wrap.locator('tr')
    row=wrap.locator('.md-row-handle')
    col=wrap.locator('.md-col-handle')

    def text():
        return js('editor.state.doc.toString()')

    def load(source):
        js('s=>{mock.disk.text=s;return load(true)}',source)
        expect(wrap).to_have_count(1)

    def grid():
        return rows.evaluate_all('rs=>rs.map(r=>Array.from(r.cells,c=>c.textContent.trim()))')

    def focused(i,j):
        field=rows.nth(i).locator('td,th').nth(j).locator('textarea')
        expect(field).to_be_focused()
        expect(field).to_have_value('')
        expect(field).to_be_in_viewport()
        expect(wrap.locator('.md-picked')).to_have_count(0)
        assert js('mock.dirty') and not errors,errors

    def append(axis):
        wrap.hover()
        page.locator('.md-add-'+axis).click()

    def insert(handle,side):
        wrap.hover()
        handle.click()
        expect(handle).to_have_attribute('aria-pressed','true')
        page.locator('.md-insert-'+side).click()

    def undo(source):
        press('Control+z')
        assert text()==source,text()
        assert not errors,errors

    # 新增后即使焦点在空格编辑器内，也能直接撤销结构操作。
    original=grid()
    assert original==[['目录','存放内容','详细说明'],['资料','','说明'],['素材','灯光|纹理','场景']]
    for axis,i,j in [('row',3,0),('col',0,3)]:
        load(SAMPLE)
        append(axis)
        focused(i,j)
        expected=original+[['']*3] if axis=='row' else [r+[''] for r in original]
        assert grid()==expected,grid()
        changed=text()
        undo(SAMPLE)
        assert not js('mock.dirty')
        press('Control+y')
        assert text()==changed and grid()==expected
        undo(SAMPLE)
    print('PASS 末尾追加行列、自动编辑、直接撤销和重做')

    for side,index in [('before',1),('after',2)]:
        load(SAMPLE)
        insert(row.nth(1),side)
        focused(index,0)
        assert grid()==original[:index]+[['']*3]+original[index:]
        write('新目录')
        press('Enter')
        assert grid()[index]==['新目录','','']
        assert text().splitlines()[3]==SAMPLE.splitlines()[3]
        load(SAMPLE)
        insert(col.nth(1),side)
        focused(0,index)
        write('备注')
        press('Enter')
        assert grid()==[r[:index]+['备注' if i==0 else '']+r[index:] for i,r in enumerate(original)]
        for j,align in enumerate(('left','center','right')):
            expect(rows.nth(2).locator('td').nth(j+(j>=index))).to_have_css('text-align',align)
        assert all(x in text() for x in (r'灯光\|纹理','[说明](./说明.md)','**场景**'))
    print('PASS 前后插入行列，保留空格、中文、对齐、转义、链接与加粗')

    load(SAMPLE)
    wrap.hover()
    row.first.click()
    before=page.locator('.md-insert-before:visible')
    assert not before.count() or before.first.is_disabled()
    page.locator('.md-insert-after').click()
    focused(1,0)
    write('项目')
    press('Tab')
    write('配置|参数')
    press('Control+s')
    page.wait_for_function("mock.log.includes('save')&&!mock.dirty")
    saved=js('mock.disk.text')
    assert saved==text() and r'配置\|参数' in saved
    assert saved.startswith(SAMPLE.split('| 资料')[0]) and saved.endswith('表格下方。\n')
    js('()=>load(true)')
    assert grid()==[original[0],['项目','配置|参数',''],*original[1:]]
    print('PASS 表头保护、表头下方插入、输入并直接保存重载')

    # 仅余一列表头，且文件末尾没有换行。继续添加另一列时先保存正输入的数据。
    load('| 表头 |\n| --- |')
    append('row')
    focused(1,0)
    write('保留编辑')
    append('col')
    focused(0,1)
    write('新列')
    press('Enter')
    assert grid()==[['表头','新列'],['保留编辑','']]
    print('PASS 仅表头时追加与连续新增时保留正在编辑的内容')

    simple='名称 | 用途\n--- | ---:\n车间 | 灯光\n'
    for side,pos in [('before',0),('after',2)]:
        load(simple)
        insert(col.nth(0 if pos==0 else 1),side)
        focused(0,pos)
        assert grid()==[r[:pos]+['']+r[pos:] for r in [['名称','用途'],['车间','灯光']]]
        undo(simple)
    load(simple)
    append('row')
    focused(2,0)
    assert grid()[-1]==['','']
    undo(simple)

    quoted='> | 名称 | 内容 |\n> | --- | --- |\n> | 旧版 | 资料 |\n\n下方正文。\n'
    load(quoted)
    insert(row.last,'before')
    focused(1,0)
    write('新版')
    press('Enter')
    assert grid()==[['名称','内容'],['新版',''],['旧版','资料']]
    assert all(line.startswith('>') for line in text().splitlines()[:4])
    assert text().endswith('\n\n下方正文。\n')
    print('PASS 无外边线表格及引用块内插入')

    page.set_viewport_size(dict(width=360,height=650))
    page.emulate_media(color_scheme='dark')
    wide='|A|B|C|D|E|F|G|H|I|\n'+'|---'*9+'|\n'+'|素材'*9+'|\n'
    load(wide)
    wrap.evaluate('w=>w.scrollLeft=w.scrollWidth')
    append('col')
    focused(0,9)
    expect(col).to_have_count(10)
    undo(wide)
    append('row')
    focused(2,0)
    expect(row).to_have_count(3)
    undo(wide)
    print('PASS 深色窄屏、横向滚动后新增行列并定位新单元格')

    long='| 编号 | 说明 |\n| --- | --- |\n'+''.join(f'| {i} | 第 {i} 项 |\n' for i in range(130))
    load(long)
    append('row')
    focused(131,0)
    height=rows.last.bounding_box()['height']
    undo(long)
    expect(rows.last).to_be_in_viewport()
    press('Control+y')
    expect(rows).to_have_count(132)
    expect(rows.last).to_be_in_viewport()
    assert abs(rows.last.bounding_box()['height']-height)<2
    assert not errors,errors
    print('PASS 长表末尾追加、撤销与重做后仍定位末行并保持正常行高')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('file',nargs='?',type=Path,default=document.SOURCE/'文档.html')
    args=parser.parse_args()
    document.QA=document.QA.parent/'表格插入'
    document.QA.mkdir(exist_ok=True,parents=True)
    for key in ['TEMP','TMP','TMPDIR']:os.environ[key]=str(document.QA)
    with sync_playwright() as runtime:
        browser=runtime.chromium.launch(headless=True)
        try:
            check(browser.new_page(offline=True,viewport=dict(width=900,height=720),locale='zh-CN'),
                  document.embedded(args.file.resolve()))
        finally:browser.close()
