'use strict';

// 列表只引用原记录。两种分类共用分桶和排序规则，搜索分类名时显示整个分类。
function collectCategories(items,categories,query,title,matches){
  const groups=categories.map(g=>({key:g.id,name:title(g),rows:[]}));
  groups.push({key:'',name:'未分类',rows:[]});
  const byId=new Map(groups.map(g=>[g.key,g]));
  const matching=new Set();
  if(query&&categories.length){
    for(const g of groups)if(g.name.toLowerCase().includes(query))matching.add(g.key);
  }
  let count=0;
  for(const item of items){
    const key=item.groupId||'';
    if(query&&!matching.has(key)&&!matches(item))continue;
    byId.get(key).rows.push(item);
    count++;
  }
  return {groups:query?groups.filter(g=>g.rows.length):groups,count};
}

// 中文、数字和标点按原文匹配，避免为长提示词和其他项目分配小写副本。
function textMatcher(query){
  return /^[\p{Unified_Ideograph}\p{P}\p{Nd}\s]+$/u.test(query)
    ? text=>text?.includes(query)
    : text=>text?.toLowerCase().includes(query);
}

function collectRecords(records,view,keyword,projectScope,db,credentialInfo,groupTitle){
  const query=keyword.toLowerCase(),includes=textMatcher(query);
  const {prompts,trash,credentials}=db;
  const counts={pool:0,done:0,archive:0,prompts:prompts.length,trash:trash.length,vault:credentials.length};
  if(taskViews.includes(view)){
    const result=collectTasks(records,view,keyword,query,projectScope,db,counts,includes);
    if(!query&&projectScope!=='global')return result;
    const global=projectScope==='global',groups=[],owners=new Map();
    let total=0;
    for(const project of db.projects){
      if(!global){
        if(project.items===records)total+=result.matchCount;
        else for(const item of project.items)if(includes(item.text))total++;
        continue;
      }
      const data=project.items===records?result:collectTasks(project.items,view,keyword,query,true,{projects:[project]},{pool:0,done:0,archive:0},includes);
      if(!data.count)continue;
      const rows=data.groups.flatMap(g=>g.rows);
      for(const item of rows)owners.set(item.id,project);
      groups.push({key:project.id,project,rows});
      total+=rows.length;
    }
    result.total=total;
    if(global)Object.assign(result,{groups,owners,count:total});
    return result;
  }
  for(const item of records)counts[taskView(item.state)]++;
  if(view==='draft')return {counts,count:0,query:'',groups:[]};

  function matchesCredential(item){
    const {title,account,url}=credentialInfo(item);
    return includes(title)||includes(account)||includes(url);
  }
  if(view==='trash'){
    const names=new Map();
    for(const p of db.projects)names.set(p.id,p.name);
    for(const t of trash)if(t.kind==='project')names.set(t.value.id,t.value.name);
    const rows=query?trash.filter(({kind,value,projectId})=>
      kind==='credential'?matchesCredential(value):
        includes(value.name)||includes(value.title)||includes(value.text)||includes(names.get(projectId))
    ):trash;
    return {rows,names,counts,keyword,query,count:rows.length};
  }
  const grouped=view==='vault'?
    collectCategories(credentials,db.credentialGroups,query,groupTitle,matchesCredential):
    collectCategories(prompts,db.textGroups,query,g=>g.name,t=>includes(t.title)||includes(t.text));
  if(view==='prompts')for(const {rows} of grouped.groups){
    rows.sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||(db.recentPrompts?(b.usedAt||0)-(a.usedAt||0):0));
  }
  return {...grouped,counts,keyword,query};
}

// 一次遍历取得导航计数、两个搜索范围的匹配数和可见分组。
// 待办保留组内手动顺序，仅对正在进行和任务完成记录按更新时间排序。
function collectTasks(records,view,keyword,query,projectScope,{projects,activeId},counts,includes){
  const matched = {open:0, done:0, archive:0};
  const buckets = {done:[], archive:[]};
  const open=new Map();
  for (const item of records) {
    const status = taskView(item.state);
    counts[status]++;
    if (query && !includes(item.text)) continue;
    matched[item.state]++;
    if (view!==status&&!projectScope)continue;
    if (status==='pool'){
      if(!open.has(item.priority))open.set(item.priority,[]);
      open.get(item.priority).push(item);
    }else buckets[status].push(item);
  }
  const localCount = matched[view==='pool'?'open':view];
  const matchCount = matched.open + matched.done + matched.archive;
  const recentFirst = (a,b) => b.updatedAt-a.updatedAt;
  buckets.done.sort(recentFirst);
  buckets.archive.sort(recentFirst);
  const groups = [];
  function addGroup(key, rows) {
    if (rows.length) groups.push({key, rows});
  }
  if (projectScope||view==='pool') {
    // 汇总列表和复制使用同一顺序。只在搜索时隐藏没有匹配条目的组。
    const owner=projects.find(p=>p.items===records)||projects.find(p=>p.id===activeId);
    const order={taskGroups:owner?.taskGroups?.slice()||[]};
    for(const key of open.keys())ensureTaskLevel(order,key);
    const keys=order.taskGroups.map(g=>g.id);
    keys.push('inbox');
    if(projectScope)addGroup('open',keys.flatMap(key=>open.get(key)||[]));
    else for(const key of keys){
      const rows=open.get(key)||[];
      if(!query||rows.length)groups.push({key,rows});
    }
  }
  addGroup('done', buckets.done);
  addGroup('archive', buckets.archive);
  return {
    groups, counts, matched, keyword, query, localCount, matchCount,
    count:projectScope ? matchCount : localCount
  };
}
