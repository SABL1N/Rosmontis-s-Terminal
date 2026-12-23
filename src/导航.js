'use strict';

// 导航、项目和分组菜单只持有当前打开的按钮，关闭时释放动态菜单。
function bindNavigation(){
  let menuAnchor,stopSorting;
  // 视图只过滤同一份条目，调整优先级不会生成副本。
  function projectIcon(index){
    const colors=[['#e2f4eb','#20825f'],['#e6eefc','#567bb6'],['#f7ecdf','#b07946'],['#efebfa','#8770af']];
    const c=colors[index%colors.length];
    return `<span class="projectMark" style="--pc:${c[0]};--pi:${c[1]}">${icon('cube')}</span>`;
  }
  const navigationViews=Object.keys(views).filter(key=>key!=='trash');
  $('#nav').innerHTML=navigationViews.map(key=>{
    const [title,ic]=views[key];
    return `<button class="navBtn" data-view="${key}">${icon(ic)}${title}<span class="num"></span></button>`;
  }).join('');
  const railViews=all('#rail [data-view]');

  function renderNav(){
    const p=current();
    const full=$('#projectSwitch'),mini=$('#miniSwitch'),index=db.projects.indexOf(p);
    if(full.dataset.index!==String(index)||full.dataset.tip!=='切换项目 · '+p.name){
      const name=`<span class="truncate">${esc(p.name)}</span>`;
      full.dataset.index=index;
      full.innerHTML=projectIcon(index)+name+icon('down');
      mini.innerHTML=name+icon('down','xs');
      full.dataset.tip=mini.dataset.tip='切换项目 · '+p.name;
    }
    mini.hidden=view==='trash';
    const title=(isSharedView()?'':p.name+' · ')+titleOf(view)+' - '+appName;
    if(document.title!==title)document.title=title;
    for(const button of railViews){
      const key=button.dataset.view,count=String(listing.counts[key]??'');
      button.classList.toggle('active',view===key);
      if(view===key)button.setAttribute('aria-current','page');
      else button.removeAttribute('aria-current');
      const number=button.querySelector('.num');
      if(number){
        if(number.textContent!==count)number.textContent=count;
      }else{
        button.dataset.tip=`${titleOf(key)}（${count} 项）`;
      }
    }
  }

  // 菜单只展示当前操作需要的选项。
  function closeMenu(restoreFocus=false){
    if(!menuAnchor)return;
    stopSorting?.();stopSorting=null;
    if(restoreFocus)menuAnchor.focus({preventScroll:true});
    if($menu.dataset.anchor!=='draft')menuAnchor.setAttribute('aria-expanded','false');
    $menu.hidden=true;menuAnchor=null;$menu.innerHTML='';
    delete $menu.dataset.anchor;$menu.className='';
  }
  function positionMenu(x,y){
    const rect=$menu.getBoundingClientRect();
    $menu.style.top=Math.max(9,Math.min(innerHeight-rect.height-9,y))+'px';
    $menu.style.left=Math.max(9,Math.min(innerWidth-rect.width-9,x))+'px';
  }
  function openContextMenu(anchor,x,y,html){
    closeMenu();menuAnchor=anchor;
    $menu.dataset.anchor='draft';
    $menu.className='narrow';
    $menu.style.width='158px';$menu.style.maxHeight='';
    $menu.innerHTML=html;$menu.hidden=false;
    positionMenu(x,y);
  }
  function openMenu(event,html){
    vault.hide();
    const el=event.currentTarget;
    if(el===menuAnchor){closeMenu();return}
    closeMenu();menuAnchor=el;
    el.setAttribute('aria-expanded','true');
    const rect=el.getBoundingClientRect(),topProjects=el.id==='miniSwitch';
    const projects=topProjects||el.id==='projectSwitch';
    // 顶栏项目菜单沿两个选择器的外沿展开，侧栏沿按钮展开。
    const width=el.id==='target'?224:topProjects?Math.max(180,rect.right-$('#heading').getBoundingClientRect().left):rect.width;
    $menu.dataset.anchor=el.id;
    $menu.classList.toggle('projects',projects);
    $menu.classList.toggle('narrow',!projects&&width<185);
    $menu.classList.toggle('tiny',!projects&&width<123);
    $menu.style.width=width+'px';$menu.style.maxHeight='';$menu.innerHTML=html;
    $menu.hidden=false;$menu.scrollTop=0;
    const space=Math.max(rect.top,window.innerHeight-rect.bottom)-15;
    if(space>=100)$menu.style.maxHeight=space+'px';
    const w=window.innerWidth,h=window.innerHeight,r=$menu.getBoundingClientRect();
    let x=rect.left,y=rect.bottom+6;
    if(topProjects||x+r.width>w-9)x=rect.right-r.width;
    if(y+r.height>h-8)y=rect.top-6-r.height;
    positionMenu(x,y);
    const active=$menu.querySelector('[aria-current="true"],[aria-pressed="true"]');
    active?.scrollIntoView({block:'nearest'});
    if(event.detail===0)(active||$menu.querySelector('button'))?.focus({preventScroll:true});
  }
  function projectOptions(){
    return db.projects.map((p,i)=>{
      const active=p.id===db.activeId;
      return `<button class="option${active?' current':''}" aria-current="${active}" data-tip="${esc(p.name)}" data-project="${p.id}">
        <span class="projectHandle" data-tip="拖动排序">${projectIcon(i)}${icon('dots','sm')}</span>
        <span class="truncate">${esc(p.name)}</span>${active?icon('tick','trailing'):''}
      </button>`;
    }).join('');
  }
  function projectMenu(event){
    const name=esc(current().name);
    const filter=db.projects.length>7?`<label class="projectFilter">${icon('search','sm')}<input id="projectSearch" placeholder="搜索项目" aria-label="搜索项目" autocomplete="off"></label>`:'';
    openMenu(event,`${filter}<div class="projectList">${projectOptions()}</div>
      <div id="noProject" hidden role="status">没有匹配的项目</div>
      <div class="projectActions" role="group" aria-label="项目操作">
        <button id="newProject" data-act="newProject" data-tip="新建项目">${icon('plus')}新建</button>
        <button data-act="rename" data-tip="重命名「${name}」">${icon('edit')}改名</button>
        ${db.projects.length>1?`<button class="red" data-act="deleteProject" data-tip="删除「${name}」">${icon('trash')}删除</button>`:''}
      </div>`);
    if($menu.hidden)return;
    const list=$menu.querySelector('.projectList'),input=$('#projectSearch');
    if(input){
      input.oninput=()=>{
        const query=input.value.trim().toLowerCase();
        let matches=0;
        for(const row of list.children){
          row.hidden=!row.dataset.tip.toLowerCase().includes(query);
          if(!row.hidden)matches++;
        }
        $('#noProject').hidden=!!matches;
        list.scrollTop=0;
      };
      input.onkeydown=e=>{
        if(e.key!=='Enter'||e.isComposing||e.keyCode===229)return;
        e.preventDefault();
        const first=list.querySelector('button:not([hidden])');
        if(!e.repeat&&first)(input.value.trim()?first:list.querySelector('.current')).click();
      };
      input.focus({preventScroll:true});
    }
    if(db.projects.length>1)stopSorting=bindProjectOrder(list,()=>{
      const top=list.scrollTop;
      list.innerHTML=projectOptions();
      input?.oninput();
      list.scrollTop=top;
      renderNav();
    });
  }
  function viewMenu(event){
    openMenu(event,navigationViews.map(key=>
      `<button class="option ${key===view?'current':''}" data-view="${key}" aria-pressed="${key===view}">${titleOf(key)}<span class="num">${listing.counts[key]??''}</span></button>`).join(''));
  }

  function drawer(show){
    closeMenu();
    if(show)vault.hide();
    if(isSmall()){
      root.classList.toggle('drawer',show);
      $('#rail').inert=!show;main.inert=show;
    } else {
      root.classList.remove('drawer');
      $('#rail').inert=false;main.inert=false;
    }
  }
  $('#openRail').onclick=()=>isSmall()?drawer(true):root.classList.remove('collapsed');
  $('#closeRail').onclick=()=>isSmall()?drawer(false):root.classList.add('collapsed');
  $('#drawerShade').onclick=()=>drawer(false);
  $('#projectSwitch').onclick=$('#miniSwitch').onclick=projectMenu;
  $('#helpButton').onclick=showHelp;
  $('#themeButton').onclick=appearance.show;
  $('#shortcutButton').onclick=shortcuts.show;
  $('#markdownButton').onclick=desktopApp.markdown;
  $('#storage').onclick=desktopApp.settings;
  $('#heading').onclick=viewMenu;
  $('#target').onclick=e=>openMenu(e,priorityButtons(parseDraft(current()).priority));
  root.addEventListener('pointerdown',e=>{
    if(!$menu.hidden&&!$menu.contains(e.target)&&($menu.dataset.anchor==='draft'||!menuAnchor?.contains(e.target)))closeMenu();
  },true);
  $('#railScroll').addEventListener('scroll',()=>{if(menuAnchor&&$('#railScroll').contains(menuAnchor))closeMenu()},{passive:true});
  main.addEventListener('scroll',()=>{
    if(menuAnchor&&main.contains(menuAnchor))closeMenu();
  },{passive:true});

  function menuKey(e,key){
    if(e.ctrlKey||e.metaKey||e.altKey)return false;
    let buttons;
    if(key==='arrowdown'||key==='arrowup'){
      if($menu.hidden&&e.target.hasAttribute?.('data-fit'))e.target.click();
      if($menu.hidden)return false;
      buttons=all('#menu button:not([hidden])');
      if(e.target.id==='projectSearch')buttons=buttons.filter(b=>b.dataset.project);
    }else if((key==='arrowleft'||key==='arrowright')&&e.target.closest?.('.projectActions')){
      buttons=all('.projectActions button');
    }else return false;
    e.preventDefault();
    cycle(buttons,e.target,key==='arrowdown'||key==='arrowright')?.focus();
    return true;
  }
  return {renderNav,closeMenu,openContextMenu,drawer,menuKey};
}

