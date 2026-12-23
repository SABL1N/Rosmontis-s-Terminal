'use strict';

const vaultDialogs=(()=>{
  const titles={settings:'二级密码',enable:'设置二级密码',unlock:'解锁账密',change:'修改二级密码',
    disable:'关闭二级密码保护',recover:'忘记二级密码',reset:'重置密码库？',backup:'合并导入',unavailable:'无法验证二级密码'};
  const actions={enable:'设置',unlock:'解锁',change:'保存',disable:'关闭保护',recover:'设置新密码',reset:'清空密码库',backup:'继续'};
  const messages={enable:'已设置二级密码',unlock:'已解锁账密',change:'已修改二级密码',
    disable:'已关闭二级密码保护',recover:'已设置新密码',reset:'已清空密码库'};
  const noQuestion='未设置找回问题，忘记二级密码后只能清空密码库。';
  let active=false;

  function field(name,label,type='password'){
    return `<label>${label}<input class="field" name="${name}" type="${type}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>`;
  }
  function goTo(step,label,cls='link'){
    return `<button type="button" data-step-to="${step}" class="${cls}">${label}</button>`;
  }
  function page(step,home,question,problem){
    const forgot=goTo('recover','忘记密码？');
    const reset=goTo('reset','重置密码库','link red');
    const back=goTo(home,'返回','btn');
    const cancel='<button type="button" class="btn" data-act="cancel">取消</button>';
    const current=field('current','当前二级密码');
    const newPassword=field('password',step==='enable'?'二级密码':'新二级密码')+field('confirm','确认密码');
    let content='',left='',secondary=cancel;
    switch(step){
      case 'settings':
        return `<p class="vaultNote">${question?'已设置找回问题，忘记密码时可用答案重设。':noQuestion}</p>
          <div class="vaultOptions">${goTo('change','修改二级密码','btn')}${goTo('disable','关闭保护','btn')}</div>${forgot}`;
      case 'unavailable':
        return `<p class="vaultWarning" role="alert">${esc(problem)}</p><div class="actions">${reset}${cancel}</div>`;
      case 'enable':
        content=newPassword+`<label class="vaultToggle"><input type="checkbox" id="vaultQuestionToggle" aria-controls="vaultQuestions">设置找回问题</label>
          <div id="vaultQuestions" hidden>${field('question','自定义问题','text')}${field('answer','答案')}</div>
          <p class="vaultNote" id="vaultHint">${noQuestion}</p>`;
        break;
      case 'unlock':
        content=field('password','二级密码')+'<p class="vaultNote">'+
          (desktopApp.privacy&2?'5 分钟无操作后自动锁定。':'解锁后，关闭应用前无需再次验证。')+'</p>';
        left=forgot;
        break;
      case 'change':
        content=current+newPassword;
        left=forgot;
        secondary=back;
        break;
      case 'disable':
        content='<p class="vaultNote">关闭后将保留全部账密，使用时无需再验证二级密码。</p>'+current;
        left=forgot;
        secondary=back;
        break;
      case 'recover':
        if(!question)return `<p class="vaultNote">${noQuestion}</p><div class="actions">${reset}${back}</div>`;
        content=`<p class="vaultChallenge">找回问题<strong>${esc(question)}</strong></p>`+
          field('answer','答案')+newPassword;
        left=reset;
        secondary=back;
        break;
      case 'reset':
        content=`<p class="vaultWarning">将永久删除当前文件中的全部账密、账密分类和回收站中的账密。<strong>此操作无法撤销。</strong></p>
          <p class="vaultNote">其他内容会保留。</p>`+field('phrase','输入「清空」确认','text');
        secondary=goTo(problem?'unavailable':'recover','返回','btn');
        break;
      case 'backup':
        content=field('password','导出这份备份时使用的二级密码');
        break;
    }
    const style=step==='reset'||step==='disable'?'danger':'primary';
    return `${content}
      <div class="actions">${left}${secondary}<button type="submit" class="btn ${style}">${actions[step]}</button></div>`;
  }

  // 一个流程只使用一个模态框。切换步骤立即清空输入，等待原对话框清理完毕后再继续调用方的操作。
  function dialog(home,question,problem,cancelled){
    return new Promise(resolve=>{
      showDialog(titles[home],`<form id="vaultForm" autocomplete="off" novalidate></form>
        <div id="vaultPrivacy" hidden>
          <button role="switch" data-flag="1" data-tip="仅清除本次复制的敏感内容，退出时提前清除">复制密码 60 秒后清空剪贴板<span class="autoTrack"></span></button>
          <button role="switch" data-flag="2" data-tip="启用二级密码后生效">5 分钟无操作后锁定账密<span class="autoTrack"></span></button>
        </div>`,'vaultPasswordDialog');
      const form=$('#vaultForm'),close=modal.querySelector('[data-act="closeDialog"]');
      const privacy=$('#vaultPrivacy');
      function refreshPrivacy(){
        for(const button of privacy.children)
          button.setAttribute('aria-checked',Boolean(desktopApp.privacy&Number(button.dataset.flag)));
      }
      privacy.onclick=async e=>{
        const button=e.target.closest('[data-flag]');
        if(!button||privacy.inert||session.saving)return;
        privacy.inert=true;
        try{await desktopApp.setPrivacy(desktopApp.privacy^Number(button.dataset.flag))}
        catch(err){if(privacy.isConnected)toast(err.message)}
        finally{privacy.inert=false;refreshPrivacy()}
      };
      const input=name=>form.elements.namedItem(name);
      const value=name=>input(name)?.value??'';
      let result=cancelled,step;
      function clear(){
        for(const el of form.querySelectorAll('input'))el.value='';
      }
      const session=editing={
        saving:false,changed:()=>false,
        dispose(){
          clear();
          form.onsubmit=form.onclick=form.oninput=null;
          modal.removeEventListener('keydown',key);
          privacy.onclick=null;
          resolve(result);
          result=cancelled;
        }
      };
      function render(next){
        clear();
        step=next;
        $('#dialogTitle').textContent=titles[step];
        form.dataset.step=step;
        form.innerHTML=page(step,home,question,problem);
        privacy.hidden=step!=='settings'&&step!=='enable';
        refreshPrivacy();
        // 沿用编辑窗口的保存快捷键。导航页只进入下一步，不会直接清空密码库。
        const primary=form.querySelector('[type="submit"]')||form.querySelector('button');
        primary.id='editSave';
        refresh();
        modal.scrollTop=0;
        (form.querySelector('input')||primary).focus({preventScroll:true});
      }
      function refresh(){
        hideToast();
        if(step==='reset')$('#editSave').disabled=value('phrase')!=='清空';
        if(step!=='enable')return;
        const toggle=$('#vaultQuestionToggle');
        $('#vaultQuestions').hidden=!toggle.checked;
        if(!toggle.checked)input('question').value=input('answer').value='';
        $('#vaultHint').textContent=toggle.checked?
          '请设置不易被他人猜到的答案，用于重设二级密码。':noQuestion;
      }
      function key(e){
        if(e.isComposing||e.keyCode===229||e.ctrlKey||e.altKey||e.metaKey)return;
        if(e.key==='Tab'){
          e.preventDefault();
          const fields=[close,...form.querySelectorAll('input,button'),...privacy.children].filter(el=>!el.disabled&&el.offsetWidth);
          cycle(fields,e.target,!e.shiftKey)?.focus();
        }else if(e.key==='Enter'&&e.target.matches('input')){
          e.preventDefault();
          if(!e.repeat)$('#editSave').click();
        }
      }
      function fail(message,name){
        const field=name?input(name):form.querySelector('input');
        field.focus({preventScroll:true});
        field.select();
        toast(message);
      }
      function busy(on){
        session.saving=on;
        form.inert=on;
        close.disabled=$('#editSave').disabled=on;
        form.setAttribute('aria-busy',String(on));
      }
      form.onsubmit=async e=>{
        e.preventDefault();
        if(session.saving||!form.querySelector('[type="submit"]'))return;
        const fields={};
        for(const name of ['current','password','question','answer']){
          if(!input(name))continue;
          const raw=value(name);
          fields[name]=name==='question'||name==='answer'?raw.trim():raw;
        }
        if(input('current')&&!fields.current.trim())return fail('请输入当前二级密码','current');
        if(step==='recover'&&!fields.answer)return fail('请输入找回问题的答案','answer');
        if(input('password')&&!fields.password.trim())return fail('请输入二级密码','password');
        if(input('confirm')&&fields.password!==value('confirm'))return fail('两次输入的密码不一致','confirm');
        if(step==='enable'&&$('#vaultQuestionToggle').checked&&(!fields.question||!fields.answer))
          return fields.question?fail('请填写答案','answer'):fail('请填写找回问题','question');
        if(step==='reset'&&value('phrase')!=='清空')return fail('请输入「清空」确认','phrase');
        if(step==='backup'){
          result=fields.password;
          modal.close();
          return;
        }
        busy(true);
        try{
          await vaultAccess.submit(step,fields);
        }catch(err){
          if(editing!==session||!modal.open)return;
          busy(false);
          fail(err?.message||'操作失败，请重试');
          return;
        }
        if(editing!==session||!modal.open)return;
        result=step!=='reset';
        modal.close();
        toast(messages[step]);
      };
      form.onclick=e=>{
        const next=e.target.closest('[data-step-to]')?.dataset.stepTo;
        if(next&&!session.saving)render(next);
      };
      form.oninput=refresh;
      modal.addEventListener('keydown',key);
      render(home);
    });
  }

  async function open(mode){
    const cancelled=mode==='backup'?null:false;
    const occupied=()=>modal.open||discardDialog.open||photos.viewer.open;
    if(active||occupied())return cancelled;
    active=true;
    try{
      let home=mode,question='',problem='';
      if(mode!=='backup'){
        if(!db.vaultLock){
          if(mode==='unlock')return true;
          home='enable';
        }else{
          const source=db;
          let status;
          try{status=await vaultAccess.status()}
          catch(err){problem=err?.message||'无法读取二级密码设置';home='unavailable'}
          if(db!==source||occupied())return cancelled;
          if(mode==='unlock'&&status?.unlocked)return true;
          question=status?.question||'';
        }
      }
      return await dialog(home,question,problem,cancelled);
    }finally{active=false}
  }
  return {settings:()=>open('settings'),unlock:()=>open('unlock'),backupPassword:()=>open('backup')};
})();
