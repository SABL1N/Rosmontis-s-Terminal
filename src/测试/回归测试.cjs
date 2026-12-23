// 在源码目录执行 node --test 测试/回归测试.cjs。仅用 Node 内置模块，数据和桌面消息都在内存中。
const test = require('node:test');
const assert = require('node:assert/strict');
const loadScripts = require('./加载脚本');
const vm = require('node:vm');
const model = loadScripts(['项目数据','列表数据','快捷键','主题配色','主题','记录历史','记录操作']);

test('动态主题按本地整点划分，跨午夜维持深夜',()=>{
  const clock=vm.runInContext('appearance',model);
  const expected='night night night night night dawn dawn morning morning morning morning noon noon noon afternoon afternoon afternoon sunset sunset evening evening night night night'.split(' ');
  for(const [hour,id] of expected.entries())assert.equal(clock.periodAt(hour).id,id);
});

test('动态开关独立保存，保留固定主题，导入内容不覆盖当前设置',()=>{
  const reload=data=>model.parse(JSON.stringify(data));
  const db=reload({...model.initial(),theme:'lilac',dynamicTheme:true});
  const backup=reload({...model.initial(),theme:'lake'});
  model.appendProjects(db,backup,model.credentialsToImport(db,backup));
  const restored=reload(db);
  assert.equal(restored.theme,'lilac');
  assert.equal(restored.dynamicTheme,true);
  for(const flag of [undefined,false,'true',1,null])assert.ok(!reload({...db,dynamicTheme:flag}).dynamicTheme);
  assert.ok(!Object.hasOwn(reload({...db,theme:'dynamic'}),'theme'));
});

test('六种配色随文件保存，导入内容保留当前主题',()=>{
  const reload=data=>model.parse(JSON.stringify(data));
  for(const theme of ['forest','lake','apricot','lilac','midnight','graphite']){
    const db=reload({...model.initial(),theme});
    const backup=reload({...model.initial(),theme:'lake'});
    model.appendProjects(db,backup,model.credentialsToImport(db,backup));
    assert.equal(reload(db).theme,theme);
  }
  assert.ok(!Object.hasOwn(reload({...model.initial(),theme:'unknown'}),'theme'));
});

test('拖动自定义组不打乱 P 级，删除组保留任务、草稿和回收站内容，整批可撤销',()=>{
  const db=model.initial(),p=db.projects[0];
  const custom={id:'g-plan',name:'计划',color:'P2',prefix:'jh'};
  p.taskGroups=[{id:'P1'},custom,{id:'P5'}];
  p.items=['open','done','archive'].map(state=>({...model.newItem(state,'P1'),state}));
  p.draft='p1 保留正文';
  db.trash.push({kind:'item',projectId:p.id,index:0,removedAt:1,value:model.newItem('旧记录','P1')});
  let undo;
  const ctx=loadScripts(['项目数据','记录历史','记录操作','待办分组'],{
    db,current:()=>p,folded:new Set(),titleOf:id=>id,ask:(_title,_body,_ok,apply)=>apply()
  });
  ctx.commitChange=(_message,action)=>{undo=action};
  const groups=vm.runInContext('taskGroups',ctx);
  const order=()=>p.taskGroups.map(g=>g.id).join(',');
  groups.reorder(custom.id,'P1',true);
  assert.equal(order(),'g-plan,P1,P5');
  groups.reorder(custom.id,'inbox',true);
  assert.equal(order(),'P1,P5,g-plan');
  groups.reorder('P5','P1',true);
  assert.equal(order(),'P1,P5,g-plan');
  const snapshot=JSON.stringify(db);
  groups.edit('P1');
  assert.equal(order(),'P5,g-plan');
  assert.equal(p.items.map(t=>t.state).join(','),'open,done,archive');
  assert.ok(p.items.every(t=>t.priority==='inbox'));
  assert.equal(db.trash[0].value.priority,'inbox');
  assert.equal(p.draft,'保留正文');
  assert.doesNotThrow(()=>model.parse(JSON.stringify(db)));
  model.ensureTaskLevel(p,'P1');
  undo();
  assert.equal(JSON.stringify(db),snapshot);
});

