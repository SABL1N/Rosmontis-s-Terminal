'use strict';

// 分隔符使用 GFM 语法树给出的边界，避免把转义的竖线误算成另一列。
function tableModel(widget,eachCell){
  const {node,source,from}=widget;
  const header=node.getChild('TableHeader'),separator=node.getChild('TableDelimiter');
  const rows=node.getChildren('TableRow');
  const raw=row=>source.slice(row.from,row.to);
  const replace=(row,insert)=>({from:from+row.from,to:from+row.to,insert});
  function split(row){
    const parts=[];
    if(row===separator)return raw(row).trimEnd().replace(/^\||\|$/g,'').split('|');
    eachCell(row,(left,right)=>parts.push(source.slice(left,right)));
    return parts;
  }
  const width=split(separator).length;
  const indent=source.slice(source.lastIndexOf('\n',separator.from-1)+1,separator.from);
  return {header,separator,rows,raw,replace,split,width,indent};
}

function tableChange(widget,eachCell,axis,index,insert){
  const {from,source}=widget;
  const {header,separator,rows,raw,replace,split,width,indent}=tableModel(widget,eachCell);
  if(axis==='row'){
    // 插入位置按渲染后的行号计。第 1 行数据之前是对齐行，引用块和列表沿用它的前缀。
    if(insert){
      const previous=index===1?separator:rows[index-2];
      return [{from:from+previous.to,insert:'\n'+indent+'|'+'  |'.repeat(width)}];
    }
    if(!rows.length)return '表格需要保留表头';
    const row=rows[Math.max(0,index-1)];
    const remove={from:from+source.lastIndexOf('\n',row.from-1),to:from+row.to};
    if(index)return [remove];
    // 删除表头时提升第一行数据，保留原表格的对齐规则。
    const parts=split(row);
    if(parts.length>width)return '第一行比表头多出单元格，请先调整表格';
    const pad=parts.length<width||width===1;
    while(parts.length<width)parts.push(' ');
    const title=pad?'|'+parts.join('|')+'|':raw(row);
    return [replace(header,title),remove];
  }
  if(!insert&&width===1)return '表格需要保留一列';
  const changes=[];
  for(const row of [header,separator,...rows]){
    const parts=split(row);
    if(insert){
      // 短行可能省略了末尾空格子，先补齐才能与表头在相同位置插入。
      while(parts.length<width)parts.push('  ');
      parts.splice(index,0,row===separator?' --- ':'  ');
    }else{
      if(index>=parts.length)continue;
      parts.splice(index,1);
    }
    const first=raw(row).startsWith('|');
    const last=row===separator?raw(row).trimEnd().endsWith('|'):row.lastChild?.name==='TableDelimiter';
    // 单列必须补齐外边线，否则 Markdown 会将其解释为标题。首尾空白格也需要外边线。
    const left=first||parts.length<=1||!parts[0].trim();
    const right=last||parts.length<=1||!parts.at(-1).trim();
    let line=parts.join('|');
    if(!left&&index===0)line=line.trimStart();
    if(!right&&index===parts.length-(insert?1:0))line=line.trimEnd();
    changes.push(replace(row,(left?'|':'')+line+(right?'|':'')));
  }
  return changes;
}

// 仅改动实际经过的行。拖动列时，对齐行与对应列一起移动。
function reorderTable(grid,axis,index,dest){
  const {header,separator,rows,raw,replace,split,width}=tableModel(grid.widget,grid.eachCell);
  const move=items=>items.splice(dest,0,items.splice(index,1)[0]);
  if(axis==='row'){
    const nodes=[header,...rows],order=nodes.slice();
    move(order);
    const changes=[];
    for(let i=Math.min(index,dest);i<=Math.max(index,dest);i++){
      let next=raw(order[i]);
      if(i===0){
        const parts=split(order[i]);
        if(parts.length>width)return '首行列数超过表头，请先调整列数';
        if(parts.length<width||width===1){
          while(parts.length<width)parts.push('  ');
          next='|'+parts.join('|')+'|';
        }
      }
      changes.push(replace(nodes[i],next));
    }
    return changes;
  }
  return [header,separator,...rows].map(node=>{
    const parts=split(node);
    while(parts.length<width)parts.push('  ');
    move(parts);
    return replace(node,joinTableCells(parts));
  });
}

