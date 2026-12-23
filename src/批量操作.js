'use strict';

// 只选取当前列表里的记录，按分组和组内顺序处理，包括尚未渲染的行。
let copyingBatch=null;
function batchItems(){
  if(!selected?.size||copyingBatch===selected)return [];
  if(!taskViews.includes(view)&&!isPromptView())return [];
  const items=visibleItems().filter(item=>selected.has(item.id));
  return items.length===selected.size?items:[];
}

function updateBatch(){
  const busy=copyingBatch===selected,allPicked=selected.size===listing.count;
  $('#picked').textContent='已选 '+selected.size+' 条';
  $('#pickAll').hidden=allPicked;
  $('#pickNone').hidden=!allPicked;
  $('#pickAll').disabled=$('#pickNone').disabled=busy;
  $('#copyBatch').disabled=$('#moreBatch').disabled=!selected.size||busy;
}

function cancelBatch(){
  selected=null;paintList();
  if(listing.query)$search.focus({preventScroll:true});else $('#startBatch').focus({preventScroll:true});
}

function markSelected(row,picked){
  row.setAttribute('aria-pressed',String(picked));
  row.querySelector('use').setAttribute('href',picked?'#i-select':'#i-box');
}

function setAllSelected(picked){
  if(copyingBatch===selected)return;
  selected.clear();
  if(picked)for(const {rows} of listing.groups)for(const item of rows)selected.add(item.id);
  for(const row of list.querySelectorAll('button.entry'))markSelected(row,picked);
  updateBatch();
}

function toggleSelection(row){
  if(copyingBatch===selected)return;
  const id=row.dataset.id;
  const picked=!selected.delete(id);
  if(picked)selected.add(id);
  markSelected(row,picked);
  updateBatch();
}

async function copySelected(start=false,lead){
  const batch=selected;
  if(!batch||copyingBatch===batch)return;
  const items=batchItems();
  if(!items.length){toast('请先勾选要复制的内容');return}
  if(start&&!items.every(t=>t.state==='open')){toast('仅待办支持复制并开始');return}
  copyingBatch=batch;
  updateBatch();
  try{
    const parts=combinedParts(items,lead);
    if(start){
      await copyAndStart(parts,items,()=>selected===batch);
      if(lead&&selected===null&&items.every(t=>t.state==='done'))textGroups.used([lead]);
    }else if(await copyContent(parts,null)&&selected===batch){
      cancelBatch();
      if(lead||isPromptView())textGroups.used(lead?[lead]:items);
      toast((lead?'已组合复制 ':'已复制 ')+items.length+(isPromptView()?' 条文本':' 条记录'));
    }
  }finally{
    if(copyingBatch===batch)copyingBatch=null;
    if(selected===batch)updateBatch();
  }
}

function chooseLead(){
  const {groups}=collectCategories(db.prompts,db.textGroups,'',g=>g.name);
  const search=db.prompts.length>8?'<input type="search" class="field" id="findLead" placeholder="搜索标题或分类" aria-label="搜索标题或分类">':'';
  const start=batchItems().every(t=>t.state==='open')?
    '<label class="leadStart"><input type="checkbox" id="leadStart">复制并开始'+keyHTML('Shift+Click')+'</label>':'';
  showDialog('组合复制 · 选择前置文本',start+search+'<div id="leadList"></div>','batchDialog');
  const list=$('#leadList'),field=$('#findLead');
  function display(){
    const query=field?.value.trim().toLowerCase();
    list.innerHTML=groups.map(({name,rows})=>{
      if(!rows.length)return '';
      const matches=!query||name.toLowerCase().includes(query)?rows:rows.filter(t=>t.title.toLowerCase().includes(query));
      if(!matches.length)return '';
      const title=db.textGroups.length?'<p class="truncate">'+esc(name)+'</p>':'';
      return title+matches.map(t=>`<button class="option" data-lead="${t.id}">${icon('bookmark')}<bdi class="truncate">${esc(t.title)}</bdi></button>`).join('');
    }).join('')||'<p>没有匹配的文本</p>';
  }
  if(field){field.oninput=display;field.focus()}
  display();
  list.onclick=e=>{
    const button=e.target.closest('[data-lead]');
    if(!button)return;
    const lead=db.prompts.find(t=>t.id===button.dataset.lead);
    if(!lead)return;
    const begin=!!start&&(e.shiftKey||$('#leadStart').checked);
    modal.close();
    copySelected(begin,lead);
  };
}