test('全部完成保留显示顺序，仅处理本项目进行中的任务，整批保存和撤销',()=>{
  const db=model.initial(),current=()=>db.projects[0],noop=()=>{};
  const task=(text,state,updatedAt)=>({...model.newItem(text,'P1'),state,updatedAt});
  current().items=[task('旧','done',11),task('待办','open',12),task('新','done',13),task('完成','archive',10)];
  db.projects.push({...model.initial().projects[0],name:'其他项目',items:[task('其他','done',14)]});
  const before=JSON.stringify(db);
  let writes=0;
  const ctx=loadScripts(['列表','记录历史','记录操作'],{
    db,view:'done',selected:null,projectScope:false,toast:noop,hideToast:noop,closeMenu:noop,
    desktopApp:{persist:()=>writes++},render:noop
  });
  const list=(view,query='')=>model.collectRecords(current().items,view,query,false,db);
  ctx.listing=list('done','新');
  ctx.completeAll();
  ctx.listing=list('done');
  ctx.selected=new Set();
  ctx.completeAll();
  ctx.selected=null;
  ctx.projectScope=true;
  ctx.completeAll();
  assert.equal(writes,0);
  assert.equal(JSON.stringify(db),before);
  ctx.projectScope=false;
  ctx.completeAll();
  assert.equal(writes,1);
  assert.equal(list('done').count,0);
  assert.equal(list('archive').groups[0].rows.map(t=>t.text).join(','),'新,旧,完成');
  assert.equal(current().items[1].state,'open');
  assert.equal(db.projects[1].items[0].state,'done');
  ctx.listing=list('done');
  ctx.completeAll();
  vm.runInContext('undoHistory.undo()',ctx);
  assert.equal(writes,2);
  assert.equal(JSON.stringify(db),before);
});

test('一键回收只处理当前项目的完成任务，撤销和单独还原都能找回原顺序', () => {
  const db=model.initial(), current=()=>db.projects[0];
  const task=(name,state='archive')=>({...model.newItem(name,'P2'),state});
  db.projects.push({...model.initial().projects[0],items:[task('其他项目')]});
  current().items=[task('甲'),task('丙','open'),task('丁'),task('戊','done'),task('己')];
  db.trash.push({kind:'item',projectId:db.activeId,index:1,removedAt:1,value:task('乙')});
  const order=()=>current().items.map(t=>t.text).join('');
  let undo;
  const ctx=loadScripts(['项目数据','回收站'],{
    db,current,folded:new Set(),selected:null,view:'archive',projectScope:false,listing:{query:''},
    commitChange:(_,action)=>{undo=action}
  });
  const bin=vm.runInContext('recycleBin',ctx);
  bin.completed();
  assert.equal(order(),'丙戊');
  assert.equal(db.trash.length,4);
  assert.equal(db.projects[1].items.length,1);
  undo();
  assert.equal(order(),'甲丙丁戊己');
  assert.equal(db.trash.length,1);
  bin.completed();
  for(const pos of [2,0,1,0])bin.open(db.trash[pos].value.id,'recover');
  assert.equal(order(),'甲乙丙丁戊己');
  assert.equal(db.trash.length,0);
});

