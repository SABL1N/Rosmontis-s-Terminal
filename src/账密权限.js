'use strict';

// 当前文件只记录保护配置。密钥由桌面进程持有，不进入页面、撤销记录或 JSON。
const vaultAccess=(()=>{
  let unlockedFor=null,asking=false;
  const unlocked=()=>!db.vaultLock||unlockedFor===db.vaultLock;
  const entries=source=>source.credentials.concat(source.trash.filter(t=>t.kind==='credential').map(t=>t.value));
  const command=(op,fields)=>desktopApp.vaultCommand({...fields,op,lockBox:db.vaultLock});
  function resetSession(){
    unlockedFor=null;
    vault.hide();
  }
  // 空闲计时由桌面端处理，避免悬浮时 WebView 降频让已解锁的密钥一直留存。
  let lastTouch=-Infinity;
  function activity(e){
    if(!e.isTrusted||!(desktopApp.privacy&2)||!unlockedFor||e.timeStamp-lastTouch<1000)return;
    lastTouch=e.timeStamp;
    desktopApp.touchVault();
  }
  for(const type of ['keydown','pointerdown','pointermove','wheel'])
    document.addEventListener(type,activity,{capture:true,passive:true});

  function expire(){
    resetSession();
    if(!db.vaultLock||!modal.open||editing?.saving)return;
    if(modal.querySelector('#vaultForm')){
      modal.close();
      return;
    }
    // 编辑中的明文留在原表单里且不可见。重新验证后才能继续编辑，退出时仍走放弃确认。
    const protectedDialog=modal.querySelector('#credentialFields')||
      (view==='vault'&&modal.querySelector('#groupName,#confirm'))||
      (view==='trash'&&modal.querySelector('#confirm'));
    if(!protectedDialog||modal.querySelector('#resumeVault'))return;
    if(discardDialog.open)discardDialog.close();
    hideToast();
    const form=document.createElement('form');
    form.id='resumeVault';
    form.innerHTML=`<strong>账密已锁定</strong>
      <input class="field" type="password" aria-label="二级密码" placeholder="二级密码" autocomplete="off">
      <div class="actions"><button type="button" class="btn">关闭</button>
      <button type="submit" class="btn primary" id="editSave">解锁</button></div>`;
    const previous=modal.querySelector('#editSave');
    previous?.removeAttribute('id');
    modal.prepend(form);
    const field=form.querySelector('input'),close=form.querySelector('button');
    field.focus();
    close.onclick=()=>dismissDialog(true);
    form.onsubmit=async e=>{
      e.preventDefault();
      if(form.inert||!field.value)return;
      form.inert=true;
      try{
        await submit('unlock',{password:field.value});
        if(!form.isConnected||!modal.open)return;
        form.remove();
        if(previous)previous.id='editSave';
        hideToast();
        editing?.focus?.();
      }catch(error){
        if(!form.isConnected||!modal.open)return;
        form.inert=false;
        field.focus();field.select();toast(error.message);
      }
    };
  }
  async function status(){
    if(!db.vaultLock)return {question:'',unlocked:true};
    const config=db.vaultLock;
    const result=await command('status');
    if(db.vaultLock===config)unlockedFor=result.unlocked?config:null;
    return result;
  }
  async function authorize(){
    if(unlocked())return true;
    if(asking||modal.open)return false;
    const source=db;
    asking=true;
    try{
      const verified=await vaultDialogs.unlock();
      return !!verified&&source===db&&unlocked();
    }catch(e){toast(e.message);return false}
    finally{asking=false}
  }
  function run(action){
    if(unlocked())return action();
    const page=view;
    return authorize().then(ok=>{
      if(ok&&view===page&&!modal.open&&!document.hidden)return action();
    });
  }
  function verifyBoxes(boxes,count,locked){
    if(!Array.isArray(boxes)||boxes.length!==count||
      boxes.some(box=>typeof box!=='string'||!box.startsWith(locked?'dpapi2:':'dpapi1:')||box.length<=7))
      throw Error('账密转换失败，未修改原数据');
  }
  async function submit(op,fields={}){
    if(op==='unlock'){
      await command(op,fields);
      unlockedFor=db.vaultLock;
      return;
    }
    const reset=op==='reset';
    const reencrypt=op==='enable'||op==='disable';
    await desktopApp.replaceVault(async()=>{
      const next={...db};
      if(reset){
        delete next.vaultLock;
        delete next.foldedCredentialGroups;
        next.credentials=[];
        next.credentialGroups=[];
        next.trash=db.trash.filter(t=>t.kind!=='credential');
        return next;
      }
      // 修改或找回密码只需更换密钥的保护方式，无需解密每条账密。
      const old=reencrypt?entries(db):[];
      const result=await command(op,{...fields,boxes:old.map(t=>t.box)});
      const locked=op!=='disable';
      if(locked){
        if(!result.lockBox?.startsWith('lock1:'))throw Error('二级密码设置失败');
        next.vaultLock=result.lockBox;
      }else delete next.vaultLock;
      verifyBoxes(result.boxes,old.length,locked);
      if(reencrypt){
        let i=0;
        const convert=t=>({...t,box:result.boxes[i++]});
        next.credentials=db.credentials.map(convert);
        next.trash=db.trash.map(t=>t.kind==='credential'?{...t,value:convert(t.value)}:t);
      }
      return next;
    });
    if(reset)await desktopApp.clearVault();
    unlockedFor=db.vaultLock||null;
    if(reset||reencrypt){
      // 旧密文不能被 Ctrl+Z 或「撤销清空」带回新库，其他记录仍可撤销。
      undoHistory.forgetVault();
      hideToast();
      if(reset)clearSearch();
      render();
    }
  }

  // 合并前先验证目标库。来源保护不同的备份需用来源密码解密后再按本库设置加密。
  async function prepareImport(additions,sourceLock){
    const records=entries(additions);
    if(!records.length&&!additions.groups.length)return true;
    if(!await authorize())return false;
    if(!records.length||db.vaultLock===sourceLock)return true;
    const target=db,config=db.vaultLock;
    const sourcePassword=sourceLock?await vaultDialogs.backupPassword():'';
    if(sourcePassword==null)return false;
    const result=await command('import',{sourceLock,sourcePassword,boxes:records.map(t=>t.box)});
    if(target!==db||config!==db.vaultLock||modal.open)throw Error('当前状态已变化，请重新导入');
    verifyBoxes(result.boxes,records.length,!!config);
    records.forEach((item,i)=>{item.box=result.boxes[i]});
    return true;
  }
  return {run,status,submit,resetSession,expire,prepareImport};
})();
