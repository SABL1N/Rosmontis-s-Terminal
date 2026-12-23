'use strict';

// 列表、搜索结果和批量选择始终使用同一份显示顺序。
function visibleItems(){
  if(listing.groups.length===1)return listing.groups[0].rows;
  return listing.groups.flatMap(group=>group.rows);
}

function previewText(text){
  const {keyword,query}=listing;
  if(!query)return esc(text);
  const i=text.toLowerCase().indexOf(query);
  if(i<0)return esc(text);
  // 缩放窗口时由 CSS 根据行内剩余宽度截断上下文。复制和编辑仍用完整原文。
  const before=text.slice(0,i).replace(/\s+/g,' ');
  const prefix=before?'<span class="context"><bdi>'+esc(before)+'</bdi></span>':'';
  return prefix+'<mark>'+esc(text.slice(i,i+keyword.length))+'</mark>'+esc(text.slice(i+keyword.length).replace(/\s+/g,' '));
}
function entryAction(action,label,symbol=action,alternate){
  const hint=alternate?` data-tip-keys="${esc(alternate.keys)}" data-tip-action="${esc(alternate.label)}"`:'';
  return `<button class="icon" data-act="${action}" aria-label="${label}"${hint}>${icon(symbol)}</button>`;
}
// 翻页、折叠和多选会重新绘制同一条目。只复用原文未变的路径和位置，不缓存图片数据。
const entryImageCache=new WeakMap();
function entryImages(item){
  const cached=entryImageCache.get(item);
  const text=item.text||'';
  if(cached?.text===text)return cached.refs;
  if(!text.includes('![')){
    if(cached)entryImageCache.delete(item);
    return [];
  }
  const refs=imageReferences(text);
  entryImageCache.set(item,{text,refs});
  return refs;
}
function entryText(t,refs=entryImages(t)){
  let body=t.name??t.text;
  if(refs.length){
    const pieces=[];
    let pos=0;
    for(const ref of refs){
      pieces.push(body.slice(pos,ref.from));
      pos=ref.to;
    }
    pieces.push(body.slice(pos));
    body=pieces.join(' ').trim()||photos.filename(refs[0].path);
  }
  if(!t.title)return previewText(body);
  if(!listing.query||t.title.toLowerCase().includes(listing.query)||!body.toLowerCase().includes(listing.query))return previewText(t.title);
  return `<span class="promptName">${esc(t.title)}</span><span class="clip snippet">${previewText(body)}</span>`;
}
function dragGrip(){
  return '<span class="grip" aria-hidden="true" data-tip="拖动排序">'+icon('dots','sm')+'</span>';
}
function entry(t){
  const prompt=isPromptView(),active=t.state==='open';
  const attrs=`data-id="${t.id}"`;
  const refs=entryImages(t);
  const text=`<span class="clip">${entryText(t,refs)}</span>`;
  if(selected){
    const picked=selected.has(t.id);
    return `<button class="entry" ${attrs} data-act="check" aria-pressed="${picked}">
      <span class="check">${icon(picked?'select':'box')}</span>
      <span class="textBtn">${text}</span>
    </button>`;
  }
  const movable=!projectScope&&!listing.query&&(prompt?!db.recentPrompts:active);
  if(listing.owners){
    return `<div class="entry" ${attrs}>
      ${entryAction('revealTask','定位到'+titleOf(taskView(t.state)),views[taskView(t.state)][1])}
      <button class="textBtn" data-act="edit">${text}</button>
      ${entryAction('copy','复制全文','copy',active&&{keys:'Shift+Click',label:'复制并开始'})}
    </div>`;
  }
  let control='';
  if(!prompt){
    const [action,label,mark]=active?['start','开始处理',icon('start')]:
      ['restore','恢复到待办',icon(views[t.state][1],'status')+icon('restore','restore')];
    control=`<button class="icon check" data-act="${action}" aria-label="${label}">${mark}</button>`;
  }
  return `<div class="entry${movable?' movable':''}" ${attrs}>
    ${movable?dragGrip():''}
    ${control}
    ${projectScope&&active?badge(t.priority):''}
    <button class="textBtn" data-act="edit">${text}</button>
    ${prompt?'<button class="icon pinText" data-act="pinText" aria-pressed="'+!!t.pinned+'" aria-label="'+(t.pinned?'取消置顶':'分类内置顶')+'">'+icon('pin','sm')+'</button>':''}
    ${refs.length?entryAction('viewImage','查看图片','image'):''}
    ${entryAction('copy',prompt?'复制正文':'复制全文','copy',active&&{keys:'Shift+Click',label:'复制并开始'})}
    ${prompt||t.state==='archive'?'':entryAction('complete','标记完成','checked')}
    ${entryAction('delete','删除','trash')}
  </div>`;
}

