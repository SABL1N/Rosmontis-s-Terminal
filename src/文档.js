'use strict';

// 文档窗口只使用文件桥接，不初始化备忘录、全局热键或项目数据。
const root=document.body,$=selector=>root.querySelector(selector);
// 只改变根节点配色，当前标签、编辑状态、选区和滚动位置均保留。
let documentTheme='forest',themeTimer;
function syncTheme(){
  clearTimeout(themeTimer);
  const now=new Date();
  if(themeColors.apply(documentTheme,themeColors.periodAt(now.getHours())))
    send('themeFrame',themeColors.values('surface')[0]);
  // 单独打开 .md 时也跟随本地时间。固定主题和隐藏窗口不设定时器。
  if(documentTheme==='dynamic'&&!document.hidden){
    const delay=60000-now.getSeconds()*1000-now.getMilliseconds();
    themeTimer=setTimeout(syncTheme,delay+20);
  }
}
document.addEventListener('visibilitychange',()=>{if(documentTheme==='dynamic')syncTheme()});
for(const node of root.querySelectorAll('[data-icon]')){
  node.innerHTML='<svg class="ico" aria-hidden="true" viewBox="0 0 24 24"><use href="#i-'+node.dataset.icon+'"/></svg>';
}
const hoverHint=$('#hoverHint'),notice=$('#toast'),hideHover=bindHoverHints(hoverHint);
const promptBox=$('#promptBox'),comparison=$('#comparison'),photos=createImageTools();
let toastTimer;
function syncFeedbackHost(){
  const container=photos.viewer.open?photos.viewer:root;
  hideHover();
  notice.inert=true;
  container.append(hoverHint,notice);
}
function toast(message){
  clearTimeout(toastTimer);
  notice.textContent=message;
  notice.inert=false;
  toastTimer=setTimeout(()=>{notice.inert=true},message.length>14?3200:1550);
}

const bridge=window.chrome.webview,pending=new Map(),openQueue=[];
const files=[],tabs=createTabStrip(selectTab,closeTab);
const saveButton=$('#saveDocument'),statusLabel=$('#state'),outline=$('#outline');
const external=$('#externalChange');
const cells=createCellEditor(status);
let sequence=0,editor,file,busy='',closeAfter=null,statsTimer;
const documentHighlights=createSearchHighlights(()=>editor);

function send(cmd,data){bridge.postMessage({id:0,cmd,data,tab:file?.tab})}
function request(cmd,data,tab=file?.tab){
  return new Promise((resolve,reject)=>{
    const id=++sequence;
    pending.set(id,{resolve,reject});
    try{bridge.postMessage({id,cmd,data,tab})}
    catch(e){pending.delete(id);reject(e)}
  });
}
bridge.addEventListener('message',({data:message})=>{
  if(message.cmd==='requestClose'){requestClose();return}
  if(message.cmd==='theme'){documentTheme=message.theme;syncTheme();return}
  if(message.cmd==='activated'){
    if(documentTheme==='dynamic')syncTheme();
    scheduleCheck();return;
  }
  if(message.cmd==='openError'){toast(message.error);return}
  if(message.cmd==='openPaths'){
    for(const path of message.paths)openQueue.push({path,origin:message.origin,fragment:message.fragment});
    openNext();
    return;
  }
  const task=pending.get(message.id);
  if(!task)return;
  pending.delete(message.id);
  if(message.error)task.reject(Object.assign(new Error(message.error),{code:message.code}));
  else task.resolve(message.value);
});
const desktopApp={
  writeText:text=>request('writeText',text),
  pickImage:()=>request('pickImage'),
  imageStamp:path=>request('imageStamp',path),
  imageFolder:path=>request('imageFolder',path),
  copyImages:parts=>request('copyImages',JSON.stringify(parts))
};

