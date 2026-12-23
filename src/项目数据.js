'use strict';

// 主题和导入预览共享一套可选值，读取备份时复用同样的校验。
const figureOptions = (() => {
  const skins = Object.freeze({ collab: '联动皮', school: '校服', casual: '常服' });
  const rates = Object.freeze([30, 60, 90, 120]);
  const sizes = Object.freeze({
    54: { label: '小', preview: 46 },
    72: { label: '中', preview: 58 },
    92: { label: '大', preview: 70 },
  });
  const local = id => typeof id === 'string' && /^m[0-9a-f]{32}$/.test(id);
  const validSkin = id => typeof id === 'string' && (Object.hasOwn(skins, id) || local(id));
  const validSize = value => Number.isInteger(value) && Object.hasOwn(sizes, value);
  return Object.freeze({ skins, sizes, rates, local, validSkin, validSize });
})();


// 仅处理项目和记录数据，不依赖界面或桌面接口。
const levels = ['inbox', ...Array.from({length:10},(_,i)=>'P'+i)];
// JSON 中 open、done、archive 分别对应全部待办、正在进行、任务完成。
const stateOrder = ['open','done','archive'];
const taskView = state => state==='open'?'pool':state;
const taskViews = stateOrder.map(taskView);
const uid = () => crypto.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
const project = name => ({id:uid(), name, draft:'', target:'inbox', taskGroups:[], items:[]});
const draftSeparator='\n\n---\n\n';

// 未分组不入库，展示时固定在末尾。只在第一个更大的 Pn 前插入，不重排已有自定义组。
const taskLevelPattern=/^P[0-9]$/;
const taskNameLimit=32;
function ensureTaskLevel(p,id){
  if(typeof id!=='string'||!taskLevelPattern.test(id))return false;
  const groups=p.taskGroups ??= [];
  const index=groups.findIndex(g=>taskLevelPattern.test(g.id)&&g.id>=id);
  if(index<0)groups.push({id});
  else if(groups[index].id===id)return false;
  else groups.splice(index,0,{id});
  return true;
}

function addTaskKeywords(used,group){
  if(group.name)used.add(group.name.trim().toLowerCase());
  if(group.prefix)used.add(group.prefix.trim().toLowerCase());
}
function checkTaskGroup(group,used){
  const name=group.name.trim(),prefix=(group.prefix||'').trim();
  if(!name)return '请填写分组名称';
  if(name.length>taskNameLimit||/[\r\n\u0085\u2028\u2029]/.test(name))return '分组名称限 '+taskNameLimit+' 个字符，不能换行';
  if(prefix.length>16||/[\s\u0085]/.test(prefix))return '快捷前缀限 16 个字符，不能包含空格';
  if(!taskLevelPattern.test(group.color))return '请选择分组颜色';
  for(const word of [name,prefix]){
    if(/^p[0-9]$/i.test(word)||word==='未分组')return '请避开 P0～P9 和「未分组」';
    if(used.has(word.toLowerCase()))return '分组名称或快捷前缀已被使用';
  }
  return '';
}
function taskGroupError(p,group){
  const used=new Set();
  for(const g of p.taskGroups)if(g.id!==group.id)addTaskKeywords(used,g);
  return checkTaskGroup(group,used);
}

