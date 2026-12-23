'use strict';

// 操作、默认键位和显示名只维护一份。编辑器与主界面互斥，可以共用组合键。
const shortcuts=(()=>{
  const groups=[
    ['记录与编辑',[
      ['focus','快速记录','/','文本和账密页可新建'],
      ['submit','提交记录','Enter'],
      ['newline','记录时换行','Shift+Enter'],
      ['clearPriority','清除分组标签','Backspace','正文开头'],
      ['editSave','保存编辑','Ctrl+Enter','编辑窗口'],
      ['undo','撤销记录操作','Ctrl+Z','输入时优先撤销文字']
    ]],
    ['搜索与导航',[
      ['toggle','展开或收起','Ctrl+Alt+M','全局快捷键'],
      ['search','打开搜索','Ctrl+K'],
      ['next','下一视图','Tab','其余视图返回全部待办'],
      ['nextProject','切换项目','Shift+Tab','按项目列表顺序循环']
    ]],
    ['数据文件',[
      ['save','立即保存数据','Ctrl+S'],
      ['open','切换文件','Ctrl+O'],
      ['move','另存并切换','Ctrl+Shift+S']
    ]]
  ];
  const rows=groups.flatMap(([,items])=>items);
  const defaults=Object.fromEntries(rows.map(([id,,key])=>[id,key]));
  const get=(id,changes=db.shortcuts)=>changes?.[id]||defaults[id];
  const arrows={ArrowLeft:'←',ArrowRight:'→',ArrowUp:'↑',ArrowDown:'↓'};
  const format=key=>key.split('+').map(part=>arrows[part]||part).join(' + ');
  // 备用键只在本机当前会话生效，不能写回配置或影响另一份文件的校验。
  let activeHotkey=null;
  const label=id=>format(id==='toggle'?(activeHotkey??get(id)):get(id));
  const symbols={Slash:'/',Backslash:'\\',Comma:',',Period:'.',Semicolon:';',Quote:"'",BracketLeft:'[',BracketRight:']',Minus:'-',Equal:'=',Backquote:'\x60'};
  const special=new Set(['Enter','Tab','Backspace','Space','Home','End','PageUp','PageDown',...Object.keys(arrows)]);
  const reserved=new Set(['Ctrl+A','Ctrl+C','Ctrl+V','Ctrl+X','Ctrl+Y','Ctrl+Shift+Z','Ctrl+Shift+V','Alt+F4','Alt+Space','Ctrl+Space']);
  function chord(e){
    if(e.metaKey||e.getModifierState?.('AltGraph'))return '';
    let key=e.key;
    if(key===' ')key='Space';
    else if(/^[a-z]$/i.test(key))key=key.toUpperCase();
    else if(/^Digit\d$/.test(e.code))key=e.code.slice(-1);
    else if(Object.hasOwn(symbols,e.code))key=symbols[e.code];
    return (e.ctrlKey?'Ctrl+':'')+(e.altKey?'Alt+':'')+(e.shiftKey?'Shift+':'')+key;
  }
  function issue(id,value){
    if(typeof value!=='string'||value.length>32)return '不支持这个按键';
    const match=/^(Ctrl\+)?(Alt\+)?(Shift\+)?([^+]+)$/.exec(value);
    if(!match)return '不支持这个按键';
    const [,ctrl,alt,shift,key]=match;
    const fn=/^F([1-9]|1[0-2])$/.test(key);
    const printable=/^[0-9A-Z]$/.test(key)||Object.values(symbols).includes(key);
    if(!fn&&!printable&&!special.has(key))return '不支持这个按键';
    if(reserved.has(value)||(value==='Ctrl+Z'&&id!=='undo'))return '系统或文本编辑已使用此键';
    if(id==='toggle'){
      return (ctrl||alt)&&(/^[0-9A-Z]$/.test(key)||fn&&key!=='F12')?'':'请用 Ctrl 或 Alt 搭配字母、数字或 F1 至 F11';
    }
    if(key==='Tab')return !ctrl&&!alt&&['next','nextProject'].includes(id)?'':'Tab 仅用于切换视图或项目';
    if(key==='Backspace')return !alt&&id==='clearPriority'?'':'退格键用于编辑文字';
    if(key==='Enter'&&!ctrl&&!alt&&['submit','newline','editSave'].includes(id))return '';
    if(id==='focus'&&printable&&!shift)return '';
    if(!ctrl&&!alt&&!fn)return '请搭配 Ctrl 或 Alt 使用';
    return '';
  }
  function conflict(changes){
    const used=new Map();
    for(const [id,name] of rows){
      const key=get(id,changes);
      if(id==='editSave'&&key!==get('toggle',changes))continue;
      if(used.has(key))return [used.get(key),{id,name}];
      used.set(key,{id,name});
    }
  }
  // 只存改动过的键位。无效配置不影响读取项目和记录。
  function read(raw){
    const changes={};
    if(!raw||typeof raw!=='object'||Array.isArray(raw))return changes;
    for(const [id,,original] of rows){
      const value=raw[id];
      if(value!==original&&!issue(id,value))changes[id]=value;
    }
    let pair;
    while((pair=conflict(changes)))for(const {id} of pair)delete changes[id];
    return changes;
  }

  function updateHints(){
    for(const [selector,id] of [['#undo','undo'],['#record','submit'],['#mobileSearch','search'],['#search','search'],['#capture','focus']]){
      $(selector).setAttribute('aria-keyshortcuts',get(id).replace('Ctrl+','Control+'));
    }
  }

  async function register(changes,allowFallback){
    const preferred=get('toggle',changes);
    const keys=allowFallback?[preferred,defaults.toggle,'Ctrl+Alt+B','Ctrl+Alt+Shift+M']:[preferred];
    for(const key of new Set(keys)){
      if(conflict({...changes,toggle:key}))continue;
      if(key===activeHotkey)return key;
      const result=await desktopApp.setHotkey(key);
      if(result!==null)return result;
    }
    throw Error(allowFallback?'展开快捷键不可用，请在「快捷键」中更改':'组合键已被占用，请换一个组合');
  }
  async function activate(){
    try{
      activeHotkey=await register(db.shortcuts,true);
      if(db.shortcuts?.toggle&&activeHotkey!==db.shortcuts.toggle)toast('本次展开键为 '+activeHotkey);
    }catch(e){
      // 文件已切换，不能继续拦截上一个文件的全局快捷键。
      if(activeHotkey)await desktopApp.setHotkey('');
      activeHotkey='';
      toast(e.message);
    }
  }

  function show(){
    const draft={...db.shortcuts};
    const fixed=[
      ['重做记录操作',keyHTML('Ctrl+Y')],['在临时草稿中查找',keyHTML('Ctrl+F')],
      ['草稿上一个匹配',keyHTML('Shift+Enter')],['草稿下一个匹配',keyHTML('Enter')],
      ['多选时全选',keyHTML('Ctrl+A')],['多选时合并复制',keyHTML('Ctrl+C')],
      ['复制并开始',keyHTML('Shift')+' 点击复制'],['多选复制并开始',keyHTML('Ctrl+Shift+C')],
      ['选择分组','P0～P9、组名或前缀 + '+keyHTML('空格')],
      ['上下选择菜单项',keyHTML('↑')+' / '+keyHTML('↓')],['切换项目操作',keyHTML('←')+' / '+keyHTML('→')],
      ['确认选项或项目名',keyHTML('Enter')],['打开正文网页链接',keyHTML('Ctrl+Click')],
      ['取消或关闭弹窗',keyHTML('Esc')],['打开退出确认框','连按两次 '+keyHTML('Esc')+' 或 '+keyHTML('Alt+F4')],
      ['确认退出',keyHTML('Enter')]
    ];
    const list=groups.map(([title,items])=>`
      <section><h3>${title}</h3>${items.map(([id,name,,hint])=>`
        <button class="binding" data-binding="${id}">
          <span>${name}${hint?`<small>${hint}</small>`:''}</span><kbd></kbd>
        </button>`).join('')}</section>`).join('');
    showDialog('快捷键',`
      <div id="keyHint" role="status"></div>
      <div class="guideBody" id="keyList" tabindex="0" autofocus>
        ${list}
        <details><summary>固定按键${icon('down','sm')}</summary>
          ${fixed.map(([name,value])=>`<div class="fixedKey">${name}<span>${value}</span></div>`).join('')}
        </details>
      </div>
      <div class="keyActions">
        <button id="keyReset" class="link">恢复默认</button>
        <button id="keySave" class="btn primary">保存</button>
      </div>`,'guide');
    const listBox=$('#keyList'),hint=$('#keyHint'),save=$('#keySave'),reset=$('#keyReset');
    const buttons=all('[data-binding]');
    let recording=null,rebind='';
    // 只改其他操作时，既要避免覆盖当前备用键，也要保留原来的首选键。
    function duplicate(){
      const pair=conflict(draft);
      if(pair||rebind||!activeHotkey||activeHotkey===get('toggle',draft))return pair;
      return conflict({...draft,toggle:activeHotkey});
    }
    function note(text,error=false){
      hint.replaceChildren(text);
      if(recording)hint.append('，',keycaps('Esc'),' 取消');
      hint.classList.toggle('invalid',error);
    }
    function render(){
      const pair=duplicate();
      for(const button of buttons){
        const id=button.dataset.binding,active=recording===button;
        button.classList.toggle('listening',active);
        button.classList.toggle('changed',!!draft[id]);
        button.classList.toggle('invalid',!!pair?.some(row=>row.id===id));
        button.setAttribute('aria-pressed',String(active));
        const live=id==='toggle'&&!rebind;
        const value=live?label(id):format(get(id,draft));
        button.querySelector('kbd').textContent=active?'请按键…':value||'未启用';
        if(id==='toggle'){
          button.querySelector('small').textContent=live&&activeHotkey&&activeHotkey!==get(id)?'全局备用键':'全局快捷键';
        }
      }
      reset.disabled=!Object.keys(draft).length&&activeHotkey===defaults.toggle;
      save.disabled=!!pair||!!recording;
      if(recording)note('按下新快捷键');
      else if(pair)note('「'+pair[0].name+'」和「'+pair[1].name+'」按键重复',true);
      else note('点击要修改的操作，再按新快捷键');
    }
    listBox.onclick=e=>{
      const button=e.target.closest('[data-binding]');
      if(!button)return;
      recording=recording===button?null:button;
      button.focus({preventScroll:true});
      render();
    };
    listBox.onkeydown=e=>{
      if(!recording||e.target!==recording)return;
      e.preventDefault();
      e.stopPropagation();
      if(e.repeat||e.isComposing||e.keyCode===229||['Control','Alt','Shift'].includes(e.key))return;
      const id=recording.dataset.binding;
      if(e.key!=='Escape'){
        const value=chord(e),error=issue(id,value);
        if(value==='Ctrl+Shift+C'&&id!=='editSave'){note('多选时此键用于复制并开始',true);return}
        if(error){note(error,true);return}
        if(id==='toggle')rebind='manual';
        if(value===defaults[id])delete draft[id];
        else draft[id]=value;
      }
      recording=null;
      render();
    };
    listBox.addEventListener('focusout',e=>{
      if(e.target===recording){recording=null;render()}
    });
    const fixedKeys=listBox.querySelector('details');
    fixedKeys.ontoggle=()=>{
      if(fixedKeys.open)fixedKeys.scrollIntoView({block:'nearest'});
    };
    reset.onclick=()=>{
      recording=null;
      rebind='reset';
      for(const id of Object.keys(draft))delete draft[id];
      render();note('已恢复默认，点保存生效');
    };
    save.onclick=async()=>{
      if(recording||duplicate())return;
      if(rebind){
        save.disabled=reset.disabled=listBox.inert=true;
        try{
          activeHotkey=await register(draft,rebind==='reset');
          if(!modal.open||!save.isConnected){
            await activate();
            return;
          }
        }catch(e){
          if(modal.open&&save.isConnected){
            listBox.inert=false;
            render();
            note(e.message,true);
          }
          return;
        }
      }
      modal.close();
      if(rows.some(([id])=>get(id,draft)!==get(id))){
        if(Object.keys(draft).length)db.shortcuts=draft;
        else delete db.shortcuts;
        updateHints();
        desktopApp.persist();
      }else if(!rebind)return;
      toast(rebind?'展开或收起：'+activeHotkey:'快捷键已更新');
    };
    render();
  }
  return {get,label,chord,read,updateHints,activate,show};
})();
