'use strict';

// 只保留 Markdown 里的本地路径。原文件交给桌面端按需读取。
function createImageTools(){
  const viewer=$('#photoViewer'),stage=$('#photoStage'),image=$('#photoStage img');
  const name=$('#photoName'),scale=$('#photoScale'),prev=$('#photoPrev'),next=$('#photoNext');
  const filename=path=>path.split('/').at(-1);
  const sourceClick=e=>typeof docSettings!=='undefined'?docSettings.modifier(e):e.altKey;
  const imageURL=(path,stamp)=>'https://memo-image.invalid/local?path='+encodeURIComponent(path)+'&v='+encodeURIComponent(stamp);
  function localPath(url,filePath){
    let path=url.replace(/^<(.*)>$/,'$1');
    if(/^file:\/\/\/[a-z]:\//i.test(path)){
      try{path=decodeURIComponent(path.slice(8))}catch{return null}
    }else if(filePath){
      // 仅外部文档有相对路径基准。只解析显示用的路径，保留原文中的编码、分隔符和大小写。
      const base=filePath.replaceAll('\\','/');
      if(!/^[a-z]:\//i.test(base))return null;
      path=path.replace(/\\([() ])/g,'$1');
      try{path=decodeURIComponent(path)}catch{return null}
      path=path.replaceAll('\\','/');
      if(!/^[a-z]:\//i.test(path)){
        if(path.startsWith('/')||path.includes(':'))return null;
        const parts=base.split('/');
        parts.pop();
        for(const part of path.split('/')){
          if(!part||part==='.')continue;
          if(part==='..'){
            if(parts.length===1)return null;
            parts.pop();
          }else parts.push(part);
        }
        path=parts.join('/');
      }
    }
    path=path.replaceAll('\\','/');
    return /^[a-z]:\/[^:*?"|<>\x00-\x1f]+\.(?:png|jpe?g|gif|webp|bmp)$/i.test(path)?path:null;
  }

  function pathFor(path,filePath){
    if(!filePath)return path;
    const parent=filePath.replaceAll('\\','/').replace(/[^/]+$/,'');
    const relative=path.startsWith(parent)?'./'+path.slice(parent.length):path;
    return relative.replaceAll('%','%25').replaceAll('#','%23');
  }
  async function pick(){
    try{
      const file=await desktopApp.pickImage();
      return file&&localPath(file);
    }catch(e){toast(e.message);return null}
  }
  // 点击工具栏时保留正文焦点，避免选择文件之前触发单元格提交或丢失选区。
  function bindPicker(button,choose){
    let pending=false;
    button.onpointerdown=e=>{if(e.button===0)e.preventDefault()};
    button.onclick=async()=>{
      if(pending)return;
      pending=true;
      try{await choose()}finally{pending=false}
    };
  }
  function insertionPoint(editor){
    const {doc,selection}=editor.state;
    return (path,available=true)=>{
      if(!available||!editor.dom.isConnected||editor.state.doc!==doc)return;
      if(!editor.state.selection.eq(selection))editor.dispatch({selection});
      if(path)insert(editor,path,selection.main.head);
      else editor.focus();
    };
  }
  async function pickFor(editor){
    const apply=insertionPoint(editor);
    const path=await pick();
    if(discardDialog.open||viewer.open)return;
    if(modal.open?editing?.editor!==editor:view!=='draft'||draftEditor!==editor)return;
    apply(path);
  }
  const reference=path=>`![图片](<${path}>)`;
  const hasReference=text=>/!\[[^\]\n]*\](?:\(|\[)|<img\s/i.test(text);
  function insert(editor,path,at=editor.state.selection.main.head){
    const pos=Math.min(at,editor.state.doc.length);
    const text=reference(path);
    editor.dispatch({changes:{from:pos,insert:text},selection:{anchor:pos+text.length},
      scrollIntoView:true,userEvent:'insert.image'});
    editor.focus();
  }

  // 整张 Markdown 表格可能一直挂载。只让少量刚离开可视区的预览继续持有原图。
  // 按原始像素粗估开销，不保留图片字节或跨文档的文件信息。
  const bindings=new WeakMap(),active=new Set(),retained=new Map();
  const maxRetainedPixels=4*1024*1024,maxRetainedImages=12;
  let retainedPixels=0;
  function forget(item){
    retainedPixels-=retained.get(item)||0;
    retained.delete(item);
  }
  function unload(item){
    forget(item);
    const img=item.img;
    // 保留固有比例，避免回收图片时行高、表格列宽与滚动位置抖动。
    if(img.naturalWidth&&img.naturalHeight){
      img.width=img.naturalWidth;
      img.style.aspectRatio=img.naturalWidth+'/'+img.naturalHeight;
    }
    img.removeAttribute('src');
    item.stamp=undefined;
  }
  function retain(item){
    if(item.img===image||!item.img.hasAttribute('src')||retained.has(item))return;
    const pixels=item.img.naturalWidth*item.img.naturalHeight;
    if(!pixels||pixels>maxRetainedPixels||document.hidden){unload(item);return}
    retained.set(item,pixels);
    retainedPixels+=pixels;
    while(retainedPixels>maxRetainedPixels||retained.size>maxRetainedImages)
      unload(retained.keys().next().value);
  }
  function updateSource(item,stamp){
    if(stamp===item.stamp)return;
    item.stamp=stamp;
    if(!stamp){
      item.img.removeAttribute('src');
      item.display('资源丢失');
    }else item.img.src=imageURL(item.path,stamp);
  }

  // 合并相同路径的检查。快速滚动时未出队的离屏请求直接取消。
  const queued=new Map(),checking=new Map();
  const maxChecks=4;
  let timer=0;
  function schedule(){
    while(checking.size<maxChecks&&queued.size&&!document.hidden){
      const current=bindings.get(stage)?.path;
      const path=queued.has(current)?current:queued.keys().next().value;
      const items=queued.get(path);
      queued.delete(path);
      checking.set(path,items);
      desktopApp.imageStamp(path).catch(()=>null).then(stamp=>{
        checking.delete(path);
        if(document.hidden)return;
        for(const item of items)if(active.has(item))updateSource(item,stamp);
        schedule();
      });
    }
  }
  function refresh(items){
    if(document.hidden)return;
    for(const item of items){
      const {path}=item;
      let group=checking.get(path)||queued.get(path);
      if(!group){
        group=new Set();
        queued.set(path,group);
      }
      group.add(item);
    }
    schedule();
  }
  function deactivate(item){
    if(!active.delete(item))return;
    const group=queued.get(item.path);
    if(group?.delete(item)&&!group.size)queued.delete(item.path);
    checking.get(item.path)?.delete(item);
  }
  function refreshAll(){refresh(active)}
  function updateTimer(){
    if(active.size&&!document.hidden){
      if(!timer)timer=setInterval(refreshAll,2200);
    }else if(timer){
      clearInterval(timer);
      timer=0;
    }
  }
  const observer=new IntersectionObserver(changes=>{
    const entered=new Set();
    for(const change of changes){
      const item=bindings.get(change.target);
      if(!item)continue;
      if(!change.isIntersecting){
        deactivate(item);
        entered.delete(item);
        retain(item);
      }else if(!active.has(item)){
        forget(item);
        active.add(item);
        entered.add(item);
      }
    }
    updateTimer();
    refresh(entered);
  },{rootMargin:'96px 0px'});
  window.addEventListener('focus',refreshAll);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){
      queued.clear();
      for(const item of retained.keys())unload(item);
    }
    updateTimer();
    refreshAll();
  });
  function watch(box,path,img,status,update){
    function display(message){
      img.removeAttribute('width');
      img.style.aspectRatio='';
      img.hidden=!!message;
      status.hidden=!message;
      status.textContent=message;
      const choose=box.querySelector('.photoChoose');
      if(choose)choose.hidden=message!=='资源丢失';
      update();
    }
    img.onload=()=>{if(img.hasAttribute('src'))display('')};
    img.onerror=()=>{if(img.hasAttribute('src'))display('资源丢失')};
    img.hidden=true;
    status.hidden=false;
    status.textContent='加载中…';
    bindings.set(box,{path,img,display});
    observer.observe(box);
  }
  function stop(box){
    const item=bindings.get(box);
    if(!item)return;
    deactivate(item);
    forget(item);
    updateTimer();
    observer.unobserve(box);
    bindings.delete(box);
    item.img.onload=item.img.onerror=null;
    item.img.removeAttribute('src');
  }

  function photoWidth(box,width){
    box.classList.toggle('resized',!!width);
    box.style.setProperty('--photo-width',width?width+'px':'');
  }
  // 缩放只响应图片边缘，放大按钮和原文快捷操作各自处理点击。
  function bindResize(box,editor){
    const preview=box.querySelector('.photoPreview'),img=preview.querySelector('img');
    let drag=null;
    function edge(e){
      // 圆角外侧几个像素会命中外框，仍应允许从四角拖动。
      if(img.hidden||sourceClick(e)||e.target.closest('.photoZoom'))return null;
      const rect=preview.getBoundingClientRect();
      const pad=Math.min(e.pointerType==='touch'?12:7,rect.width/3,rect.height/3);
      const x=e.clientX-rect.left,y=e.clientY-rect.top;
      const dx=x<pad?-1:x>rect.width-pad?1:0;
      const dy=y<pad?-1:y>rect.height-pad?1:0;
      if(!dx&&!dy)return null;
      const cursor=dx&&dy?(dx===dy?'nwse':'nesw'):dx?'ew':'ns';
      return {dx,dy,cursor:cursor+'-resize',width:rect.width,ratio:rect.width/rect.height};
    }
    box.onpointerdown=e=>{
      if(e.button||!e.isPrimary)return;
      const hit=edge(e);
      if(!hit)return;
      e.preventDefault();
      e.stopPropagation();
      // 先记住列宽比例。图片仍能撑开窄列，但有富余空间时不会把相邻列挤来挤去。
      const table=box.closest('table');
      if(table){
        const width=table.getBoundingClientRect().width,cols=table.rows[0].cells;
        const widths=Array.from(cols,c=>c.getBoundingClientRect().width/width*100+'%');
        widths.forEach((value,i)=>{cols[i].style.width=value});
      }
      box.setPointerCapture(e.pointerId);
      drag={...hit,id:e.pointerId,x:e.clientX,y:e.clientY};
      box.classList.add('resizing');
      box.style.cursor=preview.style.cursor=hit.cursor;
    };
    box.onpointermove=e=>{
      if(!drag){box.style.cursor=preview.style.cursor=edge(e)?.cursor||'';return}
      if(e.pointerId!==drag.id)return;
      const {dx,dy,x,y,width,ratio}=drag;
      const deltaX=(e.clientX-x)*dx,deltaY=(e.clientY-y)*dy;
      const delta=dx&&dy?(deltaX*ratio+deltaY)*ratio/(ratio*ratio+1):dx?deltaX:deltaY*ratio;
      photoWidth(box,Math.max(Math.min(48,width),Math.round(width+delta)));
      editor.requestMeasure();
    };
    function finish(e){
      if(drag?.id!==e.pointerId)return;
      const {width}=drag;
      drag=null;
      box.classList.remove('resizing');
      box.style.cursor=preview.style.cursor='';
      const picture=bindings.get(box)?.picture;
      if(!picture)return;
      const displayed=Math.round(box.getBoundingClientRect().width);
      if(e.type==='pointerup'&&!img.hidden&&Math.abs(displayed-width)>=1){
        const text=picture.withWidth(displayed,box.hasAttribute('data-image-from'));
        if(!applyImageChange(editor,box,picture.raw,text))photoWidth(box,picture.width);
      }else{
        photoWidth(box,picture.width);
        editor.requestMeasure();
      }
    }
    box.onpointerup=box.onpointercancel=box.onlostpointercapture=finish;
  }

  class Picture extends MemoCM.WidgetType{
    constructor(path,raw,labelEnd,src){
      super();
      this.path=path;
      this.raw=raw;
      this.src=src;
      // ![图片|240](<本地路径>)，宽度独立于路径，也保留自定义的替代文本和标题。
      this.labelEnd=labelEnd;
      const size=raw.slice(0,labelEnd).match(/\\?\|([1-9]\d{0,3})$/);
      this.width=size?Number(size[1]):0;
      this.sizeFrom=labelEnd-(size?.[0].length??0);
    }
    eq(other){return this.path===other.path&&this.raw===other.raw}
    withPath(path){
      const {raw,labelEnd,src}=this;
      if(!labelEnd){
        const url=path.replaceAll('&','&amp;');
        return raw.replace(/(\s+src\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s>]+)/i,(_,name)=>name+'"'+url+'"');
      }
      // 仅修复本次点击的图片，引用式图片改为独立路径，其他同名引用不受影响。
      const start=raw.indexOf(src,labelEnd+2);
      if(raw[labelEnd+1]==='('&&start!==-1)
        return raw.slice(0,start)+'<'+path+'>'+raw.slice(start+src.length);
      return raw.slice(0,labelEnd+1)+'(<'+path+'>)';
    }
    withWidth(width,inTable){
      const {raw,labelEnd,sizeFrom}=this;
      if(this.htmlWidth){
        const [start,end]=this.htmlWidth;
        return raw.slice(0,start)+width+raw.slice(end);
      }
      if(!labelEnd)return raw.replace(/(\s*\/?>)$/, ' width="'+width+'"$1');
      // 表格内转义尺寸分隔符。简写引用的标签也是查找键，需要保留原始引用名。
      let tail=raw.slice(labelEnd);
      if(tail===']'||tail==='][]')tail=']['+raw.slice(2,labelEnd)+']';
      return raw.slice(0,sizeFrom)+(inTable?'\\|':'|')+width+tail;
    }
    updateDOM(box){
      const item=bindings.get(box);
      if(item?.path!==this.path)return false;
      item.picture=this;
      photoWidth(box,this.width);
      return true;
    }
    toDOM(editor,inline=false){
      const box=document.createElement('span');
      box.className=inline?'md-photo md-inline-photo':'md-photo';
      box.contentEditable='false';
      box.innerHTML=`<span class="photoPreview">
        <img alt="" draggable="false" decoding="async" hidden><span class="photoNotice"></span>
        <button type="button" class="photoChoose" hidden>重新选择</button>
        </span><button type="button" class="photoZoom" aria-label="查看大图" data-tip>
          <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-search"/><path d="M7.5 10.5h6m-3-3v6"/></svg>
        </button>`;
      const zoom=box.querySelector('.photoZoom');
      const choose=box.querySelector('.photoChoose');
      bindPicker(choose,()=>replaceEditorImage(editor,box,bindings.get(box).picture));
      choose.addEventListener('click',e=>e.stopPropagation());
      Object.assign(box.querySelector('.photoPreview').dataset,{
        tip:filename(this.path),tipKeys:'source',tipAction:'编辑原文'
      });
      box.onmousedown=e=>{
        e.preventDefault();
        if(zoom.contains(e.target)||choose.contains(e.target)){e.stopPropagation();return}
        const item=bindings.get(box);
        if(e.button===0&&!sourceClick(e)&&!item.img.hidden&&!box.classList.contains('resizing'))
          dragEditorImage(e,editor,box,item.picture);
        if(inline){
          // 查看原文时交给表格定位到对应单元格。
          if(!sourceClick(e))e.stopPropagation();
        }else if(sourceClick(e)&&e.button===0){
          e.stopPropagation();
          const from=editor.posAtDOM(box);
          editor.dispatch({selection:{anchor:from+2},userEvent:'select.imageSource'});
          editor.focus();
        }
      };
      zoom.onclick=e=>{
        e.stopPropagation();
        // 表格是整块替换组件，单元格图片不对应独立的 CodeMirror 文档位置。
        if(inline){
          open([this.path]);
          return;
        }
        const refs=imageReferences(editor.state.doc.toString(),editor);
        const from=editor.posAtDOM(box);
        open(refs.map(r=>r.path),Math.max(0,refs.findIndex(r=>r.from===from)));
      };
      watch(box,this.path,box.querySelector('img'),box.querySelector('.photoNotice'),()=>editor.requestMeasure());
      this.updateDOM(box);
      bindResize(box,editor);
      return box;
    }
    destroy(box){stop(box)}
  }

  // 系统绘图库不一定支持 WebP，仅在复制时用 WebView 解码为原尺寸 PNG。
  async function webpPNG(path,remaining){
    const stamp=await desktopApp.imageStamp(path);
    if(!stamp)throw new Error('图片资源丢失，未复制');
    const img=new Image(),canvas=document.createElement('canvas');
    img.crossOrigin='anonymous';
    img.src=imageURL(path,stamp);
    let png;
    try{
      try{await img.decode()}catch{throw new Error('无法读取图片，未复制')}
      const w=img.naturalWidth,h=img.naturalHeight;
      if(w*h>24000000||Math.max(w,h)>32767)throw new Error('图片过大，未复制');
      canvas.width=w;canvas.height=h;
      canvas.getContext('2d').drawImage(img,0,0);
      // 把压缩交给浏览器异步执行，先释放画布再生成给桌面端的字符串。
      png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    }finally{
      img.removeAttribute('src');
      canvas.width=canvas.height=0;
    }
    if(!png)throw new Error('图片编码失败，未复制');
    if(Math.ceil(png.size/3)*4+'data:image/png;base64,'.length>remaining)
      throw new Error('图片过大，请分次复制');
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=()=>reject(new Error('图片编码失败，未复制'));
      reader.readAsDataURL(png);
    });
  }
  async function writeImages(parts){
    // 同一批次的重复 WebP 只解码一次。临时数据不写回调用方的引用。
    const converted=new Map(),payload=parts.slice();
    let remaining=32*1024*1024,images=0;
    for(const [index,{path}] of parts.entries()){
      if(!path)continue;
      if(++images>32)throw new Error('每次最多复制 32 张图片。');
      if(!/\.webp$/i.test(path))continue;
      if(!converted.has(path))converted.set(path,await webpPNG(path,remaining));
      const png=converted.get(path);
      remaining-=png.length;
      if(remaining<0)throw new Error('图片过大，请分次复制');
      payload[index]={path,png};
    }
    await desktopApp.copyImages(payload);
  }
  // 只有复制失败时才检查文件，不让日常多选复制多一轮桌面通信。
  async function copyOptions(parts,error){
    const paths=new Set(parts.filter(part=>part.path).map(part=>part.path));
    const missing=new Set();
    if(paths.size<=32)await Promise.all([...paths].map(async path=>{
      if(!await desktopApp.imageStamp(path))missing.add(path);
    }));
    const plain=parts.map(p=>p.text||'').join('');
    const text=!!plain.replace(/^---$/gm,'').trim();
    const skip=missing.size>0&&missing.size<paths.size;
    const detail=missing.size?[...missing].map(filename).join('、')+' 无法读取':error.message;
    if(!text&&!skip)throw new Error(detail);
    const dialog=document.createElement('dialog');
    dialog.className='photoFallback';
    dialog.setAttribute('aria-label','图片复制未完成');
    dialog.innerHTML='<h2>图片复制未完成</h2><p></p><div class="actions"></div>';
    dialog.querySelector('p').textContent=detail;
    function option(label,value,primary=false){
      const button=document.createElement('button');
      button.textContent=label;
      button.className=primary?'btn primary':'btn';
      button.onclick=()=>dialog.close(value);
      dialog.lastChild.append(button);
    }
    option('取消','');
    if(text)option('仅复制文字','text',!skip);
    if(skip)option('跳过缺图','skip',true);
    dialog.onkeydown=e=>e.stopPropagation();
    document.body.append(dialog);
    const choice=await new Promise(resolve=>{
      dialog.onclose=()=>resolve(dialog.returnValue);
      dialog.showModal();
    });
    dialog.remove();
    if(choice==='skip')return parts.filter(p=>!missing.has(p.path));
    if(choice==='text')return [{text:plain}];
  }
  let copying=false;
  async function copy(parts,notify=true){
    if(copying){toast('正在复制图片');return false}
    copying=true;
    try{
      try{await writeImages(parts)}
      catch(error){
        if(!error.message?.includes('图片'))throw error;
        parts=await copyOptions(parts,error);
        if(!parts)return false;
        if(!parts.some(p=>p.path)){
          await desktopApp.writeText(parts[0].text);
          if(notify)toast('已复制文字');
          return true;
        }
        await writeImages(parts);
      }
      if(notify)toast(parts.some(p=>p.text?.trim())?'已复制图文':'已复制图片');
      return true;
    }catch(e){
      toast(e.message||'图片复制失败，请重试');
      return false;
    }finally{copying=false}
  }

  // 独立的查看器保留底下编辑器的选区、撤销历史和未保存内容。
  let paths=[],index=0,zoom=1,x=0,y=0,pan=null;
  const limit=(v,extent)=>extent<=0?0:Math.max(-extent/2,Math.min(extent/2,v));
  function paint(){
    const w=image.naturalWidth*zoom,h=image.naturalHeight*zoom;
    const dx=w-stage.clientWidth,dy=h-stage.clientHeight;
    x=limit(x,dx);
    y=limit(y,dy);
    image.style.transform=`translate(${x}px,${y}px) translate(-50%,-50%) scale(${zoom})`;
    const percent=Math.round(zoom*100)+'%';
    if(scale.textContent!==percent)scale.textContent=percent;
    stage.classList.toggle('pannable',dx>0||dy>0);
  }
  function fit(){
    if(image.hidden||!image.naturalWidth||!viewer.open)return;
    x=y=0;
    zoom=Math.min(1,stage.clientWidth/image.naturalWidth,stage.clientHeight/image.naturalHeight);
    paint();
  }
  function zoomBy(factor,cx=0,cy=0){
    if(image.hidden)return;
    const z=Math.max(Math.min(zoom,.02),Math.min(12,zoom*factor));
    x=cx+(x-cx)*z/zoom;
    y=cy+(y-cy)*z/zoom;
    zoom=z;
    paint();
  }
  const smaller=$('#photoSmaller'),larger=$('#photoLarger');
  function updateTools(){
    $('#photoCopy').disabled=image.hidden;
    scale.disabled=smaller.disabled=larger.disabled=image.hidden;
    if(image.hidden){
      scale.textContent='—';
      stage.classList.remove('pannable');
    }
    else fit();
  }
  function show(i){
    stop(stage);
    index=(i+paths.length)%paths.length;
    const path=paths[index];
    name.dataset.tip=path;
    name.textContent=filename(path);
    prev.hidden=next.hidden=paths.length<2;
    watch(stage,path,image,$('#photoStatus'),updateTools);
    updateTools();
  }
  function open(files,i=0){
    if(!files.length||viewer.open)return;
    paths=files;
    viewer.showModal();
    syncFeedbackHost();
    show(i);
  }
  viewer.onclose=()=>{
    if(viewer.open)return;
    stop(stage);
    paths=[];pan=null;
    name.dataset.tip=name.textContent='';
    syncFeedbackHost();
  };
  $('#photoClose').onclick=()=>viewer.close();
  $('#photoCopy').onclick=()=>copy([{path:paths[index]}]);
  $('#photoFolder').onclick=async()=>{
    try{await desktopApp.imageFolder(paths[index])}
    catch(e){if(viewer.open)toast(e.message)}
  };
  prev.onclick=()=>show(index-1);
  next.onclick=()=>show(index+1);
  scale.onclick=fit;
  smaller.onclick=()=>zoomBy(.8);
  larger.onclick=()=>zoomBy(1.25);
  viewer.onkeydown=e=>{
    if(e.ctrlKey&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='c'){
      e.preventDefault();
      if(!e.repeat)$('#photoCopy').click();
      return;
    }
    if(paths.length>1&&['ArrowLeft','ArrowRight'].includes(e.key)){
      e.preventDefault();show(index+(e.key==='ArrowLeft'?-1:1));
    }
  };
  new ResizeObserver(fit).observe(stage);
  stage.onwheel=e=>{
    if(!e.deltaY)return;
    e.preventDefault();
    const r=stage.getBoundingClientRect();
    zoomBy(e.deltaY<0?1.2:1/1.2,e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2);
  };
  stage.ondblclick=()=>zoom<1?zoomBy(1/zoom):fit();
  stage.onpointerdown=e=>{
    if(e.button||!e.isPrimary||image.hidden)return;
    pan={id:e.pointerId,left:e.clientX-x,top:e.clientY-y};
    stage.setPointerCapture(e.pointerId);
  };
  stage.onpointermove=e=>{
    if(pan?.id!==e.pointerId)return;
    x=e.clientX-pan.left;y=e.clientY-pan.top;paint();
  };
  stage.onlostpointercapture=()=>{pan=null};
  return {localPath,pathFor,filename,pick,pickFor,bindPicker,insertionPoint,reference,hasReference,insert,copy,Picture,viewer,open,sourceClick};
}
