"""使用离线页面与模拟文档，验证正文、表格及视口内的关键字查找。"""
import argparse
import json
import os
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
import 文档窗口 as document


SAMPLE = """# 资源说明

台面反光，台面涂层。

检查台面。区分 Alpha 和 ALPHA。字面量 a.b[1]+ 与 axb11。

[项目索引](https://example.org/隐藏网址/项目索引)

| 名称 | 资料 |
| --- | --- |
| 工件 | [材质索引](./隐藏目录/材质索引.md) |
| 料框 | 材质索引 |

![示意](<./图片/隐藏图名.png>)

末尾正文。
"""


def check(page, file):
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_default_timeout(4000)
    page.add_init_script(document.BRIDGE+'\nmock.disk.text='+json.dumps(SAMPLE)+';')
    page.goto(file.as_uri())
    page.wait_for_function('mock.ready||mock.failed')
    assert not page.evaluate('mock.failed'),errors
    js,press=page.evaluate,page.keyboard.press
    bar=page.locator('#findBar')
    field=page.locator('#findText')
    counter=page.locator('#matches')
    hits=page.locator('#editor .md-hit')
    marks=page.locator('#editor .md-hit,#editor .md-match')
    table=page.locator('#editor .md-table')
    previous=page.locator('#previousHit')
    following=page.locator('#nextHit')

    def search(query,expected):
        field.fill(query)
        expect(counter).to_have_text(expected)
        assert not errors,errors

    def no_hits():
        expect(marks).to_have_count(0)
        expect(previous).to_be_disabled()
        expect(following).to_be_disabled()

    page.click('#showFind')
    expect(field).to_be_focused()
    search('台面','1 / 3')
    expect(hits).to_have_text('台面')
    expect(marks).to_have_text(['台面']*3)
    expect(page.locator('#editor .md-match:not(.md-hit)')).to_have_count(2)
    press('Shift+Enter')
    expect(counter).to_have_text('3 / 3')
    expect(marks.last).to_have_class(re.compile(r'\bmd-hit\b'))
    press('Enter')
    expect(counter).to_have_text('1 / 3')
    expect(marks.first).to_have_class(re.compile(r'\bmd-hit\b'))
    following.click()
    expect(counter).to_have_text('2 / 3')
    previous.click()
    expect(counter).to_have_text('1 / 3')
    search('aLpHa','1 / 2')
    expect(marks).to_have_text(['Alpha','ALPHA'])
    search('a.b[1]+','1 / 1')
    expect(hits).to_have_text('a.b[1]+')
    press('Escape')
    expect(bar).to_be_hidden()
    expect(marks).to_have_count(0)
    print('PASS 实时高亮中文、忽略英文大小写、按字面查找、前后循环及退出清理')

    press('Control+f')
    expect(field).to_be_focused()
    search('项目索引','1 / 1')
    for hidden in ('隐藏网址','隐藏目录','隐藏图名'):
        search(hidden,'无结果')
        no_hits()
        search('材质索引','1 / 2')
        expect(table).to_be_visible()
        expect(table.locator('td.md-hit')).to_have_text('材质索引')
        expect(table.locator('td.md-hit .md-link')).to_be_visible()
    press('Enter')
    expect(counter).to_have_text('2 / 2')
    expect(table.locator('tr').last.locator('td.md-hit')).to_have_text('材质索引')
    expect(table.locator('.md-link')).to_have_text('材质索引')
    search('','')
    no_hits()
    assert js('editor.state.doc.toString()')==SAMPLE and not js('mock.dirty')
    print('PASS 查找链接显示文字、排除隐藏网址与图片路径、表格定位和清空')

    search('末尾正文','1 / 1')
    page.locator('#editor .cm-content').focus()
    press('Control+End')
    page.keyboard.insert_text('末尾正文')
    expect(counter).to_have_text(re.compile(r'^(?:[12] / 2|2 处)$'))
    expect(marks).to_have_count(2)
    assert js('mock.dirty')
    press('Control+z')
    expect(counter).to_have_text(re.compile(r'^(?:1 / 1|1 处)$'))
    expect(marks).to_have_count(1)
    page.click('#leaveFind')
    expect(marks).to_have_count(0)
    assert js('editor.state.doc.toString()')==SAMPLE and not js('mock.dirty')
    print('PASS 查找时修改正文与撤销，结果数和标记同步刷新')

    # 滚动时 CodeMirror 会替换 DOM，离开原来的视口后应继续显示高亮。
    js("()=>{mock.disk.text='单独匹配。\\n'.repeat(600);return load(true)}")
    press('Control+f')
    search('单独匹配','1 / 600')
    # 查找计数先更新。等首个命中定位和编辑器的布局测量完成，再模拟手动滚到底部。
    expect(hits).to_be_in_viewport()
    js('()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))')
    js('editor.scrollDOM.scrollTop=editor.scrollDOM.scrollHeight')
    expect(page.locator('#editor .md-match').last).to_be_in_viewport()
    press('Shift+Enter')
    expect(counter).to_have_text('600 / 600')
    expect(hits).to_be_in_viewport()
    press('Escape')
    expect(marks).to_have_count(0)
    assert not errors,errors
    print('PASS 长文档滚动刷新高亮及跨视口定位')

    # 行内代码的局部命中必须在同一个 code 里着色，宽度不变，不能把内边距重复加到未命中的部分。
    sample='打开 `文档说明`，查看项目**文档**。\n\n[文档索引](../说明.md)\n'
    js('value=>{mock.disk.text=value;return load(true)}',sample)
    code=page.locator('#editor code')
    width=code.bounding_box()['width']
    press('Control+f')
    search('文档','1 / 3')
    expect(code).to_have_count(1)
    expect(code).to_have_text('文档说明')
    expect(code.locator('.md-hit')).to_have_text('文档')
    assert abs(code.bounding_box()['width']-width)<0.5
    press('Enter')
    expect(code.locator('.md-match')).to_have_text('文档')
    expect(code).to_have_count(1)
    assert abs(code.bounding_box()['width']-width)<0.5
    search('项目文档','1 / 1')
    assert '**' not in page.locator('#editor .cm-content').inner_text()
    search('索引','1 / 1')
    expect(page.locator('#editor .md-link')).to_have_text('文档索引')
    assert '../说明.md' not in page.locator('#editor .cm-content').inner_text()
    assert js('editor.state.doc.toString()')==sample and not js('mock.dirty')
    assert not errors,errors
    print('PASS 行内代码部分匹配宽度不变，跨加粗标记及链接查找时保留原排版')
    search('','')
    assert js('!source&&!results')
    press('Escape')
    js('text=>{mock.disk.text=text;return load(true)}','# 标题\n\n正文\n\n## 尾部')
    page.click('#toggleOutline')
    page.evaluate("""()=>{
      mock.row=headings.lastElementChild;
      editor.dispatch({changes:{from:7,insert:'新段落'}});
    }""")
    page.wait_for_function("()=>titles.at(-1).from===editor.state.doc.toString().indexOf('## 尾部')")
    assert js('mock.row===headings.lastElementChild')
    page.click('#headings button:last-child')
    assert js('editor.state.selection.main.head===titles.at(-1).from')
    js("editor.dispatch({changes:{from:editor.state.doc.length,insert:'新标题'}})")
    expect(page.locator('#headings button:last-child')).to_have_text('尾部新标题')
    assert not errors,errors
    print('PASS 清除查找索引，正文变化复用大纲行且更新位置，标题变化时重绘')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('file',nargs='?',type=Path,default=document.SOURCE/'文档.html')
    args=parser.parse_args()
    document.QA=document.QA.parent/'文档查找'
    document.QA.mkdir(exist_ok=True,parents=True)
    for key in ['TEMP','TMP','TMPDIR']:os.environ[key]=str(document.QA)
    with sync_playwright() as runtime:
        browser=runtime.chromium.launch(headless=True)
        try:
            check(browser.new_page(offline=True,viewport=dict(width=920,height=860),locale='zh-CN'),
                  document.embedded(args.file.resolve()))
        finally:browser.close()
