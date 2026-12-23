"""在离线 Chromium 验证临时草稿的 Markdown 排版、图片引用和资源清理。"""
from playwright.sync_api import expect
from 桌面模拟 import run_pages, setup
from 图片插入 import open_photo


def check(page, file):
    errors = setup(page, file, count=0)
    run = page.evaluate
    text = '**标记** 正文\n\n| 列一 | 列二 |\n|---|---|\n|甲|乙|\n\n继续输入'
    run("text=>{db.documentDraft=text;go('draft')}", text)
    body = page.locator('#documentDraft .cm-content')
    expect(body).not_to_contain_text('**')
    for start, end, exposed in [(2, 2, True), (2, 9, True), (9, 2, True), (8, 9, False)]:
        run("([anchor,head])=>draftEditor.dispatch({selection:{anchor,head}})", [start, end])
        assert ('**' in body.text_content()) == exposed

    # 只在表格后输入时复用表格，修改表格时必须重新排版并重新定位。
    table = body.locator('table')
    run("mock.table=document.querySelector('#documentDraft table')")
    run("draftEditor.dispatch({changes:{from:db.documentDraft.length,insert:'消息'}})")
    assert table.evaluate('el=>el===mock.table')
    pos = text.index('甲')
    run("from=>draftEditor.dispatch({changes:{from,to:from+1,insert:'新值'}})", pos)
    expect(table).to_contain_text('新值')
    table.locator('td').last.click()
    assert run('draftEditor.state.selection.main.head===db.documentDraft.indexOf("乙")')
    expect(table).to_have_count(0)

    # 本地图片请求全部由测试页接管，不访问磁盘和系统剪贴板。
    page.route('https://memo-image.invalid/**', lambda r: r.fulfill(
        content_type='image/svg+xml', body='<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"/>'))
    run(r"""()=>{
      mock.stamp='1';
      desktopApp.imageStamp=async ()=>mock.stamp;
      const insert='甲\n![图](<D:/mock.png>)\n乙 💎';
      draftEditor.dispatch({changes:{from:0,to:db.documentDraft.length,insert},selection:{anchor:0}});
    }""")
    expect(page.locator('#draftWords')).to_have_text('3 字')
    image = body.locator('.md-photo img')
    expect(image).to_be_visible()
    open_photo(page, image)
    page.click('#photoClose')
    expect(page.locator('#photoStage img[src]')).to_have_count(0)
    run("mock.stamp=null;window.dispatchEvent(new Event('focus'))")
    expect(body).to_contain_text('资源丢失')
    run("mock.stamp='2';window.dispatchEvent(new Event('focus'))")
    expect(image).to_be_visible()
    run("""() => {
      const anchor=db.documentDraft.indexOf(')')+1;
      draftEditor.dispatch({selection:{anchor}});
      draftEditor.focus();
    }""")
    page.keyboard.press('Delete')
    expect(image).to_have_count(0)
    page.keyboard.press('Control+z')
    expect(image).to_be_visible()
    run("mock.image=document.querySelector('.md-photo img');resetWorkspace()")
    assert run("!mock.image.hasAttribute('src')&&!mock.image.isConnected")
    assert not errors, errors


if __name__ == '__main__':
    run_pages(check, '编辑器回归')
    print('PASS 编辑器排版、图片和销毁')
