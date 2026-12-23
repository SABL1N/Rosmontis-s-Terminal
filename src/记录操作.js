'use strict';

function commitVaultChange(message,undo){
  commitChange(message,undo,{vaultChange:true});
}

// 每次修改及其逆操作走同一条保存与刷新路径。
function commitChange(message, undo, {focusInput=false,...history}={}) {
  function refresh() {
    ensureActiveProject();
    desktopApp.persist();
    render();
    if (focusInput) focusCapture();
  }
  undoHistory.record(message, () => {
    undo();
    refresh();
  },history);
  refresh();
}

function updateItem(item, changes, message, restoreOrder, history) {
  // 仅回退本次写入的字段，保留编辑后复制文本产生的最近使用时间。
  const old = {updatedAt:item.updatedAt};
  for(const key of Object.keys(changes))old[key]=item[key];
  Object.assign(item, changes, {updatedAt:Date.now()});
  commitChange(message, () => {
    if (restoreOrder) restoreOrder();
    Object.assign(item, old);
  },{...history,targets:restoreOrder?[item,viewItems()]:[item]});
}

function addTask({text,priority},{fromDraft=false}={}){
  const p=current();
  if(!text.trim()){focusCapture();return}
  ensureTaskLevel(p,priority);
  const t=newItem(text,priority);
  p.items.unshift(t);
  // 从临时草稿另存时保留原稿、当前视图以及快速录入框的草稿和分组。
  if(!fromDraft){
    setDraft(p,'');
    captureEdited=false;
    view='pool';
    clearSearch();folded.delete(t.priority);p.target='inbox';
  }

  commitChange(t.priority==='inbox'?'已记录':'已记录到 '+titleOf(t.priority),()=>{
    const a=p.items.indexOf(t);
    if(a<0)return;
    p.items.splice(a,1);
    if(!fromDraft){
      restoreDraft(p,t);
      view='pool';
    }
  },{focusInput:!fromDraft,locate:t,targets:[p,p.items,p.taskGroups]});
}

function moveInList(items,item,before,after){
  const from=items.indexOf(item);
  const anchor=before||after;
  const index=anchor?items.indexOf(anchor):0;
  if(from<0||index<0||anchor===item)return;
  // 先在原数组里计算落点，避免移除后找不到锚点，也避免原地放下时重排。
  const insert=after?index+1:index;
  const to=insert>from?insert-1:insert;
  if(to===from)return;
  items.splice(from,1);
  items.splice(to,0,item);
  return ()=>{
    const current=items.indexOf(item);
    if(current<0)return;
    items.splice(current,1);
    items.splice(from,0,item);
  };
}
function relocate(item,priority,before,after){
  const undoOrder=moveInList(viewItems(),item,before,after);
  const changed=priority!==item.priority;
  if(!changed&&!undoOrder)return;
  if(changed)folded.delete(priority);
  const msg=!changed?'已调整顺序':'已移到 '+titleOf(priority);
  updateItem(item,changed?{priority}:{},msg,undoOrder);
}

function changeState(item,state){
  const message=state==='open'?'已恢复到待办':'已移至「'+titleOf(state)+'」';
  updateItem(item,{state},message);
}

function changeStates(items,state,message){
  const owners=typeof listing!=='undefined'&&listing.owners?[...new Set(items.map(t=>listing.owners.get(t.id).id))]:undefined;
  const previous=items.map(({state,updatedAt})=>({state,updatedAt}));
  const now=Date.now();
  items.forEach((item,i)=>{
    item.state=state;
    // 正在进行和任务完成按更新时间倒序，批量切换后保留显示顺序。
    item.updatedAt=Math.max(previous[i].updatedAt,now-i);
  });
  commitChange(message,()=>{
    items.forEach((item,i)=>Object.assign(item,previous[i]));
  },{owners,targets:items});
}

function completeAll(){
  if(view!=='done'||selected||listing.query||projectScope||!listing.count)return;
  const items=visibleItems();
  changeStates(items,'archive','已完成 '+items.length+' 条任务');
}

function addPrompt(title,text,groupId){
  const prompt=newPrompt(title,text,groupId);
  db.prompts.unshift(prompt);
  commitChange('已添加文本',()=>db.prompts.splice(db.prompts.indexOf(prompt),1),{shared:true,targets:[db.prompts]});
  if(isPromptView())textGroups.reveal(prompt);
}
