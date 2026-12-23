// 数据与账密均为内存中的示例。模拟切换保护方式，不访问系统密码库。
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const loadScripts = require('./加载脚本');

const vm=require('node:vm');

function setup(){
  const noop=()=>{};
  const ctx=loadScripts(['项目数据','记录历史','记录操作','分类操作','文本分类','批量操作','回收站'],{
    listing:{query:''},selected:null,projectScope:false,view:'archive',folded:new Set(),
    render:noop,toast:noop,hideToast:noop,closeMenu:noop,desktopApp:{persist:noop},
    positions:{foldsFor:()=>new Set()},draftEditor:null,captureEdited:false,resetView:noop,titleOf:x=>x,
    ask:(_title,_description,_ok,confirm)=>confirm(),vaultAccess:{run:fn=>fn()},vault:{info:()=>({title:'示例'})},
    $:noop,shortcuts:{read:()=>({})},appearance:{valid:()=>false}
  });
  const {bin,history}=vm.runInContext('({bin:recycleBin,history:undoHistory})',ctx);
  const db=ctx.db=ctx.initial();
  ctx.current=()=>db.projects.find(p=>p.id===db.activeId);
  ctx.isPromptView=()=>ctx.view==='prompts';
  ctx.viewItems=()=>ctx.isPromptView()?db.prompts:ctx.current().items;
  ctx.switchProject=id=>{db.activeId=id};
  function removeCredential(){
    const entry={id:randomUUID(),box:'dpapi1:fixture'};
    db.credentials.push(entry);
    bin.remove('credential',entry);
  }
  function changeProtection(){
    db.vaultLock='lock1:fixture';
    history.forgetVault();
  }
  function trashIds(){
    // 既检查顺序，也确保历史里的旧密文或悬空的分类引用未进入保存数据。
    const parsed=ctx.parse(JSON.stringify(db));
    assert.equal(parsed.credentials.length,0);
    return Array.from(parsed.trash,t=>t.value.id);
  }
  return {ctx,db,bin,history,removeCredential,changeProtection,trashIds};
}

test('混合清空后更改保护方式，先撤销普通条目的清空，再逐步撤销删除',()=>{
  const {ctx,db,bin,history,removeCredential,changeProtection,trashIds}=setup();
  const task=ctx.newItem('待办','inbox'),text=ctx.newPrompt('标题','正文');
  ctx.current().items.push(task);
  db.prompts.push(text);
  bin.remove('item',task);
  removeCredential();
  bin.remove('prompt',text);
  bin.empty();
  changeProtection();
  history.forgetVault();
  assert.equal(history.canUndoClear,true);
  history.undo();
  assert.deepEqual(trashIds(),[text.id,task.id]);
  assert.equal(ctx.current().items.length,0);
  history.undo();
  assert.deepEqual(trashIds(),[task.id]);
  assert.equal(db.prompts[0],text);
  history.undo();
  assert.deepEqual(trashIds(),[]);
  assert.equal(ctx.current().items[0],task);
});

test('一键回收后混合清空，清空和批量回收仍是独立的两步撤销',()=>{
  const {ctx,bin,history,removeCredential,changeProtection,trashIds}=setup();
  const finished={...ctx.newItem('完成','inbox'),state:'archive'},kept=ctx.newItem('保留','inbox');
  const {items}=ctx.current();
  items.push(finished,kept);
  bin.completed();
  removeCredential();
  bin.empty();
  changeProtection();
  history.undo();
  assert.deepEqual(trashIds(),[finished.id]);
  assert.deepEqual(Array.from(items),[kept]);
  history.undo();
  assert.deepEqual(trashIds(),[]);
  assert.deepEqual(Array.from(items),[finished,kept]);
});

test('切换项目后多个清空快照各自保留普通内容，纯账密的快照完全移除',()=>{
  const {ctx,db,bin,history,removeCredential,changeProtection,trashIds}=setup();
  const tasks=['甲','乙'].map(label=>ctx.newItem(label,'inbox'));
  for(const task of tasks){
    ctx.current().items.push(task);
    bin.remove('item',task);
    removeCredential();
    bin.empty();
  }
  removeCredential();
  bin.empty();
  db.projects.push({...ctx.initial().projects[0],name:'新项目'});
  db.activeId=db.projects.at(-1).id;
  history.reset(true);
  changeProtection();
  history.undo();
  assert.deepEqual(trashIds(),[tasks[1].id]);
  history.undo();
  assert.deepEqual(trashIds(),[tasks[1].id,tasks[0].id]);
  assert.equal(history.canUndoClear,false);
});

test('未变更保护时保留完整快照，切换文件则全部失效',()=>{
  const {db,bin,history,removeCredential}=setup();
  removeCredential();
  const record=db.trash[0];
  bin.empty();
  history.undo();
  assert.equal(db.trash[0],record);
  bin.empty();
  history.reset(false);
  history.undo();
  assert.equal(history.canUndoClear,false);
  assert.equal(db.trash.length,0);
});

