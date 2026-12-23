'use strict';

let drag = null;
let suppressClick = false;

// 展开的窗口只允许从最上方横条起拖。导航栏和列表各自处理点击与排序。
function bindDragging() {
  const panelGrip=$('#panelGrip');
  panelGrip.ondblclick=e=>{
    if(e.button===0&&!suppressClick&&!modal.open)desktopApp.command('fold');
  };
  let start=null;
  function releaseHeader(e){
    if(!start||(e.pointerId!=null&&e.pointerId!==start.pointer))return;
    start=null;
    root.classList.remove('moving');
  }
  root.addEventListener('pointerdown',e=>{
    if(!e.isPrimary)return;
    releaseHeader(e);
    suppressClick=false;
    if(e.button!==0||e.target!==panelGrip)return;
    e.preventDefault();
    panelGrip.setPointerCapture(e.pointerId);
    start={pointer:e.pointerId,x:e.screenX,y:e.screenY};
  });
  root.addEventListener('pointermove',e=>{
    if(!start||start.pointer!==e.pointerId||suppressClick||!(e.buttons&1))return;
    if(Math.hypot(e.screenX-start.x,e.screenY-start.y)<4)return;
    suppressClick=true;
    closeMenu();
    root.classList.add('moving');
    desktopApp.command('drag');
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])root.addEventListener(type,releaseHeader);
  window.addEventListener('blur',e=>{releaseHeader(e);endDrag(false)});
  document.addEventListener('visibilitychange',e=>{if(document.hidden)releaseHeader(e)});
  root.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||e.button!==0||drag||start)return;
    const row=e.target.closest('.movable');
    if(!row)return;
    const handle=e.target.closest('.grip,button')||row;
    if(!handle.matches('.grip,.groupHeader .fold,.taskName')&&
      (e.pointerType!=='mouse'||!handle.matches('.textBtn,.entry,.credTitle,.credential,.groupHeader')))return;
    const category=row.matches('.groupHeader');
    drag={x:e.clientX,y:e.clientY,id:e.pointerId,row,handle,category,frame:0};
    handle.setPointerCapture(e.pointerId);
  });
  root.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const x=e.clientX,y=e.clientY;
    if(!drag.active){
      if(Math.hypot(x-drag.x,y-drag.y)<5)return;
      hideToast();closeMenu();
      drag.active=true;drag.row.classList.add('dragging');
      document.body.classList.add('drag');
      const ghost=$('#ghost');
      if(view==='vault')vault.hide();
      const group=drag.category&&drag.row.parentElement.dataset.group;
      if(taskLevelPattern.test(group)){
        drag.swapLevel=group;
        ghost.textContent='交换 '+group+' 的待办';
      }else if(drag.category||view==='vault'){
        ghost.textContent=drag.row.querySelector('bdi').textContent;
      }else{
        const item=getItem(drag.row.dataset.id);
        ghost.textContent=item.title??item.text;
      }
      ghost.hidden=false;
      drag.ghost=ghost;drag.width=ghost.offsetWidth;drag.height=ghost.offsetHeight;
      drag.touch=e.pointerType==='touch';
    }
    drag.x=x;drag.y=y;
    if(!drag.frame)drag.frame=window.requestAnimationFrame(scrollDrag);
  });
  root.addEventListener('click',e=>{
    if(suppressClick&&e.detail){e.preventDefault();e.stopImmediatePropagation();suppressClick=false}
  },true);
  root.addEventListener('pointerup',e=>{
    if(drag?.id!==e.pointerId)return;
    if(drag.active)locateDrop(e.clientX,e.clientY);
    endDrag(true);
  });
  for(const event of ['pointercancel','lostpointercapture']){
    root.addEventListener(event,e=>{if(drag?.id===e.pointerId)endDrag(false)});
  }
}

