"""离线验证独立文档的大纲、单元格编辑和本地链接。只读测试页，文件和链接均由模拟桌面处理。"""
import argparse
import json
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
import 文档窗口 as document


SAMPLE = r"""# 资源说明

[素材目录](../../assets/中文目录/) 和 [配置文件](./设置%20说明.json)

| 位置 | 用途 | 配套文件 |
| :--- | :---: | ---: |
| 车间 | 原有用途 | [目录元数据](../../assets/背景/catalog.json) · [预览](../../assets/generation/背景/) |
| 台面 |  | 右列 |

尾段文本。
"""

BRIDGE = document.BRIDGE + '\nmock.disk.text=' + json.dumps(SAMPLE) + r""";
mock.links=[];
const post=chrome.webview.postMessage.bind(chrome.webview);
chrome.webview.postMessage=msg=>{
    if(msg.cmd!=='openLocalLink')return post(msg);
    mock.links.push(msg.data);
    queueMicrotask(()=>chrome.webview.receive({data:{id:msg.id,value:null}}));
};
"""


def check(page, file):
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_default_timeout(3500)
    page.add_init_script(BRIDGE)
    page.goto(file.as_uri())
    page.wait_for_function('mock.ready||mock.failed')
    assert not errors and not page.evaluate('mock.failed'),errors

    press,insert=page.keyboard.press,page.keyboard.insert_text
    toggle,outline=page.locator('#toggleOutline'),page.locator('#outline')
    for width in (900,480):
        page.set_viewport_size(dict(width=width,height=750))
        toggle.click()
        expect(outline).to_be_visible()
        expect(toggle).to_have_attribute('aria-expanded','true')
        expect(outline.locator('button:visible:not(#headings *)')).to_have_count(0)
        toggle.click()
        expect(outline).to_be_hidden()
        expect(toggle).to_have_attribute('aria-expanded','false')
    page.set_viewport_size(dict(width=900,height=750))
    print('PASS 宽窄窗口均由顶部大纲按钮展开与收起')

    table=page.locator('.md-table')
    rows=table.locator('tr')
    expect(rows).to_have_count(3)
    heading,first,second=[rows.nth(i).locator('th, td') for i in range(3)]
    for cells in heading,first,second:
        expect(cells).to_have_count(3)
    expect(second.nth(1)).to_have_text('')
    expect(second.nth(2)).to_have_text('右列')
    for i,align in enumerate(('left','center','right')):
        expect(first.nth(i)).to_have_css('text-align',align)

    for cell in (heading.nth(1),first.nth(1)):
        page.mouse.move(2,2)
        background=cell.evaluate("n=>getComputedStyle(n).backgroundColor")
        cell.hover()
        expect(cell).to_have_css('background-color',background)
        cell.click()
        expect(cell.locator('textarea')).to_be_focused()
        expect(cell).to_have_css('background-color',background)
        expect(cell).to_have_css('box-shadow','none')
        expect(cell.locator('textarea')).to_have_css('background-color','rgba(0, 0, 0, 0)')
        press('Escape')
    print('PASS 表头与正文单元格悬停和编辑时保持底色，无焦点下划线')

    def link(label,target):
        before=page.evaluate('mock.links.length')
        page.locator('.md-link').filter(has_text=label).click()
        page.wait_for_function('n=>mock.links.length>n',arg=before)
        assert page.evaluate('mock.links.slice(-1)')==[target],page.evaluate('mock.links')

    expect(first.nth(2).locator('.md-link')).to_have_count(2)
    link('目录元数据','../../assets/背景/catalog.json')
    link('预览','../../assets/generation/背景/')
    link('素材目录','../../assets/中文目录/')
    link('配置文件','./设置%20说明.json')
    first.nth(2).locator('.md-link').first.click(modifiers=['Alt'])
    expect(first.nth(2).locator('textarea')).to_have_value(
        '[目录元数据](../../assets/背景/catalog.json) · [预览](../../assets/generation/背景/)')
    press('Escape')
    assert page.evaluate('mock.links.length')==4
    assert not page.evaluate('mock.dirty')
    print('PASS 正文与同一单元格内多个本地链接保留原始相对路径')

    def replace(value):
        press('Control+a')
        insert(value)
        expect(table).to_be_visible()

    first.nth(1).click()
    replace('修改后的中文用途')
    press('Enter')
    expect(first.nth(1)).to_have_text('修改后的中文用途')
    press('Control+z')
    expect(first.nth(1)).to_have_text('原有用途')
    assert not page.evaluate('mock.dirty')
    heading.nth(0).click()
    replace('未提交')
    press('Escape')
    expect(heading.nth(0)).to_have_text('位置')
    assert not page.evaluate('mock.dirty')
    print('PASS 保持表格排版、提交编辑、撤销和取消')

    second.nth(1).click()
    insert('甲|乙')
    press('Tab')
    replace('右侧更新')
    press('Shift+Tab')
    replace('素材|目录')
    press('Enter')
    expect(second).to_have_count(3)
    expect(second.nth(2)).to_have_text('右侧更新')
    heading.nth(0).click()
    replace('资源')
    press('Control+s')
    page.wait_for_function("mock.log.includes('save')&&!mock.dirty")
    saved=page.evaluate('mock.disk.text')
    assert saved.startswith(SAMPLE.split('| 位置')[0])
    lines=saved.splitlines()
    assert lines[4].split('|')[1].strip()=='资源',lines[4]
    assert lines[5:7]==SAMPLE.splitlines()[5:7],lines[5:7]
    assert r'素材\|目录' in lines[7] and '右侧更新' in lines[7],lines[7]
    assert saved.endswith('\n\n尾段文本。\n'),saved
    page.evaluate('()=>load(true)')
    expect(heading.nth(0)).to_have_text('资源')
    expect(second).to_have_count(3)
    expect(second.nth(2)).to_have_text('右侧更新')
    expect(first.nth(2).locator('.md-link')).to_have_count(2)
    print('PASS 空单元格、竖线转义、双向 Tab、编辑时直接保存和重载')

    def load(text):
        page.evaluate('text=>{mock.disk.text=text;return load(true)}',text)

    # 同文档标题跳转、引用式链接和目录中的空格。
    load('[跳转到目录](#路径-索引)\n\n[资料](<../项目 资料/>)\n\n'
         '| 名称 | 入口 |\n|---|---|\n| 内容 | [引用目录][dir] |\n\n'
         '[dir]: ./中文目录/\n\n## 路径 索引\n\n正文')
    link('资料','../项目 资料/')
    link('引用目录','./中文目录/')
    page.get_by_text('跳转到目录',exact=True).click()
    assert page.evaluate("editor.state.doc.lineAt(editor.state.selection.main.head).text")=='## 路径 索引'

    # 长表格内查找不拆表，列宽改变时仍看得到正在编辑的行。
    load('# 长表格\n\n| 类型 | 作用 |\n|---|---|\n'+
         ''.join(f'| 编号 {i} | 第 {i} 项的内容，避免列宽突然改变 |\n' for i in range(130)))
    press('Control+f')
    page.fill('#findText','第 96 项')
    target=rows.nth(97).locator('td').last
    expect(target).to_have_class('md-hit')
    expect(target).to_be_in_viewport()
    press('Escape')
    target.click()
    replace('很长的单元格内容'*25)
    press('Enter')
    expect(target).to_be_in_viewport()
    press('Control+z')
    expect(target).to_be_in_viewport()
    expect(target).to_contain_text('第 96 项')
    print('PASS 同文档跳转、引用链接、长表格搜索及编辑行定位')
    load(saved)

    # 原生窗口的关闭按钮由桌面端发消息，未必会先触发输入区的失焦事件。
    first.nth(1).click()
    replace('关闭前最后一次编辑')
    page.evaluate("chrome.webview.receive({data:{cmd:'requestClose'}})")
    expect(page.locator('#promptBox')).to_be_visible()
    assert page.evaluate('mock.closed')==0
    page.locator('#promptBox button:last-child').click()
    page.wait_for_function('mock.closed===1')
    assert '关闭前最后一次编辑' in page.evaluate('mock.disk.text')
    assert not errors,errors
    print('PASS 正在编辑单元格时关闭窗口仍可确认保存')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('file',nargs='?',type=Path,default=document.SOURCE/'文档.html')
    args=parser.parse_args()
    document.QA=document.QA.parent/'表格交互'
    document.QA.mkdir(exist_ok=True,parents=True)
    for key in ['TEMP','TMP','TMPDIR']:os.environ[key]=str(document.QA)
    with sync_playwright() as runtime:
        browser=runtime.chromium.launch(headless=True)
        try:
            check(browser.new_page(offline=True,viewport=dict(width=900,height=750),locale='zh-CN'),
                  document.embedded(args.file.resolve()))
        finally:browser.close()
