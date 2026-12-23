'use strict';

// 临时编辑与已保存的条目独立，正常保存或明确放弃后清除。只恢复待办和文本。
function offerPendingEdit(){
  const pending=db.pendingEdit;
  if(!pending||modal.open)return;
  const owner=db.projects.find(p=>p.id===pending.projectId)||current();
  const item=(pending.prompt?db.prompts:owner.items).find(t=>t.id===pending.id);
  const description=pending.prompt?'文本存储':owner.name;
  showDialog('恢复未保存的编辑？',
    '<div class="dialogBody">'+esc(description)+' · '+esc((pending.title||pending.text||'空白内容').slice(0,52))+'</div>'+
    '<div class="actions"><button class="btn" id="skipRecovery">放弃</button><button class="btn primary" id="resumeEdit">继续编辑</button></div>');
  const resume=()=>{
    if(db.pendingEdit!==pending)return;
    if(!pending.prompt&&owner!==current())switchProject(owner.id,'pool');
    openEntryEditor({isPrompt:pending.prompt,owner,item,initialGroup:item?.groupId||'',recovery:pending});
  };
  // 关闭恢复提示等同继续编辑，未做决定时不丢弃内容。
  modal.addEventListener('close',resume,{once:true});
  $('#skipRecovery').onclick=()=>{
    delete db.pendingEdit;
    desktopApp.persist();
    modal.close();
  };
  $('#resumeEdit').onclick=()=>modal.close();
}