// 鼠标可直接拖动正文。触屏使用手柄，让正文区域保留滚动手势。
function markDrop(node,cls,drop){
  if(drag.marker!==node||drag.markClass!==cls){
    clearTimeout(drag.expandTimer);
    drag.marker?.classList.remove(drag.markClass);
    node?.classList.add(cls);
    drag.marker=node;drag.markClass=cls;
    if(!drag.category&&cls==='dropTarget'&&node.querySelector('.fold[aria-expanded="false"]')){
      const source=drag;
      drag.expandTimer=setTimeout(()=>{
        if(drag!==source||source.marker!==node||!node.isConnected)return;
        if(!listRenderer.toggleGroup(node,true))return;
        locateDrop(source.x,source.y);
      },480);
    }
  }
  drag.drop=drop;
}
function locateGroup(el,y){
  const from=drag.row.parentElement;
  let target=el.closest('.group');
  // Pn 只在另一个优先级组内交换，组间留白不是交换落点。
  if(drag.swapLevel){
    const id=target?.dataset.group;
    if(!taskLevelPattern.test(id)||id===drag.swapLevel)return markDrop(null,null,null);
    return markDrop(target,'swapTarget',[id]);
  }
  const taskGroup=from.classList.contains('taskGroup');
  const inGap=!target;
  if(!target&&el.closest('#list')){
    const groups=all('#list .group');
    target=groups.find(g=>g.getBoundingClientRect().bottom>=y)||groups.at(-1);
  }
  if(target&&target.dataset.group==='')target=target.previousElementSibling;
  if(!target||target===from)return markDrop(null,null,null);
  // 分组之间的空隙以其下方的组为锚点，向下拖动也能准确插在两组之间。
  const before=(taskGroup&&(inGap||target.dataset.group==='inbox'))||
    target.getBoundingClientRect().top<from.getBoundingClientRect().top;
  return markDrop(target,before?'insertBefore':'insertAfter',[target.dataset.group,before]);
}
function locateDrop(x,y){
  const el=document.elementFromPoint(x,y);
  if(!el)return markDrop(null,null,null);
  if(drag.category)return locateGroup(el,y);
  const row=el.closest('.entry,.credential'),header=el.closest('.groupHeader');
  if(header)return markDrop(header,'dropTarget',[header.parentElement.dataset.group]);
  let target=row||el.closest('.resultBar')?.parentElement.querySelector('.entry,.credential');
  if(!target&&el.closest('#list')){
    // 组间留白也能落到上一组末尾或下一组开头。
    const groups=all('#list .group');
    const next=groups.find(g=>g.getBoundingClientRect().top>y);
    const prev=next?next.previousElementSibling:groups.at(-1);
    const top=next?.getBoundingClientRect().top??Infinity;
    const bottom=prev?.getBoundingClientRect().bottom??-Infinity;
    if(next&&(!prev?.matches('.group')||top-y<y-bottom))return markDrop(next.querySelector('.groupHeader'),'dropTarget',[next.dataset.group]);
    target=prev?.lastElementChild;
    if(target?.matches('.rowBlock'))target=target.lastElementChild;
    if(target?.matches('.groupHeader'))return markDrop(target,'dropTarget',[prev.dataset.group]);
  }
  if(!target?.matches('.entry,.credential')||target===drag.row)return markDrop(null,null,null);
  const rect=target.getBoundingClientRect();
  // 拖到相邻条目的中央即可交换位置，无需精确瞄准分隔线。
  const source=drag.row.getBoundingClientRect();
  const before=rect.bottom===source.top?true:rect.top===source.bottom?false:y<rect.top+rect.height/2;
  // 虚拟块之间也共用同一条分隔线。保留真实落点，避免影响搜索时夹在中间的记录。
  const t=drag.anchor?.id===target.dataset.id?drag.anchor:getItem(target.dataset.id);
  if(!t)return markDrop(null,null,null);
  drag.anchor=t;
  const group=view==='vault'||isPromptView()?t.groupId||'':t.priority;
  const drop=before?[group,t]:[group,null,t];
  if(!before){
    const block=target.parentElement;
    const next=target.nextElementSibling??(block.matches('.rowBlock')?block.nextElementSibling?.firstElementChild:null);
    if(next!==drag.row&&next?.matches('.entry,.credential'))return markDrop(next,'insertBefore',drop);
  }
  markDrop(target,before?'insertBefore':'insertAfter',drop);
}
// 边缘滚动以时间而非帧数计算速度，高刷新率屏幕下仍能微调落点。
function scrollAtEdge(area,drag,time,top,bottom,margin=58){
  const depth=Math.max(0,1-Math.min(drag.y-top,bottom-drag.y)/margin);
  if(!depth){drag.lastFrame=0;return false}
  const elapsed=drag.lastFrame?Math.min(32,time-drag.lastFrame):16;
  drag.lastFrame=time;
  const speed=120+1420*Math.min(1,depth)**2;
  const old=area.scrollTop;
  area.scrollTop+=(drag.y<(top+bottom)/2?-1:1)*Math.max(1,speed*elapsed/1000);
  return old!==area.scrollTop;
}
function scrollDrag(time){
  if(!drag?.active)return;
  drag.frame=0;
  const {x,y,ghost,width,height,touch}=drag;
  const left=Math.max(8,Math.min(x+12,window.innerWidth-width-8));
  const above=y+height+22>window.innerHeight||(touch&&y>height+42);
  ghost.style.transform=`translate3d(${left}px,${above?y-height-22:y+16}px,0)`;
  locateDrop(x,y);
  const bounds=main.getBoundingClientRect();
  if(x<bounds.left||x>bounds.right)return;
  if(scrollAtEdge(main,drag,time,$('.bar').getBoundingClientRect().bottom,bounds.bottom)){
    drag.frame=window.requestAnimationFrame(scrollDrag);
  }
}

function endDrag(commit){
  const d=drag;if(!d)return;
  drag=null;
  clearTimeout(d.expandTimer);
  if(d.active)listRenderer.releaseDrag(d.row);
  if(d.frame)window.cancelAnimationFrame(d.frame);
  if(d.handle.hasPointerCapture(d.id))d.handle.releasePointerCapture(d.id);
  if(!d.active)return;
  suppressClick=true;
  d.row.classList.remove('dragging');document.body.classList.remove('drag');
  d.ghost.hidden=true;d.ghost.textContent='';d.ghost.style.transform='';
  d.marker?.classList.remove(d.markClass);
  if(!commit||!d.drop||!d.row.isConnected)return;
  function moveGrouped(groups){
    if(!d.row.isConnected)return;
    if(d.category)groups.reorder(d.row.parentElement.dataset.group,...d.drop);
    else groups.move(getItem(d.row.dataset.id),...d.drop);
  }
  if(view==='vault')vaultAccess.run(()=>moveGrouped(vaultGroups));
  else if(isPromptView())moveGrouped(textGroups);
  else if(d.swapLevel)taskGroups.swap(d.swapLevel,...d.drop);
  else if(d.category)taskGroups.reorder(d.row.parentElement.dataset.group,...d.drop);
  else relocate(getItem(d.row.dataset.id),...d.drop);
}
