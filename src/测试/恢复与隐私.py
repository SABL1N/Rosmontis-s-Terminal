"""仅模拟桌面消息。测试不接触本机注册表、剪贴板及个人数据。"""
from playwright.sync_api import expect
from 桌面模拟 import run_pages, setup, BRIDGE


def check(page,file):
    errors=setup(page,file,count=2)
    js,click,press,loc=page.evaluate,page.click,page.keyboard.press,page.locator
    js(r"""()=>{
      const b=window.chrome.webview,post=b.postMessage.bind(b);
      mock.fail=true;
      mock.expire=()=>{mock.unlocked=false;b.receive({data:{cmd:'vaultExpired'}})};
      b.postMessage=m=>{
        const {id,data,cmd}=m;
        const send=(extra={})=>queueMicrotask(()=>b.receive({data:{id,...extra}}));
        if(cmd==='write'&&mock.fail)return send({error:'写入失败'});
        if(cmd==='writePrivate'){mock.privateCopy=true;return send()}
        if(cmd==='vaultPrivacy')return send({privacy:Number(data)});
        if(cmd==='vaultCommand'){
          const p=JSON.parse(data);
          if(p.op==='unlock'){
            if(p.password!=='ok')return send({error:'二级密码不正确'});
            mock.unlocked=true;
          }
          return send({value:JSON.stringify({unlocked:!!mock.unlocked})});
        }
        if(cmd==='export'){mock.exported=JSON.parse(data);return send({value:'ok'})}
        if(cmd==='chooseBackup')return send({backup:{folder:'X:\\备份',history:true}});
        if(cmd==='backupHistory')return send({value:JSON.stringify([
          {token:'snap',time:'2026-12-21 16:10',count:1},
          {token:'modified',time:'2026-12-20',count:0}
        ])});
        if(cmd==='restoreBackup'){
          mock.token=data;
          const saved=JSON.parse(mock.start);
          saved.projects[0].name='还原副本';
          return send({value:mock.cancel?null:JSON.stringify(saved)});
        }
        if(cmd==='finishOpen'){mock.finish=data;return send({path:'X:\\恢复.json'})}
        return post(m);
      };
      current().name='临时内容';desktopApp.persist()
    }""")
    expect(loc('#retryNotice')).to_have_text('重试保存')
    js('mock.fail=false')
    click('#retryNotice')
    expect(loc('#notice')).to_be_hidden()
    assert js("JSON.parse(mock.saved).projects[0].name==='临时内容'")
    js("db.pendingEdit={text:'未提交'};desktopApp.command('export')")
    assert js('!!db.pendingEdit&&!mock.exported.pendingEdit')
    js('delete db.pendingEdit;desktopApp.settings()')
    expect(loc('#importBackup')).to_have_text('合并导入')
    click('#autoBackup')
    click('#backupHistory')
    expect(loc('#backupList button').last).to_be_disabled()
    expect(loc('#backupList button').first).to_contain_text('1 个项目')
    js('mock.cancel=true')
    click('#backupList button:first-child')
    expect(loc('#dialog')).to_be_hidden()
    assert js("mock.token==='snap'&&!mock.finish&&current().name==='临时内容'")
    js('mock.cancel=false;desktopApp.settings()')
    click('#backupHistory')
    click('#backupList button:first-child')
    page.wait_for_function("mock.finish==='accept'&&current().name==='还原副本'")
    print('PASS 失败重试、导出过滤、合并导入、历史备份、取消与恢复副本')

    js("go('vault')")
    click('#vaultSettings')
    for flag in [1,2]:
        control=loc(f'#vaultPrivacy [data-flag="{flag}"]')
        expect(control).to_have_attribute('aria-checked','false')
        control.click()
        expect(control).to_have_attribute('aria-checked','true')
    press('Escape')
    expect(loc('#dialog')).to_be_hidden()
    click('[data-id=c0] [data-act=copyAccount]')
    assert js("!mock.privateCopy&&mock.clip==='测试标识0'")
    click('[data-id=c0] [data-act=copyPassword]')
    assert js('mock.privateCopy')
    js("db.vaultLock='lock1:test'")
    click('[data-id=c0] .credTitle')
    page.fill('#vaultForm [name=password]','ok')
    press('Enter')
    expect(loc('#credentialFields')).to_be_visible()
    page.fill('#credTitle','未完成的修改')
    js("mock.privateCopy=false;$('#credPassword').select()")
    press('Control+c')
    assert js('mock.privateCopy')
    js('mock.expire()')
    expect(loc('#credentialFields')).to_be_hidden()
    expect(loc('#resumeVault input')).to_be_focused()
    page.fill('#resumeVault input','no')
    press('Enter')
    expect(loc('#credentialFields')).to_be_hidden()
    expect(loc('#toast span')).to_have_text('二级密码不正确')
    page.fill('#resumeVault input','ok')
    press('Enter')
    expect(loc('#credentialFields')).to_be_visible()
    expect(loc('#credTitle')).to_have_value('未完成的修改')
    expect(loc('#editSave')).to_have_text('保存')
    press('Escape')
    click('#discardChanges')
    click('[data-id=c0] .reveal')
    expect(loc('.secret.shown')).to_be_visible()
    js('mock.expire()')
    expect(loc('.secret.shown')).to_have_count(0)
    click('[data-id=c0] .reveal')
    expect(loc('#vaultForm [name=password]')).to_be_visible()
    assert not errors,errors
    print('PASS 隐私开关默认关、敏感复制分流、空闲锁定、重新验证并继续编辑')

    extra=page.context.browser.new_page(offline=True,viewport={'width':340,'height':596})
    try:
        extra.add_init_script(BRIDGE+r"""
          const b=window.chrome.webview,post=b.postMessage.bind(b);
          let fail=true;
          b.postMessage=m=>{
            if(fail&&m.cmd==='read'){
              fail=false;
              return queueMicrotask(()=>b.receive({data:{id:m.id,error:'读取失败'}}));
            }
            return post(m);
          };
        """)
        extra.goto(file.as_uri())
        retry=extra.locator('#retryFile')
        expect(retry).to_have_text('重新读取')
        extra.evaluate('s=>mock.start=s',js('mock.start'))
        retry.click()
        expect(extra.locator('#notice')).to_be_hidden()
        assert extra.evaluate("current().name==='测试'&&mock.writes===0")
        print('PASS 首次读取失败重新读取，不覆盖磁盘')
    finally:
        extra.close()


if __name__=='__main__':
    run_pages(check,'恢复与隐私')