test('交换两个 P 级只改待办，保留组内顺序、其他状态和草稿，可整批撤销',()=>{
  const db=model.initial(),p=db.projects[0];
  p.taskGroups=[{id:'P0'},{id:'g-plan',name:'计划',color:'P2',prefix:''},{id:'P4'},{id:'P9'}];
  p.items=['P0','P4','P0','g-plan','P4','inbox'].map((id,i)=>model.newItem(String(i),id));
  p.items.push({...model.newItem('进行中','P4'),state:'done'},{...model.newItem('完成','P0'),state:'archive'});
  p.draft='p0 未提交';
  const state=()=>model.collectRecords(p.items,'pool','',false,db);
  const ctx=loadScripts(['项目数据','待办分组'],{
    listing:state(),view:'pool',projectScope:false,selected:null
  });
  const history=[];
  ctx.commitChange=(_message,undo)=>{history.push(undo);ctx.listing=state()};
  const groups=vm.runInContext('taskGroups',ctx);
  const snapshot=JSON.stringify(db);
  groups.swap('P0','P4');
  const copy=model.parse(JSON.stringify(db)).projects[0];
  assert.equal(copy.taskGroups.map(g=>g.id).join(','),'P0,g-plan,P4,P9');
  assert.equal(copy.items.map(t=>t.priority).join(','),'P4,P0,P4,g-plan,P0,inbox,P4,P0');
  assert.equal(copy.draft,p.draft);
  assert.equal(state().groups.flatMap(g=>g.rows).map(t=>t.text).join(''),'143025');
  groups.swap('P4','P9');
  assert.equal(p.items[0].priority,'P9');
  assert.equal(p.items[2].priority,'P9');
  for(const to of ['P0','inbox','g-plan','P7'])groups.swap('P0',to);
  ctx.listing.query='搜索';
  groups.swap('P0','P9');
  assert.equal(history.length,2);
  history.pop()();
  history.pop()();
  assert.equal(JSON.stringify(db),snapshot);
});

test('Tab 切换视图，Shift+Tab 切换项目，两项可独立改键和恢复默认',()=>{
  const keys=vm.runInContext('shortcuts',model);
  const defaults=keys.read({previous:'Ctrl+J'});
  assert.equal(keys.get('next',defaults),keys.chord({key:'Tab'}));
  assert.equal(keys.get('nextProject',defaults),keys.chord({key:'Tab',shiftKey:true}));
  assert.equal(keys.get('previous',defaults),undefined);
  const db=model.initial();
  db.shortcuts={next:'Alt+N',nextProject:'Alt+P'};
  const restored=model.parse(JSON.stringify(db)).shortcuts;
  assert.equal(restored.next,'Alt+N');
  assert.equal(restored.nextProject,'Alt+P');
  assert.equal(keys.read({nextProject:'Tab'}).nextProject,undefined);
  assert.equal(keys.read({next:'Shift+Tab'}).next,undefined);
  assert.equal(keys.read({search:'Shift+Tab',nextProject:'Alt+P'}).search,undefined);
});

test('展开快捷键拒绝无修饰键、保留键和重复绑定',()=>{
  const shortcuts=vm.runInContext('shortcuts',model);
  assert.equal(shortcuts.get('toggle',{}),'Ctrl+Alt+M');
  assert.equal(shortcuts.read({toggle:'Ctrl+Alt+J'}).toggle,'Ctrl+Alt+J');
  for(const toggle of ['M','Ctrl+F12','Alt+F4','Ctrl+C','Ctrl+S','Ctrl+Enter']){
    assert.equal(shortcuts.read({toggle}).toggle,undefined);
  }
  assert.equal(shortcuts.read({editSave:'Ctrl+Alt+M'}).editSave,undefined);
});