// 仅在需要时创建一个预览，复用列表已有的文字。不会另建编辑器或读取原图。
function bindEntryPreview(){
  const preview=document.createElement('div');
  preview.id='entryPreview';
  preview.hidden=true;
  root.append(preview);
  let target,timer;
  function hide(){
    clearTimeout(timer);
    target=null;
    preview.hidden=true;
    preview.replaceChildren();
  }
  function show(){
    if(!target?.isConnected||!target.matches(':hover')||drag||modal.open)return hide();
    const item=getItem(target.closest('.entry').dataset.id);
    if(!item)return hide();
    // 快速扫过列表不用触发布局测量，只在确实停留时判断是否被截断。
    const clip=target.firstElementChild;
    if(!isPromptView()&&!item.text.includes('\n')&&clip.scrollWidth<=clip.clientWidth)return hide();
    const short=item.text.slice(0,750);
    const lines=short.split(/\r?\n/).slice(0,8);
    let code=false;
    preview.innerHTML=lines.map(line=>{
      if(/^\s*```/.test(line)){code=!code;return ''}
      if(code)return '<code>'+esc(line)+'</code>';
      const html=esc(line.replace(/!\[([^\]]*)\]\([^)]+\)/g,'〔图片〕'))
        .replace(/\[([^\]]+)\]\([^)]+\)/g,'$1')
        .replace(/^#{1,6} (.+)$/,'<strong>$1</strong>')
        .replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>')
        .replace(/`([^`]+)`/g,'<code>$1</code>')
        .replace(/^[-*] /,'• ');
      return html;
    }).join('\n')+(item.text.length>short.length?'…':'');
    preview.hidden=false;
    const rect=target.getBoundingClientRect();
    const x=Math.min(innerWidth-preview.offsetWidth-12,rect.left);
    const h=preview.offsetHeight;
    const y=rect.bottom+h+16<=innerHeight?rect.bottom+7:rect.top-h-7;
    preview.style.left=Math.max(12,x)+'px';
    preview.style.top=Math.max(8,y)+'px';
  }
  list.addEventListener('pointerover',e=>{
    if(e.buttons||e.pointerType==='touch')return;
    const next=e.target.closest('.textBtn[data-act=edit]');
    if(!next||next===target)return;
    hide();
    target=next;
    timer=setTimeout(show,500);
  });
  list.addEventListener('pointerout',e=>{if(target&&!target.contains(e.relatedTarget))hide()});
  for(const name of ['scroll','resize','pointerdown','keydown','blur'])window.addEventListener(name,()=>{if(target)hide()},true);
  new MutationObserver(()=>{if(target&&!target.isConnected)hide()}).observe(list,{childList:true});
}

// 分组状态先提交，再用短动画平滑下方条目的位移。快速连点不会排队。
function animateFold(button,change){
  const section=button.closest('.group');
  if(!section||matchMedia('(prefers-reduced-motion: reduce)').matches)return change();
  const oldBottom=section.getBoundingClientRect().bottom;
  change();
  if(!section.isConnected)return;
  const delta=oldBottom-section.getBoundingClientRect().bottom;
  if(!delta)return;
  const timing={duration:135,easing:'ease-out'};
  if(delta<0)section.animate([{clipPath:'inset(0 0 calc(100% - 34px) 0)'},{clipPath:'inset(0)'}],timing);
  for(let next=section.nextElementSibling;next;next=next.nextElementSibling){
    if(next.getBoundingClientRect().top+Math.min(delta,0)>innerHeight)break;
    next.animate([{transform:'translateY('+delta+'px)'},{transform:'none'}],timing);
  }
}

function bindWorkspace(){
  bindEntryPreview();
  const bar=document.createElement('div');
  bar.id='draftSearch';
  bar.hidden=true;
  bar.innerHTML='<input type="search" aria-label="查找草稿" placeholder="查找草稿…" autocomplete="off"><span role="status"></span>'+
    ['上一处','下一处','关闭查找'].map((label,i)=>'<button class="icon" aria-label="'+label+'" aria-keyshortcuts="'+['Shift+Enter','Enter','Escape'][i]+'">'+icon(i===2?'close':'down','sm')+'</button>').join('');
  draftArea.before(bar);
  const input=bar.querySelector('input'),count=bar.querySelector('span');
  const [prev,next,exit]=bar.querySelectorAll('button');
  const highlights=createSearchHighlights(()=>draftEditor);
  let source,hits,index=0,timer;
  function show(i){
    if(!hits?.total)return;
    index=(i+hits.total)%hits.total;
    const hit=hits.at(index);
    hit.grid=markdownTableCell(draftEditor,hit.from,hit.to);
    count.textContent=(index+1)+' / '+hits.total;
    highlights.show(hits,hit);
    const pos=hit.grid?.table??hit.from;
    draftEditor.dispatch({effects:MemoCM.EditorView.scrollIntoView(pos,{y:'center'})});
    if(hit.grid)requestAnimationFrame(()=>draftEditor?.dom.querySelector('.md-table [data-from="'+hit.grid.cell+'"]')?.scrollIntoView({block:'nearest'}));
  }
  function find(move=true){
    clearTimeout(timer);timer=0;
    if(input.value&&source?.doc!==draftEditor.state.doc)source=searchableContent(draftEditor);
    hits=input.value?keywordMatches(source,input.value):null;
    prev.disabled=next.disabled=!hits?.total;
    if(move&&hits?.total){show(0);return}
    index=-1;
    count.textContent=input.value?(hits.total?hits.total+' 处':'无结果'):'';
    highlights.show(hits);
    draftEditor.dispatch({});
  }
  function open(){
    const selection=draftEditor.state.selection.main;
    if(bar.hidden&&!selection.empty)input.value=draftEditor.state.sliceDoc(selection.from,selection.to).slice(0,150);
    bar.hidden=false;
    input.focus();input.select();find();
  }
  function close(focus){
    if(bar.hidden)return false;
    clearTimeout(timer);hits=source=null;bar.hidden=true;
    highlights.show(null);
    draftEditor?.dispatch({});
    if(focus)draftEditor?.focus();
    return true;
  }
  function step(delta){if(timer)find(false);show(index===-1?(delta>0?0:-1):index+delta)}
  input.oninput=e=>{if(!e.isComposing)find()};
  input.oncompositionend=()=>find();
  input.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Enter'){e.preventDefault();step(e.shiftKey?-1:1)}
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true)}
  };
  prev.onclick=()=>step(-1);
  next.onclick=()=>step(1);
  exit.onclick=()=>close(true);
  $('#draftFind').onclick=open;
  $('#clearDraft').onclick=()=>ask('清空临时草稿？','清空后可在草稿中撤销。','清空',()=>{
    close(false);
    draftEditor.dispatch({changes:{from:0,to:draftEditor.state.doc.length},selection:{anchor:0},userEvent:'delete.selection'});
    draftEditor.focus();
    toast('草稿已清空');
  },true);
  return {open,close,extensions:highlights.extensions,updated(){
    if(bar.hidden)return;
    clearTimeout(timer);
    // 编辑时只更新计数，不抢走光标。
    hits=null;count.textContent='';
    prev.disabled=next.disabled=true;
    timer=setTimeout(()=>find(false),140);
  }};
}
