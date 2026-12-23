"""离线回归多选、前置文本和复制后开始，所有桌面消息由测试页拦截。"""
from 桌面模拟 import run_pages, setup


def check(page, url):
    errors = setup(page, url, count=0)
    js, click, press = page.evaluate, page.click, page.keyboard.press
    click('#startBatch')
    press('Control+a')
    assert js('selected.size===1800')
    for width in (300, 320, 350, 380, 416, 690, 960):
        page.set_viewport_size(dict(width=width, height=680))
        assert js("$('#batch').scrollWidth<=$('#batch').clientWidth && main.scrollWidth<=main.clientWidth"), width
    click('#pickNone')
    assert js('!selected.size')
    click('#cancelBatch')
    page.set_viewport_size(dict(width=300, height=600))
    js("""() => {
      db=initial();
      current().items=[newItem('乙','P3'),newItem('甲','P1'),newItem('丙','P3')];
      for(const id of ['P1','P3'])ensureTaskLevel(current(),id);
      const other=project('另一项目');
      other.items.push(newItem('不参与','inbox'));
      db.projects.push(other);
      db.textGroups=[{id:'a',name:'工作'}];
      db.prompts=[newPrompt('前置标题','前置正文','a'),newPrompt('下一条','仅正文')];
      resetWorkspace();
      mock.before=JSON.stringify(db);
    }""")

    def select_all():
        click('#startBatch')
        click('#pickAll')

    def more(action):
        click('#moreBatch')
        assert js("modal.scrollWidth===modal.clientWidth")
        click(f'[data-batch={action}]')

    def undo():
        press('Control+z')
        assert js('mock.before===JSON.stringify(db)')

    click("[data-act=copy]", modifiers=['Shift'])
    assert js("mock.clip==='甲' && current().items[1].state==='done'")
    undo()
    select_all()
    press('Control+Shift+c')
    assert js(r"mock.clip==='---\n甲\n---\n乙\n---\n丙\n---' && listing.count===0 && db.projects[1].items[0].state==='open'")
    undo()
    select_all()
    more('lead')
    click('#leadList .option')
    assert js(r"mock.clip==='前置正文\n\n---\n甲\n---\n乙\n---\n丙\n---' && !selected")
    assert js("Number.isSafeInteger(db.prompts[0].usedAt) && !db.prompts[1].usedAt")
    assert js("mock.before===JSON.stringify(db,(k,v)=>k==='usedAt'?undefined:v)")
    js("mock.before=JSON.stringify(db)")
    select_all()
    more('group')
    click('#batchGroups [data-level=P3]')
    assert js("visibleItems().map(t=>t.text).join('')==='甲乙丙' && visibleItems().every(t=>t.priority==='P3')")
    undo()
    select_all()
    more('trash')
    click('#confirm')
    assert js('db.trash.length===3 && !listing.count')
    undo()
    select_all()
    more('start')
    js("go('done')")
    assert js("visibleItems().map(t=>t.text).join('')==='甲乙丙'")
    select_all()
    more('complete')
    js("go('archive')")
    assert js('listing.count===3')
    select_all()
    more('restore')
    assert js('!listing.count')
    press('Control+z')
    press('Control+z')
    undo()
    js("go('prompts')")
    select_all()
    more('group')
    click('#batchGroups [data-level=a]')
    assert js("db.prompts.every(t=>t.groupId==='a')")
    undo()
    select_all()
    more('trash')
    click('#confirm')
    assert js("db.trash.length===2 && db.trash.every(t=>t.kind==='prompt') && !db.prompts.length")
    undo()
    js("""() => {
      go('pool');
      mock.write=desktopApp.writeText;
      desktopApp.writeText=async()=>{throw Error('模拟失败')};
    }""")
    click('[data-act=copy]', modifiers=['Shift'])
    select_all()
    more('copyStart')
    assert js('mock.before===JSON.stringify(db) && selected.size===3 && !copyingBatch')
    js("() => {desktopApp.writeText=()=>new Promise(done=>mock.finish=done)}")
    press('Control+Shift+c')
    assert js('copyingBatch===selected && $("#moreBatch").disabled')
    click('#cancelBatch')
    js("() => {mock.finish();desktopApp.writeText=mock.write}")
    assert js('mock.before===JSON.stringify(db) && !selected && !copyingBatch')
    # 跨视图搜索可以包含多种状态，不能把完成任务误当作待办推进。
    js("""() => {
      current().items[0].state='archive';
      projectScope=true;
      renderList();
      mock.clip='';
    }""")
    select_all()
    press('Control+Shift+c')
    assert js("mock.clip==='' && selected.size===3 && current().items[0].state==='archive'")
    click('#moreBatch')
    assert js("!$('[data-batch=start]') && !$('[data-batch=complete]') && !$('[data-batch=group]')")
    press('Escape')
    click('#cancelBatch')
    js("""() => {
      go('pool');
      desktopApp.writeText=()=>new Promise(done=>mock.finish=done);
    }""")
    select_all()
    press('Control+Shift+c')
    js("() => {selectProject(db.projects[1].id);mock.finish()}")
    assert js("listing.count===1 && db.projects[0].items.map(t=>t.state).join()==='archive,open,open'")
    assert not errors, errors
    print('多选布局、切换状态、分组、回收与撤销、组合复制、失败和取消保护通过')


if __name__ == '__main__':
    run_pages(check, '批量操作')