test('展开键被占用时跳过冲突组合，显示实际键位，不改写配置',async()=>{
  const busy=new Set(['Ctrl+Alt+M']),calls=[],notices=[];
  const db={};
  const ctx=loadScripts(['快捷键'],{
    db,toast:text=>notices.push(text),
    desktopApp:{setHotkey:async key=>{
      calls.push(key);
      return busy.has(key)?null:key;
    }}
  });
  const keys=vm.runInContext('shortcuts',ctx);
  await keys.activate();
  assert.deepEqual(calls,['Ctrl+Alt+M','Ctrl+Alt+B']);
  assert.equal(keys.label('toggle'),'Ctrl + Alt + B');
  assert.equal(db.shortcuts,undefined);
  assert.deepEqual(notices,[]);

  db.shortcuts={editSave:'Ctrl+Alt+B'};
  await keys.activate();
  assert.equal(keys.label('toggle'),'Ctrl + Alt + Shift + M');
  assert.deepEqual(calls.slice(2),['Ctrl+Alt+M','Ctrl+Alt+Shift+M']);
  busy.add('Ctrl+Alt+J');
  db.shortcuts={toggle:'Ctrl+Alt+J'};
  await keys.activate();
  assert.equal(keys.label('toggle'),'Ctrl + Alt + B');
  assert.equal(db.shortcuts.toggle,'Ctrl+Alt+J');
  busy.clear();
  await keys.activate();
  assert.equal(keys.label('toggle'),'Ctrl + Alt + J');
});

test('全部备用键不可用时释放旧文件的快捷键，其他系统错误不尝试备用键',async()=>{
  const calls=[],notices=[],db={shortcuts:{toggle:'Ctrl+Alt+J'}};
  const ctx=loadScripts(['快捷键'],{
    db,toast:text=>notices.push(text),
    desktopApp:{setHotkey:async key=>{
      calls.push(key);
      if(key==='Alt+F6')throw Error('注册失败');
      return key==='Ctrl+Alt+J'||key===''?key:null;
    }}
  });
  const keys=vm.runInContext('shortcuts',ctx);
  await keys.activate();
  db.shortcuts={};
  await keys.activate();
  assert.equal(calls.at(-1),'');
  assert.equal(keys.label('toggle'),'');
  assert.equal(notices.length,1);
  db.shortcuts.toggle='Alt+F6';
  await keys.activate();
  assert.equal(calls.at(-1),'Alt+F6');
  assert.equal(notices.at(-1),'注册失败');
});

test('恢复待办时保留原优先级、正文中的 Pn 和后续草稿', () => {
  const p = model.initial().projects[0];
  const task = model.newItem('P2 是正文','P0');
  for (const [input, target, expected] of [
    ['p6 下一条','inbox','p6 下一条'],
    ['新草稿','P9','P9 新草稿'],
    ['无优先级','inbox','无优先级']
  ]) {
    p.target = target;
    p.draft = input;
    delete p.literalPrefix;
    model.restoreDraft(p,task);
    const draft = model.parseDraft(p);
    assert.equal(draft.priority,'P0');
    assert.equal(draft.text,task.text+'\n'+expected);
  }
});

test('拖动可撤销，原地放下或引用了过期条目时不改变顺序', () => {
  const items = ['A','B','C','D'];
  const undo = model.moveInList(items,'A',null,'C');
  assert.equal(items.join(''),'BCAD');
  undo();
  for (const args of [['A','A'],['B','C'],['A','失效'],['失效','B']]) {
    assert.equal(model.moveInList(items,...args),undefined);
    assert.equal(items.join(''),'ABCD');
  }
});

test('跨视图搜索按优先级、手动顺序和更新时间排列', () => {
  const db = model.initial();
  const task = (text, priority, state='open', updatedAt=0) =>
    ({...model.newItem(text,priority),state,updatedAt});
  const records = [task('A','P9'),task('B','P0'),task('C','P0'),
    task('D','P2','done',3),task('E','P2','done',5),task('F','P1','archive')];
  const result = model.collectRecords(records,'done','',true,db);
  assert.equal(result.localCount,2);
  assert.equal(result.groups.flatMap(g=>g.rows).map(t=>t.text).join(''),'BCAEDF');
  const local = model.collectRecords(records,'pool','f',false,db);
  assert.equal(local.count,0);
  assert.equal(local.matchCount,1);
});

