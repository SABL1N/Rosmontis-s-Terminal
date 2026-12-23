"""在离线备忘录中验证查找、组合复制、跨项目整理、操作历史及异常编辑恢复。"""
from 桌面模拟 import setup,run_pages,SOURCE
from playwright.sync_api import expect
import json

QA=SOURCE.parent/'构建'/'验证'/'工作区交互'

def check(p,file):
    errors=setup(p,file,count=0)
    p.set_default_timeout(2500)
    js,press,click,loc=p.evaluate,p.keyboard.press,p.click,p.locator
    def snap(name):
        p.wait_for_timeout(140)
        p.screenshot(path=QA/(name+'.png'))
    def valid():
        assert not errors,errors
        assert js('!!parse(JSON.stringify(db))')
    def more(kind):
        click('#moreBatch')
        click('[data-batch="'+kind+'"]')
    def select(id):
        click('#startBatch')
        click('[data-act="check"][data-id="'+id+'"]')
    def init():
        js(r"""()=>{
          db=initial();
          const a=db.projects[0],b=project('备忘录优化');
          db.projects.push(b);a.name='渲染仿真';
          a.taskGroups=[{id:'P0'},{id:'P1'},{id:'P2'},{id:'g-a',name:'本周计划',color:'P4',prefix:'bw'}];
          b.taskGroups=[{id:'P0'},{id:'g-b',name:'本周计划',color:'P2',prefix:'week'}];
          a.items=[{...newItem('检查 **渲染速度**，先测量模型加载耗时，再分析批量处理时的内存占用。','P0'),id:'a'},
                   {...newItem('检查深度图是否正确','g-a'),id:'b'},
                   {...newItem('新增导出按钮','P1'),id:'z'}];
          b.items=[{...newItem('检查多文档窗口布局','g-b'),id:'c'}];
          db.prompts=[{...newPrompt('代码审查','请指出最重要的问题，并列出可复现的步骤。'),id:'p'},
                      {...newPrompt('方案讨论','请先讨论后实现。'),id:'q'}];
          db.documentDraft='待核对\n\n图示和标题\n\n第二份图示';
          resetWorkspace();
        }""")
        valid()
    init()
    loc('[data-id=a] .textBtn').hover()
    expect(loc('#entryPreview strong')).to_have_text('渲染速度')
    snap('预览')
    click('#mobileSearch')
    p.fill('#search','检查')
    click('#scopeGlobal')
    assert js('listing.count===3&&listing.matchCount===2')
    snap('跨项目')
    for width in [320,360,416,600,682,1000,416]:
        p.set_viewport_size(dict(width=width,height=753))
        assert js("['#scopeBar','.bar','#main'].every(q=>$(q).scrollWidth<=$(q).clientWidth+1)"),width
    click('[data-id=c] .textBtn')
    assert js("editing.level==='g-b'&&$('#priorities [data-level=\"g-b\"]').textContent==='本周计划'")
    p.keyboard.insert_text('现在')
    click('#editSave')
    assert js("!db.pendingEdit&&db.projects[1].items[0].text.startsWith('现在')")
    js("undoHistory.undo()")
    assert js("db.projects[1].items[0].text==='检查多文档窗口布局'")
    js("undoHistory.redo()")
    assert js("db.projects[1].items[0].text.startsWith('现在')")
    click('#chooseResults')
    click('#pickAll')
    more('lead')
    loc('[data-lead=p]').click(modifiers=['Shift'])
    p.wait_for_function("()=>!selected&&!!mock.clip")
    assert js("mock.clip.startsWith('请指出')&&mock.clip.includes('---')&&db.projects.flatMap(p=>p.items).filter(t=>t.state==='done').length===3")
    press('Escape')
    press('Control+z')
    assert js("db.projects.every(p=>p.items.every(t=>t.state==='open'))")
    press('Control+y')
    assert js("db.projects[1].items[0].state==='done'")
    valid()
    print('PASS 预览、跨项目查找和编辑、筛选多选、组合复制并开始、跨项目撤销重做')
    init()
    select('b')
    p.set_viewport_size(dict(width=320,height=480))
    click('#moreBatch')
    assert js("$('#dialog').scrollWidth<=$('#dialog').clientWidth+1")
    snap('小屏更多')
    click('[data-batch=moveProject]');click('[data-destination]')
    p.set_viewport_size(dict(width=416,height=753))
    assert js("!getItem('b')&&db.projects[1].items[0].priority==='g-b'")
    press('Control+z')
    assert js("current().items[1].id==='b'&&getItem('b').priority==='g-a'")
    press('Control+y')
    assert js("!getItem('b')&&db.projects[1].items[0].priority==='g-b'")
    press('Control+z')
    select('a');more('copyProject');click('[data-destination]')
    assert js("db.projects[1].items[0].priority==='P0'&&db.projects[1].items[0].id!=='a'&&!!getItem('a')")
    valid()
    select('a');more('storeText')
    p.fill('#promptTitle','新文本')
    click('#editSave')
    assert js("db.prompts[0].text===getItem('a').text&&!selected")
    valid()
    print('PASS 跨项目移动、复制、自定义组匹配与存入文本存储')
    init()
    click('[data-id=a] [data-act=start]')
    press('Shift+Tab')
    click('[data-id=c] [data-act=start]')
    press('Shift+Tab')
    press('Control+z')
    assert js("getItem('a').state==='open'&&db.projects[1].items[0].state==='done'")
    press('Shift+Tab')
    press('Control+z')
    press('Shift+Tab')
    press('Control+y')
    assert js("getItem('a').state==='done'&&db.projects[1].items[0].state==='open'")
    valid()
    print('PASS 两个项目分别撤销、重做')
    init()
    p.fill('#capture','新增记录测试')
    press('Enter')
    assert js("current().items[0].text==='新增记录测试'")
    press('Control+z')
    assert js("current().items.length===3&&current().draft==='新增记录测试'")
    press('Control+y')
    assert js("current().items[0].text==='新增记录测试'&&!current().draft")
    valid()
    js("go('draft')")
    press('Control+f')
    p.fill('#draftSearch input','图示')
    press('Enter')
    expect(loc('#draftSearch [role=status]')).to_have_text('2 / 2')
    expect(loc('#documentDraft .md-hit')).to_have_text('图示')
    snap('草稿查找')
    press('Escape')
    click('#clearDraft');click('#confirm')
    assert js("!db.documentDraft")
    press('Control+z')
    assert js("db.documentDraft.endsWith('第二份图示')")
    js("go('prompts')")
    loc('[data-id=q]').hover()
    click('[data-id=q] .pinText')
    assert js("visibleItems()[0].id==='q'")
    click('[data-id=q] .pinText')
    click('[data-id=q] [data-act=copy]')
    click('[data-act=sortTexts]')
    assert js("visibleItems()[0].id==='q'")
    snap('文本排序')
    valid()
    print('PASS 草稿查找、清空与撤销、文本置顶和最近使用')
    init()
    click('[data-id=a] .textBtn')
    p.keyboard.insert_text('未保存的修改')
    p.wait_for_function("()=>mock.saved&&JSON.parse(mock.saved).pendingEdit?.text.startsWith('未保存')")
    saved=js("mock.saved")
    assert not json.loads(saved)['projects'][0]['items'][0]['text'].startswith('未保存')
    p.add_init_script("mock.start="+json.dumps(saved))
    p.reload()
    click('#resumeEdit')
    expect(loc('#editText .cm-content')).to_contain_text('未保存的修改')
    click('#editSave')
    assert js("!db.pendingEdit&&getItem('a').text.startsWith('未保存')")
    valid()
    print('PASS 模拟进程中断、读取编辑草稿，不覆盖原条目，确认后保存')

if __name__=='__main__':
    run_pages(check,'工作区交互')