function describe(meta){
  file.path=meta.path;
  file.monitor=!!meta.monitor;
  file.readOnly=!!meta.readOnly;
  file.encoding=meta.encoding;
  file.newline=meta.newline;
  $('#encoding').textContent=file.encoding;
  $('#newline').textContent=file.newline;
  $('#fileInfo').dataset.tip=file.path;
}
function status(){
  const dirty=!!editor&&(cells.changed||!editor.state.doc.eq(file.savedDoc));
  if(file&&file.dirty!==dirty){
    file.dirty=dirty;
    tabs.modified(file);
    send('dirty',dirty?'1':'0');
  }
  const locked=!!busy||!editor;
  saveButton.disabled=locked||!dirty;
  $('#saveCopy').disabled=$('#insertPhoto').disabled=locked;
  $('#showFind').disabled=$('#toggleOutline').disabled=!editor;
  $('#openDocument').disabled=!!busy;
  saveButton.dataset.tip=file?.readOnly?'原文件只读，另存为':'保存';
  statusLabel.classList.toggle('dirty',dirty&&!busy);
  const label=busy==='loading'?'正在读取':busy==='saving'?'正在保存':
    !editor?'':dirty?(file.readOnly?'需另存为':'未保存'):file.readOnly?'只读':'已保存';
  if(statusLabel.textContent!==label)statusLabel.textContent=label;
  external.hidden=!file?.external;
  external.disabled=!!busy;
}

// 标签只缓存最终字数，不在统计对象中长期保留一份拼接后的字符串。
const words=$('#words');
let countJob=0;
function stopCounting(){
  if(countJob)cancelIdleCallback(countJob);
  countJob=0;
}
function countPlainDocument(doc){
  // 大文件简化模式没有图片挂件。与普通模式一样按非空白 Unicode 码点统计。
  let pos=0,count=0;
  const skipped=/\s|[\uD800-\uDBFF](?=[\uDC00-\uDFFF])/g;
  function step(deadline){
    countJob=0;
    if(doc!==editor.state.doc)return;
    const stop=performance.now()+4;
    do{
      let end=Math.min(pos+32768,doc.length);
      // 保证一对代理码元不会被切到两次计数里。
      if(end<doc.length&&/[\uD800-\uDBFF]/.test(doc.sliceString(end-1,end)))end--;
      const part=doc.sliceString(pos,end);
      count+=part.length;
      while(skipped.test(part))count--;
      pos=end;
    }while(pos<doc.length&&performance.now()<stop&&deadline.timeRemaining()>1);
    if(pos<doc.length)countJob=requestIdleCallback(step,{timeout:150});
    else words.textContent=file.words=count+' 字';
  }
  words.textContent='统计中…';
  countJob=requestIdleCallback(step,{timeout:150});
}
function updateStats(){
  const plain=markdownPlain(editor);
  $('#plain').hidden=!plain;
  const doc=editor.state.doc;
  if(file.words)words.textContent=file.words;
  else if(plain&&doc.length>65536)countPlainDocument(doc);
  else{
    showWordCount(words,doc.toString(),editor);
    file.words=words.textContent;
  }
  if(!outline.hidden)renderOutline();
}
function changed(){
  stopCounting();
  file.words=null;
  status();
  clearTimeout(statsTimer);
  statsTimer=setTimeout(updateStats,markdownPlain(editor)?350:130);
  if(!findBar.hidden)queueFind(false);
}

