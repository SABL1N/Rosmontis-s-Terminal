"""自动备份仅使用模拟桌面消息，不访问用户数据。"""
from 桌面模拟 import run_pages, setup


def check(page, file):
    errors=setup(page,file,count=0)
    page.evaluate(r"""()=>{
      const b=window.chrome.webview;
      const old=b.postMessage.bind(b);
      mock.folder='';
      mock.next='';
      b.postMessage=m=>{
        const {id,cmd}=m;
        if(cmd==='chooseBackup'&&mock.next)mock.folder=mock.next;
        if(cmd==='disableBackup')mock.folder='';
        if(cmd==='backupFolder')mock.openDir=true;
        if(cmd==='write')mock.writes++;
        if(['write','chooseBackup','disableBackup','backupFolder'].includes(cmd)){
          return queueMicrotask(()=>b.receive({data:{id,backup:{folder:mock.folder,warning:mock.warning}}}));
        }
        return old(m);
      };
      desktopApp.settings();
    }""")
    toggle=page.locator('#autoBackup')
    toggle.wait_for()
    assert toggle.get_attribute('aria-checked')=='false'
    assert page.locator('#backupLocation').is_hidden()
    toggle.click()
    assert toggle.get_attribute('aria-checked')=='false','cancel changed activation'
    page.evaluate(r"""()=>mock.next='D:\\工作文件\\我的自动备份\\项目一二三四五六七八九十\\自动备份'""")
    toggle.click()
    assert toggle.get_attribute('aria-checked')=='true'
    assert page.locator('#backupLocation').is_visible()
    for width in [416,360,320]:
        page.set_viewport_size({'width':width,'height':630})
        assert page.locator('#dialog').evaluate('(d)=>d.scrollWidth<=d.clientWidth'),width
    page.locator('#backupFolder').click()
    assert page.evaluate('mock.openDir')
    page.evaluate(r"""()=>mock.next='D:\\合成备份'""")
    page.locator('#changeBackup').click()
    assert page.locator('#backupFolder').inner_text()==r'D:\合成备份'
    page.evaluate("()=>{mock.warning='自动备份或清理失败，下次保存时重试';desktopApp.persist()}")
    page.locator('#backupWarning').wait_for()
    assert page.locator('#fileProblem').is_hidden()
    assert page.locator('#notice').is_hidden()
    page.evaluate("()=>{mock.warning='';desktopApp.persist()}")
    page.locator('#backupWarning').wait_for(state='hidden')
    toggle.click()
    assert toggle.get_attribute('aria-checked')=='false'
    assert page.locator('#backupLocation').is_hidden()
    assert not errors,errors
    print('PASS 自动备份开关、目录、失败提示和恢复')


if __name__ == '__main__':
    run_pages(check, '自动备份界面')
