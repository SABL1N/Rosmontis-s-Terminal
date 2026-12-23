'use strict';

// 小列表直接渲染。长列表只在视口及其上下缓冲区装入条目，数据和复制顺序不依赖 DOM。
function createRowBlocks(list,main){
  const blocks=new Map();
  let nextIndex=0;
  // 纯网站、单字段与双字段的高度不同。只计字段行数，不读取字段值。
  function fieldCount({rows,start,end}){
    let lines=0;
    for(let i=start;i<end;i++)lines+=vault.lineCount(rows[i]);
    return lines;
  }
  function rowMarkup(rows,draw=entry){
    if(listing.count<=40)return rows.map(draw).join('');
    const blockSize=view==='vault'?20:16;
    let html='';
    for(let start=0;start<rows.length;start+=blockSize){
      const end=Math.min(rows.length,start+blockSize);
      const index=String(nextIndex++),block={rows,start,end,draw};
      blocks.set(index,block);
      let style='--rows:'+(end-start);
      if(view==='vault')style+=';--fields:'+fieldCount(block);
      html+='<div class="rowBlock" data-block="'+index+'" style="'+style+'"></div>';
    }
    return html;
  }
  function fillBlock(node){
    if(node.firstChild)return;
    const {rows,start,end,draw}=blocks.get(node.dataset.block);
    let html='';
    for(let i=start;i<end;i++)html+=draw(rows[i]);
    node.innerHTML=html;
  }
  const nearList=new IntersectionObserver(changes=>{
    for(const {target,isIntersecting} of changes){
      if(!target.isConnected)continue;
      if(isIntersecting)fillBlock(target);
      else if(target.firstChild&&(!drag||!target.contains(drag.row))){
        if(view==='vault')vault.maskWithin(target);
        target.replaceChildren();
      }
    }
  },{root:main,rootMargin:'420px 0px'});

  // 块按画面从上到下排列。二分找到首屏，只测量附近的块，读完位置后再写 DOM。
  function fillViewport(nodes){
    let lo=0,hi=nodes.length;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(nodes[mid].getBoundingClientRect().bottom<=0)lo=mid+1;
      else hi=mid;
    }
    let end=lo;
    while(end<nodes.length&&nodes[end].getBoundingClientRect().top<innerHeight)end++;
    for(let i=lo;i<end;i++)fillBlock(nodes[i]);
  }
  function attach(parent){
    if(!blocks.size)return;
    const nodes=parent.querySelectorAll('.rowBlock');
    for(const node of nodes)nearList.observe(node);
    fillViewport(nodes);
  }
  function render(){
    if(drag)endDrag(false);
    nearList.disconnect();
    blocks.clear();
    nextIndex=0;
    list.innerHTML=view==='draft'?'':listMarkup(rowMarkup);
    attach(list);
  }
  function findRow(id){
    const selector='[data-id="'+CSS.escape(id)+'"]';
    const row=list.querySelector(selector);
    if(row)return row;
    // 新增或换分类后，目标可能在尚未装载的屏外块。
    for(const [index,{rows,start,end}] of blocks){
      for(let i=start;i<end;i++){
        if((view==='trash'?rows[i].value:rows[i]).id!==id)continue;
        const block=list.querySelector('[data-block="'+index+'"]');
        fillBlock(block);
        return block.querySelector(selector);
      }
    }
  }
  function reveal(item,highlight=false){
    const row=findRow(item.id);
    if(!row)return;
    row.scrollIntoView({block:highlight?'center':'nearest'});
    if(highlight){
      row.classList.add('located');
      row.addEventListener('animationend',()=>row.classList.remove('located'),{once:true});
    }
  }
  // 手动折叠和拖动时悬停展开走同一路径，保留其余组和拖动源节点。
  function toggleGroup(header,expandOnly=false){
    const button=header.querySelector('.fold');
    if(!button)return;
    const section=header.parentElement,key=section.dataset.group;
    const opening=button.getAttribute('aria-expanded')==='false';
    const group=listing.groups.find(g=>g.key===key);
    if(!group||(expandOnly&&(!opening||!group.rows.length)))return;
    if(view==='pool'){
      if(opening)folded.delete(key);
      else folded.add(key);
      button.setAttribute('aria-label',(opening?'折叠':'展开')+titleOf(key));
    }else{
      if(view==='vault')vault.hide();
      (view==='vault'?vaultGroups:textGroups).fold(key);
    }
    button.setAttribute('aria-expanded',String(opening));
    if(opening){
      section.insertAdjacentHTML('beforeend',rowMarkup(group.rows,view==='vault'?vault.row:entry));
      attach(section);
    }else{
      for(const node of section.querySelectorAll('.rowBlock')){
        nearList.unobserve(node);
        blocks.delete(node.dataset.block);
      }
      while(header.nextSibling)header.nextSibling.remove();
      // 下方原本在屏外的组可能已进入视口，不等下一帧的观察回调。
      fillVisible();
    }
    if(view==='vault')vaultLabels.prepare();
    return true;
  }

  function updateVaultHeights(){
    for(const block of list.querySelectorAll('.rowBlock')){
      block.style.setProperty('--fields',fieldCount(blocks.get(block.dataset.block)));
    }
    if(drag?.active)locateDrop(drag.x,drag.y);
  }
  function refreshVaultRows(batch){
    // 只替换占位行，保留正在拖动、查看或操作的节点。
    const changed=new Map(batch.map(item=>[item.id,item]));
    if(batch.some(item=>item.box.startsWith('group1:'))){
      const names=list.querySelectorAll('.vaultHeader .fold bdi');
      listing.groups.forEach((group,index)=>{
        const item=changed.get(group.key);
        if(!item||!names[index])return;
        group.name=vaultGroups.title(item);
        names[index].dataset.tip=names[index].textContent=group.name;
      });
    }
    for(const row of list.querySelectorAll('.credential.unavailable')){
      const item=changed.get(row.dataset.id);
      if(item)row.outerHTML=vault.row(item);
    }
    if(drag?.active)locateDrop(drag.x,drag.y);
  }

  function releaseDrag(row){
    // 拖动期间保留捕获指针的行，松手后重新判断是否需要卸载。
    const block=row.closest('.rowBlock');
    if(block?.isConnected){nearList.unobserve(block);nearList.observe(block)}
  }
  function fillVisible(){
    if(blocks.size)fillViewport(list.querySelectorAll('.rowBlock'));
  }
  return {render,reveal,findRow,toggleGroup,refreshVaultRows,updateVaultHeights,releaseDrag,fillVisible};
}