test('导入重编号项目和回收站归属，草稿不重复追加', () => {
  const db = model.initial(), backup = model.initial();
  backup.trash.push({kind:'item',projectId:backup.activeId,index:0,removedAt:1,value:model.newItem('测试','P2')});
  const next = model.appendProjects(db,backup,model.credentialsToImport(db,backup));
  assert.notEqual(next,backup.activeId);
  assert.equal(db.trash[0].projectId,next);
  assert.notEqual(db.projects[0].name,db.projects[1].name);
  assert.equal(model.documentSuffix('现有\n\n---\n\n新增','新增'),'');
  assert.doesNotThrow(()=>model.parse(JSON.stringify(db)));
  db.trash[0].projectId='missing';
  assert.throws(()=>model.parse(JSON.stringify(db)));
});

test('切换项目保留各自操作，清空可跨项目撤销，保护方式改变后不能撤回旧账密', () => {
  const noop = ()=>{};
  const db=model.initial(),first=db.activeId;
  db.projects.push(model.initial().projects[0]);
  const ctx = loadScripts(['记录历史','记录操作'],{db,view:'pool',toast:noop,hideToast:noop,closeMenu:noop,selected:null});
  const history = vm.runInContext('undoHistory',ctx);
  const actions = [];
  history.record('清空',()=>actions.push('清空'),{action:'emptyTrash'});
  history.record('编辑',()=>actions.push('编辑'));
  db.activeId=db.projects[1].id;
  history.reset(true);
  assert.equal(history.canUndoClear,true);
  history.record('账密',()=>actions.push('账密'),{vaultChange:true});
  history.forgetVault();
  history.undo();
  history.undo();
  assert.deepEqual(actions,['清空']);
  db.activeId=first;
  history.reset(true);
  history.undo();
  assert.deepEqual(actions,['清空','编辑']);
});

test('解析失败或切换未成功时，后续保存仍写入原文件', async () => {
  const original = model.initial(), other = model.initial();
  const files = [JSON.stringify(original), JSON.stringify(other)];
  let active = 0, receive, rejectSwitch = false;
  const bridge = {
    addEventListener(_,fn){receive=fn},
    postMessage({id,cmd,data}){
      if(!id)return;
      let value, error;
      if(cmd==='read')value=files[active];
      if(cmd==='open')value=files[1];
      if(cmd==='finishOpen'&&data==='accept'){
        if(rejectSwitch)error='切换失败';
        else active=1;
      }
      if(cmd==='write')files[active]=data;
      queueMicrotask(()=>receive({data:{id,value,error}}));
    }
  };
  const noop = ()=>{};
  const ctx = loadScripts(['桌面接口'],{
    window:{chrome:{webview:bridge},addEventListener:noop},document:{addEventListener:noop},
    $:()=>({dataset:{},classList:{toggle:noop}}),root:{},modal:{querySelector:()=>null},
    photos:{viewer:{}},appearance:{apply:noop},vaultAccess:{resetSession:noop},
    db:null,parse:model.parse,clearTimeout,resetWorkspace:noop,toast:noop,showDialog:noop,esc:String,
    shortcuts:{activate:noop}
  });
  const app = vm.runInContext('desktopApp',ctx);
  await app.start();
  for(const invalid of [true,false]){
    rejectSwitch=!invalid;
    other.projects[0].name=invalid?'\uFEFF':'正常项目';
    const candidate=files[1]=JSON.stringify(other);
    await app.command('open');
    assert.equal(ctx.db.activeId,original.activeId);
    assert.equal(ctx.root.inert,false);
    ctx.db.documentDraft+='新内容';
    app.persist();
    await app.command('save');
    assert.equal(files[1],candidate);
    assert.equal(JSON.parse(files[0]).documentDraft,ctx.db.documentDraft);
  }
  rejectSwitch=false;
  await app.command('open');
  assert.equal(active,1);
  assert.equal(ctx.db.activeId,other.activeId);
});
