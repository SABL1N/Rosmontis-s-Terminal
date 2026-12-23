// 在源码目录执行 node --test 测试/文本分类测试.cjs，仅使用内存数据。
const test = require('node:test');
const assert = require('node:assert/strict');
const loadScripts = require('./加载脚本');
const model = loadScripts(['项目数据','列表数据','快捷键','主题配色','主题']);
const reload = db=>model.parse(JSON.stringify(db));
const search = (db,query='')=>model.collectRecords([],'prompts',query,false,db);
const removed = value=>({kind:'prompt',removedAt:1,index:0,value});

test('旧文件的文本保留正文和原有顺序，未分类不写 groupId', () => {
  const db = model.initial();
  delete db.textGroups;
  db.prompts.push(model.newPrompt('第一','a'),model.newPrompt('第二','b',''));
  const copy = reload(db);
  assert.equal(copy.textGroups.length,0);
  assert.ok(copy.prompts.every(t=>!Object.hasOwn(t,'groupId')));
  assert.equal(search(copy).groups[0].rows.map(t=>t.text).join(''),'ab');
});

test('分组顺序、组内顺序、空分类与折叠状态可保存，搜索支持分类名、标题及正文', () => {
  const db = model.initial();
  db.textGroups.push({id:'b',name:'Code'},{id:'a',name:'文档'},{id:'c',name:'空组'});
  db.foldedTextGroups=['a',''];
  db.prompts.push(model.newPrompt('未分','1'),model.newPrompt('标题','2','a'),
    model.newPrompt('示例','3','b'),model.newPrompt('示例','4','a'),model.newPrompt('模板','5','b'));
  const copy = reload(db);
  const listing = search(copy);
  assert.equal(listing.groups.map(g=>g.key).join(','),'b,a,c,');
  assert.equal(listing.groups.flatMap(g=>g.rows).map(t=>t.text).join(''),'35241');
  assert.equal(copy.foldedTextGroups.join(','),'a,');
  assert.equal(search(copy,'cOdE').count,2);
  assert.equal(search(copy,'未分类').count,1);
  assert.equal(search(copy,'示例').count,2);
  assert.equal(search(copy,'4').groups[0].key,'a');
  assert.equal(search(copy,'无结果').groups.length,0);
});

test('拒绝悬空分类、越界引用、重名分类、重复折叠和重复 ID', () => {
  const db = model.initial();
  db.textGroups.push({id:'a',name:'Code'});
  db.prompts.push(model.newPrompt('文本','1','a'));
  db.trash.push(removed(model.newPrompt('回收站','2','a')));
  for (const change of [
    data=>data.prompts[0].groupId='不存在',
    data=>data.trash[0].value.groupId=data.activeId,
    data=>data.textGroups.push({id:'b',name:' code '}),
    data=>data.textGroups[0].name='未分类',
    data=>data.textGroups[0].name=' ',
    data=>data.textGroups[0].id=data.activeId,
    data=>data.foldedTextGroups=['a','a'],
    data=>data.foldedTextGroups=['不存在']
  ]) {
    const invalid=reload(db);
    change(invalid);
    assert.throws(()=>reload(invalid),/格式错误/);
  }
});

test('导入按名称合并分类，同时重映射文本和回收站里的旧分类 ID', () => {
  const db = model.initial(), backup = model.initial();
  db.textGroups.push({id:'a',name:'Code'});
  db.prompts.push(model.newPrompt('已有','1','a'));
  backup.textGroups.push({id:'a',name:'新增'},{id:'b',name:'code'});
  backup.foldedTextGroups=['a','b'];
  backup.prompts.push(model.newPrompt('已有','1','a'),model.newPrompt('已有','2','b'),
    model.newPrompt('新增','3','a'),model.newPrompt('新增','3','a'));
  backup.trash.push(removed(model.newPrompt('删除','4','a')));
  const additions = model.credentialsToImport(db,backup);
  const added = model.promptsToImport(db.prompts,backup.prompts);
  model.appendProjects(db,backup,additions,added);
  const copy = reload(db);
  const newId = copy.textGroups[1].id;
  assert.equal(copy.textGroups.length,2);
  assert.notEqual(newId,'a');
  assert.equal(copy.prompts.map(t=>t.text).join(''),'123');
  assert.equal(copy.prompts[1].groupId,'a');
  assert.equal(copy.prompts[2].groupId,newId);
  assert.equal(copy.trash[0].value.groupId,newId);
  assert.equal(copy.foldedTextGroups.join(','),newId);
  assert.equal(backup.trash[0].value.groupId,'a');
});
