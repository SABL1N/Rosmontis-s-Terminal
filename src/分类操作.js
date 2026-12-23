'use strict';

// 分类本身按数组顺序展示，条目只存分类 ID。未分类固定在最后，空 ID 只用于界面和折叠状态。
// 两个页面共用排序、筛选后的展示和删除还原规则，分类名的读写和撤销策略由各页面提供。
function createGroupManager({kind,groupsKey,itemsKey,foldKey,readName,createGroup,commit}){
  const isText=kind==='prompt';
  const label=isText?'文本':'账密';
  const groups=()=>db[groupsKey];
  const find=id=>groups().find(g=>g.id===id);
  const title=g=>g?readName(g):'未分类';
  const folded=()=>new Set(db[foldKey]);
  function setFolded(ids){
    if(ids.size&&groups().length)db[foldKey]=[...ids];
    else delete db[foldKey];
  }
  function foldLabel(ids){
    return ids.size===groups().length+1?'全部展开':'全部折叠';
  }
  function fold(id){
    const ids=folded();
    if(id===undefined){
      if(ids.size===groups().length+1)ids.clear();
      else{
        for(const g of groups())ids.add(g.id);
        ids.add('');
      }
    }else if(!ids.delete(id))ids.add(id);
    setFolded(ids);
    desktopApp.persist();
    if(id===undefined)renderList();
    else{
      const toggle=list.querySelector('[data-act="foldGroups"],[data-act="foldTextGroups"]');
      if(toggle)toggle.textContent=foldLabel(ids);
    }
  }
  function expand(id){
    const ids=folded();
    ids.delete(id||'');
    setFolded(ids);
  }
  function select(id){
    if(!groups().length)return '';
    const options=[...groups(),null].map(g=>{
      const value=g?.id||'';
      return `<option value="${value}"${id===value?' selected':''}>${esc(title(g))}</option>`;
    });
    return `<label class="groupChoice">分类<select class="field" id="${isText?'textGroup':'credGroup'}">${options.join('')}</select></label>`;
  }

  function markup(renderRows){
    const {query,count,groups:sections}=listing;
    const readOnly=!!query||!!selected;
    const sectionClass=isText?'prompts':'credentials';
    const headerClass=isText?'textHeader':'vaultHeader';
    const sort=isText?`<button class="icon" data-act="sortTexts" aria-pressed="${!!db.recentPrompts}" aria-label="${db.recentPrompts?'恢复手动排序':'按最近使用排序'}">${icon('time','sm')}</button>`:'';
    const actions=`${sort}<button class="link" data-act="${isText?'newTextGroup':'newGroup'}">${icon('folder','sm')}新建分类</button>
      <button class="link" data-act="${isText?'newPrompt':'newCredential'}">${icon('plus','sm')}${isText?'新建文本':'添加账密'}</button>`;
    const result=`<span>匹配 ${count} 条</span>`;
    if(query&&!count)return `<div id="empty" role="status"><strong>没有匹配的${label}</strong>
      <button class="link" data-act="exitSearch">清空搜索</button></div>`;
    if(!groups().length){
      const bar=query?result:selected?'<span>所有项目共用</span>':actions;
      return `<section class="group ${sectionClass}"><div class="resultBar">${bar}</div>
        ${count?renderRows(sections[0].rows):`<div class="vaultEmpty" role="status">暂无${label}</div>`}</section>`;
    }
    const closed=folded();
    const toggle=foldLabel(closed);
    const tools=readOnly?(query?result:''):`<button class="link" data-act="${isText?'foldTextGroups':'foldGroups'}">${toggle}</button>`+actions;
    const bar=tools?`<div class="${isText?'textTools':'vaultTools'}">${tools}</div>`:'';
    return bar+sections.map(({key,name,rows})=>{
      const open=readOnly||!closed.has(key);
      const caption=`<bdi class="truncate" data-tip="${esc(name)}">${previewText(name)}</bdi><span class="num">${rows.length}</span>`;
      const sortable=!readOnly&&key&&groups().length>1;
      const head=readOnly?`<div class="fold">${caption}</div>`:
        `<button class="fold" data-act="${isText?'foldTextGroup':'foldGroup'}" aria-expanded="${open}">${icon('down','sm')}${caption}</button>
         ${key?entryAction(isText?'editTextGroup':'editGroup','编辑分类','edit'):''}${entryAction(isText?'newPrompt':'addInGroup','添加'+label,'plus')}`;
      return `<section class="group ${sectionClass}" data-group="${key}">
        <div class="groupHeader ${headerClass}${sortable?' movable':''}">${head}</div>
        ${open?renderRows(rows):''}</section>`;
    }).join('');
  }

  function remove(group){
    ask('删除分类？',label+'会保留并移到「未分类」。','删除分类',()=>{
      const list=groups(),index=list.indexOf(group);
      if(index<0)return;
      const affected=db[itemsKey].filter(item=>item.groupId===group.id);
      for(const t of db.trash){
        if(t.kind===kind&&t.value.groupId===group.id)affected.push(t.value);
      }
      for(const t of affected)delete t.groupId;
      const ids=folded();
      const wasClosed=ids.delete(group.id);
      const restoreDefault=(list.length===1||affected.length>0)&&ids.delete('');
      list.splice(index,1);
      setFolded(ids);
      commit('已删除分类',()=>{
        list.splice(index,0,group);
        const restored=folded();
        if(wasClosed)restored.add(group.id);
        if(restoreDefault)restored.add('');
        setFolded(restored);
        for(const t of affected)t.groupId=group.id;
      });
    },true);
  }
  function edit(id){
    const group=find(id);
    showDialog(group?'编辑分类':'新建分类',`<input id="groupName" class="field" aria-label="分类名称" placeholder="分类名称" autocomplete="off" maxlength="60">
      <div class="actions">${group?'<button class="link red" id="removeGroup">删除分类</button>':''}
        <button class="btn primary" id="saveGroup">${group?'保存':'创建'}</button></div>`);
    const input=$('#groupName'),save=$('#saveGroup');
    if(group){
      input.value=title(group);
      $('#removeGroup').onclick=()=>remove(group);
    }
    input.focus();input.select();
    input.oninput=hideToast;
    input.onkeydown=e=>{
      if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();save.click()}
    };
    save.onclick=async()=>{
      const name=input.value.trim();
      const key=name.toLowerCase();
      if(!name||name===title(null)||groups().some(g=>g!==group&&title(g).toLowerCase()===key)){
        toast(name?'分类名称已存在':'请填写分类名称');input.focus();return;
      }
      if(group&&name===title(group)){modal.close();return}
      input.disabled=save.disabled=true;
      if(group)$('#removeGroup').disabled=true;
      let entry;
      try{entry=await createGroup(group?.id||uid(),name)}
      catch{
        if(!save.isConnected||!modal.open)return;
        input.disabled=save.disabled=false;
        if(group)$('#removeGroup').disabled=false;
        toast('无法保存分类，请重试');input.focus();return;
      }
      if(!save.isConnected||!modal.open)return;
      modal.close();
      const list=groups();
      if(group){
        const index=list.indexOf(group);
        list[index]=entry;
        commit('已重命名分类',()=>{list[index]=group});
      }else{
        list.unshift(entry);
        commit('已创建分类',()=>{
          list.shift();
          expand(entry.id);
        });
        main.scrollTop=0;
      }
    };
  }

  // 只修改顺序和归属，返回恢复函数。编辑内容并换分类时由调用方合成一次撤销。
  function relocate(item,groupId='',before,after){
    const items=db[itemsKey],old=item.groupId||'';
    if(groupId&&!find(groupId))return;
    if(!before&&!after){
      before=items.find(t=>(t.groupId||'')===groupId);
      if(before===item)return;
    }
    const undoOrder=moveInList(items,item,before,after);
    if(groupId===old&&!undoOrder)return;
    function assign(id){
      if(id)item.groupId=id;
      else delete item.groupId;
      expand(id);
    }
    const updatedAt=item.updatedAt;
    assign(groupId);
    if(isText)item.updatedAt=Date.now();
    return ()=>{
      undoOrder?.();
      assign(old);
      if(isText)item.updatedAt=updatedAt;
    };
  }
  function move(item,groupId='',before,after){
    const changed=groupId!==(item.groupId||'');
    const undo=relocate(item,groupId,before,after);
    if(!undo)return;
    commit(changed?'已移动'+label:'已调整顺序',undo);
  }
  function reorder(id,target,before){
    const anchor=find(target);
    if(!anchor)return;
    const undo=moveInList(groups(),find(id),before?anchor:null,before?null:anchor);
    if(undo)commit('已调整分类顺序',undo);
  }
  return {title,markup,select,fold,expand,edit,move,relocate,reorder};
}
