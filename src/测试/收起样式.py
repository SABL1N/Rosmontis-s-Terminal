"""测试收起样式入口、偏好存取和新旧文件切换。无真实文件写入或窗口收起操作。"""
from 桌面模拟 import run_pages, setup

def check(page, file):
    errors = setup(page, file, count=0)
    import base64
    from pathlib import Path
    folder=Path(__file__).resolve().parents[1]/'龙泡泡'
    page.expose_function('getDemo',lambda n:'data:image/webp;base64,'+base64.b64encode((folder/('dragon.'+n+'.webp')).read_bytes()).decode())
    js,click = page.evaluate,page.click
    js("""()=>{
      window.sent=[]; window.dragon=[];
      const w=chrome.webview,original=w.postMessage.bind(w);
      w.postMessage=m=>{
        if(['companion','playback','fold'].includes(m.cmd))sent.push([m.cmd,m.data]);
        if(m.cmd==='dragonDemo')return window.getDemo(m.data).then(value=>w.receive({data:{id:m.id,value}}));
        if(m.cmd==='dragonSettings')dragon.push(m.data);
        if(m.cmd==='peekPreview'){
          const c=document.createElement('canvas');
          return queueMicrotask(()=>w.receive({data:{id:m.id,value:c.toDataURL()}}));
        }
        original(m);
      };
    }""")
    assert js("document.title.includes('记忆终端') && $('.wordmark').dataset.version==='0.1.1'")
    js("$('.terminalMark').decode()")
    click('#openRail')
    click('#themeButton')
    click('#openDockStyle')
    assert js("$('#dialog [data-dock=dragon]').getAttribute('aria-pressed')==='true'")
    assert page.is_visible('.dragonDemo') and '龙泡泡' in page.inner_text('[data-dock=dragon]')
    assert js("""async()=>{
        const im=new Image(),s=getComputedStyle($('.dragonDemo')).backgroundImage;
        im.src=s.slice(5,-2);await im.decode();return !!im.naturalWidth;
    }""")
    for action in ('nap','spice','walk'):
        click('[data-dragon='+action+']')
        page.wait_for_function("()=>$('.dragonDemo').style.backgroundImage.includes('data:image/webp')")
        assert js("$('.dragonDemo').style.backgroundImage.length>1000")
    for size in (54,72,92):
        click('[data-size="'+str(size)+'"]')
        for hz in (30,60,90,120):
            click('[data-hz="'+str(hz)+'"]')
            assert js("dragon.at(-1)")==f"{size},{hz},1"
    click('#dockMotion')
    assert js("dragon.at(-1)==='92,120,0'")
    click('#dockMotion')
    click('[data-dock=peek]')
    assert js("$('#dragonExamples').hidden && !$('#floorNote').hidden && $('[data-size=\"72\"]').getAttribute('aria-pressed')==='true'")
    page.wait_for_selector('.dockStage.ready')
    click('[data-skin=collab]')
    page.keyboard.press('ArrowRight')
    click('[data-size="92"]')
    click('[data-hz="90"]')
    page.check('#showMeter')
    assert js("getComputedStyle($('#dockMotion span')).backgroundColor!=='rgba(0, 0, 0, 0)'")
    click('#dockMotion')
    page.wait_for_function("()=>mock.saved && JSON.parse(mock.saved).dockMotion===false")
    assert js("""()=>{
      const copy=parse(mock.saved);
      return copy.dragonFPS===120 && copy.dragonSize===92 && copy.dockStyle==='peek' && copy.dockSkin==='school' && copy.dockFPS===90 &&
        copy.dockSize===92 && copy.dockStats && !copy.dockMotion && sent.at(-1)[1]==='92,0,school';
    }""")
    for w,h in ((300,320),(316,400),(360,570),(416,753)):
        page.set_viewport_size(dict(width=w,height=h))
        assert js("""()=>all('#dialog,.dockLine,.actions,.dockChoices').every(n=>n.scrollWidth<=n.clientWidth+1)""")
    js("window.withFigure=mock.saved")
    click('#tryFold')
    assert js("sent.at(-1)[0]==='fold' && !modal.open")
    for data, cmd in [('mock.start','0,1,collab'), ('withFigure','92,0,school')]:
        js("async()=>{mock.openFile="+data+";await desktopApp.command('open')}")
        assert js("sent.at(-1)[1]")==cmd
    js("appearance.show()")
    click('#openDockStyle')
    click('[data-dock=dragon]')
    assert js("sent.at(-1)[1]==='0,1,school' && db.dockSkin==='school'")
    assert js("dragon.at(-1)==='92,120,1' && db.dragonSize===92 && db.dragonFPS===120")
    click('#backToThemes')
    assert page.is_visible('#hideOnFullscreen') and not errors, errors
    print('PASS 龙泡泡三档尺寸、四档帧率、互动、与小人切换、换装、动画、帧率、窄窗、收起与偏好恢复')

if __name__=='__main__':
    run_pages(check,'收起样式')
