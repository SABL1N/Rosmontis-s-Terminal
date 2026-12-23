// 在源码目录执行 node --test 测试/复制测试.cjs。仅解析正文，不读取图片或访问剪贴板。
const test = require('node:test');
const assert = require('node:assert/strict');
const loadScripts = require('./加载脚本');
const model = loadScripts(['codemirror.min','Markdown编辑器','列表','复制'],{photos:{localPath:path=>path}});
const combine = (...texts)=>model.combinedParts(texts.map(text=>({text})));

test('复制单条保留原文，不追加分隔线', () => {
  const text = '第一行\n  缩进\n\n最后一行';
  assert.equal(combine(text).map(p=>p.text).join(''),text);
});

test('复制清单和多选复制都在首尾与条目间加独立的分隔线', () => {
  const parts = combine('甲\n第二行','乙\n  缩进','丙');
  assert.equal(parts.map(p=>p.text).join(''),'---\n甲\n第二行\n---\n乙\n  缩进\n---\n丙\n---');
});

test('跨条目的分隔线不改变图片位置，前一条未闭合的代码块不影响下一条', () => {
  const parts = combine('~~~\n示例','图前![图片](D:/sample.png)图后','末条');
  const image = parts.findIndex(p=>p.path);
  assert.equal(parts[image]?.path,'D:/sample.png');
  assert.equal(parts.slice(0,image).map(p=>p.text).join(''),'---\n~~~\n示例\n---\n图前');
  assert.equal(parts.slice(image+1).map(p=>p.text).join(''),'图后\n---\n末条\n---');
});

test('前置文本只取正文，单条任务也有边界，图片仍按原位置复制', () => {
  const lead={title:'不复制标题',text:'参考![图](D:/lead.png)后处理'};
  const parts=model.combinedParts([{text:'任务![图](D:/task.png)'}],lead);
  assert.equal(parts.map(p=>p.path?'['+p.path+']':p.text).join(''),
    '参考[D:/lead.png]后处理\n\n---\n任务[D:/task.png]\n---');
  assert.equal(model.combinedParts([{text:'甲'},{text:'乙'}],{text:'前言'}).map(p=>p.text).join(''),
    '前言\n\n---\n甲\n---\n乙\n---');
});
