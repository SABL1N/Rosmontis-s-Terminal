// 只用内存数据测试项目分组、快捷录入、旧数据升级与备份导入。
const test = require('node:test');
const assert = require('node:assert/strict');
const loadScripts = require('./加载脚本');
const model = loadScripts(['项目数据','列表数据','快捷键','主题配色','主题']);
const reload = db=>model.parse(JSON.stringify(db));
const listing = (db,query='',scope=false)=>model.collectRecords(
  db.projects.find(p=>p.id===db.activeId).items,'pool',query,scope,db);
const order = db=>listing(db).groups.map(g=>g.key).join(',');
const week = ()=>({id:'g-week',name:'本周计划',prefix:'bw',color:'P5'});
const removed = (projectId,value)=>({kind:'item',index:0,removedAt:1,projectId,value});

test('新项目仅有未分组，旧项目仅补任务和有效草稿用到的 Pn',()=>{
  const db=model.initial(),p=db.projects[0];
  assert.equal(order(db),'inbox');
  assert.equal(p.taskGroups.length,0);
  delete p.taskGroups;
  p.items.push(model.newItem('甲','P6'),{...model.newItem('乙','P0'),state:'done'},
    {...model.newItem('丙','P9'),state:'archive'},model.newItem('丁','inbox'));
  p.draft='p2 草稿';
  db.trash.push(removed(p.id,model.newItem('移入回收站','P8')));
  const copy=reload(db);
  assert.equal(order(copy),'P0,P2,P6,P9,inbox');
  assert.equal(copy.projects[0].items.map(t=>t.priority).join(','),'P6,P0,P9,inbox');
  assert.equal(model.parseDraft(copy.projects[0]).priority,'P2');
  p.literalPrefix=true;
  p.target='P7';
  assert.equal(order(reload(db)),'P0,P6,P7,P9,inbox');
  p.draft='';
  assert.equal(order(reload(db)),'P0,P6,P9,inbox');
});

test('Pn 升序插入与重建，不移动自定义分组；空组随项目保留',()=>{
  const db=model.initial(),p=db.projects[0];
  p.taskGroups.push({id:'P0'},{id:'P1'},week(),{id:'P5'});
  assert.ok(model.ensureTaskLevel(p,'P3'));
  assert.equal(order(db),'P0,P1,g-week,P3,P5,inbox');
  for(const id of ['P3','P10','g-week','inbox'])assert.equal(model.ensureTaskLevel(p,id),false);
  p.taskGroups.splice(3,1);
  model.ensureTaskLevel(p,'P3');
  model.ensureTaskLevel(p,'P9');
  assert.equal(order(reload(db)),'P0,P1,g-week,P3,P5,P9,inbox');
  assert.equal(listing(db).count,0);
  assert.ok(listing(db).groups.every(g=>!g.rows.length));
});

test('按分组及组内次序列出待办，搜索只保留命中项，跨视图保留相同次序',()=>{
  const db=model.initial(),p=db.projects[0];
  p.taskGroups.push(week(),{id:'P0'},{id:'P8'});
  p.items.push(model.newItem('末尾','inbox'),model.newItem('乙','P8'),model.newItem('第一','g-week'),
    model.newItem('第二','g-week'),{...model.newItem('完成','P0'),state:'archive'});
  assert.equal(order(db),'g-week,P0,P8,inbox');
  assert.equal(listing(db,'第').groups.map(g=>g.key).join(','),'g-week');
  assert.equal(listing(db,'没有').groups.length,0);
  assert.equal(listing(db,'',true).groups.flatMap(g=>g.rows).map(t=>t.text).join(','),'第一,第二,乙,末尾,完成');
  for(const item of p.items)item.state='archive';
  assert.equal(order(reload(db)),'g-week,P0,P8,inbox');
});

