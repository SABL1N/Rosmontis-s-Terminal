"""离线 UI 回归。只用内存中的模拟项目、账号摘要与剪贴板。"""
from 桌面模拟 import run_pages, setup


def check(page, url):
    errors = setup(page, url, count=360)
    js, find = page.evaluate, page.locator
    click, press = page.click, page.keyboard.press

    def wait():
        js('() => new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))')
        assert not errors, errors

    def drag(first, last):
        a,b = find(first).bounding_box(),find(last).bounding_box()
        page.mouse.move(a['x']+6,a['y']+a['height']/2)
        page.mouse.down()
        page.mouse.move(b['x']+12,b['y']+b['height']*.8,steps=8)
        page.mouse.up()
        wait()

    # 折叠只替换对应分组的内容，滚动块和相邻标题不能因连点丢失。
    assert js("""()=>{
        const first=list.querySelector('[data-group=P0] .fold');
        const next=list.querySelector('[data-group=P1]');
        const count=list.querySelectorAll('.rowBlock').length;
        for(let i=0;i<3;i++){
            first.click();
            if(first.closest('.group').querySelector('.rowBlock'))return false;
            first.click();
        }
        return first.isConnected&&next.isConnected&&list.querySelectorAll('.rowBlock').length===count
          &&!!first.closest('.group').querySelector('.entry');
    }""")
    # 空草稿、分组标签、中文输入、缩放、批量复制和导航。
    start = find('#capture').bounding_box()['height']
    page.fill('#capture','p5 标题')
    assert find('#target').inner_text()=='P5'
    press('Shift+Enter')
    page.keyboard.insert_text('补充')
    assert find('#capture').bounding_box()['height']==start*2
    press('Enter')
    assert js("current().items[0].text==='标题\\n补充' && current().items[0].priority==='P5'")
    assert find('#capture').bounding_box()['height']==start
    for width in (300,416,960):
        page.set_viewport_size(dict(width=width,height=753))
        page.fill('#capture','p8 '+'自动换行测试'*48)
        wait()
        assert js('$capture.clientHeight>90 && main.scrollWidth===main.clientWidth')
        page.fill('#capture','')
        press('Backspace')
    page.set_viewport_size(dict(width=416,height=753))
    click('#miniSwitch')
    click('#newProject')
    page.fill('#projectName','第二个')
    press('Enter')
    press('Tab')
    assert js("view==='done'")
    press('Shift+Tab')
    assert js("db.activeId==='one' && view==='done'")
    press('Tab')
    press('Tab')
    assert js("view==='pool'")
    click('#mobileSearch')
    js("""() => {
      $search.value='jian';
      $search.dispatchEvent(new InputEvent('input',{isComposing:true}));
      if(listing.query)throw Error('组词期间发生搜索');
      $search.value='检索';
      $search.dispatchEvent(new CompositionEvent('compositionend'));
    }""")
    assert js('listing.count===900')
    click('#scopeAll')
    assert js('listing.count===1500')
    click('#exitSearch')
    click('#startBatch')
    click('#pickAll')
    click('#copyBatch')
    assert js("mock.clip===visibleItems().map(t=>t.text).join('\\n---\\n').replace(/^/,'---\\n')+'\\n---'")
    # 主动挂起第二批摘要，第一批应当已经可操作，完成时保留首行节点。
    js("""()=>{
        const original=desktopApp.describeVault;
        desktopApp.describeVault=async boxes=>{
            if(mock.reads===32){
                desktopApp.describeVault=original;
                await new Promise(resolve=>mock.resume=resolve);
            }
            return original(boxes);
        };
    }""")
    click('#heading')
    click('#menu [data-view=vault]')
    page.wait_for_function('() => !!mock.resume')
    assert js("()=>{mock.first=list.querySelector('.credTitle');return !!mock.first && mock.reads===32}")
    js('mock.resume()')
    page.wait_for_function('() => mock.reads===360 && !mock.pending')
    assert js("mock.first.isConnected && !list.querySelector('.credential.pending')")
    wait()
    assert js('mock.peak===1 && mock.batches===12')
    assert find('.credential').count()<=60

    # 虚拟块高度需与网址、单字段、双字段的实际布局相符。拖过块边界再撤销。
    height=js('main.scrollHeight')
    js('main.scrollTop=main.scrollHeight')
    find('[data-id="c359"]').wait_for()
    assert js('main.scrollHeight')==height
    js('listRenderer.reveal(db.credentials[19])')
    find('[data-id="c20"]').wait_for()
    js("""document.querySelector('[data-id=c19]').scrollIntoView({block:'center'})""")
    wait()
    drag('[data-id=c19] .grip','[data-id=c20]')
    assert js("db.credentials[19].id==='c20' && db.credentials[20].id==='c19'")
    press('Control+z')
    assert js("db.credentials[19].id==='c19'")
    click('[data-id=c19] .reveal')
    assert js("""document.querySelector('[data-id=c19] .shown').clientHeight>30""")
    js('main.scrollTop=main.scrollHeight')
    find('[data-id="c19"]').wait_for(state='detached')
    js('listRenderer.reveal(db.credentials[19])')
    assert not find('.secret.shown').count()
    click('[data-id=c19] .credTitle')
    assert find('#credTitle').input_value()=='站点19'
    press('Escape')
    wait()
    assert not find('#dialog').is_visible()

    # 折叠分类跳过摘要。搜索需要已折叠的记录，切换页面停止继续读取。
    js("""() => {
        db.credentialGroups=[{id:'g1',box:'group1:甲'},{id:'g2',box:'group1:乙'}];
        db.credentials=db.credentials.map((t,i)=>({...t,groupId:i<240?'g1':'g2'}));
        db.foldedCredentialGroups=['g1'];mock.reads=0;renderList();
    }""")
    page.wait_for_function("() => mock.reads===122 && !mock.pending")
    assert js("!document.querySelector('[data-group=g1] .credential')")
    assert find('[data-group=g1] .fold bdi').inner_text()=='分类甲'
    click('#mobileSearch')
    page.fill('#search','分类甲')
    page.wait_for_function('() => listing.count===240 && mock.reads===362')
    click('#exitSearch')
    wait()
    js("""() => {
        mock.slow=40;mock.reads=0;
        db.credentials=db.credentials.map(t=>({...t}));
        renderList();go('done');
    }""")
    page.wait_for_function('() => !mock.pending')
    assert js("view==='done' && mock.reads===32")
    js('mock.slow=0;go("vault")')
    page.wait_for_function("() => mock.reads===120 && !mock.pending")
    click('[data-group=g1] .fold')
    page.wait_for_function('() => mock.reads===360 && !mock.pending')
    js("go('pool')")
    wait()
    assert js('parse(mock.saved).projects.length===2')
    press('Escape')
    press('Escape')
    find('.quitDialog').wait_for()
    press('Enter')
    assert js('mock.exit')
    assert not errors, errors
    print('PASS 录入、项目、IME 搜索、复制、账密分块、拖动撤销、遮罩、分类、异步离页、退出')


if __name__ == '__main__':
    run_pages(check, '界面交互')