// 后台只保留不可变的编辑状态及滚动锚点，不保留 WebView、图片 DOM 或隐藏的编辑器。
function display(target,data){
  cells.commit();
  cells.clearSelection();
  if(file){
    file.search={query:input.value,open:!findBar.hidden,index:results?.index??-1,focused:document.activeElement===input};
    if(!findBar.hidden)hideFind(false);
  }
  clearTimeout(statsTimer);
  stopCounting();
  hideHover();
  const page=$('#editor');
  const next=data?createMarkdownEditor(page,data.text,{
    label:'Markdown 正文',hint:'开始输入…',required:false,filePath:data.path,cells,onChange:changed,
    extensions:[cells.extensions,documentHighlights.extensions]
  }):new MemoCM.EditorView({parent:page,state:target.state,scrollTo:target.scroll});
  const previous=file;
  if(editor){
    previous.state=editor.state;
    previous.scroll=editor.scrollSnapshot();
    editor.destroy();
  }
  editor=next;
  returnTable.hidden=!sourceTableAt(next.state);
  file=target;
  file.state=file.scroll=null;
  if(data){
    file.savedDoc=editor.state.doc;
    file.words=null;
    file.dirty=false;
    file.external='';
  }
  describe(data||file);
  if(!files.includes(file)){
    files.push(file);
    tabs.render(files,file);
  }else{
    tabs.select(file);
    if(data)tabs.modified(file);
  }
  editor.scrollDOM.addEventListener('scroll',scheduleOutline,{passive:true});
  status();
  if(previous)send('dirty',file.dirty?'1':'0');
  if(!outline.hidden&&narrow.matches)setOutline(false);
  updateStats();
  restoreSearch();
  external.textContent=file.external||'';
  if(!data)scheduleCheck();
}
function focusDocument(){
  if(!findBar.hidden&&file.search?.focused)input.focus({preventScroll:true});
  else editor.focus();
}
function selectTab(target){
  if(busy||blocked())return;
  if(file!==target)display(target);
  focusDocument();
}
function nextTab(step){
  if(files.length>1)selectTab(files[(files.indexOf(file)+step+files.length)%files.length]);
}

async function reopenTab(){
  if(busy)return;
  try{if(!await request('reopen'))toast('没有最近关闭的标签')}
  catch(e){toast(e.message)}
}

// 跨文档历史只存坐标和标签 ID，避免关闭标签后保留整份编辑状态。
function readingPoint(){
  const {anchor,head}=editor.state.selection.main;
  return {tab:file.tab,anchor,head,top:editor.scrollDOM.scrollTop};
}
function restoreReading(point){
  const current=editor,length=current.state.doc.length;
  current.dispatch({selection:{anchor:Math.min(point.anchor,length),head:Math.min(point.head,length)}});
  current.scrollDOM.scrollTop=point.top;
  // 编辑器恢复旧标签时会在下一帧执行自己的滚动快照，历史定位在该次测量后应用。
  const selection=current.state.selection;
  requestAnimationFrame(()=>{
    if(editor===current&&current.state.selection===selection)current.scrollDOM.scrollTop=point.top;
  });
}
const historyTrail=(()=>{
  const past=[],future=[];
  function remember(point){
    future.length=0;
    past.push(point);
    if(past.length>80)past.shift();
  }
  function remove(id){
    for(const list of [past,future])
      for(let i=list.length-1;i>=0;i--)if(list[i].tab===id)list.splice(i,1);
  }
  function move(direction){
    if(busy||!editor)return;
    const [from,to]=direction<0?[past,future]:[future,past];
    if(!from.length)return;
    cells.commit();
    const point=from.pop(),target=files.find(f=>f.tab===point.tab);
    if(!target)return;
    to.push(readingPoint());
    if(target!==file)display(target);
    restoreReading(point);
    editor.focus();
  }
  return {remember,remove,move};
})();

// 只在窗口被激活或切回标签时校验。延时合并连续切换，忽略旧标签和保存之前发出的响应。
let checkTimer,checkVersion=0,deferredCheck=false;
function markExternal(message){
  file.external=message;
  external.textContent=message;
  external.hidden=!message;
}
async function diskChanged(target,version=++checkVersion){
  const saved=target.savedDoc;
  const valid=()=>target===file&&target.savedDoc===saved&&version===checkVersion;
  try{
    const same=await request('checkDisk',null,target.tab);
    if(!valid())return false;
    markExternal(same?'':'文件已更改 · 对比');
    return !same;
  }catch{
    if(valid())markExternal('原文件不可用');
    return false;
  }
}
function scheduleCheck(){
  clearTimeout(checkTimer);
  deferredCheck=false;
  if(!file?.monitor)return;
  const target=file,version=++checkVersion;
  checkTimer=setTimeout(async()=>{
    if(target!==file||version!==checkVersion)return;
    if(busy||blocked()){deferredCheck=true;return}
    if(!await diskChanged(target,version))return;
    // 等待磁盘期间可能刚开始输入，包括尚未提交的单元格和输入法组合。
    if(busy||blocked()){deferredCheck=true;return}
    if(editor.composing||cells.editing||file.dirty)return;
    await load(true,null,{restore:true});
  },90);
}

