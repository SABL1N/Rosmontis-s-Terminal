'use strict';

// 分组只属于当前项目。未分组是固定落点，不存入可排序的分组数组。
const taskGroups=(()=>{
  const colors=['红','橙','黄','绿','蓝','紫','粉','青','棕','灰'];
  const find=(p,id)=>p.taskGroups.find(group=>group.id===id);

  // 名称和快捷前缀都是输入语法。修改它们时保留已识别的目标和正文，
  // 避免把原来普通的文字突然吃成前缀，撤销时也只处理当下的草稿。
  function changeGroups(p,change,removedId){
    const before=parseDraft(p);
    change();
    if(p.target===removedId)p.target='inbox';
    const target=before.priority===removedId?'inbox':before.priority;
    const after=parseDraft(p);
    if(after.priority!==target||after.text!==before.text){
      p.target=target;
      setDraft(p,before.text);
    }
  }

  function create(p,group){
    changeGroups(p,()=>{
      if(group.name)p.taskGroups.push(group);
      else ensureTaskLevel(p,group.id);
    });
    commitChange('已创建分组',()=>{
      const index=p.taskGroups.findIndex(g=>g.id===group.id);
      if(index<0)return;
      changeGroups(p,()=>p.taskGroups.splice(index,1),group.id);
      folded.delete(group.id);
    });
    $('#list [data-group="'+group.id+'"] .groupHeader')?.scrollIntoView({block:'nearest'});
  }

  function update(p,group,changes){
    if(group.name===changes.name&&group.color===changes.color&&group.prefix===changes.prefix)return;
    const previous={...group};
    const apply=values=>changeGroups(p,()=>Object.assign(group,values));
    apply(changes);
    commitChange('已更新分组',()=>apply(previous));
  }

  // 快速输入可能在两次操作间插入新的 Pn。按原前邻定位，避免旧下标漂移。
  function restoreGroup(groups,group,previous){
    const indexNow=groups.findIndex(g=>g.id===group.id);
    if(indexNow>=0)groups.splice(indexNow,1);
    let index=previous?groups.findIndex(g=>g.id===previous)+1:0;
    if(!group.name){
      groups.forEach((g,i)=>{
        if(!g.name)index=g.id<group.id?Math.max(index,i+1):Math.min(index,i);
      });
    }
    groups.splice(index,0,group);
  }

  function remove(p,group){
    const id=group.id;
    ask('删除分组？','「'+titleOf(id)+'」中的任务将移到「未分组」，任务状态不变。','删除分组',()=>{
      const index=p.taskGroups.indexOf(group);
      if(index<0)return;
      const previous=p.taskGroups[index-1]?.id;
      const affected=p.items.filter(t=>t.priority===id);
      for(const t of db.trash){
        if(t.kind==='item'&&t.projectId===p.id&&t.value.priority===id)affected.push(t.value);
      }
      for(const t of affected)t.priority='inbox';
      const draft=parseDraft(p),target=p.target;
      changeGroups(p,()=>p.taskGroups.splice(index,1),id);
      const ungroupedDraft=p.draft;
      const closed=folded.delete(id);
      if(affected.length)folded.delete('inbox');
      commitChange('已删除分组',()=>{
        const restoreTarget=draft.priority===id&&p.target==='inbox'&&p.draft===ungroupedDraft;
        changeGroups(p,()=>restoreGroup(p.taskGroups,group,previous));
        if(restoreTarget){
          p.target=target;
          setDraft(p,draft.text,draft.prefix);
        }
        if(closed)folded.add(id);
        for(const t of affected)t.priority=id;
      });
    },true);
  }

  function edit(id){
    const p=current(),group=find(p,id);
    if(id&&!group)return;
    if(group&&!group.name){remove(p,group);return}
    let color=group?.color||'P4';
    const swatches=colors.map((name,i)=>
      `<button type="button" data-color="P${i}" data-tip aria-label="${name}色" style="${priorityStyle('P'+i)}">${icon('tick','sm')}</button>`
    ).join('');
    const fixed=group?'':colors.map((_,i)=>{
      const key='P'+i,exists=!!find(p,key);
      return `<button type="button" class="pChoice" data-task-level="${key}" style="${priorityStyle(key)}"
        ${exists?'disabled data-tip="已创建"':''}>${key}${exists?icon('tick','xs'):''}</button>`;
    }).join('');
    showDialog(group?'编辑分组':'新建分组',`
      <form id="taskGroupForm" autocomplete="off">
        ${group?'':`<div class="taskGroupModes" role="group" aria-label="分组类型">
          <button type="button" data-group-mode="custom">自定义</button>
          <button type="button" data-group-mode="priority">优先级</button>
        </div>`}
        <div id="taskGroupFields">
          <label>分组名称<input id="taskGroupName" class="field" maxlength="32"></label>
          <label>快捷前缀<input id="taskGroupPrefix" class="field" maxlength="16" placeholder="可选" spellcheck="false"></label>
          <div class="taskGroupColors" role="group" aria-label="分组颜色">${swatches}</div>
        </div>
        ${group?'':`<div id="taskGroupLevels" role="group" aria-label="优先级" hidden>${fixed}</div>`}
        <div class="actions">
          ${group?'<button type="button" class="link red" id="removeTaskGroup">删除分组</button>':''}
          <button type="submit" class="btn primary" id="saveTaskGroup">${group?'保存':'创建'}</button>
        </div>
      </form>`,'taskGroupDialog');
    const form=$('#taskGroupForm'),name=$('#taskGroupName'),prefix=$('#taskGroupPrefix');
    const fields=$('#taskGroupFields'),options=$('#taskGroupLevels'),save=$('#saveTaskGroup');
    const modes=all('[data-group-mode]'),levels=all('[data-task-level]'),choices=all('#taskGroupFields [data-color]');
    let fixedMode=false,level='';
    if(group){
      name.value=group.name;
      prefix.value=group.prefix;
      $('#removeTaskGroup').onclick=()=>remove(p,group);
    }
    function renderChoices(){
      hideToast();
      const typed=!group&&/^p\d$/i.test(name.value.trim())?name.value.trim().toUpperCase():'';
      for(const button of modes)button.setAttribute('aria-pressed',String(fixedMode===(button.dataset.groupMode==='priority')));
      for(const button of levels)button.setAttribute('aria-pressed',String(button.dataset.taskLevel===level));
      for(const button of choices){
        button.disabled=!!typed;
        button.setAttribute('aria-pressed',String(button.dataset.color===(typed||color)));
      }
      prefix.disabled=!!typed;
      fields.hidden=fixedMode;
      if(options)options.hidden=!fixedMode;
      save.disabled=fixedMode?!level:!name.value.trim();
    }
    for(const button of modes)button.onclick=()=>{
      fixedMode=button.dataset.groupMode==='priority';
      renderChoices();
      if(!fixedMode)name.focus();
    };
    for(const button of levels)button.onclick=()=>{level=button.dataset.taskLevel;renderChoices()};
    for(const button of choices)button.onclick=()=>{color=button.dataset.color;renderChoices()};
    form.oninput=renderChoices;
    form.onkeydown=e=>{
      if(e.isComposing||e.keyCode===229)return;
      if(e.key==='Tab'&&!fixedMode&&!prefix.disabled){
        e.preventDefault();
        (e.target===name?prefix:name).focus();
      }
    };
    form.onsubmit=e=>{
      e.preventDefault();
      if(save.disabled)return;
      const title=fixedMode?level:name.value.trim();
      if(!group&&/^p\d$/i.test(title)){
        const key=title.toUpperCase();
        if(find(p,key)){toast('分组已存在');name.focus();return}
        modal.close();
        create(p,{id:key});
        return;
      }
      const values={id:group?.id||'g-'+uid(),name:title,color,prefix:prefix.value.trim()};
      const error=taskGroupError(p,values);
      if(error){toast(error);return}
      modal.close();
      if(group)update(p,group,values);
      else create(p,values);
    };
    renderChoices();name.focus();name.select();
  }

  function reorder(id,target,before){
    const p=current(),groups=p.taskGroups,group=find(p,id);
    if(!group?.name||id===target)return;
    const last=target==='inbox';
    const anchor=last?groups.at(-1):find(p,target);
    if(!anchor)return;
    const previous=groups[groups.indexOf(group)-1]?.id;
    const moved=before&&!last?moveInList(groups,group,anchor):moveInList(groups,group,null,anchor);
    if(moved)commitChange('已调整分组顺序',()=>restoreGroup(groups,group,previous));
  }
  function swap(from,to){
    if(view!=='pool'||listing.query||selected||projectScope||from===to||
        !taskLevelPattern.test(from)||!taskLevelPattern.test(to))return;
    // 使用完整待办分组，包含已折叠和屏幕外的行，保留记录顺序及其他状态的优先级。
    const rows=id=>listing.groups.find(g=>g.key===id)?.rows;
    const a=rows(from),b=rows(to);
    if(!a||!b||(!a.length&&!b.length))return;
    function assign(first,second){
      for(const item of a)item.priority=first;
      for(const item of b)item.priority=second;
    }
    assign(to,from);
    commitChange('已交换 '+from+' 和 '+to+' 的待办',()=>assign(from,to));
  }
  return {edit,reorder,swap};
})();
