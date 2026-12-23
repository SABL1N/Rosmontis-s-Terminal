'use strict';

// 只在撤销时计算逆向差异。保留对象身份，先前的排序、删除操作仍能引用同一条记录。
// 与该操作无关的项目、编辑器、用户设置及草稿不写入重做历史。
function captureUndoChanges(step){
  const before=new Map();
  function visit(value){
    if(!value||typeof value!=='object'||before.has(value))return;
    if(Array.isArray(value)){
      before.set(value,value.slice());
      for(const item of value)visit(item);
    }else{
      before.set(value,{...value});
      for(const key of Object.keys(value))visit(value[key]);
    }
  }
  // 单条编辑、改状态和排序只比较显式列出的对象或数组，不遍历无关记录。
  // 复杂操作（还原项目、清空回收站等）仍比较完整的依赖范围。
  if(step.targets){
    for(const t of step.targets)before.set(t,Array.isArray(t)?t.slice():{...t});
  }else if(step.shared||step.trashChange)visit(db);
  else{
    // 本地任务操作不扫描其他项目和共享库。分组删除也会更新回收站里的任务。
    const involved=new Set(step.owners);
    for(const p of db.projects)if(involved.has(p.id))visit(p);
    for(const t of db.trash)if(involved.has(t.projectId))visit(t.value);
  }
  return ()=>buildRedo(before);
}

// 历史中长期保留的闭包只引用变化部分，不持有比较用的临时快照。
function buildRedo(before){
  const patch=[];
  for(const [target,old] of before){
    if(Array.isArray(target)){
      let from=0,end=target.length,stop=old.length;
      while(from<end&&from<stop&&target[from]===old[from])from++;
      if(from===end&&from===stop)continue;
      while(stop>from&&end>from&&target[end-1]===old[stop-1]){stop--;end--}
      const removed=target.slice(from,end),put=old.slice(from,stop),length=target.length;
      patch.push({
        valid:()=>target.length===length&&removed.every((v,i)=>target[from+i]===v),
        apply(){
          const tail=target.slice(end);
          target.length=from;
          for(const item of put)target.push(item);
          for(const item of tail)target.push(item);
        }
      });
      continue;
    }
    for(const key of new Set([...Object.keys(target),...Object.keys(old)])){
      if(target===db&&key==='activeId')continue;
      const prior=old[key],now=target[key];
      if(prior===now)continue;
      patch.push({valid:()=>target[key]===now,apply(){
        if(prior===undefined)delete target[key];
        else target[key]=prior;
      }});
    }
  }
  return ()=>{
    if(!patch.length||!patch.every(p=>p.valid()))return false;
    for(const p of patch)p.apply();
    ensureActiveProject();
    return true;
  };
}

// 在刚还原的项目中撤销还原时，要先回到一个仍存在的项目再保存。
function ensureActiveProject(){
  if(db.projects.some(p=>p.id===db.activeId))return;
  db.activeId=db.projects[0].id;
  captureEdited=false;
  resetView('pool');
}

// 同一数据文件内按项目隔离任务历史，共享库跨项目生效。
const undoHistory=(()=>{
  const stack=[],future=[];
  const relevant=step=>step.shared||step.owners.includes(db.activeId);
  function record(message,undo,{action,vaultChange=false,keepNonVault,locate,targets,owners,shared,trashChange=false}={}){
    const common=shared??(vaultChange||action==='emptyTrash'||(!owners&&['prompts','vault','trash'].includes(view)));
    // 全局搜索可以在 A 中操作 B，两个项目都应看到这一步。共享库本身无项目依赖。
    const projects=new Set(owners);
    if(owners||!common)projects.add(db.activeId);
    stack.push({undo,message,action,targets,vaultChange,keepNonVault,shared:common,
      owners:[...projects],trashChange:trashChange||action==='emptyTrash'});
    future.length=0;
    if(stack.length>30)stack.shift();
    toast(message,true,locate);
  }
  // 跨项目移动不能越过目标项目之后的操作，否则旧的数组位置不再有效。
  function latest(items){
    const i=items.findLastIndex(relevant);
    if(i<0)return -1;
    const step=items[i];
    // 清空的撤销只向末尾追加原有条目。其他操作会更改下标，需按顺序处理。
    const orderedTrash=step.trashChange&&!(items===stack&&step.action==='emptyTrash');
    for(let j=i+1;j<items.length;j++){
      const next=items[j];
      if((orderedTrash&&next.trashChange)||next.owners.some(id=>step.owners.includes(id)))return -2;
    }
    return i;
  }
  function perform(redo,authorized=false){
    const source=redo?future:stack;
    const i=latest(source);
    if(i<0){if(i===-2)toast('请先处理另一项目中较新的操作');return}
    const step=source[i];
    if(step.vaultChange&&!authorized){
      vaultAccess.run(()=>{if(source[latest(source)]===step)perform(redo,true)});
      return;
    }
    source.splice(i,1);
    hideToast();closeMenu();selected=null;
    if(redo){
      if(!step.apply()){future.length=0;toast('内容已变化，无法重做');return}
      delete step.apply;
      stack.push(step);
      folded=positions.foldsFor(current());
      if(draftEditor&&draftEditor.state.doc.toString()!==db.documentDraft)
        draftEditor.dispatch({changes:{from:0,to:draftEditor.state.doc.length,insert:db.documentDraft}});
      desktopApp.persist();render();
    }else{
      const diff=captureUndoChanges(step);
      step.undo();
      step.apply=diff();
      future.push(step);
    }
    const action=step.message.replace(/^已/,'').replace(/^保存修改$/,'编辑').replace(/^移到回收站$/,'删除');
    toast((redo?'已重做 · ':'已撤销 · ')+action);
  }
  function forgetVault(){
    future.length=0;
    for(let i=stack.length-1;i>=0;i--){
      const step=stack[i];
      if(!step.vaultChange)continue;
      if(!step.keepNonVault?.())stack.splice(i,1);
      else step.vaultChange=false;
    }
  }
  return {
    record,undo:()=>perform(false),redo:()=>perform(true),forgetVault,
    invalidateRedo(){future.length=0},
    get canRedo(){return latest(future)>=0},
    get canUndoClear(){return stack[latest(stack)]?.action==='emptyTrash'},
    reset(sameFile){if(!sameFile)stack.length=future.length=0}
  };
})();
