'use strict';

// 文件名足以区分时不显示目录。遇到重名时只补足能区分它们的最短父目录。
function tabLabels(files){
  const byName=new Map();
  const paths=files.map(file=>{
    const parts=file.path.split(/[\\/]/).reverse();
    const key=parts[0].toLowerCase();
    if(!byName.has(key))byName.set(key,[]);
    byName.get(key).push(parts);
    return parts;
  });
  return paths.map(parts=>{
    let n=0;
    for(const other of byName.get(parts[0].toLowerCase())){
      if(parts===other)continue;
      let k=0;
      while(k<parts.length&&k<other.length&&parts[k].toLowerCase()===other[k].toLowerCase())k++;
      n=Math.max(n,k);
    }
    return {name:parts[0],folder:parts.slice(1,n+1).reverse().join('/')};
  });
}

function createTabStrip(activate,close){
  const strip=$('#tabStrip'),list=$('#tabs'),left=$('#tabsLeft'),right=$('#tabsRight');
  const controls=new Map();
  let selected;

  function overflow(){
    if(strip.hidden)return;
    const fits=list.scrollWidth<=strip.clientWidth-16+1;
    left.hidden=right.hidden=fits;
    left.disabled=list.scrollLeft<1;
    right.disabled=list.scrollLeft+list.clientWidth>=list.scrollWidth-1;
  }
  function step(direction){
    list.scrollBy({left:direction*list.clientWidth*.78,behavior:'smooth'});
  }
  left.onclick=()=>step(-1);
  right.onclick=()=>step(1);
  list.onwheel=e=>{
    if(e.ctrlKey||!e.deltaY||e.deltaX)return;
    e.preventDefault();
    list.scrollLeft+=e.deltaY;
  };
  list.onscroll=overflow;
  // 防止按下鼠标时抢走正文焦点，尤其是仍在编辑的单元格。
  list.onmousedown=e=>{if(e.button<2)e.preventDefault()};
  function reveal(){
    overflow();
    list.querySelector('.current')?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  new ResizeObserver(reveal).observe(strip);

  function setSelected(control,active){
    if(!control)return;
    control.wrap.classList.toggle('current',active);
    control.button.setAttribute('aria-selected',String(active));
    control.button.tabIndex=active?0:-1;
  }
  function select(file){
    if(strip.hidden)return;
    if(selected!==file){
      setSelected(controls.get(selected),false);
      selected=file;
      setSelected(controls.get(file),true);
    }
    reveal();
  }
  function modified(file){
    const control=controls.get(file);
    if(!control)return;
    control.wrap.classList.toggle('modified',file.dirty);
    control.button.setAttribute('aria-label',control.label+(file.dirty?'，未保存':''));
  }
  function render(files,active){
    controls.clear();
    selected=null;
    list.replaceChildren();
    strip.hidden=files.length<2;
    if(strip.hidden)return;
    const labels=tabLabels(files);
    const fragment=document.createDocumentFragment();
    for(const [index,file] of files.entries()){
      const {name,folder}=labels[index];
      const wrap=document.createElement('div');
      wrap.className='docTab';
      wrap.innerHTML='<button role="tab" aria-controls="editor"><span></span></button>'+
        '<button class="icon" aria-label="关闭标签"><svg class="ico" aria-hidden="true" viewBox="0 0 24 24"><use href="#i-close"/></svg></button>';
      const button=wrap.firstElementChild,remove=wrap.lastElementChild;
      const caption=button.firstElementChild;
      const chars=[...name];
      if(!folder&&chars.length>9){
        // 保留长文件名末尾的序号与扩展名，窄窗口中也能分辨同一系列的文档。
        const head=document.createElement('span');
        head.textContent=chars.slice(0,-5).join('');
        caption.className='longName';
        caption.append(head,chars.slice(-5).join(''));
      }else caption.textContent=name;
      if(folder){
        const suffix=document.createElement('span');
        suffix.className='tabFolder';
        suffix.textContent=folder;
        button.append(suffix);
      }
      button.dataset.tip=file.path;
      wrap.onclick=e=>e.target.closest('.icon')?close(file):activate(file);
      wrap.onauxclick=e=>{if(e.button===1)close(file)};
      remove.tabIndex=-1;
      button.onkeydown=e=>{
        const index=files.indexOf(file);
        if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
        e.preventDefault();
        const n=e.key==='Home'?0:e.key==='End'?files.length-1:index+(e.key==='ArrowLeft'?-1:1);
        const next=files[(n+files.length)%files.length];
        activate(next);
        controls.get(next)?.button.focus({preventScroll:true});
      };
      const control={wrap,button,label:folder?name+'，'+folder:name};
      controls.set(file,control);
      setSelected(control,false);
      modified(file);
      fragment.append(wrap);
    }
    list.append(fragment);
    select(active);
  }
  return {render,select,modified};
}