test('清空和另一项目的删除按依赖顺序撤销重做，任务不重复',()=>{
  const {ctx,db,history,bin,trashIds}=setup();
  const a=ctx.current(),b={...ctx.initial().projects[0],name:'乙'};
  db.projects.push(b);
  const x=ctx.newItem('甲任务','inbox'),y=ctx.newItem('乙任务','inbox');
  a.items.push(x);b.items.push(y);
  bin.remove('item',x);bin.empty();
  db.activeId=b.id;bin.remove('item',y);
  db.activeId=a.id;history.undo();
  assert.deepEqual(trashIds(),[y.id,x.id]);
  db.activeId=b.id;history.undo();
  db.activeId=a.id;history.redo();
  assert.deepEqual(trashIds(),[x.id]);
  assert.deepEqual(Array.from(b.items),[y]);
  db.activeId=b.id;history.redo();
  assert.deepEqual(trashIds(),[y.id,x.id]);
  db.activeId=a.id;history.redo();
  assert.deepEqual(trashIds(),[y.id]);
  assert.equal(b.items.length,0);
});
test('还原到其他项目时，不越过该项目后续的排序操作',()=>{
  const {ctx,db,history,bin,trashIds}=setup();
  const a=ctx.current(),b={...ctx.initial().projects[0],name:'乙'};
  db.projects.push(b);
  const x=ctx.newItem('X','inbox'),y=ctx.newItem('Y','inbox');
  db.activeId=b.id;b.items.push(x,y);
  bin.remove('item',x);
  db.activeId=a.id;bin.open(x.id,'recover');
  db.activeId=b.id;ctx.commitChange('排序',ctx.moveInList(b.items,y,x));
  db.activeId=a.id;history.undo();
  assert.deepEqual(Array.from(b.items),[y,x]);
  db.activeId=b.id;history.undo();
  assert.deepEqual(Array.from(b.items),[x,y]);
  db.activeId=a.id;history.undo();
  assert.deepEqual(Array.from(b.items),[y]);
  assert.deepEqual(trashIds(),[x.id]);
});
test('在刚还原的项目内撤销还原，仍能保存、读取和重做',()=>{
  const {ctx,db,history,bin,trashIds}=setup();
  const a=ctx.current(),b={...ctx.initial().projects[0],name:'乙'};
  db.projects.push(b);
  db.activeId=b.id;bin.remove('project',b);
  bin.open(b.id,'recover');
  db.activeId=b.id;history.undo();
  assert.equal(db.activeId,a.id);
  assert.deepEqual(trashIds(),[b.id]);
  history.redo();
  assert.deepEqual(trashIds(),[]);
  assert.equal(db.projects[1],b);
});

test('复制后撤销或重做文本编辑，不回退最近使用时间，也不读取其他记录正文',()=>{
  const {ctx,db,history}=setup();
  const texts=vm.runInContext('textGroups',ctx);
  ctx.view='prompts';
  const edited=ctx.newPrompt('标题','正文'),other=ctx.newPrompt('其他','不应读取');
  edited.usedAt=1;
  Object.defineProperty(other,'text',{get(){assert.fail('读取了无关记录')}});
  db.prompts.push(edited,other);
  texts.save(edited,'新标题','新正文','');
  texts.used([edited]);
  const copiedAt=edited.usedAt;
  assert.ok(copiedAt>1);
  history.undo();
  assert.deepEqual([edited.title,edited.text,edited.usedAt],['标题','正文',copiedAt]);
  history.redo();
  assert.deepEqual([edited.title,edited.text,edited.usedAt],['新标题','新正文',copiedAt]);
});

test('批量复制仅更新仍在文本库中的条目，跨分类编辑及批量移动可往返撤销',()=>{
  const {ctx,db,history}=setup();
  const texts=vm.runInContext('textGroups',ctx);
  ctx.view='prompts';
  db.textGroups.push({id:'a',name:'甲'},{id:'b',name:'乙'});
  const a=ctx.newPrompt('A','一','a'),b=ctx.newPrompt('B','二','b');
  const stale=ctx.newPrompt('C','已移出');
  db.prompts.push(b,a);
  texts.used([a,b,stale]);
  assert.ok(a.usedAt&&a.usedAt===b.usedAt);
  assert.equal(stale.usedAt,undefined);
  const snapshot=()=>JSON.stringify(db.prompts);
  const original=snapshot();
  texts.save(a,'AA','修改','b');
  const edited=snapshot();
  assert.equal(db.prompts[0],a);
  assert.equal(a.groupId,'b');
  ctx.moveBatchToGroup([b,a],'a');
  const moved=snapshot();
  assert.equal(db.prompts[0],b);
  assert.ok(db.prompts.every(t=>t.groupId==='a'));
  history.undo();assert.equal(snapshot(),edited);
  history.undo();assert.equal(snapshot(),original);
  history.redo();assert.equal(snapshot(),edited);
  history.redo();assert.equal(snapshot(),moved);
});
