'use strict';

// 表格手柄和图片共用拖动阈值、插入线与取消逻辑。拖动期间不改文档，松开只提交一步。
function dragMarkdown(event,view,source,locate,apply){
  const {clientX:x,clientY:y}=event;
  const controller=new AbortController(),options={signal:controller.signal,capture:true};
  const marker=document.createElement('div');
  marker.className='md-drop-marker';
  const doc=view.state.doc;
  const horizontal=source.matches('.md-col-handle')&&source.closest('.md-table');
  let dragging=false,frame=0;
  function stop(){
    controller.abort();
    cancelAnimationFrame(frame);
    source.classList.remove('md-dragging');
    marker.remove();
  }
  function place(e){
    if(!source.isConnected||view.state.doc!==doc){stop();return}
    const target=locate(e.clientX,e.clientY);
    marker.hidden=!target;
    if(target){
      const {left,top,width=2,height}=target;
      Object.assign(marker.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px'});
    }
    return target;
  }
  function move(e){
    cancelAnimationFrame(frame);
    if(!e.buttons){stop();return}
    if(!dragging){
      if(Math.hypot(e.clientX-x,e.clientY-y)<5)return;
      dragging=true;
      (source.closest('dialog')||document.body).append(marker);
      source.classList.add('md-dragging');
    }
    const scroller=horizontal||view.scrollDOM,rect=scroller.getBoundingClientRect();
    const distance=horizontal?e.clientX-rect.left:e.clientY-rect.top;
    const size=horizontal?rect.width:rect.height,offset=horizontal?'scrollLeft':'scrollTop';
    const step=distance<22?-9:distance>size-22?9:0;
    if(step&&distance>=0&&distance<=size){
      const before=scroller[offset];
      scroller[offset]+=step;
      if(scroller[offset]!==before)frame=requestAnimationFrame(()=>move(e));
    }
    place(e);
  }
  window.addEventListener('mousemove',move,options);
  window.addEventListener('mouseup',e=>{
    const target=dragging&&place(e);
    stop();
    if(target)apply(target);
  },options);
  window.addEventListener('keydown',e=>{if(e.key==='Escape')stop()},options);
  window.addEventListener('blur',stop,{signal:controller.signal});
}

// 文档始终保存 Markdown 原文，只有复制时才将图片引用换成图片。
const {createMarkdownEditor,imageReferences,contentParts,showWordCount,selectedMarkdown,
  renameMarkdownFile,markdownOutline,markdownPlain,markdownTableCell,markdownTree,sourceTableAt,
  applyImageChange,dragEditorImage,replaceEditorImage}=(()=>{
  const {EditorView,StateField,Decoration,WidgetType,history,keymap,historyKeymap,
    standardKeymap,insertNewline,placeholder,parser,GFM}=MemoCM;
  const markdown=parser.configure([GFM,{remove:['HTMLBlock']}]);
  const inline={StrongEmphasis:'strong',Emphasis:'em',Strikethrough:'s',InlineCode:'code'};

  function parse(text){
    // 仅在解析副本里替换本应用图片尺寸中的竖线，避免 GFM 将它当作分列符。
    // 保持长度不变，编辑、复制和保存仍按原始位置读取。
    if(text.includes('![')&&text.includes('|'))
      text=text.replace(/(!\[[^\n\]|\\]{0,1024})\|(?=[1-9]\d{0,3}\]\()/g,'$1:');
    return markdown.parse(text);
  }

  // 列表与编辑器按同一种 Markdown 语法识别图片，代码示例中的路径不触发读盘。
  function imageReferences(text,editor){
    const refs=[];
    const layout=editor?.state.field(formatting);
    if(layout?.file){
      layout.pictures.between(0,text.length,(from,to,range)=>refs.push({from,to,path:range.spec.widget.path}));
      return refs;
    }
    if(!text.includes('!['))return refs;
    const tree=layout?layout.tree:parse(text);
    tree.iterate({enter({name,from,to,node}){
      if(name==='CodeBlock'||name==='FencedCode'||name==='InlineCode')return false;
      if(name!=='Image')return;
      const url=node.getChild('URL');
      const path=url&&photos.localPath(text.slice(url.from,url.to));
      if(path)refs.push({from,to,path});
      return false;
    }});
    return refs;
  }

  function contentParts(text,refs=imageReferences(text)){
    const parts=[];
    let offset=0;
    for(const {from,to,path} of refs){
      if(from>offset)parts.push({text:text.slice(offset,from)});
      parts.push({path});
      offset=to;
    }
    if(offset<text.length)parts.push({text:text.slice(offset)});
    return parts;
  }

  class Marker extends WidgetType{
    constructor(cls,text=''){super();this.cls=cls;this.text=text}
    eq(other){return this.cls===other.cls&&this.text===other.text}
    toDOM(){
      const span=document.createElement('span');
      span.className=this.cls;
      span.textContent=this.text;
      return span;
    }
    ignoreEvent(){return false}
  }

  // 分隔符也标记列的位置。GFM 解析树会省去空白 TableCell，按非空节点计数会让后面的列前移。
  function tableCells(row,add){
    let left=row.from,cell;
    for(let part=row.firstChild;part;part=part.nextSibling){
      if(part.name==='TableCell')cell=part;
      else if(part.name==='TableDelimiter'){
        if(part.from>row.from)add(left,part.from,cell);
        left=part.to;
        cell=null;
      }
    }
    if(cell)add(left,row.to,cell);
  }

  const tablePhotos=new WeakMap();
  class Table extends WidgetType{
    constructor(node,doc,resolve,file,pictures){
      super();
      // 只保留该表的文本和链接，组件复用时不持有整篇文档。
      this.node=node.toTree().topNode;
      this.from=node.from;
      this.source=doc.sliceString(node.from,node.to);
      this.cells=file?.cells;
      if(!this.source.includes(']')&&!(file&&/<img\s/i.test(this.source)))return;
      this.links=new Map();
      const addImage=(from,to,image)=>{
        this.links.set(from-this.from,{image,to:to-this.from});
        pictures.push(Decoration.replace({widget:image,inclusive:false}).range(from,to));
      };
      node.cursor().iterate(({name,node,from,to:endPos})=>{
        if(name==='HTMLTag'&&file){
          const image=documentSyntax.tableImage(doc.sliceString(from,endPos),file.path);
          if(image)addImage(from,endPos,image);
          return false;
        }
        if(name!=='Link'&&name!=='Image')return;
        if(name==='Link'&&!file)return;
        const end=node.getChildren('LinkMark')[1];
        if(!end)return;
        const url=node.getChild('URL');
        const {src,to}=resolve?resolve(node,url,end):{src:url&&doc.sliceString(url.from,url.to),to:endPos};
        if(name==='Image'){
          const path=src&&photos.localPath(src,file?.path);
          if(path)addImage(from,to,new photos.Picture(path,doc.sliceString(from,to),end.from-from,src));
          return false;
        }
        const attrs=documentSyntax.linkAttrs(src);
        if(attrs)this.links.set(from-this.from,{attrs,to:to-this.from});
        // 继续遍历链接文字，收集 [![预览](小图)](原图) 中的缩略图。
      });
    }
    eq(other){
      if(this.from!==other.from||this.source!==other.source||this.links?.size!==other.links?.size)return false;
      if(this.links)for(const [pos,link] of this.links){
        const next=other.links.get(pos);
        if(!next||next.image?.path!==link.image?.path||next.attrs?.['data-url']!==link.attrs?.['data-url'])return false;
      }
      return true;
    }
    // 仅生成有限的行内标记。链接地址只作数据，文档内容不作为 HTML 插入。
    render(parent,node,from,to,preview){
      let pos=from;
      for(let part=node.firstChild;part&&part.from<to;part=part.nextSibling){
        if(part.from<pos)continue;
        const link=this.links?.get(part.from);
        if(link?.image){
          parent.append(this.source.slice(pos,part.from),preview(link.image,part.from));
          pos=link.to;
          continue;
        }
        const tag=inline[part.name];
        if(part.name==='Escape'){
          parent.append(this.source.slice(pos,part.from),this.source.slice(part.from+1,part.to));
          pos=part.to;
          continue;
        }
        if(!link&&!tag)continue;
        const el=document.createElement(link?'span':tag);
        if(link){
          el.className='md-link';
          for(const [key,value] of Object.entries(link.attrs))el.setAttribute(key,value);
        }
        const end=link?part.getChildren('LinkMark')[1]:part.lastChild;
        this.render(el,part,part.firstChild.to,end.from,preview);
        parent.append(this.source.slice(pos,part.from),el);
        pos=link?link.to:part.to;
      }
      parent.append(this.source.slice(pos,to));
    }
    toDOM(view){
      const wrap=document.createElement('div');
      wrap.className='md-table';
      this.draw(view,wrap);
      return wrap;
    }
    updateDOM(wrap,view){
      if(!tablePhotos.has(wrap)||wrap.querySelector('.editing,.md-picked'))return false;
      this.draw(view,wrap);
      return true;
    }
    draw(view,wrap){
      // 缩放、撤销或重做时沿用已加载的图片，避免全表退回加载状态。
      const previous=tablePhotos.get(wrap)||[],current=[];
      const table=document.createElement('table');
      wrap.dataset.from=this.from;
      const preview=(image,from)=>{
        const old=previous[current.length];
        const box=old&&image.updateDOM(old.box)?old.box:image.toDOM(view,true);
        box.dataset.imageFrom=this.from+from;
        box.dataset.imageTo=this.from+from+image.raw.length;
        current.push({image,box});
        return box;
      };
      const delim=this.node.getChild('TableDelimiter');
      const align=this.source.slice(delim.from,delim.to).trim().replace(/^\||\|$/g,'').split('|').map(raw=>{
        const s=raw.trim();
        return s.endsWith(':')?(s.startsWith(':')?'center':'right'):'left';
      });
      for(let row=this.node.firstChild;row;row=row.nextSibling){
        if(row.name!=='TableHeader'&&row.name!=='TableRow')continue;
        const tr=table.insertRow();
        if(this.cells&&row.name==='TableRow')tr.dataset.break=this.from+this.source.lastIndexOf('\n',row.from-1);
        tableCells(row,(left,right,cell)=>{
          const td=document.createElement(row.name==='TableHeader'?'th':'td');
          td.style.textAlign=align[tr.cells.length]||'left';
          const start=cell?.from??Math.ceil((left+right)/2);
          td.dataset.from=this.from+start;
          td.dataset.to=this.from+(cell?.to??start);
          if(cell)this.render(td,cell,cell.from,cell.to,preview);
          tr.append(td);
        });
      }
      previous.forEach(({image,box},i)=>{if(current[i]?.box!==box)image.destroy(box)});
      if(current.length)tablePhotos.set(wrap,current);
      else tablePhotos.delete(wrap);
      const before=wrap.querySelector('tr')?.cells,after=table.rows[0].cells;
      if(before?.length===after.length&&current.length){
        for(let i=0;i<after.length;i++)after[i].style.width=before[i].style.width;
      }
      wrap.replaceChildren(table);
      this.cells?.attach(view,wrap,this,tableCells);
      wrap.onmousedown=e=>{
        const cell=e.target.closest('th,td');
        if(e.button||!cell||e.target.closest('textarea'))return;
        e.preventDefault();
        const photo=e.target.closest('.md-photo');
        if(this.cells&&(!photos.sourceClick(e)||photo||e.target.closest('.md-link'))){
          this.cells.edit(view,cell,e);
          return;
        }
        // 备忘录沿用原有定位行为，独立窗口用 Alt + 单击普通单元格修改表格结构。
        this.cells?.commit();
        const anchor=photo?Number(photo.dataset.imageFrom)+2:
          Math.max(this.from+1,Math.min(Number(cell.dataset.from),this.from+this.source.length-1));
        view.dispatch({selection:{anchor},scrollIntoView:true,userEvent:'select.tableSource'});
        view.focus();
      };
    }
    destroy(dom){
      this.cells?.detach(dom);
      for(const {image,box} of tablePhotos.get(dom)||[])image.destroy(box);
      tablePhotos.delete(dom);
    }
  }

  // 每次排版时同步求出光标可移动的范围。只要没有进出任何标记，排版结果就不变。
  function cursorZone(pos,length){
    let min=0,max=length;
    return {
      contains:next=>next>=min&&next<=max,
      inside({from,to}){
        if(to-from<=1)return false;
        if(pos<=from)max=Math.min(max,from);
        else if(pos>=to)min=Math.max(min,to);
        else{
          min=Math.max(min,from+1);
          max=Math.min(max,to-1);
          return true;
        }
        return false;
      }
    };
  }

  function layout(state,file=null,tree,{finding=false,editPhoto=false,insertPhoto=false}={}){
    const doc=state.doc,sel=state.selection.main,ranges=[],pictures=[];
    let sourceImage,sourceTable;
    const path=file?.path;
    if(file&&documentSyntax.large(doc)){
      return {file,path,tree:null,marks:Decoration.none,pictures:Decoration.none};
    }
    tree??=parse(doc.toString());
    const resolve=file&&documentSyntax.destinations(doc,tree);
    // 选区的一端还在链接地址或表格内时，不能把正在选择的文字藏起来。
    const head=cursorZone(sel.head,doc.length),anchor=sel.empty?head:cursorZone(sel.anchor,doc.length);
    const inside=range=>!finding&&(head.inside(range)||(anchor!==head&&anchor.inside(range)));
    const line=(at,cls)=>ranges.push(Decoration.line({class:cls}).range(doc.lineAt(at).from));
    function mark(from,to,cls,attrs,tagName){
      if(from<to)ranges.push(Decoration.mark({class:cls,attributes:attrs,tagName}).range(from,to));
    }
    function replace(from,to,widget,block=false){
      if(from<to)ranges.push(Decoration.replace({widget,block,inclusive:false}).range(from,to));
    }
    // 光标在标记内时显示标记，便于逐字编辑和删除。其余位置按排版结果显示。
    function syntax(from,to,active=inside({from,to}),widget){
      if(active)mark(from,to,'md-syntax');
      else replace(from,to,widget);
    }
    const afterSpace=pos=>doc.sliceString(pos,pos+1)===' '?pos+1:pos;
    function lines(node,cls){
      const first=doc.lineAt(node.from).number,last=doc.lineAt(node.to).number;
      for(let i=first;i<=last;i++)line(doc.line(i).from,cls);
    }
    function link(from,to,url){
      if(file){
        const attrs=documentSyntax.linkAttrs(url);
        if(attrs)mark(from,to,'md-link',attrs);
        return;
      }
      if(!/^https?:\/\/[^\s<>]+$/i.test(url))return;
      mark(from,to,'md-link',{'data-url':url,'data-tip':'打开网页','data-tip-keys':'Ctrl+Click'});
    }
    function picture(from,to,widget){
      const range=Decoration.replace({widget,inclusive:false}).range(from,to);
      pictures.push(range);
      // 粘贴、查找和普通定位都保持预览，只有原文编辑手势会暴露 Markdown。
      if(editPhoto&&inside(range)){
        sourceImage=range;
        mark(from,to,'md-syntax');
      }else ranges.push(range);
    }
    tree.iterate({enter(ref){
      const {name,from,to,node}=ref;
      const tag=inline[name];
      if(tag){
        const open=node.firstChild,close=node.lastChild,active=inside(node);
        mark(open.to,close.from,'md-'+tag,null,tag);
        syntax(from,open.to,active);
        syntax(close.from,to,active);
        return;
      }
      if(/^(ATX|Setext)Heading/.test(name)){
        lines(node,'md-heading md-h'+name.at(-1));
        for(const part of node.getChildren('HeaderMark')){
          const end=afterSpace(part.to);
          const empty=part.from===from&&!doc.sliceString(end,to).trim();
          syntax(part.from,end,empty||inside({from:part.from,to:end}));
        }
        return;
      }
      switch(name){
        case 'Escape':
          syntax(from,from+1,inside(node));break;
        case 'Blockquote':
          lines(node,'md-quote');break;
        case 'QuoteMark':{
          const end=afterSpace(to);
          syntax(from,end,end===doc.lineAt(from).to||inside({from,to:end}));
          break;
        }
        case 'ListMark':{
          const task=node.parent.getChild('Task');
          if(task)syntax(from,afterSpace(to));
          else if(node.parent.parent.name==='BulletList')
            syntax(from,to,inside({from,to:afterSpace(to)}),new Marker('md-bullet','•'));
          else mark(from,to,'md-number');
          break;
        }
        case 'TaskMarker':{
          const done=doc.sliceString(from+1,to-1)!==' ';
          syntax(from,to,inside(node),new Marker(done?'md-check done':'md-check',done?'✓':''));
          break;
        }
        case 'HorizontalRule':
          syntax(from,to,inside(node),new Marker('md-rule'));break;
        case 'CodeBlock':
        case 'FencedCode':{
          lines(node,'md-block');
          line(from,'md-block-start');
          line(to,'md-block-end');
          const info=node.getChild('CodeInfo');
          if(info)mark(info.from,info.to,'md-language');
          if(file&&info)documentSyntax.highlight(doc,node,info,mark);
          for(const part of node.getChildren('CodeMark')){
            syntax(part.from,part.to,inside(part)||doc.lineAt(from).to===to);
          }
          return false;
        }
        case 'Table':{
          const table=new Table(node,doc,resolve,file,pictures);
          if(inside(node)&&!insertPhoto){
            sourceTable={from,to};
            lines(node,'md-block');
          }else replace(from,to,table,true);
          return false;
        }
        case 'HTMLTag':{
          // 与表格共用本地 img 路径解析，不将用户的 HTML 写入 DOM。
          if(file){
            const widget=documentSyntax.tableImage(doc.sliceString(from,to),file.path);
            if(widget)picture(from,to,widget);
          }
          return false;
        }
        case 'Link':
        case 'Image':{
          const [start,end]=node.getChildren('LinkMark');
          const url=node.getChild('URL');
          if(!end)break;
          const ref=file?resolve(node,url,end):{to,src:url&&doc.sliceString(url.from,url.to)};
          if(!ref.src)break;
          if(name==='Image'){
            const imagePath=photos.localPath(ref.src,path);
            if(imagePath){
              const widget=new photos.Picture(imagePath,doc.sliceString(from,ref.to),end.from-from,ref.src);
              picture(from,ref.to,widget);
              return false;
            }
          }
          // 提示词常用 [角色]、[输入] 作占位符，不能当作链接去掉括号。
          if(name==='Link'&&start.to===end.from)break;
          if(name==='Link')link(start.to,end.from,ref.src);
          const active=inside({from,to:ref.to});
          if(name==='Image'&&start.to===end.from){
            syntax(from,ref.to,active,new Marker('md-syntax','图片'));
          }else{
            syntax(from,start.to,active);
            syntax(end.from,ref.to,active);
          }
          break;
        }
        case 'URL':
          if(!['Link','Image'].includes(node.parent.name))link(from,to,doc.sliceString(from,to));
          break;
      }
    }});
    const all=Decoration.set(pictures,true);
    const atomic=sourceImage||sourceTable?all.update({filter:from=>from!==sourceImage?.from&&
      !(sourceTable&&from>=sourceTable.from&&from<sourceTable.to)}):all;
    return {tree,head,anchor,file,path,finding,sourceImage,sourceTable,atomic,marks:Decoration.set(ranges,true),pictures:all};
  }

  // 仅内容变化时重新解析。移动光标复用语法树，滚动时复用整套排版。
  const formatting=StateField.define({
    create:state=>layout(state),
    update(previous,tr){
      const file=previous.file;
      const showSource=tr.isUserEvent('select.imageSource');
      const editPhoto=showSource||!!previous.sourceImage;
      if(tr.docChanged){
        // 在表格源码中粘贴时，光标还在表内也应立即恢复图片预览。
        let insertPhoto=tr.isUserEvent('insert.image');
        if(tr.isUserEvent('input.paste'))
          tr.changes.iterChanges((a,b,c,d,text)=>{insertPhoto||=photos.hasReference(text.toString())});
        return layout(tr.state,file,null,{insertPhoto,editPhoto:editPhoto&&!insertPhoto});
      }
      if(file&&file.path!==previous.path)return layout(tr.state,file,previous.tree);
      if(!tr.selection||!previous.tree)return previous;
      const {head,anchor}=tr.selection.main;
      const finding=!!file&&tr.isUserEvent('select.find');
      if(!showSource&&!tr.isUserEvent('select.tableSource')&&previous.finding===finding&&
        previous.head.contains(head)&&previous.anchor.contains(anchor))return previous;
      return layout(tr.state,file,previous.tree,{finding,editPhoto});
    },
    provide:field=>[
      EditorView.decorations.from(field,value=>value.marks),
      EditorView.atomicRanges.of(view=>view.state.field(field).atomic||Decoration.none)
    ]
  });
  // 另存只改变图片的解析基准。空事务刷新挂件，不会产生文本修改或清除撤销栈。
  function renameMarkdownFile(editor,newPath){
    const {file}=editor.state.field(formatting);
    if(!file||file.path===newPath)return;
    file.path=newPath;
    editor.dispatch({});
  }
  function markdownTree(editor){return editor.state.field(formatting).tree}
  function sourceTableAt(state){return state.field(formatting).sourceTable}
  // 单元格属于表格组件，posAtDOM 只能返回整张表的位置。用渲染时记录的图片范围定位。
  function applyImageChange(view,box,raw,insert,userEvent='resize.image'){
    const table=box.closest('.md-table');
    let from=table?Number(box.dataset.imageFrom):view.posAtDOM(box);
    let anchor=table?Number(table.dataset.from):from+insert.length;
    const cells=view.state.field(formatting).file?.cells;
    if(cells?.editing){
      const offset=cells.editFrom,length=view.state.doc.length;
      cells.commit();
      const diff=view.state.doc.length-length;
      if(offset<from)from+=diff;
      if(offset<anchor)anchor+=diff;
    }
    const to=from+raw.length;
    if(view.state.doc.sliceString(from,to)!==raw)return false;
    view.dispatch({changes:{from,to,insert},selection:{anchor},userEvent});
    view.focus();
    return true;
  }
  async function replaceEditorImage(view,box,picture){
    const doc=view.state.doc,{path}=view.state.field(formatting);
    const chosen=await photos.pick();
    if(!chosen||!box.isConnected||view.state.doc!==doc||path!==view.state.field(formatting).path)return;
    const replacement=picture.withPath(photos.pathFor(chosen,path));
    applyImageChange(view,box,picture.raw,replacement,'replace.image');
  }
  // 图片单独占据链接文字时，连同外层链接一起搬动。单元格内拖放只落在内容首尾。
  function dragEditorImage(e,view,box,picture){
    const {tree,file}=view.state.field(formatting),doc=view.state.doc;
    const inTable=box.hasAttribute('data-image-from');
    let from=inTable?Number(box.dataset.imageFrom):view.posAtDOM(box);
    let to=from+picture.raw.length;
    if(doc.sliceString(from,to)!==picture.raw)return;
    for(let node=tree.resolve(from+1,1);node;node=node.parent){
      if(node.name==='Link'&&node.from===from-1&&node.getChildren('LinkMark')[1]?.from===to){
        from=node.from;
        to=node.to;
        break;
      }
    }
    function locate(x,y){
      const target=document.elementFromPoint(x,y);
      if(!view.contentDOM.contains(target)||box.contains(target))return;
      const cell=target.closest('th,td');
      if(cell){
        if(cell.classList.contains('editing'))return;
        const r=cell.getBoundingClientRect(),left=x<r.x+r.width/2;
        return {cell,pos:Number(left?cell.dataset.from:cell.dataset.to),
          top:r.top+4,left:(left?r.left+4:r.right-5),height:r.height-8};
      }
      if(target.closest('.md-table'))return;
      const pos=view.posAtCoords({x,y});
      if(pos===null||pos>=from&&pos<=to)return;
      for(let node=tree.resolve(pos);node;node=node.parent)
        if(['Link','Image','CodeBlock','FencedCode','InlineCode','HTMLTag','Table'].includes(node.name))return;
      const r=view.coordsAtPos(pos);
      if(r)return {pos,left:r.left,top:r.top,height:Math.max(12,r.bottom-r.top)};
    }
    dragMarkdown(e,view,box,locate,({pos,cell})=>{
      if(pos>=from&&pos<=to)return;
      const value=doc.sliceString(from,to);
      let leave='';
      if(inTable){
        // 无外边线的表格移走首尾的唯一图片时，保持原来的列数。
        const line=doc.lineAt(from);
        if(!doc.sliceString(line.from,from).trim())leave+='|';
        if(!doc.sliceString(to,line.to).trim())leave+='|';
      }
      const insert=cell?value.replace(/(\\*)\|/g,(part,prefix)=>prefix.length%2?part:'\\'+part):value;
      // 先提交别处正在编辑的单元格，避免拖动后丢掉还未按回车的内容。
      if(file?.cells?.editing){
        const offset=file.cells.editFrom;
        file.cells.commit();
        const diff=view.state.doc.length-doc.length;
        if(offset<from){from+=diff;to+=diff}
        if(offset<pos)pos+=diff;
        if(view.state.doc.sliceString(from,to)!==value)return;
      }
      const anchor=pos+insert.length-(pos>from?to-from-leave.length:0);
      view.dispatch({changes:[{from,to,insert:leave},{from:pos,insert}],selection:{anchor},userEvent:'insert.image'});
      view.focus();
    });
  }
  function markdownPlain(editor){return !markdownTree(editor)}
  function markdownOutline(editor){
    const {doc}=editor.state;
    const {file,tree}=editor.state.field(formatting);
    return file&&tree?documentSyntax.outline(doc,tree):[];
  }
  // 查找表格内的文字时定位渲染后的单元格，避免选区进入表格源码。
  function markdownTableCell(editor,from,to){
    const {tree}=editor.state.field(formatting);
    for(let node=tree?.resolve(from,1);node;node=node.parent){
      if(node.name==='TableCell'&&to<=node.to)return {table:node.parent.parent.from,cell:node.from};
    }
    return null;
  }
  // 选段直接取文档原文。端点落在图片内时，保留整个引用（含尺寸）。
  function selectedMarkdown({state}){
    const selection=state.selection.main;
    if(selection.empty)return '';
    let {from,to}=selection;
    state.field(formatting).pictures.between(from,to,(a,b)=>{
      if(b<=from||a>=to)return;
      from=Math.min(from,a);
      to=Math.max(to,b);
    });
    return state.doc.sliceString(from,to);
  }
  // 按 Unicode 码点统计正文，跳过空白和本地图片引用。编辑时复用已解析的图片范围。
  function showWordCount(node,text,editor){
    let count=0,offset=0;
    function add(end){
      for(const c of text.slice(offset,end))if(!/\s/.test(c))count++;
    }
    function skip(from,to){add(from);offset=to}
    if(editor){
      editor.state.field(formatting).pictures.between(0,text.length,skip);
    }else{
      for(const {from,to} of imageReferences(text))skip(from,to);
    }
    add(text.length);
    const label=count+' 字';
    if(node.textContent!==label)node.textContent=label;
    if(!editor)node.hidden=!text.length;
  }
  const editorEvents=EditorView.domEventHandlers({
    paste(event,view){
      return !event.defaultPrevented&&!!view.state.field(formatting).file&&pasteNewTable(event,view);
    },
    copy(event,view){
      // 使用完整文档中的图片范围，避免把选中的代码示例当成本地文件。
      const {state}=view,selection=state.selection.main;
      const {from,to}=selection.empty?state.doc.lineAt(selection.head):selection;
      const refs=[];
      state.field(formatting).pictures.between(from,to,(a,b,range)=>{
        if(a>=from&&b<=to)refs.push({from:a-from,to:b-from,path:range.spec.widget.path});
      });
      if(!refs.length)return false;
      event.preventDefault();
      photos.copy(contentParts(state.doc.sliceString(from,to),refs));
      return true;
    },
    mousedown(event){
      const a=event.target.closest('.md-link');
      if(!event.ctrlKey||event.button!==0||!a||event.target.closest('.md-photo'))return false;
      event.preventDefault();
      window.open(a.dataset.url,'_blank','noopener,noreferrer');
      return true;
    }
  });
  // 光标紧靠图片右侧时，Delete 也移除左边的图片，保留右边的文字。
  // 退格、从左向右删除和方向键移动由 CodeMirror 的原子范围统一处理。
  function deletePreviousPhoto(view){
    const {state}=view,{head,empty}=state.selection.main;
    if(!empty||!head||view.composing)return false;
    let start;
    state.field(formatting).pictures.between(head-1,head,(from,to)=>{
      if(to===head)start=from;
    });
    if(start===undefined)return false;
    view.dispatch({changes:{from:start,to:head},selection:{anchor:start},userEvent:'delete.backward',scrollIntoView:true});
    return true;
  }
  const bindings=keymap.of([
    {key:'Delete',run:deletePreviousPhoto},
    {key:'Enter',run:insertNewline,shift:insertNewline},...historyKeymap,...standardKeymap
  ]);
  const createMarkdownEditor=(parent,doc,{label,hint,required=true,onChange,filePath,cells,extensions=[]})=>new EditorView({
    parent,doc,extensions:[
      // 查找标记应嵌套在排版标签内部，避免把一段行内代码切成多块并重复添加内边距。
      ...extensions,history(),bindings,filePath?formatting.init(state=>layout(state,{path:filePath,cells})):formatting,
      editorEvents,EditorView.lineWrapping,
      EditorView.contentAttributes.of({'aria-label':label,'aria-required':String(required),
        spellcheck:'false',autocapitalize:'off'}),
      placeholder(hint),
      EditorView.updateListener.of(update=>{if(update.docChanged)onChange(update.state.doc)})
    ]
  });
  return {createMarkdownEditor,imageReferences,contentParts,showWordCount,selectedMarkdown,
    renameMarkdownFile,markdownOutline,markdownPlain,markdownTableCell,markdownTree,sourceTableAt,
    applyImageChange,dragEditorImage,replaceEditorImage};
})();