// 项目列表的排序不切换项目。筛选时仍以实际落点为锚，保留其他项目的相对顺序。
function bindProjectOrder(list,refresh){
  let moving;
  list.classList.add('sortable');
  function point(){
    const {x,y,row}=moving;
    const rect=list.getBoundingClientRect();
    const target=document.elementFromPoint(x,Math.max(rect.top+1,Math.min(rect.bottom-1,y)))?.closest('[data-project]');
    const valid=target&&target!==row&&list.contains(target)&&y>=rect.top-18&&y<=rect.bottom+18;
    const before=valid&&target.getBoundingClientRect().top<row.getBoundingClientRect().top;
    if(moving.target!==target||!valid){
      moving.target?.classList.remove('insertBefore','insertAfter');
      moving.target=valid?target:null;
      if(valid)target.classList.add(before?'insertBefore':'insertAfter');
    }
    moving.before=before;
  }
  function tick(time){
    moving.frame=0;
    const rect=list.getBoundingClientRect();
    if(moving.x>=rect.left&&moving.x<=rect.right&&scrollAtEdge(list,moving,time,rect.top,rect.bottom,28)){
      moving.frame=requestAnimationFrame(tick);
    }
    point();
  }
  function stop(commit=false){
    if(!moving)return;
    const {id,row,active,target,before,frame}=moving;
    moving=null;
    if(!active)return;
    suppressClick=true;
    cancelAnimationFrame(frame);
    row.classList.remove('dragging');
    list.classList.remove('ordering');
    target?.classList.remove('insertBefore','insertAfter');
    if(list.hasPointerCapture(id))list.releasePointerCapture(id);
    if(!commit||!target)return;
    const resolve=button=>db.projects.find(project=>project.id===button.dataset.project);
    const anchor=resolve(target);
    const undo=moveInList(db.projects,resolve(row),before?anchor:null,before?null:anchor);
    if(!undo)return;
    refresh();
    desktopApp.persist();
    undoHistory.record('已调整项目顺序',()=>{undo();renderNav();desktopApp.persist()},{shared:true});
  }
  list.onpointerdown=e=>{
    const row=e.target.closest('[data-project]');
    if(!row||!e.isPrimary||e.button!==0||(e.pointerType!=='mouse'&&!e.target.closest('.projectHandle')))return;
    moving={row,id:e.pointerId,x:e.clientX,y:e.clientY};
    row.setPointerCapture(e.pointerId);
  };
  list.onpointermove=e=>{
    if(moving?.id!==e.pointerId)return;
    if(!moving.active){
      if(Math.hypot(e.clientX-moving.x,e.clientY-moving.y)<5)return;
      moving.active=true;
      moving.row.classList.add('dragging');
      list.classList.add('ordering');
      list.setPointerCapture(e.pointerId);
    }
    moving.x=e.clientX;moving.y=e.clientY;
    if(!moving.frame)moving.frame=requestAnimationFrame(tick);
  };
  list.onpointerup=e=>{
    if(moving?.id!==e.pointerId)return;
    if(moving.active){moving.x=e.clientX;moving.y=e.clientY;point()}
    stop(true);
  };
  list.onpointercancel=()=>stop();
  list.onlostpointercapture=e=>{if(!list.hasPointerCapture(e.pointerId))stop()};
  const cancel=()=>stop();
  window.addEventListener('blur',cancel);
  return ()=>{cancel();window.removeEventListener('blur',cancel)};
}