// 保留前缀原文（大小写和分隔符），多个名称共享开头时取完整匹配最长的一项。
function matchTaskPrefix(p,text){
  const level=/^p[0-9][\t \u3000]/i.exec(text);
  if(!/[\t \u3000]/.test(text.slice(0,taskNameLimit+1)))return null;
  let match=level?{priority:text.slice(0,2).toUpperCase(),prefix:level[0]}:null;
  for(const group of p.taskGroups||[]){
    if(!group.name)continue;
    for(const word of [group.name,group.prefix]){
      if(!word||word.length>=text.length||(match&&match.prefix.length>word.length))continue;
      if(!/[\t \u3000]/.test(text[word.length]))continue;
      if(text.slice(0,word.length).toLowerCase()===word.toLowerCase())
        match={priority:group.id,prefix:text.slice(0,word.length+1)};
    }
  }
  return match;
}
function parseDraft(p){
  const match=!p.literalPrefix&&matchTaskPrefix(p,p.draft);
  if(!match)return {priority:p.target,text:p.draft,prefix:''};
  return {...match,text:p.draft.slice(match.prefix.length)};
}
function setDraft(p,body,prefix=''){
  p.draft=prefix+body;
  const match=matchTaskPrefix(p,p.draft);
  if(prefix&&match?.prefix!==prefix){
    // 例如已选中「Work」，再输入「plan 」时不能改投「Work plan」或吞掉正文。
    p.target=matchTaskPrefix(p,prefix)?.priority??p.target;
    return setDraft(p,body);
  }
  if(!prefix&&match)p.literalPrefix=true;
  else delete p.literalPrefix;
  return prefix?match.priority:p.target;
}
function restoreDraft(p,item){
  // 两条内容共用一个输入框。手选分组的后续草稿附上分组名，不把内部 ID 写到正文。
  const next=parseDraft(p);
  const name=p.taskGroups?.find(g=>g.id===next.priority)?.name||next.priority;
  const prefix=next.prefix||(next.priority==='inbox'?'':name+' ');
  ensureTaskLevel(p,item.priority);
  setDraft(p,item.text+(p.draft?'\n'+prefix+next.text:''));
  p.target=item.priority;
}

// 导入另一份文件时，只追加尚未合并的文档，不覆盖正在编辑的内容。
function documentSuffix(existing,incoming){
  if(!incoming||existing===incoming)return '';
  if(!existing)return incoming;
  const sep=draftSeparator;
  return (sep+existing+sep).includes(sep+incoming+sep)?'':sep+incoming;
}

function newEntry(text) {
  const now = Date.now();
  return {id:uid(), text, createdAt:now, updatedAt:now};
}
function newItem(text, priority) {
  return {...newEntry(text), priority, state:'open'};
}
function newPrompt(title, text, groupId) {
  const entry={...newEntry(text), title};
  if(groupId)entry.groupId=groupId;
  return entry;
}

function initial() {
  const p = project('默认项目');
  return {format:'shinian', version:1, activeId:p.id, projects:[p], prompts:[], textGroups:[],
    trash:[], documentDraft:'', credentialGroups:[], credentials:[]};
}

