'use strict';

// 标题、正文和分类都可以在同一次编辑中改变。移入分类后放到组首，便于继续使用。
const textGroups=(()=>{
  const manager=createGroupManager({
    kind:'prompt',groupsKey:'textGroups',itemsKey:'prompts',foldKey:'foldedTextGroups',
    readName:group=>group.name,createGroup:(id,name)=>({id,name}),commit:commitChange
  });
  function reveal(item){
    if(!db.textGroups.length){main.scrollTop=0;return}
    // 长列表的首行可能尚未装载。以分类标题定位，给顶部固定栏和新条目留出空间。
    const head=$('#list .prompts[data-group="'+(item.groupId||'')+'"] .textHeader');
    if(!head)return;
    const rect=head.getBoundingClientRect(),top=$('.bar').getBoundingClientRect().bottom+10;
    const rowHeight=parseFloat(getComputedStyle(list).getPropertyValue('--row-height'));
    if(rect.top<top||rect.bottom+rowHeight>main.getBoundingClientRect().bottom-12)
      main.scrollTop+=rect.top-top;
  }
  function save(item,title,text,groupId){
    if(!item){
      manager.expand(groupId);
      addPrompt(title,text,groupId);
      return;
    }
    if(groupId===(item.groupId||'')){
      if(title!==item.title||text!==item.text)updateItem(item,{title,text},'已保存修改');
      return;
    }
    const previous={title:item.title,text:item.text};
    const undoMove=manager.relocate(item,groupId);
    Object.assign(item,{title,text});
    commitChange('已保存修改',()=>{
      undoMove?.();
      Object.assign(item,previous);
    },{shared:true,targets:[item,db.prompts,db]});
    reveal(item);
  }
  function pin(item){
    const before=item.pinned;
    item.pinned=!before;
    commitChange(item.pinned?'已在分类内置顶':'已取消置顶',()=>{item.pinned=before},{shared:true,targets:[item]});
    if(item.pinned)listRenderer.reveal(item);
  }
  function sort(){
    db.recentPrompts=!db.recentPrompts;
    desktopApp.persist();renderList();
    toast(db.recentPrompts?'按最近使用排序':'已恢复手动排序');
  }
  function used(items){
    // 复制是异步的，只更新仍在库中的对象。多选时最多扫描一次文本库。
    const now=Date.now();
    if(items.length===1){
      if(!db.prompts.includes(items[0]))return;
      items[0].usedAt=now;
    }else{
      const pending=new Set(items);
      let changed=false;
      for(const item of db.prompts){
        if(!pending.delete(item))continue;
        item.usedAt=now;
        changed=true;
        if(!pending.size)break;
      }
      if(!changed)return;
    }
    desktopApp.persist(true);
    if(db.recentPrompts&&isPromptView()&&!selected)renderList();
  }
  return {...manager,save,reveal,pin,sort,used};
})();
