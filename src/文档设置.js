'use strict';

// 文档快捷键独立于备忘录。只保存用户改动过的键位，不注册系统热键。
const docSettings=(()=>{
  const groups=[
    ['文档与标签',[
      ['open','打开文档','Ctrl+O','openDocument'],
      ['save','保存','Ctrl+S','saveDocument'],
      ['saveAs','另存为','Ctrl+Shift+S','saveCopy'],
      ['nextTab','下一个标签','Ctrl+Tab'],
      ['prevTab','上一个标签','Ctrl+Shift+Tab'],
      ['closeTab','关闭当前标签','Ctrl+W'],
      ['reopen','重新打开关闭的标签','Ctrl+Shift+T'],
      ['back','返回上一位置','Alt+ArrowLeft'],
      ['forward','前进到下一位置','Alt+ArrowRight']
    ]],
    ['查找与编辑',[
      ['find','查找','Ctrl+F','showFind'],
      ['outline','展开或收起大纲','Ctrl+Shift+O','toggleOutline'],
      ['image','插入本地图片','Ctrl+Shift+I','insertPhoto'],
      ['tableSource','查看表格原文','Ctrl+Shift+E'],
      ['source','编辑图片或链接原文','Alt+Click']
    ]],
    ['显示与帮助',[
      ['zoomIn','放大字号','Ctrl+=','larger'],
      ['zoomOut','缩小字号','Ctrl+-','smaller'],
      ['zoomReset','恢复默认字号','Ctrl+0','resetZoom'],
      ['help','使用说明与快捷键','F1','docHelp']
    ]]
  ];
  const rows=groups.flatMap(([,list])=>list);
  const defaults=Object.fromEntries(rows.map(([id,,value])=>[id,value]));
  const modifiers=['Alt+Click','Ctrl+Click','Shift+Click'];
  const reserved=new Set(['Ctrl+A','Ctrl+X','Ctrl+C','Ctrl+V','Ctrl+Z','Ctrl+Y','Ctrl+Shift+Z',
    'Ctrl+Shift+V','Ctrl+Space','Alt+F4','Alt+Space']);
  const format=value=>value.replace('Click','单击').replace('ArrowLeft','←').replace('ArrowRight','→').replaceAll('+',' + ');
  let changes={},draft,request,dialog,recording,loading=false,saving=false;
  const get=(id,values=changes)=>values[id]||defaults[id];
  const find=selector=>dialog.querySelector(selector);

  function chord(e){
    if(e.metaKey||e.isComposing||e.keyCode===229||e.getModifierState?.('AltGraph'))return '';
    let key=e.key;
    if(key==='+'||e.code==='NumpadAdd')key='=';
    if(key===' ')key='Space';
    if(/^Digit\d$/.test(e.code))key=e.code.slice(-1);
    else if(/^[a-z]$/i.test(key))key=key.toUpperCase();
    return (e.ctrlKey?'Ctrl+':'')+(e.altKey?'Alt+':'')+(e.shiftKey&&key!=='='?'Shift+':'')+key;
  }
  function action(e){
    const key=chord(e);
    if(!key||(!e.ctrlKey&&!e.altKey&&!/^F\d+$/.test(e.key)))return '';
    return rows.find(([id])=>id!=='source'&&get(id)===key)?.[0]||'';
  }
  function modifier(e){
    if(e.metaKey||Number(!!e.altKey)+Number(!!e.shiftKey)+Number(!!e.ctrlKey)!==1)return false;
    return get('source')===(e.ctrlKey?'Ctrl+Click':e.shiftKey?'Shift+Click':'Alt+Click');
  }
  function issue(id,value){
    if(id==='source')return modifiers.includes(value)?'':'请选择修饰键';
    if(typeof value!=='string'||value.length>32)return '不支持这个组合';
    if(reserved.has(value))return '此组合已用于系统或文本编辑';
    if(/^(Ctrl\+)?(Alt\+)?(Shift\+)?F(?:[1-9]|1[0-2])$/.test(value))return '';
    if(/^Ctrl\+(Shift\+)?Tab$/.test(value))return '';
    if(/^Alt\+Arrow(Left|Right)$/.test(value))return '';
    if(/^(Ctrl\+(Alt\+)?|Alt\+)(Shift\+)?([A-Z0-9]|[=,./;\-]|Enter)$/.test(value)&&!value.endsWith('Shift+='))return '';
    return '请用 Ctrl 或 Alt 搭配字母、数字，或按 F1 至 F12';
  }
  function conflict(values){
    const used=new Map();
    for(const row of rows){
      const value=get(row[0],values);
      if(used.has(value))return [used.get(value),row];
      used.set(value,row);
    }
  }
  function read(raw){
    const values={};
    for(const [id,,key] of rows){
      const value=raw?.[id];
      if(value!==key&&!issue(id,value))values[id]=value;
    }
    let pair;
    while((pair=conflict(values)))for(const [id] of pair)delete values[id];
    return values;
  }
  function refresh(){
    for(const [id,,,target] of rows){
      if(target)document.getElementById(target)?.setAttribute('aria-keyshortcuts',get(id).replace('Ctrl+','Control+'));
    }
    for(const button of document.querySelectorAll('#editor .md-table-source'))
      button.setAttribute('aria-keyshortcuts',get('tableSource').replace('Ctrl+','Control+'));
  }
  async function init(bridge){
    request=bridge;
    loading=true;
    try{changes=read(JSON.parse(await request('readDocumentKeys')))}
    catch{changes={}}
    loading=false;
    refresh();
    if(dialog?.open){draft={...changes};render()}
  }

  function guide(){
    const key=id=>' '+keyHTML(format(get(id)))+' ';
    return `<section><h3>文档与标签</h3>
      <p>文档配色跟随备忘录中的「主题与悬浮」。动态主题会随本地时间变化。</p>
      <p>用${key('open')}打开文档。多个文件在同一窗口分标签显示。用${key('save')}保存，${key('saveAs')}另存为。</p>
      <p>用${key('nextTab')}切换标签，${key('closeTab')}关闭当前标签，${key('reopen')}在本窗口重新打开最近关闭的文件。</p>
      <p>用${key('find')}查找，<kbd>Enter</kbd> 定位下一处，${keyHTML('Shift+Enter')} 返回上一处。切换标签会保留各自的查找位置。</p>
      <p>切回窗口或标签时，原文件有更新会自动刷新。若正在编辑，点底部「对比」查看两个版本，也可另存。</p>
    </section>
    <section><h3>图片与链接</h3>
      <p>单击「大纲」或链接跳到标题，支持跨文档跳转。用${key('back')}返回，${key('forward')}前进。用${key('source')}编辑图片或链接原文。</p>
      <p>点图片右上角查看大图，拖动边缘缩放，拖动中央移动图片。资源丢失时可重新选择文件。</p>
      <p>用${key('image')}在光标处插入本地图片。文档只保存路径。光标紧靠图片右侧时，按 <kbd>Delete</kbd> 删除图片引用，原文件保留。</p>
    </section>
    <section><h3>表格</h3>
      <p>单击单元格编辑，按 <kbd>Enter</kbd> 提交，<kbd>Esc</kbd> 取消。用 <kbd>Tab</kbd> 或 ${keyHTML('Shift+Tab')} 切换单元格。粘贴本地图片引用后立即显示缩略图。</p>
      <p>鼠标移到表格上，点「原文」或按${key('tableSource')}查看整张表的 Markdown，包括图片和链接。按 <kbd>Esc</kbd> 或单击其他段落恢复预览。</p>
      <p>点表格右侧或底部的「＋」追加列或行。点顶部或左侧的短线选中列或行，用短线两端的「＋」插入，按 <kbd>Delete</kbd> 删除所选列或行。</p>
      <p>拖动短线调整行列顺序。从 Excel 复制区域后，粘贴到正文可生成表格，粘贴到单元格可覆盖对应区域。</p>
    </section>${guideCredit}`;
  }
  function controls(){
    return groups.map(([title,items])=>`<section><h3>${title}</h3>${items.map(([id,name])=>
      id==='source'?`<label class="binding">${name}<select data-doc-key="source" aria-label="${name}">
        ${modifiers.map(value=>`<option value="${value}">${format(value)}</option>`).join('')}</select></label>`:
        `<button class="binding" data-doc-key="${id}"><span>${name}</span><kbd></kbd></button>`
    ).join('')}</section>`).join('')+`<section><h3>固定操作</h3>
      <div class="fixedKey">撤销 / 重做<span>${keyHTML('Ctrl+Z')} / ${keyHTML('Ctrl+Y')}</span></div>
      <div class="fixedKey">调整字号${keyHTML('Ctrl+滚轮')}</div>
      <div class="fixedKey">关闭查找或弹窗<kbd>Esc</kbd></div>
    </section>`;
  }

  function note(message,error=false){
    const hint=find('#docKeyHint');
    hint.replaceChildren(message);
    if(recording)hint.append('，',keycaps('Esc'),' 取消');
    hint.classList.toggle('invalid',error);
  }
  function render(){
    const pair=conflict(draft);
    const locked=saving||loading;
    find('#docGuide').innerHTML=guide();
    for(const node of dialog.querySelectorAll('[data-doc-key]')){
      const id=node.dataset.docKey,active=recording===node;
      node.disabled=locked;
      if(id==='source'){node.value=get(id,draft);continue}
      node.classList.toggle('listening',active);
      node.classList.toggle('changed',!!draft[id]);
      node.classList.toggle('invalid',!!pair?.some(row=>row[0]===id));
      node.setAttribute('aria-pressed',String(active));
      node.querySelector('kbd').textContent=active?'请按键…':format(get(id,draft));
    }
    find('#docKeyReset').disabled=locked||!Object.keys(draft).length;
    find('#docKeySave').disabled=locked||!!recording||!!pair;
    if(loading)note('正在读取快捷键');
    else if(saving)note('正在保存');
    else if(recording)note('按下新快捷键');
    else if(pair)note('「'+pair[0][1]+'」与「'+pair[1][1]+'」按键重复',true);
    else note('点击操作后按下新快捷键');
  }
  function assign(id,value){
    if(value===defaults[id])delete draft[id];
    else draft[id]=value;
    recording=null;
    render();
  }
  async function save(){
    const next={...draft};
    saving=true;
    render();
    try{
      await request('saveDocumentKeys',JSON.stringify(next));
      changes=next;
      refresh();
      close();
    }catch(e){
      saving=false;
      render();
      note(e.message||'快捷键保存失败',true);
      return;
    }
    saving=false;
  }
  function switchPage(keys){
    recording=null;
    find('#docGuide').hidden=keys;
    find('#docKeys').hidden=!keys;
    find('#docGuideTab').setAttribute('aria-pressed',String(!keys));
    find('#docKeysTab').setAttribute('aria-pressed',String(keys));
    render();
  }
  function build(){
    dialog=document.createElement('dialog');
    dialog.id='docSettings';
    dialog.setAttribute('aria-label','文档使用说明与快捷键');
    dialog.innerHTML=`<header>
      <div class="guideTabs">
        <button id="docGuideTab" aria-controls="docGuide">使用说明</button>
        <button id="docKeysTab" aria-controls="docKeys">快捷键</button>
      </div>
      <button id="docSettingsClose" aria-label="关闭说明" class="icon"><svg class="ico" aria-hidden="true" viewBox="0 0 24 24"><use href="#i-close"/></svg></button>
    </header>
    <div id="docGuide" tabindex="0" class="guideBody"></div>
    <div id="docKeys" hidden>
      <div id="docKeyHint" role="status"></div>
      <div class="guideBody" tabindex="0">${controls()}</div>
      <div class="keyActions">
        <button class="link" id="docKeyReset">恢复默认</button>
        <button class="btn primary" id="docKeySave">保存</button>
      </div>
    </div>`;
    document.body.append(dialog);
    find('#docGuideTab').onclick=()=>switchPage(false);
    find('#docKeysTab').onclick=()=>switchPage(true);
    find('#docSettingsClose').onclick=close;
    find('#docKeyReset').onclick=()=>{recording=null;draft={};render()};
    find('#docKeySave').onclick=save;
    find('select').onchange=e=>assign('source',e.target.value);
    find('#docKeys').onclick=e=>{
      const button=e.target.closest('button[data-doc-key]');
      if(!button)return;
      recording=button===recording?null:button;
      button.focus({preventScroll:true});
      render();
    };
    dialog.onfocusout=e=>{
      if(e.target===recording){recording=null;render()}
    };
    dialog.onkeydown=e=>{
      if(!recording)return;
      e.preventDefault();
      e.stopPropagation();
      if(e.repeat||e.isComposing||e.keyCode===229||['Control','Alt','Shift','Meta'].includes(e.key))return;
      if(e.key==='Escape'){recording=null;render();return}
      const id=recording.dataset.docKey,value=chord(e),error=issue(id,value);
      if(error){note(error,true);return}
      assign(id,value);
    };
    dialog.onclick=e=>{
      if(e.target!==dialog)return;
      const rect=dialog.getBoundingClientRect();
      if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)close();
    };
  }
  function show(section='guide'){
    if(!dialog)build();
    if(!dialog.open){
      draft={...changes};
      for(const body of dialog.querySelectorAll('.guideBody'))body.scrollTop=0;
    }
    switchPage(section==='keys');
    if(!dialog.open)dialog.showModal();
    find(section==='keys'?'#docKeysTab':'#docGuideTab').focus();
  }
  function close(){if(dialog?.open)dialog.close()}
  return {init,show,close,get open(){return !!dialog?.open},action,get,modifier};
})();