function cellValue(value){
  return value.replace(/\r\n?|\n/g,' ').replace(/(\\*)\|/g,
    (all,slashes)=>slashes.length%2?all:'\\'+all);
}
function joinTableCells(parts){
  return '|'+parts.map(s=>s.endsWith('\\')?s+' ':s).join('|')+'|';
}

// Excel 的纯文本格式使用制表符分列，带引号的单元格内也能包含换行和引号。
// 不把普通的多行段落、粘贴的代码或剪贴板 HTML 当成可执行的文档内容。
function clipboardGrid(data){
  const text=data?.getData('text/plain');
  if(!text)return;
  const sheet=/<table[\s>]/i.test(data.getData('text/html'));
  if(!sheet&&!text.includes('\t'))return;
  const input=text.replace(/\r\n?/g,'\n').replace(/\n$/,'');
  const rows=[[]];
  let quoted=false,cell='',count=0;
  for(let i=0;i<=input.length;i++){
    const c=input[i];
    if(quoted){
      if(c==='"'&&input[i+1]==='"'){cell+='"';i++}
      else if(c==='"')quoted=false;
      else if(c!==undefined)cell+=c;
    }else if(c==='"'&&!cell)quoted=true;
    else if(c==='\t'||c==='\n'||c===undefined){
      if(++count>20000)return '粘贴范围过大，请分次粘贴';
      rows.at(-1).push(' '+cellValue(cell)+' ');
      cell='';
      if(c==='\n')rows.push([]);
    }else cell+=c;
  }
  const width=rows[0].length;
  if(quoted||!width||count===1||rows.some(r=>r.length!==width))return;
  if(!sheet&&(width===1||rows.length===1))return;
  return rows;
}
function pasteNewTable(event,view){
  const {from,to}=view.state.selection.main,doc=view.state.doc;
  if(doc.lineAt(from).from!==from||doc.lineAt(to).to!==to)return false;
  for(let node=markdownTree(view)?.resolve(from,1);node;node=node.parent)
    if(['CodeBlock','FencedCode','Table'].includes(node.name))return false;
  const rows=clipboardGrid(event.clipboardData);
  if(!rows)return false;
  event.preventDefault();
  if(typeof rows==='string'){toast(rows);return true}
  rows.splice(1,0,rows[0].map(()=>' --- '));
  const insert=rows.map(joinTableCells).join('\n');
  view.dispatch({changes:{from,to,insert},selection:{anchor:from+insert.length},userEvent:'table.paste'});
  return true;
}
function pasteTableCells(grid,data,row,col){
  const {widget,eachCell}=grid;
  const {header,separator,rows,replace,split,width,indent}=tableModel(widget,eachCell);
  const columns=Math.max(width,col+data[0].length);
  const nodes=[header,...rows];
  const total=Math.max(row+data.length,nodes.length);
  if(total*columns>Math.max(20000,nodes.length*width))return '粘贴范围过大，请分次粘贴';
  const changes=[],append=[];
  for(let i=0;i<total;i++){
    const node=nodes[i],input=data[i-row];
    if(input||columns>width){
      const parts=node?split(node):[];
      while(parts.length<columns)parts.push('  ');
      if(input)parts.splice(col,input.length,...input);
      const line=joinTableCells(parts);
      if(node)changes.push(replace(node,line));
      else append.push('\n'+indent+line);
    }
    if(i===0&&columns>width){
      const rule=split(separator);
      while(rule.length<columns)rule.push(' --- ');
      changes.push(replace(separator,joinTableCells(rule)));
    }
  }
  if(append.length)changes.push({from:widget.from+widget.source.length,insert:append.join('')});
  return changes;
}