// 打开文件和导入备份共用同一套校验。完整读取成功后才能替换当前数据。
function parse(raw) {
  const data = JSON.parse(raw.replace(/^\uFEFF/, ''));
  const ids = new Set();
  const groupsByProject = new Map();
  const textGroupIds = new Set();
  const groupIds = new Set();
  function valid(ok) {
    if (!ok) throw Error('格式错误');
  }
  function checkedId(id) {
    valid(typeof id === 'string' && /^[\w-]{1,120}$/.test(id) && !ids.has(id));
    ids.add(id);
    return id;
  }
  function readTextGroups(groups=[]){
    valid(Array.isArray(groups));
    const names=new Set(['未分类']);
    return groups.map(g=>{
      valid(typeof g?.name==='string'&&!/[\r\n]/.test(g.name));
      const name=g.name.trim(), key=name.toLowerCase();
      valid(name&&!names.has(key));
      names.add(key);
      const id=checkedId(g.id);
      textGroupIds.add(id);
      return {id,name};
    });
  }
  function readFolded(key,allowed){
    const folded=data[key];
    if(folded===undefined)return;
    valid(Array.isArray(folded)&&new Set(folded).size===folded.length);
    valid(folded.every(id=>allowed.has(id)||(id===''&&allowed.size>0)));
    if(folded.length)result[key]=folded;
  }
  function readEntry(t,prompt) {
    valid(typeof t?.text === 'string' && t.text.trim());
    valid(Number.isSafeInteger(t.createdAt) && Number.isSafeInteger(t.updatedAt));
    const entry={id:checkedId(t.id), text:t.text, createdAt:t.createdAt, updatedAt:t.updatedAt};
    if(prompt){
      valid(typeof t.title === 'string' && t.title.trim() && !/[\r\n]/.test(t.title));
      entry.title=t.title.trim();
      if(t.pinned===true)entry.pinned=true;
      if(Number.isSafeInteger(t.usedAt)&&t.usedAt>0)entry.usedAt=t.usedAt;
      if(t.groupId!==undefined){
        valid(textGroupIds.has(t.groupId));
        entry.groupId=t.groupId;
      }
    }else{
      valid(typeof t.priority==='string' && stateOrder.includes(t.state));
      entry.priority=t.priority;
      entry.state=t.state;
    }
    return entry;
  }
  function readTaskGroups(groups=[],allowed){
    valid(Array.isArray(groups));
    const used=new Set();
    let lastLevel='';
    return groups.map(g=>{
      const id=g?.id;
      valid(typeof id==='string'&&!allowed.has(id));
      allowed.add(id);
      if(taskLevelPattern.test(id)){
        valid(id>lastLevel);
        lastLevel=id;
        return {id};
      }
      valid(/^g-[A-Za-z0-9_-]{1,118}$/.test(id)&&typeof g.name==='string'&&
        typeof g.color==='string'&&(g.prefix===undefined||typeof g.prefix==='string'));
      const group={id,name:g.name.trim(),color:g.color,prefix:(g.prefix||'').trim()};
      valid(!checkTaskGroup(group,used));
      addTaskKeywords(used,group);
      return group;
    });
  }
  function readProject(p) {
    valid(typeof p?.name === 'string' && p.name.trim() && typeof p.draft === 'string');
    valid(p.documentDraft==null || typeof p.documentDraft==='string');
    const allowed=new Set(['inbox']);
    const taskGroups=readTaskGroups(p.taskGroups,allowed);
    valid((levels.includes(p.target)||allowed.has(p.target))&&Array.isArray(p.items));
    const result = {
      id:checkedId(p.id), name:p.name.trim(), draft:p.draft,
      target:p.target, taskGroups, items:p.items.map(t=>readEntry(t,false))
    };
    if (p.literalPrefix === true) result.literalPrefix = true;
    // 旧项目只补实际用到的 Pn。已建空组照常保留，回收站中的单项不触发建组。
    const used=new Set();
    for(const item of result.items)used.add(item.priority);
    if(result.draft)used.add(parseDraft(result).priority);
    for(const id of used)if(!allowed.has(id)){
      valid(ensureTaskLevel(result,id));
      allowed.add(id);
    }
    if(!allowed.has(result.target))result.target='inbox';
    groupsByProject.set(result.id,allowed);
    return result;
  }
  function readCredentialGroup(t){
    valid(typeof t?.box==='string'&&t.box.startsWith('group1:')&&t.box.length>7&&Object.keys(t).length===2);
    const id=checkedId(t.id);
    groupIds.add(id);
    return {id,box:t.box};
  }
  if(data?.vaultLock!==undefined){
    valid(typeof data.vaultLock==='string'&&data.vaultLock.startsWith('lock1:')&&data.vaultLock.length>6);
  }
  function readCredential(t){
    valid(typeof t?.box==='string'&&t.box.startsWith(data.vaultLock?'dpapi2:':'dpapi1:')&&t.box.length>7);
    const entry={id:checkedId(t.id),box:t.box};
    if(t.groupId!==undefined){
      valid(groupIds.has(t.groupId));
      entry.groupId=t.groupId;
    }
    valid(Object.keys(t).length===(t.groupId===undefined?2:3));
    return entry;
  }
  function readTrash(t) {
    valid(Number.isSafeInteger(t?.removedAt) && t.removedAt >= 0);
    valid(Number.isSafeInteger(t.index) && t.index >= 0);
    const {kind, removedAt, index, value} = t;
    valid(['item','prompt','project','credential'].includes(kind));
    const record=kind==='project'?readProject(value):kind==='credential'?readCredential(value):readEntry(value,kind==='prompt');
    const entry={kind, removedAt, index, value:record};
    // 旧文件中已删除项目的文档仅在还原时合并。
    if(kind==='project'&&value.documentDraft)entry.value.documentDraft=value.documentDraft;
    if(kind==='item')entry.projectId=t.projectId;
    return entry;
  }
  valid(data?.format === 'shinian' && data.version === 1 && Array.isArray(data.projects) && data.projects.length);
  const projects = data.projects.map(readProject);
  valid(data.documentDraft==null||typeof data.documentDraft==='string');
  // 已有的分项目文档按项目顺序合并，只有一份时原样保留。快速记录仍使用各项目的 draft。
  const drafts=new Set([data.documentDraft,...data.projects.map(p=>p.documentDraft)].filter(Boolean));
  valid(groupsByProject.has(data.activeId));
  valid(Array.isArray(data.trash) && Array.isArray(data.prompts));
  valid(data.credentialGroups===undefined||Array.isArray(data.credentialGroups));
  valid(data.credentials===undefined||Array.isArray(data.credentials));
  const textGroups=readTextGroups(data.textGroups);
  const credentialGroups=(data.credentialGroups||[]).map(readCredentialGroup);
  const result={format:data.format, version:data.version, activeId:data.activeId, projects, textGroups, credentialGroups,
    prompts:data.prompts.map(t=>readEntry(t,true)), trash:data.trash.map(readTrash),
    credentials:(data.credentials||[]).map(readCredential),
    documentDraft:[...drafts].join(draftSeparator)};
  if(data.vaultLock)result.vaultLock=data.vaultLock;
  readFolded('foldedTextGroups',textGroupIds);
  readFolded('foldedCredentialGroups',groupIds);
  // 先读完回收站，记录所属的项目也可能已被删除，且排在此记录之后。
  for (const t of result.trash) if (t.kind === 'item') {
    const allowed=groupsByProject.get(t.projectId);
    valid(allowed&&(allowed.has(t.value.priority)||taskLevelPattern.test(t.value.priority)));
  }
  const overrides=shortcuts.read(data.shortcuts);
  if(Object.keys(overrides).length)result.shortcuts=overrides;
  if(appearance.valid(data.theme))result.theme=data.theme;
  if (figureOptions.validSize(data.dragonSize)) result.dragonSize = data.dragonSize;
  if (figureOptions.rates.includes(data.dragonFPS)) result.dragonFPS = data.dragonFPS;
  if (data.dragonMotion === false) result.dragonMotion=false;
  if (data.dockStyle === 'peek') result.dockStyle = 'peek';
  if (figureOptions.validSkin(data.dockSkin) && data.dockSkin !== 'collab') result.dockSkin = data.dockSkin;
  if (figureOptions.validSize(data.dockSize)) result.dockSize = data.dockSize;
  if (figureOptions.rates.includes(data.dockFPS)) result.dockFPS = data.dockFPS;
  if (data.dockStats === true) result.dockStats = true;
  if(data.dockMotion===false)result.dockMotion=false;
  if(data.dynamicTheme===true)result.dynamicTheme=true;
  if(data.recentPrompts===true)result.recentPrompts=true;
  const pending=data.pendingEdit;
  if(pending&&typeof pending.text==='string'&&typeof pending.title==='string'&&typeof pending.group==='string'){
    result.pendingEdit={text:pending.text,title:pending.title,group:pending.group,prompt:pending.prompt===true,
      projectId:typeof pending.projectId==='string'?pending.projectId:'',id:typeof pending.id==='string'?pending.id:''};
  }
  if(data.hideOnFullscreen===false)result.hideOnFullscreen=false;
  return result;
}