// 对比按需读取磁盘文本，绝不更改保存基线。两侧定位第一处不同，保留原始 Markdown。
const mine=$('#mine'),theirs=$('#theirs');
function compareText(local,disk){
  let at=0,line=1;
  while(at<local.length&&at<disk.length&&local[at]===disk[at]){
    if(local[at++]==='\n')line++;
  }
  const equal=at===local.length&&at===disk.length;
  if(!equal&&at&&/[\uD800-\uDBFF]/.test(local[at-1]))at--;
  $('#compareTitle').textContent=equal?'正文相同，文件属性或格式有变化':'首处差异在第 '+line+' 行';
  comparison.showModal();
  for(const [pane,text] of [[mine,local],[theirs,disk]]){
    pane.scrollTop=0;
    if(equal){pane.textContent=text;continue}
    const end=text.indexOf('\n',at),to=end<0?text.length:end;
    const mark=document.createElement('mark');
    mark.textContent=text.slice(at,to);
    pane.replaceChildren(text.slice(0,at),mark,text.slice(to));
    mark.scrollIntoView({block:'center'});
  }
}
function confirmReload(){
  if(!file.dirty){load(true);return}
  ask('放弃修改并重新加载？','',[['取消'],['重新加载',()=>load(true),'danger']]);
}
external.onclick=async()=>{
  if(busy||!editor)return;
  cells.commit();
  busy='comparing';status();
  try{
    const disk=await request('previewDisk');
    if(!closeAfter)compareText(editor.state.doc.toString(),disk);
  }catch(e){
    if(!closeAfter)ask('无法读取原文件',e.message,[
      ['继续编辑'],['重试',()=>external.click()],['另存为',()=>save(true),'primary']]);
  }finally{finishOperation()}
};
comparison.onclose=()=>{mine.replaceChildren();theirs.replaceChildren()};
$('#keepChanges').onclick=()=>comparison.close();
$('#loadChanges').onclick=()=>{comparison.close();confirmReload()};
$('#saveChangesAs').onclick=()=>{comparison.close();save(true)};

// Shell、文件选择器、文档内链接的打开请求共用队列。保存或确认期间不打断当前标签。
function blocked(){return !!document.querySelector('dialog[open]')}
function openNext(){
  if(busy||blocked())return;
  if(openQueue.length){
    const entry=openQueue.shift();
    load(false,entry.path,entry);
  }else if(deferredCheck)scheduleCheck();
}
document.addEventListener('close',openNext,true);
function finishOperation(){
  busy='';
  status();
  const proceed=closeAfter;
  closeAfter=null;
  if(proceed)proceed();
  else openNext();
}
async function load(reload=false,path,entry={}){
  if(busy)return;
  const initial=!editor;
  cells.commit();
  const origin=entry.origin&&entry.origin===file?.tab?readingPoint():null;
  const position=entry.restore?readingPoint():null;
  busy='loading';
  status();
  const page=$('#editor');
  page.inert=true;
  $('#problem').hidden=true;
  try{
    const data=await request(reload?'reload':'read',path);
    const known=files.find(item=>item.tab===data.tab);
    if(known&&!reload){
      if(known!==file)display(known);
      if(known.monitor){
        const changed=await diskChanged(known);
        if(changed&&!file.dirty){
          const point=readingPoint();
          display(file,await request('reload'));
          restoreReading(point);
        }
      }
    }else display(reload?file:{tab:data.tab},data);
    if(position)restoreReading(position);
    if(origin&&origin.tab!==file.tab)historyTrail.remember(origin);
    if(entry.fragment!=null)followHeading(entry.fragment,!origin||origin.tab===file.tab);
    if(initial)send('ready');
  }catch(e){
    if(editor)toast(e.message);
    else{
      $('#problem p').textContent=e.message;
      $('#problem').hidden=false;
      send('failed',e.message);
    }
  }finally{
    page.inert=false;
    finishOperation();
    if(editor&&!busy&&!blocked())focusDocument();
  }
}

