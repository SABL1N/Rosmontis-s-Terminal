'use strict';

// 账密只保存 ID、分类引用和密文。展示缓存不保存隐藏账号和密码。
const vault=(()=>{
  const {info,remember}=vaultLabels;

  // 无协议的域名默认使用 HTTPS，禁止脚本、文件路径和带登录信息的地址。
  function website(value){
    const raw=value.trim();
    if(!raw||/[\s\\]/.test(raw))return null;
    const explicit=/^https?:\/\//i.test(raw);
    if(!explicit&&(/^[/?#]/.test(raw)||/^[a-z][a-z\d+.-]*:(?!\d+(?:[/?#]|$))/i.test(raw)))return null;
    try{
      const url=new URL(explicit?raw:'https://'+raw);
      return ['https:','http:'].includes(url.protocol)&&url.hostname&&!url.username&&!url.password?url:null;
    }catch{return null}
  }
  const names={account:'账号',password:'密码'};
  const maskText='••••••••';
  function eyeButton(key){
    const label='显示'+names[key];
    return `<button type="button" class="icon reveal" data-act="reveal" data-key="${key}" aria-label="${label}" aria-pressed="false">${icon('eye')}</button>`;
  }
  function valueLine(key,text,masked){
    const name=names[key],act=key==='account'?'copyAccount':'copyPassword';
    const value=masked?`<span class="secret" aria-hidden="true">${maskText}</span>`:
      `<bdi class="truncate">${previewText(text)}</bdi>`;
    return `<div class="credLine">
      <button class="credValue" data-act="${act}" data-tip aria-label="复制${name}"><span>${name}</span>${value}</button>
      ${masked?eyeButton(key):''}
    </div>`;
  }
  function lineCount(item){
    const {hasAccount,hasPassword,pending}=info(item);
    if(pending)return 1;
    return Number(!!hasAccount)+Number(!!hasPassword);
  }
  function row(item){
    const {title,account,hideAccount,hasAccount,hasPassword,url,pending,locked}=info(item);
    const site=website(url||'');
    const open=site?`<button class="icon site" data-act="website" data-tip="打开 ${esc(site.host)}" aria-label="打开网站 ${esc(site.host)}">${icon('external','sm')}</button>`:'';
    const remove=entryAction('delete','删除','trash');
    if(pending||locked)return `<div class="credential unavailable${pending?' pending':''}" data-id="${item.id}">
      <span>${locked?'请在原电脑使用原 Windows 账户查看':title}</span>${locked?remove:''}</div>`;
    return `<section class="credential${listing.query?'':' movable'}" data-id="${item.id}">
      <div class="credHead">
        ${listing.query?'':dragGrip()}
        <div class="credName">
          <button class="credTitle" data-act="edit" data-tip="编辑账密"><bdi class="truncate">${previewText(title)}</bdi></button>
          ${open}
        </div>
        ${hasAccount&&hasPassword?entryAction('copyPair','复制账号和密码','copy'):''}
        ${remove}
      </div>
      ${hasAccount?valueLine('account',account,hideAccount):''}
      ${hasPassword?valueLine('password','',true):''}
    </section>`;
  }

  // 每个字段独立计时。离开页面、收起或失焦时，连尚未返回的解密请求一同取消显示。
  const visible=new Map();
  let version=0;
  function eyeState(button,show){
    button.setAttribute('aria-label',(show?'隐藏':'显示')+names[button.dataset.key]);
    button.setAttribute('aria-pressed',String(show));
    button.innerHTML=icon(show?'eyeOff':'eye');
  }
  function mask(field){
    const state=visible.get(field);
    if(!state)return;
    clearTimeout(state.timer);
    visible.delete(field);
    if(field.tagName==='INPUT')field.type='password';
    else{
      field.textContent=maskText;
      field.classList.remove('shown');
    }
    eyeState(state.button,false);
  }
  function hide(){
    ++version;
    visible.forEach((_,field)=>mask(field));
  }
  function maskWithin(block){
    for(const field of visible.keys())if(block.contains(field))mask(field);
  }
  window.addEventListener('blur',hide);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)hide()});
  function show(field,button){
    eyeState(button,true);
    visible.set(field,{button,timer:setTimeout(()=>mask(field),15000)});
  }
  function readField(item,key){
    const meta=info(item);
    if(key==='account')return meta.hideAccount?desktopApp.revealAccount(item.box):meta.account;
    return meta.hasPassword?desktopApp.revealCredential(item.box):'';
  }
  function readPair(item){
    return Promise.all([readField(item,'account'),readField(item,'password')]);
  }
  function action(card,button){
    const item=db.credentials.find(t=>t.id===card.dataset.id);
    if(!item)return;
    const act=button.dataset.act;
    const perform=()=>performAction(item,card,button);
    if(act==='website'||(act==='copyAccount'&&!info(item).hideAccount))return perform();
    return vaultAccess.run(perform);
  }
  async function performAction(item,card,button){
    if(!card.isConnected||!db.credentials.includes(item))return;
    const {act,key}=button.dataset;
    const reveal=act==='reveal';
    if(!reveal)hide();
    if(act==='delete'){recycleBin.remove('credential',item);return}
    if(act==='website'){
      const site=website(info(item).url);
      if(site)window.open(site.href,'_blank','noopener,noreferrer');
      return;
    }
    if(act==='edit'){edit(item);return}
    const request=version;
    const valid=()=>request===version&&card.isConnected&&!document.hidden;
    try{
      if(reveal){
        const field=button.closest('.credLine').querySelector('.secret');
        if(visible.has(field)){mask(field);return}
        button.disabled=true;
        const text=await readField(item,key);
        if(!valid())return;
        field.textContent=text;
        field.classList.add('shown');
        show(field,button);
      }else if(act==='copyPair'){
        const [account,password]=await readPair(item);
        if(valid()&&account&&password)copyText('账号：'+account+'\n密码：'+password,'已复制账号和密码',true);
      }else if(act==='copyAccount'||act==='copyPassword'){
        const which=act==='copyAccount'?'account':'password';
        const text=await readField(item,which);
        if(valid())copyText(text,'已复制'+names[which],true,which==='password'||info(item).hideAccount);
      }
    }catch{if(valid())toast('无法解密，请使用原电脑和原 Windows 账户')}
    finally{if(reveal)button.disabled=false}
  }
  // 只把密文交给记录操作，编辑前后的明文不会被撤销回调引用。
  function commit(item,previous){
    const list=db.credentials;
    vaultGroups.expand(item.groupId);
    if(previous){
      const index=list.indexOf(previous);
      if(index<0)return;
      list[index]=item;
      commitVaultChange('已保存账密',()=>{list[index]=previous});
    }else{
      list.unshift(item);
      commitVaultChange('已添加账密',()=>{list.splice(list.indexOf(item),1)});
    }
    if(!previous||item.groupId!==previous.groupId)listRenderer.reveal(item);
  }

  async function edit(item=null,initialGroup=item?.groupId||''){
    hide();
    let originalAccount='',originalPassword='';
    if(item){
      const request=version;
      try{[originalAccount,originalPassword]=await readPair(item)}
      catch{if(request===version)toast('无法解密此账密');return}
      if(request!==version||view!=='vault'||document.hidden||modal.open)return;
    }
    const fields=item?info(item):{title:'',url:'',hideAccount:false};
    showDialog(item?'编辑账密':'添加账密',`
      <div id="credentialFields">
        <label>标题<span class="requiredMark" aria-hidden="true" hidden>*</span><input id="credTitle" class="field" autocomplete="off"></label>
        <div>
          <div class="accountLabel"><label for="credAccount">账号</label>
            <label class="maskOption"><input id="hideAccount" type="checkbox">默认隐藏</label>
          </div>
          <div class="passwordField field">
            <input id="credAccount" autocomplete="off" spellcheck="false" autocapitalize="off">
            ${eyeButton('account')}
          </div>
        </div>
        <div><label for="credPassword">密码</label><div class="passwordField field">
          <input id="credPassword" type="password" autocomplete="new-password" spellcheck="false" autocapitalize="off">
          ${eyeButton('password')}
        </div></div>
        <label>网站地址<input id="credUrl" class="field" autocomplete="off" spellcheck="false" inputmode="url"></label>
      </div>
      <div class="actions">${vaultGroups.select(initialGroup)}<button class="btn primary" id="editSave">保存</button></div>`,'credentialDialog');
    const group=$('#credentialFields'),save=$('#editSave'),hidden=$('#hideAccount');
    const category=$('#credGroup');
    const categoryId=()=>category?.value||'';
    const title=$('#credTitle'),account=$('#credAccount'),password=$('#credPassword'),url=$('#credUrl');
    const requiredMark=group.querySelector('.requiredMark');
    const inputs=[title,account,password,url];
    const accountEye=group.querySelector('[data-key="account"]');
    function syncMask(){
      mask(account);
      account.type=hidden.checked?'password':'text';
      accountEye.hidden=!hidden.checked;
    }
    hidden.checked=fields.hideAccount;
    syncMask();
    hidden.onchange=syncMask;
    title.value=fields.title;account.value=originalAccount;password.value=originalPassword;url.value=fields.url;
    const fieldsChanged=()=>title.value!==fields.title||account.value!==originalAccount||password.value!==originalPassword||
      hidden.checked!==fields.hideAccount||url.value!==fields.url;
    const session=editing={
      changed:()=>fieldsChanged()||categoryId()!==initialGroup,
      focus:()=>title.focus(),
      dispose(){
        hide();
        originalAccount=originalPassword='';
        for(const field of inputs)field.value='';
      }
    };
    for(const eye of group.querySelectorAll('.reveal')){
      const field=eye.dataset.key==='account'?account:password;
      eye.onclick=()=>{
        if(visible.has(field)){mask(field);return}
        field.type='text';
        show(field,eye);
      };
    }
    function validate(){
      // 纯网址可直接保存，以主机名作为默认标题。账号或密码仍需手填标题。
      const hasCredentials=!!(account.value.trim()||password.value);
      title.required=hasCredentials;
      requiredMark.hidden=!hasCredentials;
      title.placeholder=hasCredentials?'':website(url.value)?.host||'';
      save.disabled=hasCredentials?!title.value.trim():!url.value.trim();
    }
    group.oninput=()=>{hideToast();validate()};
    const tabFields=[...inputs,hidden,category].filter(Boolean);
    const handleKey=e=>{
      if(e.isComposing||e.keyCode===229)return;
      if(e.key==='Tab'&&!e.ctrlKey&&!e.altKey){
        e.preventDefault();cycle(tabFields,e.target,!e.shiftKey).focus();
      }else if(e.key==='Enter'&&!e.ctrlKey&&!e.altKey&&inputs.includes(e.target)){
        e.preventDefault();
        if(e.target===title||e.target===account)cycle(inputs,e.target,true).focus();
        else save.click();
      }
    };
    group.onkeydown=handleKey;
    if(category)category.onkeydown=handleKey;
    validate();title.focus();
    save.onclick=async()=>{
      if(session.saving||save.disabled)return;
      const site=website(url.value);
      if(url.value.trim()&&!site){
        toast('请输入有效的 HTTP 或 HTTPS 网址');url.focus();return;
      }
      const groupId=categoryId();
      if(item&&!fieldsChanged()){
        modal.close();
        if(groupId!==initialGroup){
          vaultGroups.move(item,groupId);
          listRenderer.reveal(item);
        }
        return;
      }
      hide();
      const accountText=account.value.trim();
      const label={title:title.value.trim()||site.host,account:accountText,url:site?.href||'',hideAccount:!!accountText&&hidden.checked};
      session.saving=true;save.disabled=true;group.inert=true;
      if(category)category.disabled=true;
      try{
        const box=await desktopApp.sealCredential({...label,password:password.value});
        if(!modal.open||editing!==session)return;
        if(typeof box!=='string'||!box.startsWith(db.vaultLock?'dpapi2:':'dpapi1:')||box.length<=7)throw Error();
        const record={id:item?.id||uid(),box};
        if(groupId)record.groupId=groupId;
        remember(record,{...label,hasPassword:!!password.value});
        modal.close();
        commit(record,item);
      }catch{
        if(editing!==session)return;
        session.saving=false;group.inert=false;validate();
        if(category)category.disabled=false;
        toast('无法加密保存，请重试');
      }
    };
  }
  return {info,row,lineCount,action,edit:(...args)=>vaultAccess.run(()=>edit(...args)),hide,maskWithin};
})();
