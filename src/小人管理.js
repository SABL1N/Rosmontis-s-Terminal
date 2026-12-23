'use strict';

// 列表和编辑对话框只通过角色库读写数据，画布取景交给 modelPreview。
const localModels = (() => {
  const { entries, remove, read, store, engine, valid } = modelRepository;
  const { paint } = modelPreview;
  const names = ['待机', '悬停', '点击'],
    sides = ['左侧', '顶部', '右侧'];
  const wholeEdge = i => ({ x: 0, y: 0, angle: i === 1 ? 180 : 10, zoom: 100, mirror: i === 2 });
  const initialEdge = i => ({ x: 0, y: 0, angle: i === 1 ? 180 : 43, zoom: 92, mirror: i === 2 });
  const ranges = [
    ['x', '水平', -140, 140, ''],
    ['y', '垂直', -160, 160, ''],
    ['angle', '旋转', -180, 180, '°'],
    ['zoom', '缩放', 40, 180, '%'],
  ];
  function editorFields(canTrim) {
    return `<div class="rigNames"><input id="modelName" aria-label="角色名称" maxlength="48" placeholder="角色名称">
     <select id="rigSkin" aria-label="模型皮肤"></select></div>
    <div class="previewPin">
    <div class="modelScene">
     <canvas id="rigFull" width="320" height="352" aria-label="全身预览"></canvas>
     <div id="modelEdges" aria-label="三个方向的贴边预览">
     ${sides.map((s, i) => `<canvas class="edge${i}" width="${i === 1 ? 296 : 210}" height="${i === 1 ? 224 : 334}" aria-label="${s}"></canvas>`).join('')}
     <span id="edgeCaption">三向探头</span></div>
    </div>
    <div class="modelTabs"><div class="dockChoices" id="testActions">${names.map((s, i) => `<button data-testclip="${i}">${s}</button>`).join('')}</div>
       <button id="pauseModel" class="link" aria-pressed="false">暂停</button></div>
    <div class="modelTabs fpsBar"><div class="dockChoices rateSet" aria-label="目标帧率">
      ${figureOptions.rates.map(f => `<button data-preview-rate="${f}" title="保存后应用到全部小人">${f}</button>`).join('')}</div>
      <span id="previewStats" title="预览的实际帧率与平均绘制耗时">测量中…</span></div>
    </div>
    <div class="modelTabs framing"><b>贴边显示</b><div id="viewMode" class="dockChoices" role="group" aria-label="贴边显示">
      <button data-fit="peek">贴边探头</button><button data-fit="whole">全身显示</button>
    </div></div>
    <div class="modelHint" id="fitHelp"></div>
    <div class="modelCaption">动作设置 <span>目标帧率保存后对全部小人生效</span></div>
    ${names
      .map(
        (
          s,
          i
        ) => `<div class="modelChoice"><label for="rigAct${i}">${s}</label><select id="rigAct${i}"></select>
       ${i === 0 ? '<label><input type="checkbox" id="loop0">循环</label>' : i === 1 ? '<span>播后待机</span>' : '<span>单次</span>'}</div>`
      )
      .join('')}
    <div class="modelHint">悬停和点击沿用待机大小。悬停只播一次，移出再移入可重播。</div>
    <div id="trimAction">
      <div class="modelTabs"><span>播放区间 · 秒</span><output id="clipNow"></output></div>
      <input aria-label="动作时间轴" id="rigPlayhead" type="range" min="0" step="0.001">
      <div class="marks"><button class="link" id="leftMark" title="把当前帧设为起点">起点</button>
      <input id="spanStart" aria-label="起点秒数" type="number" step="0.001" min="0">
      <button class="link" id="rightMark" title="把当前帧设为终点">终点</button>
      <input id="spanEnd" aria-label="终点秒数" type="number" step="0.001" min="0">
      <button class="link" id="clearMarks" title="恢复完整区间">重置</button></div>
    </div>
    <label class="modelRange"><span>速度</span><input type="range" id="rigSpeed" min="25" max="250" step="5"><output></output></label>
    <label class="modelRange mixRange"><span>过渡</span><input type="range" id="mixModel" min="0" max="800" step="20"><output></output></label>
    <div class="modelHint" id="clickHelp" hidden>点击播放一次后展开，播放中再点可跳过。</div>
    <label class="modelTrim"><input id="swayModel" type="checkbox">轻微呼吸与倾斜</label>
    <label class="modelTrim" ${canTrim ? '' : 'hidden'}><input id="trimModel" type="checkbox">探头时隐藏裙摆、腿部与尾饰</label>
    <div class="modelTabs modelDivider"><div class="dockChoices" id="rigEdges">${sides.map((s, i) => `<button data-where="${i}">${s}</button>`).join('')}</div>
      <button class="link" id="resetEdge">重置本侧</button></div>
    <div class="edgeRanges">${ranges.map(([k, label, min, max]) => `<label class="modelRange"><span>${label}</span><input type="range" data-param="${k}" min="${min}" max="${max}"><output></output></label>`).join('')}</div>
    <div class="modelTabs"><label><input id="flipModel" type="checkbox">水平镜像</label><button class="link" id="mirrorEdge">同步到右侧</button></div>`;
  }
  function select(id) {
    db.dockStyle = 'peek';
    if (id === 'collab') delete db.dockSkin;
    else db.dockSkin = id;
    dockAppearance.refresh(id);
    desktopApp.persist();
    dockAppearance.show();
  }
  function message(e) {
    return e.message?.slice(0, 210) || '导入失败，请检查素材是否完整。';
  }
  async function list() {
    showDialog(
      '小人管理',
      `<div class="modelBody">
   <input type="file" id="modelFiles" accept=".zip,.atlas,.skel,.json,.webp,.png" multiple hidden>
   <button id="importModel">${icon('upload')}<b>导入 Spine 小人</b><span>选择 ZIP 或同时选择多个素材文件</span></button>
   <div class="modelHint">支持 Spine 3.8 · 骨骼（.skel / .json）、图集（.atlas）和 PNG / WebP 贴图。每组不超过 32 MB。</div>
   <div class="modelError" role="alert" hidden></div>
   <div class="modelCaption">本机角色 <span id="modelCount"></span></div>
   <div id="modelRows">正在读取…</div>
   <div class="modelHint">角色保存在本机，不随备忘录 JSON 备份。内置造型可在主题中切换。</div>
   <div class="actions"><button id="modelBack" class="btn">返回收起样式</button></div>
   </div>`,
      'modelDialog'
    );
    const rows = $('#modelRows'),
      file = $('#modelFiles'),
      error = $('.modelError');
    $('#modelBack').onclick = dockAppearance.show;
    $('#importModel').onclick = () => {
      file.value = '';
      file.click();
    };
    file.onchange = () => {
      if (file.files.length) edit('', [...file.files]);
    };
    try {
      const items = await entries();
      if (!rows.isConnected) return;
      $('#modelCount').textContent = items.length;
      rows.textContent = '';
      if (!items.length) rows.innerHTML = `<p class="emptyModel">还没有导入小人</p>`;
      for (const item of items) {
        if (!valid(item.id)) continue;
        const active = db.dockStyle === 'peek' && db.dockSkin === item.id;
        const row = document.createElement('div');
        row.className = 'modelRow' + (active ? ' chosen' : '');
        row.innerHTML = `<button class="modelPick" ${item.broken ? 'disabled' : ''} aria-label="使用 ${esc(item.name)}">
     <img alt=""><span><b class="truncate">${esc(item.name)}</b><small class="truncate">${item.broken ? '请移除后重新导入' : (active ? '使用中 · ' : '') + 'Spine ' + esc(item.version) + ' · ' + esc(item.skin || '默认')}</small></span>
    </button><button class="icon" aria-label="调整" title="调整或另存" ${item.broken ? 'disabled' : ''}>${icon('edit')}</button>
    <button class="icon red" aria-label="移除" title="从本机移除">${icon('trash')}</button>`;
        if (item.thumb?.startsWith('data:image/png;base64,')) row.querySelector('img').src = item.thumb;
        const [pick, change, removeButton] = row.querySelectorAll('button');
        pick.onclick = () => select(item.id);
        change.onclick = () => edit(item.id);
        removeButton.onclick = () => {
          showDialog(
            '移除小人',
            `<div class="dialogBody">移除「${esc(item.name)}」及其本机配置？原始素材文件会保留。</div><div class="modelError" hidden></div>
      <div class="actions"><button class="btn" id="keepModel">取消</button><button class="btn danger" id="removeModel">移除</button></div>`,
            'modelDialog'
          );
          $('#keepModel').onclick = list;
          $('#removeModel').onclick = async e => {
            const b = e.currentTarget;
            b.disabled = true;
            try {
              await remove(item.id);
              if (db.dockSkin === item.id) {
                delete db.dockSkin;
                dockAppearance.refresh(item.id);
                desktopApp.persist();
              }
              if (b.isConnected) list();
            } catch (err) {
              if (b.isConnected) {
                b.disabled = false;
                $('.modelError').hidden = false;
                $('.modelError').textContent = message(err);
              }
            }
          };
        };
        rows.append(row);
      }
    } catch (e) {
      if (rows.isConnected) {
        rows.textContent = '';
        error.hidden = false;
        error.textContent = message(e);
      }
    }
  }

  function prepareProfile(model, cfg) {
    const animations = model.animations,
      find = re => animations.find(a => re.test(a.name))?.name;
    const idle =
      find(/^(relax|idle|stand|wait)$/i) ||
      find(/idle|relax|stand/i) ||
      animations.find(a => a.seconds > 0)?.name ||
      animations[0].name;
    const hover = find(/^interact$/i) || find(/touch|interact|wave|happy/i) || idle;
    if (!cfg)
      cfg = {
        name: model.name.slice(0, 48),
        skin: model.skins[0] || '',
        version: model.version,
        trim: model.canTrim,
        actions: [idle, hover, ''],
        speed: 100,
        loop: [true, false, false],
        edges: sides.map((_, i) => initialEdge(i)),
      };
    // 旧包的 whole=true 曾是默认值，沿用保存的探头参数；全身选项可随时切回。
    cfg.whole = cfg.edgeMode === 'whole';
    cfg.edgeMode = cfg.whole ? 'whole' : 'peek';
    cfg.wholeEdges = cfg.wholeEdges || sides.map((_, i) => wholeEdge(i));

    cfg.loop = [!!cfg.loop[0], false, false];
    delete cfg.thumb;
    // 起止点以素材时间计，改变播放速度时不会改变选段。
    cfg.starts = cfg.starts || [0, 0, 0];
    cfg.ends = cfg.ends || [0, 0, 0];
    cfg.sway = cfg.sway !== false;
    cfg.blendMs = cfg.blendMs ?? 260;

    return cfg;
  }

  function bindFraming(cfg, canTrim, edges, player) {
    let edge = 0;
    const activeEdges = () => (cfg.whole ? cfg.wholeEdges : cfg.edges);
    const trim = $('#trimModel'),
      draw = player.draw;
    const flip = $('#flipModel'),
      mirror = $('#mirrorEdge');
    function syncEdge(i) {
      edge = i;
      const e = activeEdges()[i];
      const whole = cfg.whole;
      for (const btn of all('#viewMode button'))
        btn.setAttribute('aria-pressed', (btn.dataset.fit === 'whole') === whole);
      $('#edgeCaption').textContent = whole ? '三向全身' : '三向探头';
      $('#fitHelp').textContent = whole
        ? '按待机大小为角饰、尾巴和道具留出空间。底部始终直立显示全身。'
        : '身体藏在屏幕外，自动为发梢和衣摆留出空间。';
      trim.parentElement.hidden = whole || !canTrim;
      for (const b of all('[data-where]')) b.setAttribute('aria-pressed', Number(b.dataset.where) === i);
      edges.forEach((c, n) => c.classList.toggle('chosen', i === n));
      flip.checked = e.mirror;
      mirror.hidden = i === 1;
      mirror.textContent = i === 0 ? '同步到右侧' : '同步到左侧';
      for (const [key, , min, max, unit] of ranges) {
        const input = $('[data-param="' + key + '"]');
        const pan = whole && ['x', 'y'].includes(key);
        input.min = pan ? -100 : min;
        input.max = pan ? 100 : whole && key === 'zoom' ? 100 : max;
        input.value = e[key];
        input.nextElementSibling.textContent = e[key] + (pan ? '%' : unit);
        input.oninput = () => {
          e[key] = Number(input.value);
          input.nextElementSibling.textContent = e[key] + (pan ? '%' : unit);
          draw();
        };
      }
      draw();
    }
    flip.onchange = () => {
      activeEdges()[edge].mirror = flip.checked;
      draw();
    };
    mirror.onclick = () => {
      const e = activeEdges()[edge];
      activeEdges()[2 - edge] = { ...e, x: -e.x, mirror: !e.mirror };
      draw();
      toast('已同步两侧');
    };
    $('#resetEdge').onclick = () => {
      activeEdges()[edge] = cfg.whole ? wholeEdge(edge) : initialEdge(edge);
      syncEdge(edge);
    };
    for (const b of all('[data-where]')) b.onclick = () => syncEdge(Number(b.dataset.where));
    edges.forEach((c, i) => (c.onclick = () => syncEdge(i)));
    for (const btn of all('#viewMode button'))
      btn.onclick = () => {
        const whole = btn.dataset.fit === 'whole';
        if (whole === cfg.whole) return;
        cfg.whole = whole;
        cfg.edgeMode = whole ? 'whole' : 'peek';

        syncEdge(edge);
        player.refresh();
      };
    syncEdge(0);
  }
  async function edit(id, files) {
    showDialog(
      id ? '调整小人' : '导入小人',
      `<div class="modelBody">
    <div id="rigInfo" role="status">正在读取骨骼和贴图…</div>
    <div id="modelFields"></div><div class="modelError" hidden role="alert"></div>
    <div class="actions"><button class="btn" id="cancelModel">返回</button>
      <button class="btn" id="cloneModel" hidden>另存为新角色</button><button class="btn primary" id="saveModel" hidden>保存并使用</button></div>
   </div>`,
      'modelDialog editorModel'
    );
    const fields = $('#modelFields'),
      info = $('#rigInfo'),
      back = $('#cancelModel'),
      save = $('#saveModel'),
      clone = $('#cloneModel'),
      error = $('.modelError');
    const alive = () => fields.isConnected && modal.open;
    let runner,
      cfg,
      dead = false,
      writing = false,
      saveFailed = false,
      player;
    function cleanup() {
      if (dead) return;
      dead = true;
      player?.dispose();
      runner?.stop();
      modal.removeEventListener('close', cleanup);
      observer.disconnect();
    }
    const observer = new MutationObserver(() => {
      if (!fields.isConnected) cleanup();
    });
    observer.observe(modal, { childList: true });
    modal.addEventListener('close', cleanup);
    back.onclick = () => {
      cleanup();
      list();
    };
    function warn(e) {
      if (alive()) {
        error.hidden = false;
        error.textContent = message(e);
        info.textContent = '请检查模型或切换动作';
      }
    }
    try {
      runner = engine();
      if (id) {
        const result = await read(id);
        cfg = result.profile;
        files = result.files;
      } else if (files.length !== 1 || !/[.]zip$/i.test(files[0].name)) {
        files = files.filter(f => /[.](atlas|skel|png|webp|json)$/i.test(f.name));
      }
      if (!alive()) return;
      const model = await runner.run('open', { files });
      if (!alive()) return;
      cfg = prepareProfile(model, cfg);
      const { animations } = model;
      const facts = `Spine ${model.version} · ${model.bones} 根骨骼 · ${animations.length} 个动作 · ${model.pages} 张贴图`;
      info.textContent = facts;
      fields.innerHTML = editorFields(model.canTrim);
      const name = $('#modelName'),
        picker = $('#rigSkin'),
        edges = all('#modelEdges canvas');
      name.value = cfg.name;
      for (const s of model.skins.length ? model.skins : [''])
        picker.add(new Option(s === 'default' || !s ? '默认皮肤' : s, s));
      picker.value = cfg.skin;

      player = createModelPlayer({
        cfg,
        animations,
        runner,
        picker,
        edges,
        alive,
        warn,
        onFrame() {
          if (saveFailed) return;
          error.hidden = true;
          if (info.textContent !== facts) info.textContent = facts;
        },
      });
      bindFraming(cfg, model.canTrim, edges, player);
      save.hidden = false;
      clone.hidden = !id;
      async function commit(asCopy) {
        if (writing) return;
        if (!name.value.trim()) {
          name.focus();
          return;
        }
        cfg.name = name.value.trim();
        writing = true;
        saveFailed = false;
        player.suspend();
        error.hidden = true;
        save.textContent = '生成动作中…';
        fields.inert = true;
        back.disabled = save.disabled = clone.disabled = true;
        info.textContent = '正在生成本机动作缓存…';
        const close = modal.querySelector('[data-act="closeDialog"]');
        close.disabled = true;
        modal.dataset.saving = '1';
        try {
          const bm = await runner.run('frame', { framed: true, cfg, index: 0, time: 0 });
          const thumb = document.createElement('canvas');
          thumb.width = 108;
          thumb.height = 118;
          try {
            paint(thumb, bm, cfg, -1, 0);
          } finally {
            bm.bitmap.close();
          }
          const profile = { ...cfg, thumb: thumb.toDataURL('image/png'), fixedScale: true };
          const cache = await runner.run('bake', { cfg });
          const key = await store(asCopy ? '' : id, profile, files, cache, p => {
            info.textContent = '正在保存小人 · ' + p + '%';
            save.textContent = '保存中 ' + p + '%';
          });

          if (alive()) {
            delete modal.dataset.saving;
            cleanup();
            if (player.rate !== dockAppearance.fps()) dockAppearance.setFPS(player.rate);
            select(key);
          }
        } catch (e) {
          delete modal.dataset.saving;
          close.disabled = false;
          writing = false;
          fields.inert = false;
          back.disabled = save.disabled = clone.disabled = false;
          save.textContent = '保存并使用';
          saveFailed = true;
          warn(e);
          info.textContent = '保存未完成，可以调整后重试';
          error.scrollIntoView({ block: 'nearest' });
          player.resume();
        }
      }
      save.onclick = () => commit(false);
      clone.onclick = () => commit(true);
    } catch (e) {
      warn(e);
      cleanup();
    }
  }
  return { list, edit };
})();