function ask(title,detail,actions){
  $('#question').textContent=title;
  $('#detail').textContent=detail;
  $('#detail').hidden=!detail;
  const buttons=$('#promptBox .actions');
  buttons.replaceChildren();
  for(const [label,run,style=''] of actions){
    const button=document.createElement('button');
    button.textContent=label;button.className='btn '+style;
    button.onclick=()=>{promptBox.close();run?.()};
    buttons.append(button);
  }
  promptBox.showModal();
}
// 关闭整个窗口时先逐一确认，全部通过后才关闭。中途取消不会丢掉先前跳过的标签。
function requestClose(){
  if(promptBox.open)return;
  if(comparison.open)comparison.close();
  docSettings.close();
  if(photos.viewer.open)photos.viewer.close();
  if(busy){closeAfter=requestClose;return}
  confirmClose(null,new Set());
}
function closeTab(target){
  if(!files.includes(target)||blocked())return;
  if(busy){closeAfter=()=>closeTab(target);return}
  confirmClose(target,new Set());
}
function confirmClose(target,discarded){
  cells.commit();
  const check=tab=>tab.dirty&&!discarded.has(tab);
  const item=target?(check(target)?target:null):check(file)?file:files.find(check);
  if(!item){
    if(target&&files.length>1)releaseTab(target);
    else if(openQueue.length)openNext();
    else send('close');
    return;
  }
  if(item!==file)display(item);
  const proceed=()=>confirmClose(target,discarded);
  const name=file.path.split(/[\\/]/).at(-1);
  const repeated=files.some(other=>other!==file&&other.path.split(/[\\/]/).at(-1).toLowerCase()===name.toLowerCase());
  ask('保存修改后关闭？',repeated?file.path:name,[
    ['取消'],['不保存',()=>{discarded.add(item);proceed()},'red'],
    [file.readOnly?'另存为':'保存',()=>save(file.readOnly,proceed),'primary']
  ]);
}
async function releaseTab(target){
  const index=files.indexOf(target);
  if(index<0)return;
  busy='closing';
  const page=$('#editor');
  page.inert=true;
  try{
    await request('release',undefined,target.tab);
    historyTrail.remove(target.tab);
    files.splice(index,1);
    if(file===target)display(files[index]||files[index-1]);
    tabs.render(files,file);
  }catch(e){toast(e.message)}
  finally{
    page.inert=false;
    finishOperation();
    if(!busy&&!blocked())focusDocument();
  }
}

function conflict(closing){
  markExternal('文件已更改 · 对比');
  ask('原文件已更改或移走','本次修改仍在窗口中，未覆盖原文件。',[
    ['继续编辑'],
    ['重新加载',confirmReload],
    ['另存为',()=>save(true,closing),'primary']
  ]);
}

