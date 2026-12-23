'use strict';

// 格式标记可跨越，图片和单元格边界不能跨越。仅在查找时将可读正文映射回源码位置。
function searchableContent(view){
  const doc=view.state.doc,tree=markdownTree(view),raw=doc.toString();
  if(!tree)return {doc,text:raw};
  const resolve=typeof documentSyntax==='undefined'?
    (node,url)=>({src:!!url,to:node.to}):documentSyntax.destinations(doc,tree);
  const hidden=new Uint8Array(raw.length);
  let tables=false;
  function omit(from,to,breakText=false){
    hidden.fill(1,from,to);
    if(breakText)hidden[from]=2;
  }
  // 只排除确实渲染成图片的标签，代码示例和其他可见 HTML 仍可查找。
  if(/<img\s/i.test(raw)){
    for(const {from,to} of imageReferences(raw,view))if(raw[from]==='<')omit(from,to,true);
  }
  tree.iterate({enter({name,node,from,to}){
    switch(name){
      case 'Table':tables=true;break;
      case 'TableDelimiter':case 'HorizontalRule':case 'LinkReference':
        omit(from,to,true);return false;
      case 'Image':case 'Link':{
        const [left,right]=node.getChildren('LinkMark');
        if(!right)return;
        const ref=resolve(node,node.getChild('URL'),right);
        if(!ref.src)return;
        if(name==='Image'){omit(from,ref.to,true);return false}
        if(left.to!==right.from){
          omit(from,left.to);
          omit(right.from,ref.to);
        }
        break;
      }
      case 'Escape':omit(from,from+1);break;
      case 'EmphasisMark':case 'StrikethroughMark':case 'CodeMark':
      case 'HeaderMark':case 'QuoteMark':case 'TaskMarker':case 'ListMark':
        omit(from,to);break;
    }
  }});
  if(!hidden.some(Boolean))return {doc,text:raw};
  const positions=new Uint32Array(raw.length),chunks=[];
  let n=0,start=0;
  for(let i=0;i<raw.length;i++){
    if(!hidden[i]){positions[n++]=i;continue}
    if(start<i)chunks.push(raw.slice(start,i));
    if(hidden[i]===2){chunks.push('\n');positions[n++]=i}
    start=i+1;
  }
  chunks.push(raw.slice(start));
  return {doc,text:chunks.join(''),positions:positions.subarray(0,n),tables};
}

// 普通查找直接保存命中位置。超多结果逐级稀疏化索引，查找稀疏结果时避免每次滚动重扫整个文档。
function keywordMatches(source,query){
  const {doc,text,positions}=source;
  const pattern=new RegExp(query.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&'),'giu');
  const blocks=[],size=query.length;
  let stride=1;
  const position=i=>positions?positions[i]:i;
  let total=0;
  while(size&&pattern.test(text)){
    if(total%stride===0){
      if(!source.tables&&blocks.length===16384){
        for(let i=1;i<blocks.length/2;i++)blocks[i]=blocks[2*i];
        blocks.length/=2;
        stride*=2;
      }
      blocks.push(pattern.lastIndex-size);
    }
    total++;
  }
  function at(index){
    let offset=blocks[Math.floor(index/stride)];
    const skip=index%stride;
    if(skip){
      pattern.lastIndex=offset+size;
      for(let j=0;j<skip;j++)pattern.test(text);
      offset=pattern.lastIndex-size;
    }
    return {from:position(offset),to:position(offset+size-1)+1};
  }
  function visible(start,end,emit){
    let lo=0,hi=blocks.length;
    while(lo+1<hi){
      const mid=(lo+hi)>>1;
      if(position(blocks[mid])<=start)lo=mid;
      else hi=mid;
    }
    if(stride===1){
      for(let i=lo;i<blocks.length;i++){
        const from=position(blocks[i]);
        if(from>=end)break;
        if(from>=start)emit(from,position(blocks[i]+size-1)+1);
      }
      return;
    }
    pattern.lastIndex=blocks[lo];
    for(let i=lo*stride;i<total&&pattern.test(text);i++){
      const from=position(pattern.lastIndex-size);
      if(from>=end)break;
      if(from>=start)emit(from,position(pattern.lastIndex-1)+1);
    }
  }
  function offsetOf(pos){
    if(!positions)return pos;
    let lo=0,hi=positions.length;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(positions[mid]<pos)lo=mid+1;
      else hi=mid;
    }
    return lo;
  }
  return {doc,total,at,visible,offsetOf,index:-1,tables:source.tables};
}

function createSearchHighlights(getEditor){
  const normal=MemoCM.Decoration.mark({class:'md-match'});
  const active=MemoCM.Decoration.mark({class:'md-hit'});
  let matches,hit,frame;
  const painted=new Set();
  function decorations(view){
    if(!matches?.total||matches.doc!==view.state.doc)return MemoCM.Decoration.none;
    const marks=[];
    for(const range of view.visibleRanges){
      matches.visible(range.from,range.to,(from,to)=>{
        marks.push((from===hit?.from?active:normal).range(from,to));
      });
    }
    return MemoCM.Decoration.set(marks,true);
  }
  function resetCells(){
    for(const cell of painted)cell.classList.remove('md-hit','md-match');
    painted.clear();
    CSS.highlights?.delete('cell-match');
    CSS.highlights?.delete('cell-current');
  }
  // 表格是单独的 DOM 组件。用 Range 跨文本节点着色，不改写单元格内容或链接。
  function paintCells(){
    frame=0;
    resetCells();
    const editor=getEditor();
    if(!matches?.total||matches.doc!==editor?.state.doc)return;
    const others=CSS.highlights&&new Highlight(),selected=CSS.highlights&&new Highlight();
    for(const cell of editor.dom.querySelectorAll('.md-table :is(th,td):not(.editing)')){
      const pos=Number(cell.dataset.from),end=Number(cell.dataset.to);
      const current=hit?.grid?.cell===pos;
      let walker,node,offset=0;
      function seek(i){
        while(node&&i>offset+node.length){
          offset+=node.length;
          node=walker.nextNode();
        }
        return node;
      }
      matches.visible(pos,end,(from,to)=>{
        if(to>end)return;
        if(!painted.has(cell)){
          painted.add(cell);
          cell.classList.add(current?'md-hit':'md-match');
          walker=document.createTreeWalker(cell,NodeFilter.SHOW_TEXT,{
            acceptNode:n=>n.parentElement.closest('button')?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT
          });
          node=walker.nextNode();
        }
        if(!others||!node)return;
        const start=matches.offsetOf(from)-matches.offsetOf(pos);
        const finish=matches.offsetOf(to-1)+1-matches.offsetOf(pos);
        const range=document.createRange();
        if(!seek(start))return;
        range.setStart(node,start-offset);
        if(!seek(finish))return;
        range.setEnd(node,finish-offset);
        (current&&from===hit.from?selected:others).add(range);
      });
    }
    if(others){
      CSS.highlights.set('cell-match',others);
      CSS.highlights.set('cell-current',selected);
    }
  }
  function scheduleCells(){
    if(!frame&&matches?.total&&matches.tables)frame=requestAnimationFrame(paintCells);
  }
  function show(next,current){
    matches=next;
    hit=current;
    if(!matches?.total||!matches.tables)resetCells();
    else scheduleCells();
  }
  const extensions=[
    MemoCM.EditorView.decorations.of(decorations),
    MemoCM.EditorView.updateListener.of(update=>{if(update.viewportChanged)scheduleCells()})
  ];
  return {extensions,show};
}