// 文档只有一个活动单元格。输入时保留浏览器原生选区、输入法和撤销，提交时只替换该格的源码。
function createCellEditor(updateStatus){
  let active,selection,deleted=false;
  const grids=new WeakMap();

  function outside(e){
    // 跟随文档链接时会阻止默认焦点变化，不能只靠 blur 取消选择。
    if(!selection.handle.contains(e.target)&&!selection.actions.some(button=>button.contains(e.target)))
      clearSelection();
  }
  function clearSelection(){
    if(!selection)return;
    const {handle,cells,actions}=selection;
    selection=null;
    document.removeEventListener('pointerdown',outside,true);
    handle.onblur=null;
    handle.setAttribute('aria-pressed','false');
    for(const button of actions)button.remove();
    for(const cell of cells)cell.classList.remove('md-picked');
  }
  function addButton(parent,axis,index,position,label){
    const button=document.createElement('button');
    button.type='button';
    button.tabIndex=-1;
    button.className='md-add '+position;
    button.dataset.axis=axis;
    button.dataset.index=index;
    button.dataset.tip=label;
    button.setAttribute('aria-label',label);
    button.innerHTML='<svg class="ico" aria-hidden="true" viewBox="0 0 24 24"><use href="#i-plus"/></svg>';
    parent.append(button);
    return button;
  }
  // 提交未完成的单元格可能重建表格或移动后续表格的起点。
  function commitBefore(view,wrap){
    if(!active)return wrap;
    let start=Number(wrap.dataset.from);
    const previous=active.from,size=view.state.doc.length;
    commit();
    if(previous<start)start+=view.state.doc.length-size;
    return view.dom.querySelector('.md-table[data-from="'+start+'"]');
  }
  function select(view,wrap,button){
    if(selection?.handle===button){clearSelection();view.focus();return}
    clearSelection();
    const axis=button.dataset.axis,index=Number(button.dataset.index);
    const table=wrap.querySelector('table');
    const cells=axis==='row'?[...table.rows[index].cells]:
      Array.from(table.rows,row=>row.cells[index]).filter(Boolean);
    const actions=[],parent=button.parentElement;
    if(axis==='col'||index>0)
      actions.push(addButton(parent,axis,index,'md-insert-before',axis==='row'?'在上方插入行':'在左侧插入列'));
    actions.push(addButton(parent,axis,index+1,'md-insert-after',axis==='row'?'在下方插入行':'在右侧插入列'));
    selection={view,wrap,handle:button,cells,axis,index,actions};
    for(const cell of cells)cell.classList.add('md-picked');
    button.setAttribute('aria-pressed','true');
    button.focus({preventScroll:true});
    button.onblur=clearSelection;
    document.addEventListener('pointerdown',outside,true);
  }
  function dragHandle(e,view,wrap,handle){
    const row=handle.dataset.axis==='row',index=Number(handle.dataset.index);
    const table=wrap.querySelector('table'),items=row?table.rows:table.rows[0].cells;
    if(items.length<2)return;
    dragMarkdown(e,view,handle,(x,y)=>{
      const r=table.getBoundingClientRect(),area=view.scrollDOM.getBoundingClientRect();
      if(y<area.top||y>area.bottom||x<r.left-22||x>r.right+22||y<r.top-22||y>r.bottom+22)return;
      // 只测量二分查找经过的行，长表不会每次移动都遍历所有单元格。
      let low=0,high=items.length;
      while(low<high){
        const mid=(low+high)>>>1,rect=items[mid].getBoundingClientRect();
        if(row?y<rect.y+rect.height/2:x<rect.x+rect.width/2)high=mid;
        else low=mid+1;
      }
      const dest=low>index?low-1:low;
      if(dest===index)return;
      const boundary=items[low]?.getBoundingClientRect();
      return row?{dest,left:Math.max(r.left,area.left),top:(boundary?.top??r.bottom)-1,
        width:Math.min(r.right,area.right)-Math.max(r.left,area.left),height:2}:
        {dest,left:(boundary?.left??r.right)-1,top:Math.max(r.top,area.top),
          height:Math.min(r.bottom,area.bottom)-Math.max(r.top,area.top)};
    },({dest})=>{
      const changes=reorderTable(grids.get(wrap),handle.dataset.axis,index,dest);
      modify(view,wrap,changes,'table.move');
      locate(view,Number(wrap.dataset.from),row?dest:0,row?0:dest)?.scrollIntoView({block:'nearest',inline:'nearest'});
    });
  }
  function attach(view,wrap,widget,eachCell){
    const reused=grids.has(wrap);
    grids.set(wrap,{widget,eachCell});
    wrap.dataset.to=widget.from+widget.source.length;
    const table=wrap.querySelector('table');
    function handle(cell,axis,index){
      if(!cell)return;
      const button=document.createElement('button');
      const label='选择第 '+(index+1)+(axis==='row'?' 行':' 列');
      button.className='md-grip md-'+axis+'-handle';
      button.type='button';
      button.tabIndex=-1;
      button.dataset.axis=axis;
      button.dataset.index=index;
      Object.assign(button.dataset,{tip:label,tipKeys:'Delete',tipAction:'删除'});
      button.setAttribute('aria-label',label);
      button.setAttribute('aria-pressed','false');
      cell.append(button);
    }
    let rowIndex=0;
    for(const row of table.rows)handle(row.cells[0],'row',rowIndex++);
    for(const cell of table.rows[0].cells)handle(cell,'col',cell.cellIndex);
    addButton(wrap,'row',table.rows.length,'md-add-row','添加一行');
    const source=document.createElement('button');
    source.type='button';
    source.className='md-table-source';
    source.textContent='原文';
    source.setAttribute('aria-label','查看表格原文');
    source.dataset.tip='查看表格原文';
    source.setAttribute('aria-keyshortcuts',docSettings.get('tableSource').replace('Ctrl+','Control+'));
    source.onmousedown=e=>e.preventDefault();
    source.onclick=()=>toggleSource(view,wrap);
    wrap.append(source);
    const header=table.rows[0];
    if(header.cells.length)addButton(header.lastElementChild,'col',header.cells.length,'md-add-col','添加一列');
    if(reused)return;
    wrap.onscroll=()=>wrap.style.setProperty('--table-shift',wrap.scrollLeft+'px');
    wrap.addEventListener('mousedown',e=>{
      const button=e.target.closest('.md-grip,.md-add');
      if(e.button||!button)return;
      e.preventDefault();
      e.stopPropagation();
      const {axis,index}=button.dataset;
      const current=commitBefore(view,wrap);
      if(!current)return;
      if(button.classList.contains('md-add')){
        change(view,current,axis,Number(index),true);
      }else{
        const handle=current.querySelector('.md-grip[data-axis="'+axis+'"][data-index="'+index+'"]');
        if(handle){
          select(view,current,handle);
          dragHandle(e,view,current,handle);
        }
      }
    },true);
  }
  function toggleSource(view,wrap){
    const raw=sourceTableAt(view.state);
    if(!wrap&&raw){
      view.dispatch({selection:{anchor:raw.from},userEvent:'select.tableSource',scrollIntoView:true});
    }else{
      const at=view.state.selection.main.head;
      wrap??=active?.wrap||selection?.wrap||view.dom.querySelector('.md-table:hover')||
        view.dom.querySelector('.md-table[data-from="'+at+'"],.md-table[data-to="'+at+'"]');
      if(!wrap){
        const rect=view.scrollDOM.getBoundingClientRect();
        const visible=[...view.dom.querySelectorAll('.md-table')].filter(node=>{
          const box=node.getBoundingClientRect();
          return box.bottom>rect.top&&box.top<rect.bottom;
        });
        if(visible.length===1)wrap=visible[0];
      }
      if(!wrap){toast('请将鼠标移到表格上');return}
      clearSelection();
      const current=commitBefore(view,wrap);
      if(!current)return;
      view.dispatch({selection:{anchor:Number(current.dataset.from)+1},
        userEvent:'select.tableSource',scrollIntoView:true});
    }
    view.focus();
  }
  function modify(view,wrap,changes,userEvent){
    clearSelection();
    if(typeof changes==='string'){view.focus();toast(changes);return false}
    const start=Number(wrap.dataset.from),scroll=wrap.scrollLeft;
    view.dispatch({changes,selection:{anchor:start},userEvent});
    const next=locate(view,start,0,0)?.closest('.md-table');
    if(next&&scroll)next.scrollLeft=scroll;
    view.focus();
    return true;
  }
  function change(view,wrap,axis,index,insert){
    const {widget,eachCell}=grids.get(wrap);
    const changes=tableChange(widget,eachCell,axis,index,insert);
    if(!modify(view,wrap,changes,insert?'table.insert':'table.delete'))return;
    const start=widget.from;
    const target=insert&&locate(view,start,axis==='row'?index:0,axis==='col'?index:0);
    if(target)begin(view,target,0,true);
  }
  function handleKey(e){
    if(!e.repeat)deleted=false;
    // 长按 Delete 只删除一次，键盘重复事件不能继续删除正文。
    if(e.key==='Delete'&&e.repeat&&deleted){e.preventDefault();return true}
    if(!selection||e.ctrlKey||e.metaKey||e.altKey||!['Escape','Delete'].includes(e.key))return false;
    e.preventDefault();
    e.stopPropagation();
    const {view,wrap,axis,index}=selection;
    if(e.key==='Escape'){clearSelection();view.focus();return true}
    deleted=true;
    change(view,wrap,axis,index,false);
    return true;
  }

  function caret(cell,event){
    if(!event)return 0;
    const photo=event.target.closest('[data-image-from]');
    if(photo)return Number(photo.dataset.imageFrom)-Number(cell.dataset.from)+2;
    // 图片在 DOM 内没有文本长度。点在图片右侧时还原到完整引用之后。
    for(const box of [...cell.querySelectorAll('[data-image-to]')].reverse()){
      const r=box.getBoundingClientRect();
      if(event.clientY<r.top||event.clientY>r.bottom||event.clientX<r.right)continue;
      if(event.clientX-r.right<=8||!box.nextSibling?.textContent?.trim())
        return Number(box.dataset.imageTo)-Number(cell.dataset.from);
    }
    const range=document.caretRangeFromPoint(event.clientX,event.clientY);
    if(!range||!cell.contains(range.startContainer))return cell.textContent.length;
    range.setStart(cell,0);
    return range.toString().length;
  }
  function locate(view,from,row,column){
    const wrap=view.dom.querySelector('.md-table[data-from="'+from+'"]');
    return wrap?.querySelector('table').rows[row]?.cells[column];
  }
  function begin(view,cell,offset,inserted=false){
    const wrap=cell.closest('.md-table'),table=cell.closest('table');
    const from=Number(cell.dataset.from),to=Number(cell.dataset.to);
    const original=view.state.doc.sliceString(from,to);
    const input=document.createElement('textarea');
    input.rows=1;
    input.spellcheck=false;
    input.setAttribute('aria-label','编辑单元格');
    input.value=original;
    // 固定当前列的比例，防止长文本替换为输入控件时表格突然重排。
    const columns=document.createElement('colgroup');
    const width=table.getBoundingClientRect().width;
    for(const item of table.rows[0].cells){
      const col=document.createElement('col');
      col.style.width=(item.getBoundingClientRect().width/width*100)+'%';
      columns.append(col);
    }
    const content=[...cell.childNodes];
    const current=active={view,cell,from,to,original,input,content,columns,wrap,table};
    table.prepend(columns);
    table.style.tableLayout='fixed';
    cell.classList.add('editing');
    cell.replaceChildren(input,...content.filter(n=>n.matches?.('.md-grip,.md-add')));
    function resize(){
      input.style.height='0';
      input.style.height=input.scrollHeight+'px';
    }
    resize();
    function reveal(){
      if(active===current&&input.clientHeight<view.scrollDOM.clientHeight)
        cell.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    input.oninput=()=>{resize();reveal();updateStatus()};
    input.onpaste=e=>{
      const data=clipboardGrid(e.clipboardData);
      if(data){
        e.preventDefault();
        e.stopPropagation();
        if(typeof data==='string'){toast(data);return}
        const row=cell.parentElement.rowIndex,column=cell.cellIndex;
        const next=commitBefore(view,wrap);
        if(next)modify(view,next,pasteTableCells(grids.get(next),data,row,column),'table.paste');
        return;
      }
      const text=e.clipboardData?.getData('text/plain');
      if(!text||!photos.hasReference(text))return;
      // 与选图保持一致，粘贴图片引用后直接回到表格预览。普通文本仍走原生输入和撤销。
      e.preventDefault();
      input.setRangeText(text,input.selectionStart,input.selectionEnd,'end');
      commit();
      view.focus();
    };
    const observer=new ResizeObserver(()=>{
      if(active===current&&input.clientWidth!==current.width){
        current.width=input.clientWidth;
        resize();
      }
    });
    observer.observe(input);
    current.observer=observer;
    input.onblur=()=>{if(active===current&&!current.picking)commit()};
    input.onkeydown=e=>{
      if(e.isComposing||e.keyCode===229||e.altKey||e.metaKey)return;
      if(e.key==='Delete'&&!e.ctrlKey&&!e.shiftKey&&input.selectionStart===input.selectionEnd){
        const end=input.selectionStart;
        const {widget}=grids.get(wrap);
        for(const item of widget.links?.values()||[]){
          const raw=item.image?.raw;
          if(!raw||!input.value.endsWith(raw,end))continue;
          e.preventDefault();
          e.stopPropagation();
          input.setSelectionRange(end-raw.length,end);
          if(!document.execCommand('delete')){
            input.setRangeText('',end-raw.length,end,'end');
            input.dispatchEvent(new Event('input',{bubbles:true}));
          }
          return;
        }
      }
      // 新增后焦点在空输入框里，此时撤销应交给文档的历史栈。
      if(inserted&&e.ctrlKey&&!e.shiftKey&&e.key.toLowerCase()==='z'&&!input.value){
        e.preventDefault();
        e.stopPropagation();
        commit(true);
        view.focus();
        MemoCM.historyKeymap.find(binding=>binding.key==='Mod-z').run(view);
        return;
      }
      if(e.ctrlKey)return;
      if(!['Enter','Tab','Escape'].includes(e.key))return;
      e.preventDefault();
      e.stopPropagation();
      if(e.key==='Tab'){
        const cells=table.querySelectorAll('th,td');
        const next=cells[Array.prototype.indexOf.call(cells,cell)+(e.shiftKey?-1:1)];
        if(next){edit(view,next);return}
      }
      commit(e.key==='Escape');
      view.focus();
    };
    input.focus({preventScroll:true});
    if(offset===null)input.select();
    else input.setSelectionRange(offset,offset);
    requestAnimationFrame(reveal);
  }
  function insertionPoint(){
    if(!active)return null;
    const current=active,{input}=current;
    const {value,selectionStart:start,selectionEnd:end,selectionDirection:direction}=input;
    current.picking=true;
    return (path,available=true)=>{
      current.picking=false;
      if(active!==current||!input.isConnected)return;
      if(!available||value!==input.value){
        if(document.activeElement!==input)commit();
        return;
      }
      if(!path){
        input.focus({preventScroll:true});
        input.setSelectionRange(start,end,direction);
        return;
      }
      // 选图即提交单元格，让表格立即显示缩略图。取消时保留未提交的输入和选区。
      const pos=direction==='backward'?start:end;
      input.setRangeText(photos.reference(path),pos,pos,'end');
      commit();
      current.view.focus();
    };
  }
  function edit(view,cell,event){
    clearSelection();
    const row=cell.parentElement.rowIndex,column=cell.cellIndex;
    const offset=event?caret(cell,event):null;
    if(active){
      const wrap=commitBefore(view,cell.closest('.md-table'));
      cell=wrap?.querySelector('table').rows[row]?.cells[column];
    }
    if(cell)begin(view,cell,offset);
  }
  function commit(cancel=false){
    if(!active)return;
    const {view,cell,from,to,original,input,content,columns,observer,wrap,table}=active;
    active=null;
    const changed=!cancel&&input.value!==original;
    const before=changed&&cell.isConnected?cell.getBoundingClientRect():null;
    const row=cell.parentElement.rowIndex,column=cell.cellIndex;
    observer.disconnect();
    input.onblur=null;
    cell.replaceChildren(...content);
    cell.classList.remove('editing');
    columns.remove();
    table.style.tableLayout='';
    if(!changed){updateStatus();return}
    const doc=view.state.doc,first=doc.lineAt(from),start=Number(wrap.dataset.from);
    let insert=cellValue(input.value);
    // 省略外侧竖线的表格清空首尾单元格时，补回分隔符以保留空列。
    if(!insert.trim()){
      if(!doc.sliceString(first.from,from).trim())insert='|'+insert;
      if(!doc.sliceString(to,first.to).trim())insert+='|';
    }
    if(insert.endsWith('\\')&&doc.sliceString(to,to+1)==='|')insert+=' ';
    const scroll=wrap.scrollLeft;
    view.dispatch({changes:{from,to,insert},selection:{anchor:start},userEvent:'table.edit'});
    const saved=view.state.doc;
    // 等 CodeMirror 完成块高度测量及滚动校正，再补偿当前行以上的换行变化。
    if(before)requestAnimationFrame(()=>{
      if(active||view.state.doc!==saved)return;
      const next=locate(view,start,row,column);
      if(!next)return;
      if(scroll)next.closest('.md-table').scrollLeft=scroll;
      const area=view.scrollDOM.getBoundingClientRect();
      if(before.bottom>area.top&&before.top<area.bottom)
        view.scrollDOM.scrollTop+=next.getBoundingClientRect().top-before.top;
    });
    updateStatus();
  }
  // CodeMirror 的撤销会滚到编辑前的正文光标。表格是一个块，改为定位到实际发生变化的格子。
  let historyCell;
  const extensions=[
    MemoCM.EditorView.updateListener.of(update=>{
      if(update.selectionSet||update.docChanged)$('#returnTable').hidden=!sourceTableAt(update.state);
      if(!update.docChanged)return;
      historyCell=null;
      for(const tr of update.transactions){
        if(tr.isUserEvent('undo')||tr.isUserEvent('redo'))
          tr.changes.iterChangedRanges((a,b,pos)=>{historyCell??=pos});
      }
    }),
    MemoCM.EditorView.scrollHandler.of(view=>{
      if(historyCell==null)return false;
      // 撤销末尾追加时对应的行已不存在，锚定上一行，避免滚回表头。
      const target=view.dom.querySelector('.md-table :is(td,th)[data-from="'+historyCell+'"],'+
        '.md-table tr[data-break="'+historyCell+'"],.md-table[data-from="'+historyCell+'"] tr,'+
        '.md-table[data-to="'+historyCell+'"] tr:last-child');
      historyCell=null;
      target?.scrollIntoView({block:'nearest',inline:'nearest'});
      return !!target;
    })
  ];
  return {
    edit,commit,extensions,attach,handleKey,clearSelection,insertionPoint,toggleSource,
    get changed(){return !!active&&active.input.value!==active.original},
    get editing(){return !!active},
    get editFrom(){return active?.from},
    // 滚出 CodeMirror 虚拟视口时，等当前渲染结束再提交，避免在视图更新内派发事务。
    detach(wrap){
      if(selection?.wrap===wrap)clearSelection();
      if(active?.wrap===wrap)queueMicrotask(()=>{if(active?.wrap===wrap)commit()});
    }
  };
}
