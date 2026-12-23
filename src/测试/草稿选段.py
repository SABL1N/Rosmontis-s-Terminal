"""草稿选段另存，覆盖原文、图片、项目草稿、撤销和菜单退出。"""
from 桌面模拟 import setup, run_pages


def check(page, file):
    errors = setup(page, file, count=0)
    snippet = '**保留原文**\n![图片|128](<C:/示例/测试 图片.png>)\n最后一行'
    page.evaluate("""text=>{
      db.textGroups.push({id:'a',name:'资料'});
      current().target='P2';
      setDraft(current(),'快速录入中');
      db.documentDraft='前一段\\n'.repeat(40)+text+'\\n下一段';
      go('draft');
      const from=db.documentDraft.indexOf(text);
      draftEditor.dispatch({selection:{anchor:from,head:from+text.length},scrollIntoView:true});
    }""", snippet)
    line=page.locator('#documentDraft .cm-line').filter(has_text='保留原文')
    line.scroll_into_view_if_needed()
    page.wait_for_function("draftEditor.scrollDOM.scrollTop>0")

    def snapshot():
        return page.evaluate("""()=>[view,current().draft,current().target,$capture.value,
            db.documentDraft,draftEditor.state.selection.main.toJSON(),draftEditor.scrollDOM.scrollTop]""")

    def menu():
        line.click(button='right', position={'x':48,'y':11})
        page.locator('#menu [data-store="task"]').wait_for()
        assert page.evaluate("selectedMarkdown(draftEditor)") == snippet

    menu()
    start=snapshot()
    page.keyboard.press('Escape')
    assert page.locator('#menu').is_hidden()
    # 合成按键仅检查菜单不拦截原生快捷键，不触碰系统剪贴板。
    for key in ['c','x','v']:
        menu()
        assert page.evaluate("""key=>draftEditor.contentDOM.dispatchEvent(
            new KeyboardEvent('keydown',{bubbles:true,cancelable:true,ctrlKey:true,key}))""",key)
        assert page.locator('#menu').is_hidden() and snapshot()==start
    menu()
    page.click('#menu [data-store="task"]')
    assert page.evaluate('editing.editor.state.doc.toString()') == snippet
    if page.locator('#priorityToggle').is_visible():
        page.click('#priorityToggle')
    page.click('#priorities [data-level="P3"]')
    page.click('#editSave')
    assert page.evaluate('current().items[0].text') == snippet
    assert page.evaluate("current().items[0].priority==='P3' && current().items.length===3001")
    assert snapshot()==start
    page.click('#undo')
    assert page.evaluate('current().items.length===3000')
    assert snapshot()==start

    menu()
    page.click('#menu [data-store="text"]')
    assert page.evaluate("document.activeElement.id==='promptTitle'")
    assert page.locator('#editSave').is_disabled()
    page.fill('#promptTitle','保存的段落')
    page.select_option('#textGroup','a')
    page.keyboard.press('Control+Enter')
    assert page.evaluate('db.prompts[0].text') == snippet
    assert page.evaluate("db.prompts[0].groupId==='a' && db.prompts[0].title==='保存的段落'")
    assert snapshot()==start
    page.click('#undo')
    assert page.evaluate('db.prompts.length===0')
    assert snapshot()==start

    menu()
    page.click('#menu [data-store="task"]')
    page.keyboard.insert_text('不保存的修改')
    page.keyboard.press('Escape')
    page.click('#discardChanges')
    assert snapshot()==start
    assert page.evaluate('current().items.length===3000')
    # 用非原子端点覆盖半张图，确保输出仍包含完整的 Markdown 图片引用。
    assert page.evaluate("""()=>{
      const {from,to}=imageReferences(db.documentDraft)[0];
      draftEditor.dispatch({selection:{anchor:from+1,head:to-1}});
      return selectedMarkdown(draftEditor)===db.documentDraft.slice(from,to);
    }""")
    assert page.evaluate("""()=>{
        draftEditor.dispatch({selection:{anchor:0}});
        return draftEditor.contentDOM.dispatchEvent(
            new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
    }""")
    assert page.locator('#menu').is_hidden()
    assert not errors,errors
    print('草稿选段另存与撤销通过')


if __name__=='__main__':
    run_pages(check,'草稿选段')
