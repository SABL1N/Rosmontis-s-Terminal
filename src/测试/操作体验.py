"""模拟项目和长列表。验证真实按键和指针输入，避免直接触发排序、定位等业务函数。"""
from 桌面模拟 import run_pages, setup


def check(page, file):
    errors = setup(page, file, count=80)
    js, find = page.evaluate, page.locator
    click, press = page.click, page.keyboard.press
    mouse = page.mouse

    def wait():
        js('() => new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))')
        assert not errors, errors

    def at(selector):
        rect = find(selector).first.bounding_box()
        return rect['x']+rect['width']*.5, rect['y']+rect['height']*.5

    def hold(source, target):
        mouse.move(*at(source))
        mouse.down()
        mouse.move(*at(target),steps=6)
        wait()

    js("""()=>{
      for(let i=1;i<12;i++)db.projects.push(project('开发项目'+i));
      render();
    }""")
    page.fill('#capture','p3 项目甲')
    press('Shift+Tab')
    assert js("document.activeElement===$capture&&!$capture.value")
    page.keyboard.insert_text('项目乙')
    assert js("db.projects[0].draft.includes('项目甲')&&db.projects[1].draft==='项目乙'")
    click('#miniSwitch')
    page.fill('#projectSearch','不存在')
    assert find('#noProject').is_visible()
    press('Enter')
    assert js("current().name==='开发项目1'")
    page.fill('#projectSearch','测试')
    press('Enter')
    assert js("current().id==='one'&&$capture.value==='项目甲'&&$('#target').dataset.priority==='P3'")
    press('/')
    press('Enter')
    click('#locate')
    wait()
    assert js("$('.located').dataset.id===current().items[0].id && main.scrollTop>20000")
    assert find('.located').bounding_box()['y']<700
    assert find('.entry').count() < 120
    top=js('main.scrollTop')
    press('Tab')
    js('main.scrollTop=1640')
    press('Tab')
    press('Tab')
    wait()
    assert abs(js('main.scrollTop')-top)<=1
    press('Tab')
    assert abs(js('main.scrollTop')-1640)<=1
    press('Shift+Tab')
    assert js("view==='done'&&main.scrollTop===0")
    click('#miniSwitch')
    page.fill('#projectSearch','测试')
    press('Enter')
    assert abs(js('main.scrollTop')-1640)<=1
    js("go('pool');main.scrollTop=0")
    wait()
    click('[data-group=P0] .fold')
    js('main.scrollTop=1712')
    wait()
    press('Control+k')
    page.fill('#search','不会有结果')
    press('Escape')
    wait()
    assert abs(js('main.scrollTop')-1712)<=1
    press('Shift+Tab')
    assert js('folded.size===0')
    click('#miniSwitch')
    click('[data-project=one]')
    wait()
    assert js("folded.has('P0')&&Math.abs(main.scrollTop-1712)<=1")
    print('PASS 项目输入、筛选、定位、虚拟列表、折叠和滚动记忆')
    js('main.scrollTop=0')
    wait()
    click('#miniSwitch')
    hold('.projectList button:nth-child(1)','.projectList button:nth-child(3)')
    mouse.up()
    wait()
    assert js("db.activeId==='one'&&db.projects[2].id==='one'&&!$menu.hidden")
    assert js("parse(mock.saved).projects[2].id==='one'")
    press('Escape')
    press('Control+z')
    assert js("db.projects[0].id==='one'")
    click('#miniSwitch')
    hold('.projectList button:nth-child(1)','.projectList button:nth-child(2)')
    press('Escape')
    mouse.up()
    assert js("db.projects[0].id==='one'&&$menu.hidden")
    print('PASS 项目拖动、保存、撤销及取消')
    hold('[data-group=P1] .grip','[data-group=P0] .groupHeader')
    page.wait_for_function("()=>drag?.active&&!folded.has('P0')")
    source=js('drag.row.dataset.id')
    dest=js("document.querySelector('[data-group=P0] .entry').dataset.id")
    mouse.move(*at('[data-group=P0] .entry'))
    mouse.up()
    wait()
    assert js('id=>getItem(id).priority', source)=='P0'
    press('Control+z')
    assert js('id=>getItem(id).priority', source)=='P1'
    assert js('id=>getItem(id).priority',dest)=='P0'
    mouse.move(*at('[data-group=P0] .grip'))
    mouse.down()
    mouse.move(150,748,steps=4)
    page.wait_for_function('()=>main.scrollTop>=260')
    press('Escape')
    mouse.up()
    assert js('!drag&&!document.body.classList.contains("drag")')
    print('PASS 折叠组悬停展开、跨组放置、撤销及边缘滚动')
    js("""()=>{
      db.credentialGroups=[{id:'g1',box:'group1:甲'},{id:'g2',box:'group1:乙'}];
      db.credentials.forEach((c,i)=>c.groupId=i===0?'g1':'g2');
      db.foldedCredentialGroups=['g2'];go('vault');
    }""")
    find('[data-id=c0] .grip').wait_for()
    hold('[data-id=c0] .grip','[data-group=g2] .groupHeader')
    page.wait_for_function("()=>drag?.active&&mock.reads===82&&!mock.pending")
    wait()
    mouse.up()
    find('[data-id=c1] .credTitle').wait_for()
    assert js("db.credentials[0].groupId==='g2'&&!db.foldedCredentialGroups")
    press('Control+z')
    assert js("db.credentials[0].groupId==='g1'")
    print('PASS 拖动中异步加载账密后正确落点')
    for width in [300,416,960]:
        page.set_viewport_size(dict(width=width,height=496))
        wait()
        click('#miniSwitch' if width<880 else '#projectSwitch')
        wait()
        assert js("$menu.scrollWidth===$menu.clientWidth&&$menu.getBoundingClientRect().bottom<innerHeight")
        page.fill('#projectSearch','开发项目11')
        press('ArrowDown')
        press('Enter')
        assert js("current().name==='开发项目11' && view==='pool'")
    assert not errors, errors
    print('PASS 窄屏和宽屏项目菜单与键盘选择')


if __name__ == '__main__':
    run_pages(check,'操作体验')