// 仅替换所选记录占用的位置，跨组移动后仍按屏幕顺序排列。撤销复用原数组。
function moveBatchToGroup(items,id){
  const text=isPromptView(),key=text?'groupId':'priority';
  if(items.every(t=>(t[key]||'')===id)){toast('所选内容已在此'+(text?'分类':'分组'));return}
  const rows=viewItems(),picked=new Set(items),before=[];
  const name=text?textGroups.title(db.textGroups.find(g=>g.id===id)):titleOf(id);
  if(text)textGroups.expand(id);
  else{ensureTaskLevel(current(),id);folded.delete(id)}
  const now=Date.now();
  for(let i=0;i<rows.length;i++){
    const item=rows[i];
    if(!picked.has(item))continue;
    rows[i]=items[before.length];
    before.push({i,item,group:item[key],updatedAt:item.updatedAt});
    if(id)item[key]=id;
    else delete item[key];
    item.updatedAt=now;
  }
  selected=null;
  commitChange('已将 '+items.length+' 条移到「'+name+'」',()=>{
    for(const {i,item,group,updatedAt} of before){
      rows[i]=item;
      if(group)item[key]=group;
      else delete item[key];
      item.updatedAt=updatedAt;
    }
  },{targets:[rows,...items]});
}

function chooseBatchGroup(items){
  const text=isPromptView();
  const choices=text?[...db.textGroups,{id:'',name:'未分类'}].map(g=>
    `<button class="option" data-level="${g.id}">${icon('folder')}<bdi class="truncate">${esc(g.name)}</bdi></button>`
  ).join(''):priorityButtons();
  showDialog(text?'移到分类':'移到分组',`<div id="batchGroups" class="${text?'':'taskChoices'}">${choices}</div>`,'batchDialog');
  $('#batchGroups').onclick=e=>{
    const button=e.target.closest('button[data-level]');
    if(!button)return;
    modal.close();
    moveBatchToGroup(items,button.dataset.level);
  };
}

// 在目标项目内匹配自定义组名，绝不把另一项目的局部 ID 当作目标分组。
function transferTasks(items,copy){
  const owners=new Set(items.map(t=>listing.owners?.get(t.id)||current()));
  const candidates=db.projects.filter(p=>!owners.has(p));
  const filter=candidates.length>7?'<input class="field" id="batchTargetFilter" type="search" placeholder="搜索项目">':'';
  const custom=items.some(t=>t.priority.startsWith('g-'));
  showDialog(copy?'复制到其他项目':'移动到其他项目',filter+
    (custom?'<p class="transferNote">自定义分组按名称匹配，无同名分组时放入未分组。</p>':'')+
    '<div id="batchTargets"></div>','batchDialog');
  const targets=$('#batchTargets'),field=$('#batchTargetFilter');
  function paint(){
    const term=field?.value.trim().toLowerCase();
    targets.innerHTML=candidates.filter(p=>!term||p.name.toLowerCase().includes(term)).map(p=>
      `<button class="option" data-destination="${p.id}">${icon('cube')}<bdi class="truncate">${esc(p.name)}</bdi></button>`).join('')||'没有匹配的项目';
  }
  if(field){field.oninput=paint;field.focus()}
  paint();
  targets.onclick=e=>{
    const id=e.target.closest('button')?.dataset.destination;
    const to=candidates.find(p=>p.id===id);
    if(!to)return;
    modal.close();selected=null;
    applyTaskTransfer(items,copy,owners,to);
  };
}

