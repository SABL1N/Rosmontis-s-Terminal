'use strict';

const appearance=(()=>{
  const {names,valid,periodAt}=themeColors;
  const manual=()=>db.theme||'forest';
  // 动画仅在可见的插画上运行。场景图元共用，运动层各有自己的时间轴。
  let visibility,localHour;
  function setHour(hour){
    localHour=hour;
    if(db.dynamicTheme||$('#dynamicTheme'))apply();
  }
  function coast(){
    const art=$('#coastTemplate').cloneNode(true);
    art.removeAttribute('id');
    art.classList.add('coastView');
    return art;
  }
  function updateLayers(id){
    const automatic=id==='dynamic';
    visibility?.disconnect();
    if(automatic&&!visibility)visibility=new IntersectionObserver(entries=>{
      for(const entry of entries)entry.target.classList.toggle('inView',entry.isIntersecting);
    });
    for(const layer of all('.sceneArt')){
      const svg=layer.parentElement;
      if(automatic){
        layer.removeAttribute('href');
        const art=coast();
        art.setAttribute('mask','url(#sceneEdges)');
        svg.append(art);
        visibility.observe(svg);
      }else{
        svg.querySelector('.coastView')?.remove();
        svg.classList.remove('inView');
        layer.setAttribute('href','#scene-'+id);
      }
    }
  }

  function updatePicker(period){
    const toggle=$('#dynamicTheme');
    if(!toggle)return;
    toggle.setAttribute('aria-checked',!!db.dynamicTheme);
    toggle.dataset.period=period.id;
    $('#periodName').textContent=period.label;
    for(const option of all('.themeOption')){
      option.setAttribute('aria-pressed',!db.dynamicTheme&&option.dataset.choice===manual());
    }
  }

  function apply(){
    dockAppearance.apply();
    const html=document.documentElement,period=periodAt(localHour??new Date().getHours());
    const id=db.dynamicTheme?'dynamic':manual();
    const changed=html.dataset.theme!==id;
    if(db.dynamicTheme||$('#dynamicTheme')){
      $('#coastPaint').dataset.period=period.id;
      updatePicker(period);
    }
    if(!themeColors.apply(id,period))return;
    if(changed)updateLayers(id);
    desktopApp.setColors(id,themeColors.values('canvas','rim','dango','dango-line','dango-eye','surface','ink'));
  }

  function show(){
    const options=Object.entries(names).map(([id,label])=>
      `<button class="themeOption" data-choice="${id}">
        <svg class="sample" data-theme="${id}" viewBox="0 0 416 184" preserveAspectRatio="xMidYMax meet" aria-hidden="true"><use href="#scene-${id}"/></svg>
        <span class="caption">${label}${icon('tick')}</span>
      </button>`).join('');
    showDialog('主题与悬浮',`
      <div class="themePicker">
        <button id="dynamicTheme" role="switch" aria-label="动态主题" aria-describedby="dynamicInfo">
          <span class="autoText">动态主题<span id="dynamicInfo">随时间变化 · <span id="periodName"></span></span></span>
          <svg viewBox="0 0 416 184" preserveAspectRatio="xMidYMax meet" aria-hidden="true"></svg>
          <span class="autoTrack" aria-hidden="true"></span>
        </button>
        <div class="themeGrid">${options}</div>
        <button id="hideOnFullscreen" role="switch" aria-checked="${db.hideOnFullscreen!==false}">
          全屏时自动隐藏<span class="autoTrack" aria-hidden="true"></span>
        </button>
      </div>`,'themeDialog');
    const entry=document.createElement('button');
    entry.id='openDockStyle';
    entry.innerHTML=icon('cube')+'收起样式<span>'+(db.dockStyle==='peek'?'小人':'龙泡泡')+'</span>'+icon('down','xs');
    entry.onclick=dockAppearance.show;
    modal.querySelector('.dialogHead h2').after(entry);
    const toggle=$('#dynamicTheme'),buttons=all('.themeOption'),fullscreen=$('#hideOnFullscreen');
    toggle.querySelector('svg').append(coast());
    apply();
    toggle.onclick=()=>{
      if(db.dynamicTheme)delete db.dynamicTheme;
      else db.dynamicTheme=true;
      apply();
      desktopApp.persist();
    };
    fullscreen.onclick=()=>{
      if(db.hideOnFullscreen===false)delete db.hideOnFullscreen;
      else db.hideOnFullscreen=false;
      fullscreen.setAttribute('aria-checked',db.hideOnFullscreen!==false);
      desktopApp.syncFullscreen();
      desktopApp.persist();
    };
    for(const button of buttons)button.onclick=()=>{
      const id=button.dataset.choice;
      modal.close();
      if(!db.dynamicTheme&&id===manual())return;
      delete db.dynamicTheme;
      if(id==='forest')delete db.theme;
      else db.theme=id;
      apply();
      desktopApp.persist();
    };
    const current=db.dynamicTheme?toggle:buttons.find(button=>button.dataset.choice===manual());
    current.focus({preventScroll:true});
    $('.themePicker').onkeydown=e=>{
      const steps={ArrowLeft:-1,ArrowRight:1,ArrowUp:-2,ArrowDown:2};
      if(!Object.hasOwn(steps,e.key))return;
      const index=buttons.indexOf(e.target);
      if(index<0&&e.target!==toggle&&e.target!==fullscreen)return;
      e.preventDefault();
      if(index<0){
        if(e.key==='ArrowDown')(e.target===toggle?buttons[0]:toggle).focus();
        else if(e.key==='ArrowUp')(e.target===toggle?fullscreen:buttons.at(-1)).focus();
        else if((e.key==='ArrowRight')!==(e.target.getAttribute('aria-checked')==='true'))e.target.click();
      }else if(index<2&&e.key==='ArrowUp')toggle.focus();
      else if(index>=buttons.length-2&&e.key==='ArrowDown')fullscreen.focus();
      else buttons[(index+steps[e.key]+buttons.length)%buttons.length].focus();
    };
  }
  return {valid,periodAt,apply,setHour,show};
})();
