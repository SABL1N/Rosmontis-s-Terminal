'use strict';

const desktopApp=(() => {
  const bridge=window.chrome.webview, requests=new Map();
  let seq=0, path='', loaded=false, busy=false, timer=0;
  let revision=0, saved=0, writing=null, replacingVault=false, problem='';
  let backup={folder:'',warning:''};
  let privacy=0;
  const dirty=()=>revision!==saved;
  const dataFileName=()=>path.slice(path.lastIndexOf('\\')+1)||'data.json';
  // 自动保存使用紧凑格式，导出备份保留缩进。两者的数据结构相同。
  function serialize(data=db,exporting=false){
    if(exporting&&data.pendingEdit){
      data={...data};
      delete data.pendingEdit;
    }
    return JSON.stringify(data,null,exporting?2:0);
  }
  // 异步导入需经过确认和密码校验，期间可能有人编辑数据或切换文件。
  function trackRevision(){
    const source=db, snapshot=revision;
    return ()=>source===db&&snapshot===revision;
  }

  // 数据只通过当前 WebView 的进程内消息交换。文件名由系统对话框选择。
  function request(cmd,data,lockBox,alignment){
    return new Promise((resolve,reject)=>{
      const id=++seq;
      requests.set(id,{resolve,reject,cmd});
      try{bridge.postMessage({id,cmd,data,lockBox,alignment})}
      catch(error){requests.delete(id);reject(error)}
    });
  }
  bridge.addEventListener('message',({data:m})=>{
    if (m.cmd === 'rigSolve') {
      modelRepository.solve(m);
      return;
    }
    if (m.cmd === 'rigReset') {
      modelRepository.resetLive();
      return;
    }
    if (m.cmd === 'rigStats') {
      dockAppearance.report(m.text);
      return;
    }
    if (m.cmd === 'modelMissing') {
      toast('本机没有找到模型，已临时切换到联动皮');
      return;
    }
    if(m.cmd==='localHour'){appearance.setHour(m.hour);return}
    if(m.cmd==='quit'){command('quit');return}
    if(m.cmd==='focusInput'){focusAfterExpand(m.fromTab);return}
    if(m.cmd==='hotkeyFold'){vault.hide();flush();return}
    if(m.cmd==='vaultExpired'){vaultAccess.expire();return}
    if(m.cmd==='dockEdge'){
      const button=$('#side');
      const [degrees,name]=m.edge==='left'?[180,'左']:m.edge==='top'?[-90,'上']:m.edge==='floor'?[90,'下']:[0,'右'];
      $('#i-dock').setAttribute('transform',`rotate(${degrees} 12 12)`);
      button.setAttribute('aria-label','向'+name+'收起');
      return;
    }
    const p=requests.get(m.id);
    if(!p)return;
    requests.delete(m.id);
    if(Number.isInteger(m.privacy))privacy=m.privacy;
    if(m.path)path=m.path;
    if(m.backup){
      const changed=m.backup.warning!==backup.warning;
      backup=m.backup;
      if(changed&&loaded){
        status();
        if(backup.warning&&!(modal.open&&modal.querySelector('#backupWarning')))toast(backup.warning);
      }
    }
    if(m.error)p.reject(new Error(m.error));
    else p.resolve(p.cmd==='peekPreview'?{url:m.value,hoverMs:m.hoverMs||0}:m.value);
  });
  function status(){
    const saveStatus=problem?'保存已暂停':dirty()?'正在保存':'已保存';
    $('#draftStatus').textContent=problem?'未保存':dirty()?'保存中':'已保存';
    $('#draftStatus').classList.toggle('warning',!!problem);
    const button=$('#storage');
    button.dataset.tip=saveStatus+' · '+dataFileName()+(backup.warning?'\n'+backup.warning:'');
    button.classList.toggle('warning',!!problem||!!backup.warning);
    const file=modal.querySelector('.dataName');
    if(file){
      file.dataset.tip=saveStatus+' · '+path;
      const error=$('#fileProblem');
      error.textContent=problem;
      error.hidden=!problem;
      $('#retryFile').hidden=!problem;
      $('#retryFile').textContent=loaded?'重试保存':'重新读取';
      $('#autoBackup').setAttribute('aria-checked',!!backup.folder);
      $('#backupHistory').hidden=!(backup.folder||backup.history);
      $('#backupLocation').hidden=!backup.folder;
      $('#backupFolder span').textContent=backup.folder;
      $('#backupFolder').dataset.tip='打开备份目录 · '+backup.folder;
      $('#backupWarning').textContent=backup.warning||'';
      $('#backupWarning').hidden=!backup.warning;
    }
    const notice=$('#notice');
    notice.hidden=!problem;
    if(problem){
      notice.innerHTML=esc(problem)+'<div class="noticeActions"><button id="retryNotice">'+(loaded?'重试保存':'重新读取')+'</button><button id="saveElsewhere">另存并切换</button><button id="recoverFile">数据与备份</button></div>';
      $('#retryNotice').onclick=()=>command('save');
      $('#saveElsewhere').onclick=()=>command('move');
      $('#recoverFile').onclick=settings;
    }
  }
  function load(data){
    db=data??initial();
    vaultAccess.resetSession();
    syncFullscreen();
    appearance.apply();
    loaded=true;revision=saved=0;problem='';
    resetWorkspace();
    if(data==null)persist();
    else status();
  }
  function persist(draftOnly){
    const wasDirty=dirty();
    ++revision;
    if(!wasDirty)status();
    if(!loaded||problem)return;
    if(draftOnly){
      clearTimeout(timer);
      timer=setTimeout(flush,180);
    }else flush();
  }
  // 同时只写一个快照。等待磁盘写入期间有新修改时，继续保存最新版本。
  async function writeChanges(){
    try{
      // 写入过程中继续打字时，仍等输入停顿；主动保存和关闭会跳过等待。
      while(dirty()&&!timer){
        const snapshot=revision;
        await request('write',serialize());
        saved=snapshot;
      }
    }catch(e){problem=e.message}
  }
  function flush(){
    clearTimeout(timer);timer=0;
    if(writing)return writing;
    if(!loaded||problem||replacingVault||!dirty())return;
    writing=writeChanges().finally(()=>{writing=null;status()});
    return writing;
  }

  // 切换保护方式时，配置和所有密文一次落盘。写入失败时仍保留原来的数据库。
  async function replaceVault(prepare){
    if(busy||!loaded)throw Error('数据文件暂不可用，请稍后重试');
    busy=true;
    try{
      await flush();
      if(problem||dirty())throw Error(problem||'请先保存当前修改');
      // 普通自动保存不能和密文替换并行。期间排队的修改在事务结束后继续写入。
      replacingVault=true;
      const unchanged=trackRevision();
      const next=await prepare();
      try{
        if(!unchanged())throw Error('内容已变化，请重试');
        await request('write',serialize(next));
      }catch(e){
        vaultAccess.resetSession();
        await request('vaultClear');
        throw e;
      }
      // 保留其他编辑器和撤销操作持有的对象引用。
      for(const key of ['vaultLock','credentials','credentialGroups','foldedCredentialGroups','trash']){
        if(key in next)db[key]=next[key];
        else delete db[key];
      }
      // 该事务已经落盘，但也必须使其他异步操作持有的旧快照失效。
      if(unchanged())saved=++revision;
    }finally{
      busy=replacingVault=false;
      if(dirty()&&!timer)flush();
    }
  }

  async function backupCommand(cmd){
    if(busy)return;
    busy=true;
    try{
      await flush();
      await request(cmd);
    }catch(e){toast(e.message)}
    finally{busy=false;status()}
  }
  async function history(){
    if(busy)return;
    busy=true;
    showDialog('备份历史',`
      <p class="copyNote">选择一份备份，另存为新文件并切换。原文件和备份都会保留。</p>
      <div id="backupList" role="status">正在读取…</div>
      <button class="link" id="backToData">返回数据与备份</button>`,'dataDialog');
    const list=$('#backupList');
    const back=$('#backToData');
    back.disabled=true;
    back.onclick=settings;
    try{
      await flush();
      if(problem&&dirty()){
        list.textContent='当前修改尚未保存。请先返回重试或另存，再恢复备份。';
        return;
      }
      const rows=JSON.parse(await request('backupHistory'));
      if(!list.isConnected)return;
      list.textContent=rows.length?'':'暂无自动备份';
      for(const row of rows){
        const button=document.createElement('button');
        button.className='option';
        button.disabled=!row.count;
        button.append(row.time);
        const count=document.createElement('span');
        count.textContent=row.count?row.count+' 个项目':'不可用';
        button.append(count);
        if(row.count){
          button.onclick=()=>{modal.close();command('restoreBackup',row.token)};
        }
        list.append(button);
      }
    }catch(e){list.textContent=e.message}
    finally{busy=false;back.disabled=false}
  }
  function markdown(){
    if(busy)return;
    showDialog('Markdown 文件',`
      <button class="option" id="openMarkdown">${icon('folder')}打开 .md 文件</button>
      <button class="option" id="associateMarkdown">${icon('external')}设置默认打开方式</button>
      <p>在系统设置中为 .md 选择记忆终端。</p>`,'markdownDialog');
    for(const button of all('.markdownDialog .option'))button.onclick=async()=>{
      if(busy)return;
      busy=true;
      try{
        const result=await request(button.id);
        if(button.isConnected&&(result||button.id==='associateMarkdown'))modal.close();
      }catch(e){toast(e.message)}
      finally{busy=false}
    };
  }
  function settings(){
    if(busy)return;
    showDialog('数据与备份',`
      <div class="dataLocation">
        <span>当前文件</span><bdi class="dataName">${esc(dataFileName())}</bdi>
        <button id="moveFile" data-tip="另存数据并切换到新文件" data-shortcut="move">另存并切换</button>
      </div>
      <div id="fileProblem" class="error" role="alert" hidden></div>
      <button id="retryFile" class="link" hidden></button>
      <button id="autoBackup" role="switch" aria-checked="false" aria-label="自动备份" data-tip="开启后，每天首次保存当前文件时备份">
        自动备份<small>每天一次 · 保留 7 份</small><span class="autoTrack"></span>
      </button>
      <div class="backupActions">
        <div id="backupLocation" hidden>
          <button id="backupFolder">${icon('folder')}<span></span></button>
          <button id="changeBackup">更改目录</button>
        </div>
        <button id="backupHistory" class="link" hidden>备份历史</button>
      </div>
      <div id="backupWarning" class="error" role="alert" hidden></div>
      <div class="dataButtons">
        <button id="openFile" data-tip="切换到已有的 JSON 文件" data-shortcut="open">${icon('switch')}切换文件</button>
        <button id="showDataDir" data-tip="打开当前数据文件所在的目录">${icon('folder')}打开目录</button>
        <button id="exportBackup">${icon('download')}导出备份</button>
        <button id="importBackup">${icon('upload')}合并导入</button>
      </div>`,'dataDialog');
    status();
    $('#autoBackup').onclick=()=>backupCommand(backup.folder?'disableBackup':'chooseBackup');
    $('#changeBackup').onclick=()=>backupCommand('chooseBackup');
    $('#backupFolder').onclick=()=>backupCommand('backupFolder');
    $('#backupHistory').onclick=history;
    $('#retryFile').onclick=()=>{modal.close();command('save')};
    const options={showDataDir:'folder',openFile:'open',moveFile:'move',exportBackup:'export',importBackup:'import'};
    for(const [id,cmd] of Object.entries(options))$('#'+id).onclick=()=>{modal.close();command(cmd)};
  }
  async function chooseFile(cmd,token){
    // 系统文件对话框关闭后，磁盘读写仍可能在后台执行。其间禁止编辑原文件。
    const focus=document.activeElement;
    root.inert=true;
    try{
      const action=cmd==='move'&&problem?'recoverFile':cmd;
      const raw=await request(action,cmd==='move'||cmd==='export'?serialize(db,cmd==='export'):token);
      if(raw==null||!(cmd==='open'||cmd==='restoreBackup'))return raw;
      let candidate;
      try{candidate=parse(raw)}
      finally{await request('finishOpen',candidate?'accept':'cancel')}
      return candidate;
    }finally{
      root.inert=false;
      if(focus?.isConnected)focus.focus({preventScroll:true});
    }
  }
  function offerRecovery(){
    if(loaded&&!problem&&typeof offerPendingEdit==='function')offerPendingEdit();
  }
  async function fileCommand(cmd,token){
    const snapshot=revision;
    const result=await chooseFile(cmd,token);
    if(result==null)return; // 用户取消了文件对话框。
    switch(cmd){
      case 'open':case 'restoreBackup':
        load(result);
        toast(cmd==='open'?'已切换数据文件':'已切换到恢复副本');
        await shortcuts.activate();
        offerRecovery();
        break;
      case 'import':importBackup(result);break;
      case 'export':toast('已导出备份');break;
      case 'move':
        saved=snapshot;loaded=true;problem='';status();toast('已另存并切换');
        if(dirty())flush();
        break;
    }
  }
  async function reread(){
    root.inert=true;
    try{
      const raw=await request('read');
      load(raw==null?null:parse(raw));
      await flush();
      await shortcuts.activate();
      if(!problem)toast('已重新读取');
    }catch(e){problem=e.message;status()}
    finally{root.inert=false}
    offerRecovery();
  }
  async function command(cmd,token){
    if(cmd==='drag'||cmd==='fold'){
      vault.hide();
      if(cmd==='fold')flush();
      bridge.postMessage({cmd});return;
    }
    if(busy)return;
    if(photos.viewer.open){if(cmd==='quit')photos.viewer.close();return}
    if(modal.open){
      if(!modal.classList.contains('quitDialog'))dismissDialog();
      return;
    }
    if(cmd==='quit'){
      if(dirty()&&problem)confirmQuit(()=>bridge.postMessage({cmd:'exit'}),problem);
      else confirmQuit(()=>command('confirmedQuit'));
      return;
    }
    if(cmd==='open'&&dirty()&&problem){
      ask('仍有未保存的修改','切换文件将丢弃这些修改。建议先将当前数据另存到新位置。','继续切换',()=>command('openAnyway'),true);
      return;
    }
    if(cmd==='save'&&!loaded&&dirty()){
      ask('仍有未保存的修改','重新读取会丢弃当前修改。建议先另存到新文件。','重新读取',()=>command('reread'),true);
      return;
    }
    busy=true;
    try{
      if(cmd==='save'&&loaded)problem='';
      if(!problem)await flush();
      // 切换和退出前若写入失败，等当前命令结束再打开恢复界面。
      if((cmd==='confirmedQuit'||cmd==='open'||cmd==='restoreBackup')&&dirty()){
        setTimeout(settings,0);return;
      }
      switch(cmd){
        case 'confirmedQuit':bridge.postMessage({cmd:'exit'});break;
        case 'save':if(!loaded)await reread();else if(!problem)toast('已保存');break;
        case 'reread':await reread();break;
        case 'folder':await request(cmd);break;
        case 'openAnyway':await fileCommand('open');break;
        case 'open':case 'restoreBackup':case 'move':case 'export':case 'import':await fileCommand(cmd,token);break;
      }
    }catch(e){showDialog('操作未完成',`<div class="dialogBody">${esc(e.message)}</div>`)}
    finally{busy=false}
  }
  async function start(){
    document.addEventListener('visibilitychange',()=>{
      document.documentElement.classList.toggle('pageHidden',document.hidden);
      if(document.hidden)flush();
    });
    window.addEventListener('blur',()=>{if(!busy)flush()});
    try{
      const raw=await request('read');
      load(raw==null?null:parse(raw));
      await flush();
    }catch(e){
      loaded=false;db=initial();problem=e.message;resetWorkspace();status();
    }
    bridge.postMessage({cmd:'show'});
    await shortcuts.activate();
    if(problem)settings();
    else offerRecovery();
  }
  function setColors(theme,colors){
    bridge.postMessage({cmd:'theme',theme,data:colors.join(',')});
  }
  function syncFullscreen(){
    bridge.postMessage({cmd:'hideOnFullscreen',data:db.hideOnFullscreen===false?'0':'1'});
  }
  let companionSerial = 0;
  async function oldMap(skin) {
    try {
      return await modelRepository.alignment(skin);
    } catch {
      return null;
    } // 源文件异常仍允许桌面端读已有缓存。
  }
  async function companion(width, motion, skin) {
    const serial = ++companionSerial;
    const alignment = width && modelRepository.valid(skin) ? await oldMap(skin) : null;
    if (serial !== companionSerial) return;
    bridge.postMessage({
      cmd: 'companion',
      data: width + ',' + (motion ? '1' : '0') + ',' + skin,
      alignment,
    });
  }
  function playback(rate, stats) {
    bridge.postMessage({ cmd: 'playback', data: rate + ',' + (stats ? '1' : '0') });
  }
  const peekPreview = async skin =>
    request('peekPreview', skin, undefined, modelRepository.valid(skin) ? await oldMap(skin) : null);
  const dragonSettings = data => bridge.postMessage({cmd:'dragonSettings',data});
  const dragonDemo = name => request('dragonDemo',name);
  return {dragonSettings,dragonDemo,companion,playback,peekPreview,modelRequest:(cmd,data)=>request(cmd,data),
    start,persist,settings,markdown,command,setColors,syncFullscreen,replaceVault,trackRevision,
    setHotkey:key=>request('setHotkey',key),
    vaultCommand:payload=>request('vaultCommand',JSON.stringify(payload)).then(JSON.parse),
    clearVault:()=>request('vaultClear'),
    pickImage:()=>request('pickImage'),
    imageStamp:path=>request('imageStamp',path),
    imageFolder:path=>request('imageFolder',path),
    copyImages:parts=>request('copyImages',JSON.stringify(parts)),
    get privacy(){return privacy},
    setPrivacy:flags=>request('vaultPrivacy',String(flags)),
    touchVault:()=>bridge.postMessage({cmd:'vaultTouch'}),
    writeText:(text,sensitive)=>request(sensitive&&(privacy&1)?'writePrivate':'writeText',text),
    sealGroupName:name=>request('sealGroupName',name),
    describeVault:boxes=>request('describeVault',JSON.stringify(boxes)).then(JSON.parse),
    sealCredential:fields=>request('sealCredential',JSON.stringify(fields),db.vaultLock),
    revealAccount:box=>request('revealAccount',box,db.vaultLock),
    revealCredential:box=>request('revealCredential',box,db.vaultLock)
  };
})();