// 将撤销回调与弹窗的作用域隔离，关闭后不再持有候选项目列表和 DOM。
function applyTaskTransfer(items,copy,owners,to){
  const copyTo=items.map(t=>{
    const from=listing.owners?.get(t.id)||current();
    const group=customGroup(t.priority,from);
    const priority=group?.name?to.taskGroups.find(g=>g.name?.toLowerCase()===group.name.toLowerCase())?.id||'inbox':t.priority;
    ensureTaskLevel(to,priority);
    return {...t,id:copy?uid():t.id,priority};
  });
  const restore=[];
  if(!copy){
    const chosen=new Set(items);
    for(const p of owners){
      const positions=[];
      let left=0;
      p.items.forEach((t,i)=>{if(chosen.has(t))positions.push([i,t]);else p.items[left++]=t});
      p.items.length=left;
      restore.push({rows:p.items,positions});
    }
  }
  // 保持数组引用及选中时的显示顺序。
  const dest=to.items;
  for(let i=dest.length-1;i>=0;i--)dest[i+copyTo.length]=dest[i];
  copyTo.forEach((t,i)=>dest[i]=t);
  commitChange('已'+(copy?'复制':'移动')+items.length+' 条到「'+to.name+'」',()=>{
    const added=new Set(copyTo);
    let kept=0;
    for(const t of dest)if(!added.has(t))dest[kept++]=t;
    dest.length=kept;
    for(const {rows,positions} of restore){
      let read=rows.length-1,index=positions.length-1;
      for(let write=read+positions.length;write>=0;write--)
        rows[write]=write===positions[index]?.[0]?positions[index--][1]:rows[read--];
    }
  },{owners:[...owners,to].map(p=>p.id),targets:[dest,...restore.map(({rows})=>rows)]});
}

function storeSelection(items){
  const text=items.map(t=>t.text).join('\n\n---\n\n');
  openEntryEditor({isPrompt:true,initialText:text,onSaved:()=>{selected=null;paintList()}});
}

function batchActions(){
  const items=batchItems();
  if(!items.length)return;
  const text=isPromptView(),open=items.every(t=>t.state==='open');
  const entries=[];
  function add(id,symbol,label,action,key=''){
    entries.push({id,symbol,label,action,key});
  }
  function transition(state,message){
    selected=null;
    changeStates(items,state,message+' '+items.length+' 条任务');
  }
  if(!text&&db.prompts.length)add('lead','bookmark','组合复制',chooseLead);
  if(open)add('copyStart','copy','复制并开始',()=>copySelected(true),'Ctrl+Shift+C');
  const local=!listing.owners||items.every(t=>listing.owners.get(t.id)===current());
  if(!text){
    const sources=new Set(items.map(t=>listing.owners?.get(t.id)||current()));
    if(db.projects.some(p=>!sources.has(p))){
      add('moveProject','switch','移动到其他项目',()=>transferTasks(items,false));
      add('copyProject','cube','复制到其他项目',()=>transferTasks(items,true));
    }
    add('storeText','document','存入文本存储',()=>storeSelection(items));
  }
  if(local&&(open||text&&db.textGroups.length))add('group','folder',text?'移到分类':'移到分组',()=>chooseBatchGroup(items));
  if(open)add('start','start','开始处理',()=>transition('done','已开始处理'));
  if(!text&&items.every(t=>t.state!=='archive'))add('complete','checked','标记完成',()=>transition('archive','已完成'));
  if(!text&&items.every(t=>t.state!=='open'))add('restore','restore','恢复到待办',()=>transition('open','已恢复'));
  if(local)add('trash','trash','移到回收站',()=>{
    ask('移到回收站？','已选 '+items.length+' 条'+(text?'文本':'任务'),'移入',()=>{
      selected=null;
      recycleBin.moveSelected(items);
    },true,'deleteDialog');
  });
  showDialog('已选 '+items.length+' 条',entries.map(({id,symbol,label,key})=>
    `<button class="option${id==='trash'?' red':''}" data-batch="${id}">${icon(symbol)}${label}${key?keyHTML(key):''}</button>`
  ).join(''),'batchDialog');
  for(const {id,action} of entries)$(`[data-batch="${id}"]`).onclick=()=>{modal.close();action()};
}

function bindBatch(){
  $('#startBatch').onclick=()=>{
    hideToast();closeMenu();
    selected=new Set();
    paintList();
    $('#cancelBatch').focus({preventScroll:true});
  };
  $('#cancelBatch').onclick=cancelBatch;
  $('#pickAll').onclick=()=>setAllSelected(true);
  $('#pickNone').onclick=()=>setAllSelected(false);
  $('#copyBatch').onclick=()=>copySelected();
  $('#moreBatch').onclick=batchActions;
}