// 沿用标题和正文去重，分类变化不会导致重复导入同一条文本。
function promptsToImport(existing, incoming) {
  const key=t=>JSON.stringify([t.title,t.text]);
  const seen=new Set(existing.map(key));
  const additions=[];
  for (const t of incoming) {
    const value=key(t);
    if (seen.has(value)) continue;
    seen.add(value);
    additions.push({...t,id:uid()});
  }
  return additions;
}

function uniqueProjectName(name, names) {
  let candidate = name;
  for (let suffix = 2; names.has(candidate); suffix++) candidate = name + ' (' + suffix + ')';
  return candidate;
}

// 只比较密文。分类先映射到本地 ID，账密和回收站再共用同一份映射。
function credentialsToImport(db, backup) {
  const byBox=new Map(db.credentialGroups.map(g=>[g.box,g.id]));
  const groupIds=new Map(),groups=[];
  for(const {id,box} of backup.credentialGroups){
    if(!byBox.has(box)){
      const localId=uid();
      byBox.set(box,localId);
      groups.push({id:localId,box});
    }
    groupIds.set(id,byBox.get(box));
  }
  const seen=new Set(db.credentials.map(t=>t.box));
  for(const t of db.trash)if(t.kind==='credential')seen.add(t.value.box);
  function include(t){
    if(seen.has(t.box))return false;
    seen.add(t.box);
    return true;
  }
  const remap=t=>t.groupId?{...t,groupId:groupIds.get(t.groupId)}:t;
  const credentials=backup.credentials.filter(include).map(remap);
  const trash=backup.trash.filter(t=>t.kind!=='credential'||include(t.value))
    .map(t=>t.kind==='credential'?{...t,value:remap(t.value)}:t);
  return {groups,credentials,trash};
}

