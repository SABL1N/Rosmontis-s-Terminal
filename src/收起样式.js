'use strict';

const dockAppearance = (() => {
  const isPeek = () => db.dockStyle === 'peek';
  const size = () => (isPeek()?db.dockSize:db.dragonSize)||72;
  const dragonFPS = () => db.dragonFPS||60;
  const selectedRate = () => isPeek()?fps():dragonFPS();
  let dragonConfig='';
  const animate = () => (isPeek()?db.dockMotion:db.dragonMotion)!==false;
  const { skins, sizes, rates } = figureOptions;
  const skin = () => (figureOptions.validSkin(db.dockSkin) ? db.dockSkin : 'collab');
  const previews = new Map();
  let previous = '',
    playback = '',
    summary = '';
  const fps = () => db.dockFPS || 60;
  const report = text => {
    summary = text;
    const box = $('#performanceLast');
    if (box) box.textContent = text;
  };
  function setFPS(n) {
    if (!rates.includes(n)) return;
    if (n === 60) delete db.dockFPS;
    else db.dockFPS = n;
    summary = '';
    apply();
    desktopApp.persist();
  }

  function refresh(id) {
    previous = '';
    previews.delete(id);
    apply();
  }
  function apply() {
    // 切换数据文件时，即使配色相同也要重新检查贴边设置。
    const settingDragon=[db.dragonSize||72,dragonFPS(),db.dragonMotion!==false?1:0].join(',');
    if(dragonConfig!==settingDragon){
      desktopApp.dragonSettings(settingDragon);dragonConfig=settingDragon;
    }
    const setting = fps() + ',' + !!db.dockStats;
    if (playback !== setting) {
      desktopApp.playback(fps(), !!db.dockStats);
      playback = setting;
    }
    const dock = [isPeek() ? size() : 0, animate(), skin()].join(',');
    if (previous !== dock) {
      desktopApp.companion(isPeek() ? size() : 0, animate(), skin());
      previous = dock;
    }
  }

  // 预览请求可乱序返回。每张卡片只接收自己的图，贴边预览只展示当前所选项。
  async function loadPreview(stage, card) {
    const id = card.dataset.skin;
    try {
      // 只长期缓存三套内置造型。用户导入的帧图随当前对话框关闭而释放。
      let request = previews.get(id);
      if (!request) {
        request = desktopApp.peekPreview(id);
        if (!modelRepository.valid(id)) previews.set(id, request);
      }
      const { url, hoverMs } = await request;
      if (!url?.startsWith('data:image/png;base64,')) throw Error();
      if (!stage.isConnected) return;
      const frame = 'url("' + url + '")';
      card.style.setProperty('--frames', frame);
      card.classList.add('ready');
      if (id === stage.dataset.skin) {
        stage.style.setProperty('--frames', frame);
        stage.classList.add('ready');
        stage.dataset.hoverMs = hoverMs;
        if (stage.matches(':hover')) stage.onmouseenter();
      }
    } catch {
      previews.delete(id);
      if (stage.isConnected && id === stage.dataset.skin)
        stage.querySelector('.loading').textContent = '预览暂不可用';
    }
  }
  function show() {
    showDialog('收起样式', `
      <div class="dockLine">
        <button class="link" id="manageModels">${icon('cube')}小人管理</button>
        <div class="dockChoices" role="group" aria-label="收起样式">
          <button data-dock="dragon">龙泡泡</button>
          <button data-dock="peek" title="丰川祥子及本地模型">小人</button>
        </div>
      </div>
      <button id="localChoice" hidden><i></i><span class="truncate">本地小人</span>调整</button>
      <div id="wardrobe" role="group" aria-label="丰川祥子服装" hidden>
        ${Object.entries(skins)
          .map(
            ([id, label]) =>
              `<button class="skinCard" data-skin="${id}"><i aria-hidden="true"></i><span>${label}</span>${icon('tick')}</button>`
          )
          .join('')}
      </div>
      <div class="dockStage" role="img" aria-label="左侧、顶部和右侧收起效果预览">
        <div class="dragonSample" aria-hidden="true">
          <i class="dragonSide west"></i><i class="dragonTop north"></i><i class="dragonSide east"></i>
          <i class="dragonDemo"></i>
        </div>
        <div class="peekSample" aria-hidden="true">
          <span class="loading">正在加载小人…</span>
          <i class="west"></i><i class="north"></i><i class="east"></i>
          <span class="peekCaption">悬停查看动作</span>
        </div>
      </div>
      <div id="dragonExamples">
        <div class="dockChoices" role="group" aria-label="预览龙泡泡动作">
          <button data-dragon="walk">行走</button><button data-dragon="nap">抱椒打盹</button><button data-dragon="spice">喷火喷嚏</button>
        </div>
        <p>悬停抬手 · 右键切换互动 · 左键展开</p>
      </div>
      <p id="floorNote" hidden>小人停靠在两侧和顶部，底边由龙泡泡行走</p>
      <div class="dockLine" id="peekOptions">
        <div class="dockLine"><span>大小</span>
          <div class="dockChoices sizes" role="group" aria-label="悬浮角色大小">
            ${Object.entries(sizes)
              .map(([value, option]) => `<button data-size="${value}">${option.label}</button>`)
              .join('')}
          </div>
        </div>
        <button role="switch" id="dockMotion">待机动画<span></span></button>
      </div>
      <div id="ratePanel" hidden>
       <div class="dockLine"><span>目标帧率</span><div class="dockChoices rateSet" aria-label="目标帧率">
       ${rates.map(f => `<button data-hz="${f}">${f}</button>`).join('')}</div>
       <label class="statsSwitch"><input type="checkbox" id="showMeter">统计</label></div>
       <div id="performanceLast" hidden></div>
      </div>
      <div class="actions">
        <button class="link" id="backToThemes">返回主题</button>
        <button class="btn" id="tryFold">${icon('dock')}立即收起</button>
        <button class="btn primary" data-act="closeDialog">完成</button>
      </div>`,
      'themeDialog dockDialog'
    );
    $('#backToThemes').onclick = appearance.show;
    const stage = $('.dockStage');
    let previewTimer,demoId=0;
    const demo=$('.dragonDemo');
    async function sample(action,explicit=false){
      const ticket=++demoId;
      for(const b of all('[data-dragon]')) b.setAttribute('aria-pressed',b.dataset.dragon===action);
      demo.style.removeProperty('background-image');
      if(isPeek()||!explicit&&(!animate()||matchMedia('(prefers-reduced-motion: reduce)').matches))return;
      try{
        const data=await desktopApp.dragonDemo(action);
        if(ticket===demoId&&stage.isConnected&&data?.startsWith('data:image/webp;base64,')){
          demo.style.backgroundImage='url("'+data+'")';
        }
      }catch{if(stage.isConnected)toast('动作预览暂不可用')}
    }
    for(const b of all('[data-dragon]'))b.onclick=()=>sample(b.dataset.dragon,true);
    let lastMode='';

    stage.onmouseleave = () => {
      clearTimeout(previewTimer);
      stage.classList.remove('returned');
    };
    stage.onmouseenter = () => {
      stage.onmouseleave();
      const ms = Number(stage.dataset.hoverMs);
      if (animate() && ms > 0) previewTimer = setTimeout(() => stage.classList.add('returned'), ms);
    };
    const cards = all('.skinCard'),
      local = $('#localChoice');
    const currentId = skin();
    $('#manageModels').onclick = localModels.list;
    if (modelRepository.valid(currentId)) {
      local.dataset.skin = currentId;
      local.onclick = () => localModels.edit(currentId);
      modelRepository
        .entries()
        .then(items => {
          if (!local.isConnected) return;
          const item = items.find(m => m.id === currentId);
          local.querySelector('span').textContent = item && !item.broken ? item.name : '模型缺失 · 管理';
          if (!item || item.broken) {
            local.onclick = localModels.list;
            local.lastChild.textContent = '重新选择';
          }
        })
        .catch(() => {});
    }
    function sync() {
      for (const b of all('[data-dock]'))
        b.setAttribute('aria-pressed', b.dataset.dock === (isPeek() ? 'peek' : 'dragon'));
      for (const b of all('[data-size]')) b.setAttribute('aria-pressed', Number(b.dataset.size) === size());
      $('#ratePanel').hidden=false;
      $('#dragonExamples').hidden=isPeek();
      $('#floorNote').hidden=!isPeek();
      const mode=[isPeek(),animate()].join();
      if(mode!==lastMode){sample('walk');lastMode=mode}
      for (const b of all('[data-hz]')) b.setAttribute('aria-pressed', Number(b.dataset.hz) === selectedRate());
      $('#showMeter').checked = !!db.dockStats;
      $('#performanceLast').hidden = !db.dockStats;
      $('#performanceLast').textContent = summary || '收起后显示 FPS，展开后可查看绘制耗时。';
      $('#dockMotion').setAttribute('aria-checked', animate());
      stage.classList.toggle('usePeek', isPeek());
      stage.classList.toggle('still', !animate());
      stage.style.setProperty('--dragon', size()+'px');
      stage.style.setProperty('--figure', sizes[size()].preview + 'px');
      $('#wardrobe').hidden = !isPeek();
      local.hidden = !isPeek() || !modelRepository.valid(skin());
      if (!isPeek()) stage.setAttribute('aria-label','龙泡泡从左右探头，顶部斜身向下看，底边行走');
      if (isPeek()) {
        const current = skin();
        for (const card of cards) card.setAttribute('aria-pressed', card.dataset.skin === current);
        stage.setAttribute('aria-label', (skins[current] || '本地小人') + ' · 左侧、顶部和右侧收起效果预览');
        if (stage.dataset.skin !== current || !stage.classList.contains('ready')) {
          stage.onmouseleave();
          delete stage.dataset.hoverMs;
          stage.classList.remove('ready');
          stage.style.removeProperty('--frames');
          stage.querySelector('.loading').textContent = '正在加载小人…';
          const selected = cards.find(c => c.dataset.skin === current) || local;
          stage.dataset.skin = current;
          stage.classList.toggle('localPeek', modelRepository.valid(current));
          loadPreview(stage, selected);
          for (const card of cards)
            if (card !== selected && !card.classList.contains('ready')) loadPreview(stage, card);
        }
      }
    }
    for (const b of all('[data-hz]'))
      b.onclick = () => {
        const n=Number(b.dataset.hz);
        if(isPeek()){setFPS(n);sync();return}
        if(!rates.includes(n))return;
        if(n===60)delete db.dragonFPS;else db.dragonFPS=n;
        summary='';save();
      };
    $('#showMeter').onchange = e => {
      if (e.target.checked) db.dockStats = true;
      else delete db.dockStats;
      save();
    };
    function save() {
      sync();
      apply();
      desktopApp.persist();
    }
    sync();
    for (const b of all('[data-dock]'))
      b.onclick = () => {
        summary='';
        if (b.dataset.dock === 'peek') db.dockStyle = 'peek';
        else delete db.dockStyle;
        save();
      };
    for (const card of cards)
      card.onclick = () => {
        if (card.dataset.skin === 'collab') delete db.dockSkin;
        else db.dockSkin = card.dataset.skin;
        save();
      };
    for (const b of all('[data-size]'))
      b.onclick = () => {
        db[isPeek()?'dockSize':'dragonSize'] = Number(b.dataset.size);
        save();
      };
    $('#dockMotion').onclick = () => {
      const key=isPeek()?'dockMotion':'dragonMotion';
      if (animate()) db[key] = false;
      else delete db[key];
      save();
    };
    $('#tryFold').onclick = () => {
      modal.close();
      drawer(false);
      desktopApp.command('fold');
    };
    $('[data-dock][aria-pressed=true]').focus({ preventScroll: true });
    $('#wardrobe').onkeydown = e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const step = e.key === 'ArrowLeft' ? -1 : 1;
      const next = cards[(cards.indexOf(e.target) + step + cards.length) % cards.length];
      next.focus();
      next.click();
    };
  }
  return { apply, show, refresh, fps, report, setFPS };
})();
