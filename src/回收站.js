'use strict';

// 回收站属于整个数据文件。原对象只在原列表和回收站中的一处保存。
const recycleBin=(()=>{
  const sameList=(a,b)=>a.kind===b.kind&&a.projectId===b.projectId;
  function source(t){
    if(t.kind==='prompt')return db.prompts;
    if(t.kind==='credential')return db.credentials;
    if(t.kind==='project')return db.projects;
    return db.projects.find(p=>p.id===t.projectId).items;
  }

  // 依次换算原列表下标。只排序一次，批量回收时已删除的位置也要算在内。
  function originalPositions(target){
    const gaps=db.trash.filter(t=>sameList(t,target)).map(t=>t.index).sort((a,b)=>a-b);
    let offset=0;
    return index=>{
      while(offset<gaps.length&&gaps[offset]<=index+offset)offset++;
      return index+offset;
    };
  }
  function move(kind,value){
    const t={kind,value,removedAt:Date.now()};
    if(kind==='item')t.projectId=db.activeId;
    const list=source(t),index=list.indexOf(value);
    if(index<0)return;
    t.index=originalPositions(t)(index);
    list.splice(index,1);
    db.trash.unshift(t);
    if(kind==='project'){
      switchProject(db.projects[0].id);
      undoHistory.record('项目已移到回收站',()=>{if(putBack(t))switchProject(value.id)},
        {shared:true,owners:[value.id],trashChange:true});
    }else{
      commitChange('已移到回收站',()=>putBack(t),{vaultChange:kind==='credential',trashChange:true});
    }
  }

  function completed(){
    if(view!=='archive'||selected||listing.query||projectScope)return;
    moveMany({kind:'item',projectId:current().id},value=>value.state==='archive','完成任务');
  }

  function moveSelected(entries){
    const picked=new Set(entries);
    if(isPromptView())moveMany({kind:'prompt'},value=>picked.has(value),'文本');
    else moveMany({kind:'item',projectId:current().id},value=>picked.has(value),'任务');
  }

  function moveMany(target,include,label){
    const items=source(target);
    const template={...target,removedAt:Date.now()};
    const position=originalPositions(template),removed=[],destinations=[];
    let kept=0;
    for(let i=0;i<items.length;i++){
      const value=items[i];
      if(include(value)){
        destinations.push(i);
        removed.push({...template,index:position(i),value});
      }else items[kept++]=value;
    }
    if(!removed.length)return;
    items.length=kept;
    db.trash=removed.slice().sort((a,b)=>b.value.updatedAt-a.value.updatedAt).concat(db.trash);
    commitChange('已回收 '+removed.length+' 条'+label,()=>{
      const records=new Set(removed);
      db.trash=db.trash.filter(t=>!records.has(t));
      // 原位回填，保留之前拖动排序的撤销操作所引用的数组。
      let read=items.length-1,index=removed.length-1;
      for(let write=items.length+removed.length-1;write>=0;write--){
        items[write]=write===destinations[index]?removed[index--].value:items[read--];
      }
    },{trashChange:true});
  }
  function remove(kind,value){
    if(kind==='project'){
      if(db.projects.length<2)return;
      ask('将项目移到回收站？',`「${value.name}」的 ${value.items.length} 条记录${value.draft?'和未提交的待办':''}会一起移入。`,'移入',()=>move(kind,value),true);
      return;
    }
    const title=kind==='credential'?vault.info(value).title:value.title??value.text.trim().replace(/\s+/g,' ');
    ask('移到回收站？',title,'移入',()=>move(kind,value),true,'deleteDialog');
  }

  // 同时返回逆操作，撤销还原时连同删除时间、原顺序一起恢复。
  function putBack(t){
    const trashIndex=db.trash.indexOf(t);
    if(trashIndex<0)return;
    const list=source(t),value=t.value;
    if(t.kind==='prompt')textGroups.expand(value.groupId);
    if(t.kind==='item'){
      const project=db.projects.find(p=>p.id===t.projectId);
      ensureTaskLevel(project,value.priority);
      if(project.id===db.activeId)folded.delete(value.priority);
    }
    let gaps=0;
    for(const other of db.trash)if(sameList(t,other)&&other.index<t.index)gaps++;
    const name=value.name;
    const draft=value.documentDraft;
    let undoDraft;
    if(t.kind==='project'){
      value.name=uniqueProjectName(name,new Set(db.projects.map(p=>p.name)));
      if(draft){
        undoDraft=appendDocumentDraft(documentSuffix(db.documentDraft,draft));
        delete value.documentDraft;
      }
    }
    db.trash.splice(trashIndex,1);
    list.splice(Math.max(0,t.index-gaps),0,value);
    return ()=>{
      const index=list.indexOf(value);
      if(index<0)return;
      list.splice(index,1);
      if(t.kind==='project')value.name=name;
      if(draft){undoDraft?.();value.documentDraft=draft}
      db.trash.splice(trashIndex,0,t);
    };
  }

  function restore(t){
    const parent=t.kind==='item'&&db.trash.find(other=>other.kind==='project'&&other.value.id===t.projectId);
    function apply(){
      const undoParent=parent&&putBack(parent);
      const undo=putBack(t);
      if(!undo){undoParent?.();return}
      const message=t.kind==='project'?'已还原项目「'+t.value.name+'」':
        t.kind==='credential'?'已还原到账密存储':t.kind==='prompt'?'已还原到'+titleOf('prompts'):'已还原到「'+db.projects.find(p=>p.id===t.projectId).name+'」';
      const owner=t.kind==='item'?t.projectId:t.kind==='project'?t.value.id:null;
      commitChange(message,()=>{undo();if(undoParent)undoParent()},{
        vaultChange:t.kind==='credential',trashChange:true,shared:true,owners:owner?[owner]:undefined
      });
    }
    if(t.kind==='credential'){vaultAccess.run(apply);return}
    if(!parent){apply();return}
    ask('同时还原所属项目？',`「${parent.value.name}」也在回收站中。还原这条记录时会一起还原该项目。`,'一起还原',apply);
  }

  function empty(){
    if(!db.trash.length||listing.query)return;
    if(db.trash.some(t=>t.kind==='credential'))return vaultAccess.run(confirmEmpty);
    confirmEmpty();
  }
  function confirmEmpty(){
    ask('清空回收站？',`将彻底删除全部 ${db.trash.length} 项内容。退出程序或撤销记录失效后无法恢复。`,'清空',()=>{
      let cleared=db.trash;
      db.trash=[];
      // 快照只由本次撤销操作持有，绝不写入数据文件或新备份。
      commitChange('回收站已清空',()=>{
        // 清空之后可能已切换项目并删除分类，此时撤销清空仍然有效。
        const groups=new Set(db.credentialGroups.map(g=>g.id));
        const texts=new Set(db.textGroups.map(g=>g.id));
        const owners=new Map(db.projects.map(p=>[p.id,p]));
        for(const t of db.trash)if(t.kind==='project')owners.set(t.value.id,t.value);
        for(const t of cleared)if(t.kind==='project')owners.set(t.value.id,t.value);
        for(const {kind,value,projectId} of cleared){
          if(kind==='credential'&&!groups.has(value.groupId))delete value.groupId;
          if(kind==='prompt'&&!texts.has(value.groupId))delete value.groupId;
          if(kind==='item'&&value.priority.startsWith('g-')&&
             !owners.get(projectId)?.taskGroups.some(g=>g.id===value.priority))value.priority='inbox';
        }
        for(const entry of cleared)db.trash.push(entry);
      },{
        action:'emptyTrash',
        vaultChange:cleared.some(t=>t.kind==='credential'),
        keepNonVault(){
          cleared=cleared.filter(t=>t.kind!=='credential');
          return cleared.length>0;
        }
      });
    },true);
  }

  function origin(t){
    if(t.kind==='project')return '项目';
    if(t.kind==='prompt')return '文本';
    if(t.kind==='credential')return '账密';
    return listing.names.get(t.projectId);
  }

  function row(t){
    const {value}=t;
    return `<div class="entry" data-id="${value.id}">
      <button class="trashInfo" data-act="inspect">
        <span class="origin truncate">${esc(origin(t))}</span><span class="clip">${t.kind==='credential'?previewText(vault.info(value).title):entryText(value)}</span>
      </button>
      ${entryAction('recover','还原','restore')}
    </div>`;
  }

  function markup(rowMarkup){
    const {rows,query,count}=listing;
    if(!count){
      const undo=undoHistory.canUndoClear;
      return `<div id="empty" role="status"><strong>${query?'回收站中没有匹配的内容':'回收站为空'}</strong>
        ${query?'<button class="link" data-act="exitSearch">清空搜索</button>':
          undo?'<button class="link" data-act="undoClear">撤销清空</button>':''}</div>`;
    }
    return `<section class="group">
      <div class="resultBar"><span>${query?'匹配 '+count+' 项':'全部项目 · '+count+' 项'}</span>
        ${query?'':'<button class="link red" data-act="emptyTrash">清空回收站</button>'}
      </div>
      ${rowMarkup(rows,row)}
    </section>`;
  }

  function open(id,action){
    const t=db.trash.find(entry=>entry.value.id===id);
    if(!t)return;
    if(action==='recover'){restore(t);return}
    const {kind,value}=t,project=kind==='project';
    const credential=kind==='credential'?vault.info(value):null;
    const title=project?value.name:credential?.title||value.title||'已删除的记录';
    const owner=kind==='item'&&(db.projects.find(p=>p.id===t.projectId)||
      db.trash.find(entry=>entry.kind==='project'&&entry.value.id===t.projectId)?.value);
    const info=kind==='item'?[origin(t),titleOf(taskView(value.state)),titleOf(value.priority,owner)]:
      [project?'项目':credential?'账密':titleOf('prompts')];
    const date=new Date(t.removedAt);
    const time=date.toLocaleString('zh-CN',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
    const body=project?[`${value.items.length} 条记录`,value.draft&&'未提交的待办',value.documentDraft&&titleOf('draft')].filter(Boolean).join('、'):value.text;
    showDialog(title,`<div class="trashMeta">${esc(info.join(' · '))}</div>
      ${credential&&!credential.account?'':`<div class="dialogBody">${esc(credential?credential.account:body)}</div>`}
      <div class="actions"><span class="trashTime">${esc(time)} 删除</span>
        <button class="btn primary" id="recoverEntry">${icon('restore','sm')}还原</button>
      </div>`,'trashDialog');
    $('#recoverEntry').onclick=()=>{modal.close();restore(t)};
  }

  return {remove,completed,moveSelected,open,empty,markup};
})();
