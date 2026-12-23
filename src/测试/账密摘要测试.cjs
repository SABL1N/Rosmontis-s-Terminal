'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const loadScripts=require('./加载脚本');

// 手动返回模拟摘要和触发到期回调，无需等待真实计时器或访问系统密码库。
function setup(){
  const requests=[],timers=new Map();
  const ctx=loadScripts(['账密摘要'],{
    db:{credentialGroups:[]},view:'vault',
    desktopApp:{describeVault:boxes=>new Promise(reply=>requests.push({boxes,reply}))},
    listRenderer:{refreshVaultRows(){},updateVaultHeights(){}},
    setTimeout(fn,ms){timers.set(fn,ms);return fn},
    clearTimeout(fn){timers.delete(fn)}
  });
  const labels=vm.runInContext('vaultLabels',ctx);
  function show(rows){
    ctx.view=rows?'vault':'pool';
    ctx.listing={groups:[{key:'',rows}]};
    labels.prepare();
  }
  async function respond(title){
    const {boxes,reply}=requests.shift();
    reply(boxes.map(()=>({title,account:'隐藏值',hideAccount:true,hasPassword:true})));
    await new Promise(setImmediate);
  }
  return {labels,requests,timers,show,respond};
}

test('离开账密页后复用摘要，短时间返回取消释放，空闲到期再读取',async()=>{
  const {labels,requests,timers,show,respond}=setup();
  const item={id:'a',box:'dpapi1:模拟'};
  show([item]);
  await respond('测试');
  assert.equal(labels.info(item).account,'');
  show(null);
  assert.deepEqual([...timers.values()],[60000]);
  show([item]);
  assert.equal(timers.size,0);
  assert.equal(requests.length,0);
  show(null);
  const expire=timers.keys().next().value;
  expire();
  assert.equal(labels.info(item).pending,true);
  show([item]);
  assert.equal(requests.length,1);
  await respond('重新读取');
  assert.equal(labels.info(item).title,'重新读取');
});

test('切换数据文件会取消后续批次，同 ID 的旧响应不能覆盖新记录',async()=>{
  const {labels,requests,show,respond}=setup();
  const old=Array.from({length:90},(_,id)=>({id,box:'dpapi1:旧'+id}));
  const other={id:0,box:'dpapi1:新'};
  show(old);
  assert.equal(requests[0].boxes.length,32);
  labels.clear();
  show([other]);
  assert.equal(requests.length,1);
  await respond('旧标题');
  assert.equal(labels.info(old[0]).pending,true);
  assert.equal(labels.info(other).pending,true);
  assert.deepEqual([...requests[0].boxes],[other.box]);
  await respond('新标题');
  assert.equal(labels.info(other).title,'新标题');
  assert.equal(requests.length,0);
});
