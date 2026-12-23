"""离线检查全屏避让开关与桌面消息，不打开真实文件或其他程序。"""
from 桌面模拟 import run_pages, setup


def check(page, file):
    errors = setup(page, file, count=0)
    js, click, press = page.evaluate, page.click, page.keyboard.press
    assert js("mock.initialHideOnFullscreen==='1' && !mock.writes")
    click('#openRail')
    click('#themeButton')
    switch = page.locator('#hideOnFullscreen[role=switch]')
    assert switch.get_attribute('aria-checked') == 'true'
    for width,height in ((300,320),(315,360),(360,330),(416,375),(416,416),(416,426),
                         (416,480),(416,600),(416,621),(416,753),(960,768)):
        page.set_viewport_size(dict(width=width,height=height))
        assert js("""() => {
          const dialog=$('#dialog');
          return dialog.scrollWidth<=dialog.clientWidth && dialog.scrollHeight<=dialog.clientHeight+1 &&
            all('.themeOption,.themeOption .caption,#dynamicTheme,#hideOnFullscreen')
              .every(e=>e.scrollWidth<=e.clientWidth+1);
        }"""), (width,height)
    switch.click()
    assert switch.get_attribute('aria-checked') == 'false'
    assert js("mock.hideOnFullscreen==='0' && JSON.parse(mock.saved).hideOnFullscreen===false")
    click('#dynamicTheme')
    assert js("mock.hideOnFullscreen==='0' && JSON.parse(mock.saved).dynamicTheme===true")
    press('ArrowUp')
    assert js("document.activeElement===$('#hideOnFullscreen')")
    press('ArrowRight')
    assert switch.get_attribute('aria-checked') == 'true'
    assert js("mock.hideOnFullscreen==='1' && !Object.hasOwn(JSON.parse(mock.saved),'hideOnFullscreen')")
    press('ArrowLeft')
    press('Escape')
    js("mock.disabledFile=mock.saved")
    for source,expected in [('mock.start','1'),('mock.disabledFile','0')]:
        js(f"async()=>{{mock.openFile={source};await desktopApp.command('open')}}")
        assert js("mock.hideOnFullscreen")==expected
        click('#themeButton')
        assert switch.get_attribute('aria-checked') == ('true' if expected=='1' else 'false')
        press('Escape')
    assert not errors, errors
    print('PASS 全屏避让默认值、启动顺序、响应式布局、键盘操作、持久化和切换文件')


if __name__ == '__main__':
    run_pages(check, '全屏设置')