// 同名分类复用当前 ID 和折叠状态。新增分类保持原顺序，回收站中的文本也用这份映射。
function mergeTextGroups(db, backup){
  const byName=new Map(db.textGroups.map(g=>[g.name.toLowerCase(),g.id]));
  const ids=new Map(), folded=new Set(backup.foldedTextGroups);
  for(const group of backup.textGroups){
    const name=group.name.toLowerCase();
    let id=byName.get(name);
    if(!id){
      id=uid();
      byName.set(name,id);
      db.textGroups.push({id,name:group.name});
      if(folded.has(group.id))(db.foldedTextGroups??=[]).push(id);
    }
    ids.set(group.id,id);
  }
  return ids;
}

function appendProjects(db, backup, additions, newPrompts=promptsToImport(db.prompts,backup.prompts)) {
  const names = new Set(db.projects.map(p => p.name));
  const projectIds = new Map();
  const copyEntry = t => ({...t, id:uid()});
  function copyProject(p) {
    const id = uid();
    projectIds.set(p.id, id);
    // 分组 ID 仅在项目内有效。导入时项目获得新 ID，组和引用保持成对，顺序独立。
    return {...p, id, taskGroups:p.taskGroups.map(g=>({...g})), items:p.items.map(copyEntry)};
  }
  for (const p of backup.projects) {
    const copy = copyProject(p);
    copy.name = uniqueProjectName(p.name, names);
    names.add(copy.name);
    db.projects.push(copy);
  }
  for(const group of additions.groups)db.credentialGroups.push(group);
  for(const item of additions.credentials)db.credentials.push(copyEntry(item));
  const textGroupIds=mergeTextGroups(db,backup);
  const remapPrompt=t=>t.groupId?{...t,groupId:textGroupIds.get(t.groupId)}:t;
  for(const prompt of newPrompts)db.prompts.push(remapPrompt(prompt));
  const trash = additions.trash.map(t => ({
    ...t, value:t.kind === 'project' ? copyProject(t.value) : copyEntry(t.value)
  }));
  for (const t of trash) {
    if (t.kind === 'item') t.projectId = projectIds.get(t.projectId);
    if (t.kind === 'prompt') t.value = remapPrompt(t.value);
    db.trash.push(t);
  }
  if (trash.length) db.trash.sort((a,b)=>b.removedAt-a.removedAt);
  return projectIds.get(backup.activeId);
}