function projectGroup(state,rows,rowMarkup){
  const [title,ic]=state==='open'?['待办','stack']:views[state];
  return `<section class="matchGroup"><h2 class="matchTitle">${icon(ic,'sm')}${title}<span class="num">${rows.length}</span></h2>${rowMarkup(rows)}</section>`;
}
function emptySearch(){
  const {matchCount,matched}=listing;
  const label=listing.owners?'全部项目':projectScope?'整个项目':titleOf(view);
  const counts=stateOrder.map(state=>{
    const n=matched[state];
    return n?(state==='open'?'待办':titleOf(state))+' '+n+' 条':'';
  }).filter(Boolean);
  const info=matchCount?
    `${counts.join(' · ')}<button class="btn" data-act="expandSearch">查看整个项目的 ${matchCount} 条匹配记录</button>`:
    '<button class="link" data-act="exitSearch">清空搜索</button>';
  return `<div id="empty" role="status">${icon('search')}<strong>${label}中没有匹配的记录</strong>${info}</div>`;
}
function group(p,items,rowMarkup){
  const manage=!listing.query&&!selected,custom=p.startsWith('g-'),movable=manage&&p!=='inbox';
  const hide=manage&&folded.has(p),name=esc(titleOf(p));
  const action=(custom?'编辑':'删除')+'分组「'+name+'」';
  const tip=custom?'编辑分组，拖动调整位置':'点击删除分组，拖动交换待办';
  const label=movable?
    `<button class="taskName" data-act="editTaskGroup" data-tip="${tip}" aria-label="${action}">${badge(p)}</button>`:badge(p);
  const fold=manage&&items.length?
    `<button class="fold" aria-expanded="${!hide}" data-act="fold" aria-label="${hide?'展开':'折叠'}${name}">${icon('down','sm')}</button>`:'';
  return `<section class="group taskGroup" data-group="${p}">
    <div class="groupHeader taskHeader${movable?' movable':''}${items.length?'':' emptyGroup'}">
      ${fold}${label}<span class="num">${items.length}</span>
      ${manage?`<button class="icon groupAdd" data-act="add" aria-label="记录到${name}">${icon('plus')}</button>`:''}
    </div>${hide?'':rowMarkup(items)}</section>`;
}

function listMarkup(rowMarkup){
  const {groups,query,count}=listing;
  if(view==='trash')return recycleBin.markup(rowMarkup);
  if(view==='vault')return vaultGroups.markup(rows=>rowMarkup(rows,vault.row));
  if(isPromptView())return textGroups.markup(rowMarkup);
  if(view==='pool'&&!projectScope&&(!query||count)){
    const add=selected||query?'':`<button class="link newTaskGroup" data-act="newTaskGroup">${icon('plus','sm')}新建分组</button>`;
    return groups.map(({key,rows})=>group(key,rows,rowMarkup)).join('')+add;
  }
  if(!count){
    if(query)return emptySearch();
    const title=projectScope?'项目中暂无记录':view==='done'?'暂无进行中的记录':'暂无完成的任务';
    return `<div id="empty"><strong>${title}</strong></div>`;
  }
  if(listing.owners)return groups.map(({project,rows})=>
    `<section class="matchGroup"><h2 class="matchTitle">${icon('cube','sm')}<bdi class="truncate">${esc(project.name)}</bdi><span class="num">${rows.length}</span></h2>${rowMarkup(rows)}</section>`).join('');
  if(projectScope)return groups.map(({key,rows})=>projectGroup(key,rows,rowMarkup)).join('');
  const copy=selected?'':`<button class="link" data-act="copyList">${icon('copy','sm')}复制清单</button>`;
  const batch=selected||query?'':view==='done'?
    `<button class="link taskBatch" data-act="completeAll" data-tip="完成当前项目中正在进行的 ${count} 条任务">${icon('checked','sm')}全部完成</button>`:
    `<button class="link taskBatch recycleAll" data-act="recycleCompleted" data-tip="将当前项目的 ${count} 条完成任务移入回收站">${icon('trash','sm')}一键回收</button>`;
  return `<section class="group">
    <div class="resultBar"><span>${query?'搜索结果':'最近更新'}</span><div>${copy}${batch}</div></div>
    ${rowMarkup(groups[0].rows)}
  </section>`;
}