async function save(asCopy=false,closing=null){
  if(cells.editing){cells.commit();editor.focus()}
  if(busy||!editor||promptBox.open||(!file.dirty&&!asCopy))return;
  // 将磁盘确认的快照设为基线。保存途中输入的字符仍标记为未保存。
  const snapshot=editor.state.doc;
  busy='saving';closeAfter=closing;status();
  let saved=false;
  try{
    const result=await request(asCopy||file.readOnly?'saveAs':'save',snapshot.toString());
    if(!result)return;
    const renamed=result.path!==file.path;
    if(renamed){
      renameMarkdownFile(editor,result.path);
      file.words=null;
      stopCounting();
      clearTimeout(statsTimer);
      updateStats();
    }
    describe(result);
    markExternal('');
    if(renamed)tabs.render(files,file);
    file.savedDoc=snapshot;saved=true;
    if(asCopy&&!closeAfter)toast('已切换到新文件');
  }catch(e){
    if(e.code==='conflict')conflict(closeAfter);
    else ask('未能保存',e.message,[['继续编辑'],['另存为',()=>save(true,closing),'primary']]);
  }finally{
    if(!saved)closeAfter=null;
    finishOperation();
  }
}
saveButton.onclick=()=>save();
$('#saveCopy').onclick=()=>save(true);
$('#openDocument').onclick=()=>request('open').catch(e=>toast(e.message));
$('#retry').onclick=()=>load();
photos.bindPicker($('#insertPhoto'),async()=>{
  const before=editor;
  const apply=cells.insertionPoint()||photos.insertionPoint(editor);
  const path=await photos.pick();
  if(before!==editor||blocked()||busy)return apply(null,false);
  if(!path)return apply(null);
  apply(photos.pathFor(path,file.path));
});

// 大纲只在打开时读取语法树。滚动时按文档偏移定位当前标题。
const toggleOutline=$('#toggleOutline'),headings=$('#headings');
const narrow=matchMedia('(max-width:720px)');
let outlineFrame=0,titles=[],currentHeading=-1;
function setOutline(show){
  outline.hidden=!show;
  toggleOutline.setAttribute('aria-expanded',String(show));
  if(show)renderOutline();
  else{titles=[];headings.replaceChildren()}
}
function renderOutline(){
  const previous=titles;
  titles=markdownOutline(editor);
  // 仅正文位置变化时保留大纲 DOM 和浏览位置，跳转读重新计算后的偏移。
  if(titles.length&&titles.length===previous.length&&
    titles.every(({level,text},i)=>level===previous[i].level&&text===previous[i].text)){
    scheduleOutline();
    return;
  }
  currentHeading=-1;
  headings.replaceChildren();
  if(!titles.length){
    const empty=document.createElement('p');
    empty.textContent=markdownPlain(editor)?'简化显示时无大纲':'暂无标题';
    headings.append(empty);
    return;
  }
  const first=Math.min(...titles.map(t=>t.level));
  const rows=document.createDocumentFragment();
  for(const [i,t] of titles.entries()){
    const row=document.createElement('button');
    row.dataset.index=i;
    row.style.setProperty('--depth',t.level-first);
    row.textContent=t.text||'无标题';
    rows.append(row);
  }
  headings.append(rows);
  scheduleOutline();
}
function scheduleOutline(){
  if(outline.hidden||outlineFrame)return;
  outlineFrame=requestAnimationFrame(()=>{
    outlineFrame=0;
    if(outline.hidden||!titles.length)return;
    const top=editor.lineBlockAtHeight(editor.scrollDOM.scrollTop+8).from;
    let i=0,end=titles.length;
    while(i+1<end){
      const mid=(i+end)>>1;
      if(titles[mid].from<=top)i=mid;
      else end=mid;
    }
    if(i===currentHeading)return;
    headings.children[currentHeading]?.removeAttribute('aria-current');
    currentHeading=i;
    const row=headings.children[i];
    row.setAttribute('aria-current','location');
    if(!headings.matches(':hover'))row.scrollIntoView({block:'nearest'});
  });
}
function jumpTo(offset,remember=true){
  if(remember)historyTrail.remember(readingPoint());
  if(narrow.matches)setOutline(false);
  const pos=Math.min(offset,editor.state.doc.length);
  editor.dispatch({selection:{anchor:pos},
    effects:MemoCM.EditorView.scrollIntoView(pos,{y:'start',yMargin:18})});
  editor.focus();
}
headings.onclick=e=>{
  const row=e.target.closest('button');
  if(row)jumpTo(titles[row.dataset.index].from);
};
toggleOutline.onclick=()=>setOutline(outline.hidden);
$('#editor').addEventListener('pointerdown',()=>{if(narrow.matches&&!outline.hidden)setOutline(false)});

