'use strict';

const root = document.getElementById('app');
const $ = s => root.querySelector(s);
const appName = $('.wordmark').textContent;
const all = s => [...root.querySelectorAll(s)];
const entities = {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const esc = value => String(value).replace(/[&<>"']/g, c=>entities[c]);
const icon = (name,cls='') => `<svg class="ico ${cls}" aria-hidden="true" viewBox="0 0 24 24"><use href="#i-${name}"/></svg>`;
const palette = {
  inbox:['#5e8874','#526f61','#eef5f1'],P0:['#df615c','#c94b49','#fcebea'],
  P1:['#ef944c','#c46a23','#fff1e3'],P2:['#dbad38','#a77d11','#fff7d9'],
  P3:['#61aa80','#38845a','#e6f5ec'],P4:['#6d98d2','#4979b8','#eaf2fe'],P5:['#9489c8','#7668ae','#f1eefb'],
  P6:['#bc829f','#9c5078','#f9ebf2'],P7:['#53a4ab','#29777f','#e3f3f3'],
  P8:['#b28e68','#875f40','#f5eee5'],P9:['#8894a3','#54667a','#eaf0f4']
};
const views = {
  pool:['全部待办','stack'],done:['正在进行','progress'],archive:['任务完成','checked'],
  trash:['回收站','trash'],draft:['临时草稿','document'],vault:['账密存储','lock'],prompts:['文本存储','bookmark']
};
const taskViewNames=taskViews.map(v=>views[v][0]).join('、');
const customGroup=(id,owner=current())=>owner.taskGroups.find(g=>g.id===id);
function titleOf(id,owner){
  if(id.startsWith('g-'))return customGroup(id,owner)?.name||'未分组';
  return id==='inbox'?'未分组':views[id]?.[0]||id;
}
function priorityStyle(id,owner){
  const [tone,label,chip]=palette[id]||palette[customGroup(id,owner)?.color||'inbox'];
  return `--tone:${tone};--label:${label};--chip:${chip}`;
}
const flag = id => icon(id.startsWith('g-')?'folder':'flag',id==='inbox'?'':'flag');
const badge = (id,owner) => `<span class="badge" style="${priorityStyle(id,owner)}">${flag(id)}<bdi class="truncate">${esc(titleOf(id,owner))}</bdi></span>`;
const $capture=$('#capture'), $search=$('#search'), $menu=$('#menu'), main=$('#main');
const composer=$('#composer'),jump=$('#jump'),targetButton=$('#target');
const autoGrow=CSS.supports('field-sizing','content');
const modal=$('#dialog'), discardDialog=$('#discardDialog');
const photos=createImageTools();
all('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));

let db;
let view='pool', projectScope=false;
let folded=new Set();
let captureEdited=false, selected=null;
let composing=false, listing;
const current=()=>db.projects.find(p=>p.id===db.activeId);
const isPromptView=()=>view==='prompts';
const isSharedView=()=>!taskViews.includes(view);
const viewItems=()=>view==='vault'?db.credentials:isPromptView()?db.prompts:current().items;
const getItem=id=>(listing?.owners?.get(id)?.items||viewItems()).find(t=>t.id===id);
const isSmall=()=>window.innerWidth<=880;
$('#quitApp').onclick=()=>desktopApp.command('quit');
$('#side').onclick=()=>desktopApp.command('fold');


const {toast,hideToast,syncFeedbackHost}=bindFeedback();
const {renderNav,closeMenu,openContextMenu,drawer,menuKey}=bindNavigation();
const list=$('#list'), listRenderer=createRowBlocks(list,main);
const positions=createViewMemory();

// 每份数据文件共用一个文档编辑器，切换项目与视图时保留光标和文字撤销历史。
const draftArea=$('#documentDraft'),copyDraft=$('#copyDraft');
let draftEditor=null;
bindDraftSelection(draftArea,()=>draftEditor);
photos.bindPicker($('#draftImage'),()=>photos.pickFor(draftEditor));
photos.bindPicker($('#captureImage'),async()=>{
  const project=current(),text=$capture.value;
  const {selectionStart:start,selectionEnd:end,selectionDirection:direction}=$capture;
  const path=await photos.pick();
  if(project!==current()||view!=='pool'||modal.open||text!==$capture.value)return;
  if(path)edit(parseDraft(project),{path,at:direction==='backward'?start:end});
  else{
    $capture.focus({preventScroll:true});
    $capture.setSelectionRange(start,end,direction);
  }
});
copyDraft.onclick=()=>{
  draftEditor.focus();
  copyContent(contentParts(db.documentDraft),'已复制全文');
};
function showDocumentDraft(){
  const visible=view==='draft';
  main.classList.toggle('writing',visible);
  draftArea.hidden=!visible;
  if(!visible||draftEditor)return;
  copyDraft.disabled=$('#clearDraft').disabled=!db.documentDraft;
  draftEditor=createMarkdownEditor(draftArea,db.documentDraft,{
    label:titleOf('draft'),hint:'开始写草稿…',required:false,extensions:draftSearch.extensions,
    onChange(doc){
      db.documentDraft=doc.toString();
      showWordCount($('#draftWords'),db.documentDraft,draftEditor);
      copyDraft.disabled=$('#clearDraft').disabled=!doc.length;
      draftSearch.updated();
      desktopApp.persist(true);
    }
  });
  showWordCount($('#draftWords'),draftEditor.state.doc.toString(),draftEditor);
}

// 备份导入和项目还原也要更新已经打开的编辑器，即使此时它在后台。
function appendDocumentDraft(suffix){
  if(!suffix)return;
  const before=db.documentDraft;
  if(draftEditor)draftEditor.dispatch({changes:{from:draftEditor.state.doc.length,insert:suffix}});
  else db.documentDraft+=suffix;
  const merged=db.documentDraft;
  return ()=>{
    // 撤销还原时不能覆盖用户在还原之后又编辑过的文档。
    if(db.documentDraft!==merged)return;
    if(draftEditor)draftEditor.dispatch({changes:{from:0,to:draftEditor.state.doc.length,insert:before}});
    else db.documentDraft=before;
  };
}

function updateSearchHeader(){
  const {count,query,matchCount,localCount}=listing;
  const label=titleOf(view),prompt=isPromptView();
  const searching=!!query||(window.innerWidth<=680&&root.classList.contains('searching'));
  $('#viewName').textContent=query?'搜索结果':label;
  $('#heading').dataset.tip='切换视图 · '+label;
  $('#count').textContent=count;
  const tasks=!isSharedView();
  const choose=searching&&!!query&&count>0&&(tasks||prompt);
  $('#scopeBar').hidden=!(tasks&&searching||choose);
  $('.scopes').hidden=!tasks;
  $('#chooseResults').hidden=!choose;
  $('#scopeGlobal').hidden=db.projects.length<2;
  if(tasks){
    $('#scopeName').textContent=label;
    $('#scopeCurrent').setAttribute('aria-pressed',String(!projectScope));
    $('#scopeAll').setAttribute('aria-pressed',String(projectScope===true));
    $('#scopeGlobal').setAttribute('aria-pressed',String(projectScope==='global'));
    $('#scopeGlobal .matchCount').textContent=listing.total??db.projects.reduce((n,p)=>n+p.items.length,0);
    $('#scopeCurrent .matchCount').textContent=localCount;
    $('#scopeAll .matchCount').textContent=matchCount;
    $('#scopeAll').setAttribute('aria-label','整个项目，含'+taskViewNames+'，共 '+matchCount+' 条');
  }
  $search.placeholder=view==='vault'?'搜索分类、标题、账号或网址':view==='trash'?'搜索回收站':prompt?'搜索分类、标题或正文':projectScope==='global'?'搜索全部项目':projectScope?'搜索整个项目':'仅搜索当前视图';
  const hint=prompt||view==='trash'||view==='vault'?$search.placeholder:'仅搜索当前视图「'+label+'」';
  $search.setAttribute('aria-label',projectScope?$search.placeholder:hint);
  $('#mobileSearch').dataset.tip=hint;
  $('#clear').hidden=!$search.value;
  const hideInput=view!=='pool'||searching||Boolean(selected);
  if(composer.hidden!==hideInput){
    composer.hidden=hideInput;
    if(hideInput)jump.hidden=true;
    else resizeCapture();
  }
}

function renderList(){
  vault.hide();
  listing=collectRecords(current().items,view,$search.value.trim(),projectScope,db,vault.info,vaultGroups.title);
  vaultLabels.prepare();
  paintList();
}

// 折叠和多选只影响显示，不重新搜索和排序。
function paintList(){
  const n=listing.count;
  updateSearchHeader();
  $('.bar').classList.toggle('selecting',!!selected);
  $('#startBatch').hidden=!n||view==='trash'||view==='vault';
  const security=$('#vaultSettings');
  security.hidden=view!=='vault';
  if(!security.hidden&&security.dataset.locked!==String(!!db.vaultLock)){
    security.dataset.locked=String(!!db.vaultLock);
    security.dataset.tip=db.vaultLock?'二级密码已开启，点击管理':'设置二级密码';
    security.innerHTML=icon(db.vaultLock?'lock':'unlock');
  }
  $('#batch').hidden=!selected;
  if(selected)updateBatch();
  listRenderer.render();
}

function render(){
  closeMenu();
  const draft=parseDraft(current());
  if($capture.value!==draft.text)$capture.value=draft.text;
  resizeCapture(draft.priority,true);
  showDocumentDraft();
  renderList();
  renderNav();
}

function clearSearch(){
  draftSearch.close(false);
  $search.value='';root.classList.remove('searching');selected=null;projectScope=false;
}

function resetView(next){
  view=next;
  clearSearch();
  folded=positions.foldsFor(current());
  drawer(false);
  main.scrollTop=0;
}

function resetWorkspace(sameFile=false,next='pool'){
  if(!sameFile){
    positions.clear();
    vaultLabels.clear();
    draftEditor?.destroy();
    draftEditor=null;
  }
  // 切换数据文件时清空历史，同一文件内按项目查找操作。
  undoHistory.reset(sameFile);
  captureEdited=false;
  shortcuts.updateHints();
  hideToast();
  resetView(next);
  render();
  positions.restore();
}

function go(next){
  positions.remember();
  resetView(next);
  if(!current().draft)current().target='inbox';
  render();
  positions.restore();
  if(view==='draft')draftEditor.focus();
}

function switchProject(id,next){
  positions.remember();
  db.activeId=id;
  if(!current().draft)current().target='inbox';
  resetWorkspace(true,next);
  desktopApp.persist();
}

// 菜单和快捷键切换项目时保留任务视图，共享页返回全部待办。
function selectProject(id){
  if(id!==db.activeId)switchProject(id,isSharedView()?'pool':view);
  else if(isSharedView())go('pool');
  else closeMenu(true);
}

function resizeCapture(p=parseDraft(current()).priority,refresh=false){
  const target=targetButton;
  if(refresh||target.dataset.priority!==p){
    target.dataset.priority=p;
    target.hidden=p==='inbox';
    target.innerHTML=target.hidden?'':flag(p)+'<bdi class="truncate">'+esc(titleOf(p))+'</bdi>'+icon('down','xs');
    target.style.cssText=target.hidden?'':priorityStyle(p);
    target.setAttribute('aria-label',target.hidden?'':'更改分组（'+titleOf(p)+'）');
  }
  if(composer.hidden)return;
  showWordCount($('#captureWords'),$capture.value);
  const needsSpace=window.innerWidth<=355||$capture.value.length>32||$capture.value.includes('\n')||
    (!target.hidden&&p.startsWith('g-')&&titleOf(p).length>5);
  $('#captureField').classList.toggle('stacked',!target.hidden&&needsSpace);
  // 支持按内容伸缩的 WebView 直接由 CSS 排版，输入时无需同步读取布局。
  if(autoGrow)return;
  $capture.style.overflowY='hidden';
  $capture.style.height='auto';
  if($capture.value)$capture.style.height=$capture.scrollHeight+'px';
  $capture.style.overflowY='';
}
function focusCapture(){
  if(selected){selected=null;paintList()}
  if($search.value||root.classList.contains('searching'))exitSearch();
  main.scrollTop=0;$capture.focus({preventScroll:true});resizeCapture();
}

// 热键展开后优先继续当前编辑；列表页直接进入快速记录。
function focusAfterExpand(fromTab){
  if(root.inert||photos.viewer.open||discardDialog.open)return;
  if(modal.open){
    if(!modal.contains(document.activeElement))editing?.focus?.();
    return;
  }
  // 点击悬浮角色应回到原来的界面，保留已打开的搜索、菜单和选择。
  if(fromTab){
    if(root.classList.contains('drawer')||selected||!$menu.hidden)return;
    if(root.classList.contains('searching'))$search.focus({preventScroll:true});
    else if(view==='draft')draftEditor.focus();
    else if(view==='pool')$capture.focus({preventScroll:true});
    return;
  }
  drawer(false);
  if(view==='draft'){draftEditor.focus();return}
  if(view!=='pool')go('pool');
  focusCapture();
}
function chooseTarget(priority){
  const p=current();
  const created=ensureTaskLevel(p,priority);
  p.target=priority;
  setDraft(p,$capture.value);
  if(created)renderList();
  desktopApp.persist();focusCapture();
}
function record(){
  if(composing)return;
  addTask(parseDraft(current()));
}
function syncInput(){
  captureEdited=true;
  undoHistory.invalidateRedo();
  const p=current();
  let {prefix}=parseDraft(p);
  const match=!prefix&&!p.literalPrefix&&matchTaskPrefix(p,$capture.value);
  if(match){
    prefix=match.prefix;
    $capture.setRangeText('',0,prefix.length,'preserve');
    if(ensureTaskLevel(p,match.priority))renderList();
  }
  const priority=setDraft(p,$capture.value,prefix);
  resizeCapture(priority);
  desktopApp.persist(true);
}
$capture.addEventListener('compositionstart',()=>composing=true);
$capture.addEventListener('compositionend',()=>{composing=false;syncInput()});
$capture.oninput=e=>{if(!composing&&!e.isComposing)syncInput()};
$('#record').onclick=record;
$('#captureField').onclick=e=>{if(e.target===e.currentTarget)$capture.focus()};

function updateJump(){
  const hidden=composer.hidden||main.scrollTop<composer.offsetHeight;
  if(jump.hidden!==hidden)jump.hidden=hidden;
}
main.addEventListener('scroll',updateJump,{passive:true});
new ResizeObserver(updateJump).observe(composer);
jump.onclick=focusCapture;

// 只委托动态生成的菜单、分组和记录按钮，静态按钮由各自的处理函数负责。
root.addEventListener('click',e=>{
  const btn=e.target.closest('button');
  if(!btn)return;
  const {view:next,project:id,act,level}=btn.dataset;
  if(next){go(next);return}
  if(id){selectProject(id);return}
  if($menu.contains(btn)){
    closeMenu();
    if(level){chooseTarget(level);return}
  }
  if(!act)return;
  const card=btn.closest('.credential');
  if(card){vault.action(card,btn);return}
  const row=btn.closest('.entry');
  if(row){
    if(view==='trash'){recycleBin.open(row.dataset.id,act);return}
    if(act==='check'){toggleSelection(row);return}
    const item=getItem(row.dataset.id);
    if(!item)return;
    const owner=listing.owners?.get(item.id);
    switch(act){
      case 'edit':edit(item);break;
      case 'revealTask':
        if(!owner)return;
        if(owner===current())go(taskView(item.state));
        else switchProject(owner.id,taskView(item.state));
        if(folded.delete(item.priority))paintList();
        listRenderer.reveal(item,true);break;
      case 'pinText':textGroups.pin(item);break;
      case 'viewImage':photos.open(entryImages(item).map(r=>r.path));break;
      case 'copy':
        if(owner&&e.shiftKey&&item.state==='open'){
          const source=listing;
          copyAndStart(entryParts(item),[item],()=>source===listing&&!selected);
        }else if(isPromptView())copyEntry(item).then(ok=>{if(ok)textGroups.used([item])});
        else copyEntry(item,e.shiftKey);
        break;
      case 'start':changeState(item,'done');break;
      case 'complete':changeState(item,'archive');break;
      case 'restore':changeState(item,'open');break;
      case 'delete':recycleBin.remove(isPromptView()?'prompt':'item',item);break;
    }
    return;
  }
  const p=btn.closest('.group')?.dataset.group;
  switch(act){
    case 'newCredential':vault.edit();break;
    case 'addInGroup':vault.edit(null,p);break;
    case 'newGroup':vaultAccess.run(()=>vaultGroups.edit());break;
    case 'editGroup':vaultAccess.run(()=>vaultGroups.edit(p));break;
    case 'foldGroups':vaultGroups.fold();break;
    case 'expandSearch':setScope(true);break;
    case 'exitSearch':exitSearch();break;
    case 'closeDialog':dismissDialog(true);break;
    case 'cancel':modal.close();break;
    case 'newProject':projectEditor(true);break;
    case 'newPrompt':edit(null,null,p);break;
    case 'newTaskGroup':taskGroups.edit();break;
    case 'editTaskGroup':taskGroups.edit(p);break;
    case 'sortTexts':textGroups.sort();break;
    case 'newTextGroup':textGroups.edit();break;
    case 'editTextGroup':textGroups.edit(p);break;
    case 'foldTextGroups':textGroups.fold();break;
    case 'rename':projectEditor(false);break;
    case 'deleteProject':recycleBin.remove('project',current());break;
    case 'emptyTrash':recycleBin.empty();break;
    case 'completeAll':completeAll();break;
    case 'recycleCompleted':recycleBin.completed();break;
    case 'undoClear':if(undoHistory.canUndoClear)undoHistory.undo();break;
    case 'copyList':copyContent(combinedParts(visibleItems()),'已复制清单');break;
    case 'add':chooseTarget(p);break;
    case 'fold':case 'foldGroup':case 'foldTextGroup':
      animateFold(btn,()=>listRenderer.toggleGroup(btn.closest('.groupHeader')));break;
  }
});

// 搜索与快捷键。
$('#vaultSettings').onclick=()=>vaultDialogs.settings();
function search(){
  if(view==='draft'){draftSearch.open();return}
  vault.hide();
  if(selected)cancelBatch();
  if(!root.classList.contains('searching'))positions.remember();
  drawer(false);
  root.classList.add('searching');
  updateSearchHeader();
  $search.focus({preventScroll:true});$search.select();
}
function exitSearch(){
  const filtered=!!listing.query||projectScope||root.classList.contains('searching');
  clearSearch();$search.blur();main.scrollTop=0;renderList();
  if(filtered)positions.restore();
}
function setScope(wide){
  projectScope=(window.innerWidth<=680||$search.value.trim())?wide:false;
  selected=null;main.scrollTop=0;renderList();
}
function chooseScope(wide){
  setScope(wide);
  $search.focus({preventScroll:true});
}
$('#scopeCurrent').onclick=()=>chooseScope(false);
$('#scopeAll').onclick=()=>chooseScope(true);
$('#scopeGlobal').onclick=()=>chooseScope('global');
$('#chooseResults').onclick=()=>$('#startBatch').click();
$('.searchBox').onclick=e=>{if(!e.target.closest('button'))$search.focus()};
$('#mobileSearch').onclick=search;
$('#exitSearch').onclick=exitSearch;
$('#clear').onclick=()=>{exitSearch();search()};
function updateSearch(){
  if(!root.classList.contains('searching'))positions.remember();
  root.classList.toggle('searching',Boolean($search.value)||window.innerWidth<=680);
  const keyword=$search.value.trim();
  if(keyword===(listing.keyword??'')){
    updateSearchHeader();
    return;
  }
  setScope(projectScope);
  if(!keyword&&!projectScope)positions.restore();
}
$search.oninput=e=>{
  if(!e.isComposing)updateSearch();
};
$search.addEventListener('compositionend',updateSearch);
$search.onblur=()=>{
  if(!$search.value&&window.innerWidth>680)root.classList.remove('searching');
};

function cycle(values,currentValue,forward=true){
  const i=values.indexOf(currentValue);
  if(i<0)return forward?values[0]:values.at(-1);
  return values[(i+(forward?1:-1)+values.length)%values.length];
}

let lastEscape=-Infinity;
function resetEscape(){lastEscape=-Infinity}
window.addEventListener('blur',resetEscape);
window.addEventListener('pointerdown',resetEscape,true);
function keys(e){
  if(e.key!=='Escape'||modal.open||photos.viewer.open||e.isComposing)resetEscape();
  if(e.key==='Escape'&&e.repeat){e.preventDefault();return}
  if(root.inert||photos.viewer.open||!listing||e.defaultPrevented||e.isComposing||composing||e.keyCode===229)return;
  const key=e.key.toLowerCase();
  // Tab 和 Shift+Tab 用于导航，不让 WebView 在控件间移动焦点。
  if(key==='tab'&&!e.ctrlKey&&!e.altKey&&!e.metaKey)e.preventDefault();
  if(modal.open)return;
  const chord=shortcuts.chord(e);
  const matches=id=>chord===shortcuts.get(id);
  if(selected&&(chord==='Ctrl+C'||chord==='Ctrl+Shift+C'||chord==='Ctrl+A')&&!e.target.isContentEditable&&!/^(INPUT|TEXTAREA)$/.test(e.target.tagName)){
    e.preventDefault();
    if(!e.repeat){
      if(chord==='Ctrl+A')setAllSelected(true);
      else copySelected(chord==='Ctrl+Shift+C');
    }
    return;
  }
  if(e.target===$capture){
    if(matches('clearPriority')&&$capture.selectionStart===0&&$capture.selectionEnd===0&&parseDraft(current()).priority!=='inbox'){
      e.preventDefault();chooseTarget('inbox');return;
    }
    if(matches('submit')){
      e.preventDefault();if(!e.repeat)record();return;
    }
    if(matches('newline')){
      if(chord==='Enter'||chord==='Shift+Enter')return;
      e.preventDefault();
      if(!document.execCommand('insertText',false,'\n')){
        $capture.setRangeText('\n',$capture.selectionStart,$capture.selectionEnd,'end');
        syncInput();
      }
      return;
    }
  }
  for(const cmd of ['save','open','move']){
    if(!matches(cmd))continue;
    e.preventDefault();if(!e.repeat)desktopApp.command(cmd);return;
  }
  if(view==='draft'&&(matches('search')||chord==='Ctrl+F')){
    e.preventDefault();draftSearch.open();return;
  }
  if(chord==='Ctrl+Y'){
    if(view==='draft'||drag||e.target.isContentEditable||e.target===$search)return;
    if(e.target===$capture&&(captureEdited||!undoHistory.canRedo))return;
    e.preventDefault();undoHistory.redo();return;
  }
  if(matches('undo')){
    if(view==='draft')return;
    // 空白的快速记录框在提交后仍会获得焦点，此时撤销刚提交的操作。
    const editingText=e.target===$capture?(captureEdited||!!current().draft):
      /^(INPUT|TEXTAREA)$/.test(e.target.tagName)||e.target.isContentEditable;
    if(editingText||drag)return;
    // 记录历史耗尽时也拦截默认撤销，避免 WebView 把焦点移回已隐藏的搜索框。
    e.preventDefault();undoHistory.undo();return;
  }
  const nextProject=matches('nextProject');
  if((nextProject||matches('next'))&&
      $menu.hidden&&!drag&&!selected&&e.target!==$search&&!$search.value&&
      !root.classList.contains('searching')&&!root.classList.contains('drawer')){
    e.preventDefault();
    if(e.repeat||(nextProject&&db.projects.length===1))return;
    const typing=nextProject&&e.target===$capture;
    document.activeElement?.blur();
    if(nextProject)selectProject(cycle(db.projects,current()).id);
    else go(cycle(taskViews,view));
    if(typing)focusCapture();
    return;
  }
  if(menuKey(e,key))return;
  if(key==='escape'){
    if(draftSearch.close(true))return;
    if(drag){endDrag(false);return}
    if(!$menu.hidden){closeMenu(true);return}
    if(root.classList.contains('drawer')){drawer(false);return}
    if(selected){cancelBatch();return}
    if($search.value||root.classList.contains('searching')||e.target===$search){exitSearch();return}
    if(chord==='Escape'){
      e.preventDefault();
      if(e.timeStamp-lastEscape<=450){
        resetEscape();
        desktopApp.command('quit');
        return;
      }
      lastEscape=e.timeStamp;
    }
    e.target.blur?.();return;
  }
  if(matches('search')){e.preventDefault();search();return}
  if(matches('focus')&&!/^(INPUT|TEXTAREA)$/.test(e.target.tagName)&&!e.target.isContentEditable){
    e.preventDefault();drawer(false);
    if(view==='draft')draftEditor.focus();
    else if(view==='vault')vault.edit();
    else if(isPromptView()){
      if(selected)cancelBatch();
      if(root.classList.contains('searching'))exitSearch();
      edit();
    }else{
      if(view!=='pool')go('pool');
      focusCapture();
    }
  }
}

function resize(){
  if(!listing)return;
  if(!isSmall()||!root.classList.contains('drawer'))drawer(false);
  closeMenu();
  if(root.classList.contains('searching')){
    if(window.innerWidth>680&&!$search.value.trim()&&projectScope)setScope(false);
    else updateSearchHeader();
  }
  resizeCapture();
}
const draftSearch=bindWorkspace();
bindBatch();
bindDialog();
bindDragging();
window.addEventListener('keydown',keys);
window.addEventListener('resize',resize);
desktopApp.start();
