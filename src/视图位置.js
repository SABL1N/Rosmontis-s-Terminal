'use strict';

// 会话内按项目保存任务视图，按数据文件保存共享页。只记行号标识和位置，不缓存正文或 DOM。
function createViewMemory(){
  let states=new WeakMap();
  function state(owner){
    if(!states.has(owner))states.set(owner,{folded:new Set(),pages:new Map()});
    return states.get(owner);
  }
  const owner=()=>isSharedView()?db:current();
  function remember(){
    if(!owner()||view==='draft'||listing?.query||selected||projectScope)return;
    const page={top:main.scrollTop};
    if(page.top>0){
      const edge=$('.bar').getBoundingClientRect().bottom;
      for(const row of list.querySelectorAll('[data-id]')){
        const box=row.getBoundingClientRect();
        if(box.bottom<=edge)continue;
        if(box.top<innerHeight){
          page.id=row.dataset.id;
          page.offset=box.top-edge;
        }
        break;
      }
    }
    state(owner()).pages.set(view,page);
  }
  function restore(){
    const page=state(owner()).pages.get(view);
    if(!page?.top)return;
    main.scrollTop=page.top;
    // 切走后列表上方可能新增或移除了条目。原行仍在时对齐它，已移除时保留滚动距离。
    const row=page.id&&listRenderer.findRow(page.id);
    if(row)main.scrollTop+=row.getBoundingClientRect().top-$('.bar').getBoundingClientRect().bottom-page.offset;
    listRenderer.fillVisible();
  }
  return {remember,restore,foldsFor:project=>state(project).folded,clear(){states=new WeakMap()}};
}