function followHeading(fragment,remember=true){
  let anchor;
  try{anchor=decodeURIComponent(fragment).trim().toLowerCase()}
  catch{toast('标题链接格式不正确');return}
  if(!anchor){jumpTo(0,remember);return}
  const seen=new Set();
  for(const {text,from} of markdownOutline(editor)){
    const title=text.toLowerCase(),base=title.replace(/[^\p{L}\p{N}\p{M}\s_-]/gu,'').replace(/\s+/g,'-');
    let id=base,i=0;
    while(seen.has(id))id=base+'-'+(++i);
    seen.add(id);
    if(title===anchor||id===anchor){jumpTo(from,remember);return}
  }
  toast('没有找到对应标题');
}

// 单击跟随链接，Alt + 单击保留编辑入口。先阻止编辑器把链接改排成源码，再处理完整点击。
function onLink(e){
  const link=e.target.closest('.md-link');
  if(!link||e.button!==0||e.target.closest('.md-photo'))return;
  if(docSettings.modifier(e)){
    if(link.closest('.md-table'))return;
    e.preventDefault();
    e.stopPropagation();
    if(e.type==='mousedown'){
      const anchor=editor.posAtDOM(link);
      editor.dispatch({selection:{anchor}});
      editor.focus();
    }
    return;
  }
  if(e.shiftKey||e.altKey)return;
  e.preventDefault();
  e.stopPropagation();
  if(e.type!=='click')return;
  const url=link.dataset.url;
  cells.commit();
  if(url.startsWith('#'))followHeading(url.slice(1));
  else if(/^https?:\/\//i.test(url))window.open(url,'_blank','noopener,noreferrer');
  else request('openLocalLink',url).catch(e=>toast(e.message));
}
for(const type of ['mousedown','click'])$('#editor').addEventListener(type,onLink,true);

const findBar=$('#findBar'),input=$('#findText'),counter=$('#matches');
let findTimer,source,results;
function showHit(index,restore=false){
  if(!results?.total)return;
  const {total}=results;
  index=(index+total)%total;
  results.index=index;
  const hit=results.at(index);
  const grid=hit.grid=markdownTableCell(editor,hit.from,hit.to);
  counter.textContent=(index+1)+' / '+total;
  documentHighlights.show(results,hit);
  if(restore){editor.dispatch({});return}
  const anchor=grid?grid.table:hit.from;
  const visible=grid&&editor.dom.querySelector('.md-table[data-from="'+anchor+'"]');
  editor.dispatch({selection:grid?{anchor}:{anchor,head:hit.to},userEvent:'select.find',
    effects:visible?[]:MemoCM.EditorView.scrollIntoView(anchor,{y:'center'})});
  if(grid)requestAnimationFrame(()=>{
    if(results?.index!==index||results.doc!==editor.state.doc)return;
    editor.dom.querySelector('.md-table :is(td,th)[data-from="'+grid.cell+'"]')
      ?.scrollIntoView({block:'nearest',inline:'nearest'});
  });
}
function find(select=true){
  clearTimeout(findTimer);
  const query=input.value;
  if(!query)source=null;
  else if(source?.doc!==editor.state.doc)source=searchableContent(editor);
  results=query?keywordMatches(source,query):null;
  const total=results?.total;
  counter.textContent=query?(total?total+' 处':'无结果'):'';
  $('#previousHit').disabled=$('#nextHit').disabled=!total;
  if(total&&select)showHit(0);
  else{
    documentHighlights.show(results);
    editor.dispatch({});
  }
}
function queueFind(select=true){
  clearTimeout(findTimer);
  results=null;
  findTimer=setTimeout(()=>find(select),markdownPlain(editor)?140:35);
}
function nextHit(forward){
  if(!results)find(false);
  if(!results?.total)return;
  const i=results.index;
  showHit(forward?i+1:i<0?-1:i-1);
}
function revealFind(){
  findBar.hidden=false;
  $('#fileTools').hidden=$('#viewTools').hidden=true;
}
function restoreSearch(){
  input.value=file.search?.query||'';
  if(!file.search?.open)return;
  revealFind();
  find(false);
  if(results?.total&&file.search.index>=0)showHit(Math.min(file.search.index,results.total-1),true);
}
function showFind(){
  if(!editor)return;
  cells.commit();
  if(narrow.matches&&!outline.hidden)setOutline(false);
  const previous=findBar.hidden?null:input.value;
  revealFind();
  const {from,to}=editor.state.selection.main;
  if(to>from&&to-from<=160){
    const selected=editor.state.doc.sliceString(from,to);
    if(!selected.includes('\n'))input.value=selected;
  }
  input.focus();input.select();
  if(previous!==input.value||!results)find();
}
function hideFind(focus=true){
  clearTimeout(findTimer);
  findBar.hidden=true;
  $('#fileTools').hidden=$('#viewTools').hidden=false;
  source=results=null;
  documentHighlights.show(null);
  editor.dispatch({selection:editor.state.selection});
  if(focus)editor.focus();
}
$('#showFind').onclick=showFind;
$('#leaveFind').onclick=()=>hideFind();
$('#previousHit').onclick=()=>nextHit(false);
$('#nextHit').onclick=()=>nextHit(true);
input.oninput=e=>{if(!e.isComposing)queueFind()};
input.oncompositionend=()=>queueFind();
input.onkeydown=e=>{
  if(e.key!=='Enter'||e.isComposing||e.keyCode===229)return;
  e.preventDefault();
  nextHit(!e.shiftKey);
};

let zoom=100;
function resizeText(value){
  zoom=Math.min(200,Math.max(70,value));
  $('#smaller').disabled=zoom<=70;
  $('#larger').disabled=zoom>=200;
  $('#resetZoom').textContent=zoom+'%';
  $('#editor').style.setProperty('--type-size',zoom*16/100+'px');
  editor?.requestMeasure();
}
$('#smaller').onclick=()=>resizeText(zoom-10);
$('#larger').onclick=()=>resizeText(zoom+10);
$('#resetZoom').onclick=()=>resizeText(100);
window.addEventListener('wheel',e=>{
  if(!e.ctrlKey||!e.deltaY||blocked())return;
  e.preventDefault();
  resizeText(zoom+(e.deltaY<0?10:-10));
},{passive:false});
const returnTable=$('#returnTable');
returnTable.onclick=()=>cells.toggleSource(editor);
$('#docHelp').onclick=()=>{hideHover();cells.commit();docSettings.show()};
const commands={
  open:()=>$('#openDocument').click(),save:()=>save(false),saveAs:()=>save(true),
  find:showFind,nextTab:()=>nextTab(1),prevTab:()=>nextTab(-1),closeTab:()=>closeTab(file),
  back:()=>historyTrail.move(-1),forward:()=>historyTrail.move(1),reopen:reopenTab,
  image:()=>$('#insertPhoto').click(),outline:()=>toggleOutline.click(),
  zoomIn:()=>resizeText(zoom+10),zoomOut:()=>resizeText(zoom-10),zoomReset:()=>resizeText(100),
  tableSource:()=>{if(editor)cells.toggleSource(editor)},help:()=>$('#docHelp').click()
};
window.addEventListener('keydown',e=>{
  if(e.isComposing||e.keyCode===229||editor?.composing||e.metaKey||
     blocked())return;
  if(cells.handleKey(e))return;
  const action=docSettings.action(e);
  if(action){
    e.preventDefault();e.stopPropagation();
    if(!e.repeat||action==='zoomIn'||action==='zoomOut')commands[action]();
  }else if(e.key==='Escape'&&!e.ctrlKey&&!e.altKey){
    if(cells.editing)return;
    if(!findBar.hidden)hideFind();
    else if(editor&&sourceTableAt(editor.state))cells.toggleSource(editor);
    else if(!outline.hidden)setOutline(false);
    else return;
    e.preventDefault();
  }
},true);

load();
docSettings.init(request);