test('支持名称、前缀和 Pn，保留原文、字母大小写和全角空格，正文不会被二次识别',()=>{
  const db=model.initial(),p=db.projects[0];
  p.taskGroups.push(week(),{id:'g-next',name:'Next week',prefix:'nx',color:'P7'});
  for(const [prefix,priority] of [['本周计划 ','g-week'],['Bw　','g-week'],['Next WEEK ','g-next'],['p8\t','P8']]){
    const text='P4 正文\n下一行';
    const match=model.matchTaskPrefix(p,prefix+text);
    assert.equal(match.priority,priority);
    assert.equal(match.prefix,prefix);
    model.setDraft(p,text,prefix);
    assert.deepEqual({...model.parseDraft(reload(db).projects[0])},{text,priority,prefix});
  }
  for(const input of ['p10 ','p8','本周计划','bw\n','BWz 说明',' bw '])
    assert.equal(model.matchTaskPrefix(p,input),null);
  model.setDraft(p,'bw 字面值');
  assert.deepEqual({...model.parseDraft(reload(db).projects[0])},{text:'bw 字面值',priority:'inbox',prefix:''});
  p.target='g-week';
  model.setDraft(p,'后续草稿');
  model.restoreDraft(p,model.newItem('bw 原文','g-next'));
  assert.deepEqual({...model.parseDraft(reload(db).projects[0])},{text:'bw 原文\n本周计划 后续草稿',priority:'g-next',prefix:''});
});

test('校验重复名称、快捷前缀、颜色、保留名和 Pn 的顺序',()=>{
  const db=model.initial(),p=db.projects[0];
  p.taskGroups.push(week());
  assert.equal(model.taskGroupError(p,week()),'');
  const next={id:'g-2',name:'另一组',prefix:'xy',color:'P2'};
  for(const change of [{name:' 本周计划 '},{name:'BW'},{prefix:'本周计划'},{prefix:'Bw'},
    {name:'p9'},{prefix:'P1'},{name:'未分组'},{prefix:'含 空格'},{color:'red'},{name:'a\nb'},
    {name:'甲'.repeat(33)},{prefix:'x'.repeat(17)}]){
    const group={...next,...change};
    assert.ok(model.taskGroupError(p,group));
    p.taskGroups.push(group);
    assert.throws(()=>reload(db),/格式错误/);
    p.taskGroups.pop();
  }
  for(const invalid of [[{id:'P4'},{id:'P1'}],[{id:'P1'},{id:'P1'}],[{id:'inbox'}],
    [week(),{...next,id:'g-week'}],[{...next,id:'g-!'}],[{...next,prefix:42}]]){
    p.taskGroups=invalid;
    assert.throws(()=>reload(db),/格式错误/);
  }
});

test('粘贴完整名称时取最长匹配，已生成标签后输入的正文不被更长名称吞掉',()=>{
  const db=model.initial(),p=db.projects[0];
  p.taskGroups.push({id:'g-work',name:'Work',color:'P1'},{id:'g-plan',name:'Work plan',color:'P0'});
  assert.equal(model.matchTaskPrefix(p,'Work plan 内容').priority,'g-plan');
  model.setDraft(p,'plan 内容','Work ');
  const draft=model.parseDraft(reload(db).projects[0]);
  assert.equal(draft.priority,'g-work');
  assert.equal(draft.text,'plan 内容');
});

test('导入保留项目内的分组引用，重名组互不影响，删除项目的回收站引用仍可校验',()=>{
  const db=model.initial(),backup=model.initial(),source=backup.projects[0];
  source.taskGroups.push(week());
  source.items.push(model.newItem('本周任务','g-week'));
  source.target='g-week';
  db.projects[0].taskGroups.push({...week(),name:'另一个项目',prefix:'other'});
  backup.trash.push(removed(source.id,model.newItem('已删除','g-week')));
  const id=model.appendProjects(db,backup,model.credentialsToImport(db,backup));
  assert.notEqual(id,source.id);
  source.taskGroups[0].name='改名';
  assert.equal(db.projects[1].taskGroups[0].name,'本周计划');
  assert.equal(model.matchTaskPrefix(db.projects[0],'bw 任务'),null);
  assert.equal(model.matchTaskPrefix(db.projects[1],'bw 任务').priority,'g-week');
  assert.equal(reload(db).trash[0].projectId,id);
  db.trash.push({kind:'project',index:1,removedAt:2,value:db.projects.pop()});
  assert.doesNotThrow(()=>reload(db));
  db.projects[0].taskGroups=[];
  db.trash[0].projectId=db.activeId;
  assert.throws(()=>reload(db),/格式错误/);
  db.trash[0].projectId=id;
  db.projects[0].target='g-week';
  assert.throws(()=>reload(db),/格式错误/);
  db.projects[0].target='inbox';
  db.projects[0].items.push(model.newItem('跨项目','g-week'));
  assert.throws(()=>reload(db),/格式错误/);
});
