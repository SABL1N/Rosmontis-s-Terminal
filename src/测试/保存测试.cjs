'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const loadScripts = require('./加载脚本');

async function setup(){
  const noop=()=>{}, writes=[], messages=[];
  let receive;
  const bridge={
    addEventListener(_,listener){receive=listener},
    postMessage({cmd,id,data}){
      if(!id)return;
      messages.push(cmd);
      const respond=(value,error)=>receive({data:{id,value,error}});
      if(cmd==='write')writes.push({snapshot:JSON.parse(data),respond});
      else respond(cmd==='read'?'{}':null);
    }
  };
  const ctx=loadScripts(['桌面接口'],{
    db:null,window:{chrome:{webview:bridge},addEventListener:noop},document:{addEventListener:noop},
    $:()=>({dataset:{},classList:{toggle:noop}}),modal:{querySelector:()=>null},
    photos:{viewer:{}},appearance:{apply:noop},vaultAccess:{resetSession:noop},
    parse:JSON.parse,setTimeout,clearTimeout,resetWorkspace:noop,toast:noop,esc:String,shortcuts:{activate:noop}
  });
  const app=vm.runInContext('desktopApp',ctx);
  await app.start();
  return {app,db:ctx.db,writes,messages};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));

test('慢速保存期间继续编辑，只提交最新快照，主动保存不等草稿计时器',async()=>{
  const {app,db,writes}=await setup();
  db.draft='初稿';app.persist();
  for(let i=0;i<5;i++){db.draft='修订'+i;app.persist(true)}
  assert.equal(writes.length,1);
  const saving=app.command('save');
  writes[0].respond();
  await settle();
  assert.deepEqual(writes.map(w=>w.snapshot.draft),['初稿','修订4']);
  writes[1].respond();
  await saving;
  await app.command('save');
  assert.equal(writes.length,2);
});

test('准备替换时文件发生修改，原账密保留且继续保存新编辑',async()=>{
  const {app,db,writes,messages}=await setup();
  db.credentials=['old'];
  await assert.rejects(app.replaceVault(async()=>{
    db.draft='新编辑';
    app.persist();
    return {...db,credentials:['new']};
  }),/内容已变化/);
  assert.deepEqual(db.credentials,['old']);
  assert.ok(messages.includes('vaultClear'));
  assert.equal(writes.length,1);
  assert.deepEqual(writes[0].snapshot,{credentials:['old'],draft:'新编辑'});
  writes[0].respond();
  await settle();
});

test('替换落盘时有普通修改，后续快照不能写回原账密',async()=>{
  const {app,db,writes}=await setup();
  db.credentials=['old'];
  const unchanged=app.trackRevision();
  const replacing=app.replaceVault(async()=>({...db,credentials:['new']}));
  await settle();
  db.draft='新编辑';app.persist();
  assert.equal(writes.length,1);
  writes[0].respond();
  await replacing;
  assert.equal(unchanged(),false);
  assert.deepEqual(writes[1].snapshot,{credentials:['new'],draft:'新编辑'});
  writes[1].respond();
  await settle();
});

test('替换写入失败不切换，重试成功使旧版本失效且无需重复保存',async()=>{
  const {app,db,writes}=await setup();
  db.credentials=['old'];
  const unchanged=app.trackRevision();
  const prepare=async()=>({...db,credentials:['new']});
  const failed=app.replaceVault(prepare);
  await settle();
  writes[0].respond(null,'写入失败');
  await assert.rejects(failed,/写入失败/);
  assert.deepEqual(db.credentials,['old']);
  assert.ok(unchanged());
  const retry=app.replaceVault(prepare);
  await settle();
  writes[1].respond();
  await retry;
  assert.deepEqual(db.credentials,['new']);
  assert.ok(!unchanged());
  await app.command('save');
  assert.equal(writes.length,2);
});
