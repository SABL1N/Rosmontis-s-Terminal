'use strict';

// 预览会话独占时间轴、帧计时和当前位图。保存或退出时使在途帧失效。
// 模型配置由编辑器拥有，时间轴只改动选段、动作、皮肤与速度等播放选项。
function createModelPlayer({ cfg, animations, runner, picker, edges, alive, warn, onFrame }) {
  const { paint } = modelPreview;
  const full = $('#rigFull'),
    pause = $('#pauseModel');
  let current = null,
    interval = 0,
    latest = 0,
    suspended = false;
  let index = 0,
    t = 0,
    paused = false,
    previous = 0,
    busy = false,
    from = null;
  let rate = dockAppearance.fps(),
    frames = 0,
    lastMeasure = performance.now(),
    drawCost = 0,
    deadline = 0;
  let lastRender = null,
    playTime = 0,
    lerp = 0,
    over = 0,
    idleTime = 0,
    holdTime = 0;
  const meter = $('#previewStats'),
    head = $('#rigPlayhead'),
    nowLabel = $('#clipNow');
  const start = $('#spanStart'),
    end = $('#spanEnd'),
    trimAction = $('#trimAction');
  const durations = new Map(animations.map(a => [a.name, a.seconds]));
  const source = i => durations.get(cfg.actions[i]) || 0;
  const first = i => (cfg.starts[i] || 0) / 1000;
  const last = i => (cfg.ends[i] ? cfg.ends[i] / 1000 : source(i));
  const duration = () => Math.max(0, last(index) - first(index));
  const ease = t => t * t * (3 - 2 * t);
  const ms = v => Math.round(v * 1000);
  const formatTime = v => (Math.round(v * 1000) / 1000).toString();
  function resetMeter() {
    lastMeasure = performance.now();
    frames = drawCost = deadline = 0;
    meter.textContent = paused ? '已暂停' : '测量中…';
  }
  function setRate(n) {
    rate = n;
    resetMeter();
    for (const b of all('[data-preview-rate]'))
      b.setAttribute('aria-pressed', Number(b.dataset.previewRate) === n);
    schedule();
  }
  for (const b of all('[data-preview-rate]')) b.onclick = () => setRate(Number(b.dataset.previewRate));
  function draw() {
    if (!current) return;
    paint(full, current, cfg, -1, 0);
    const period = 2 * Math.max(1, Math.round((duration() * 100) / cfg.speed / 2));
    const phase = duration() ? (period * playTime) / duration() : playTime;
    edges.forEach((c, i) => paint(c, current, cfg, i, over, phase));
  }
  function updateHead() {
    const a = first(index),
      b = last(index);
    head.value = a + t;
    nowLabel.textContent = (a + t).toFixed(2) + ' / ' + source(index).toFixed(2) + ' s';
    head.style.setProperty('--begin', (100 * a) / (source(index) || 1) + '%');
    head.style.setProperty('--end', (100 * b) / (source(index) || 1) + '%');
  }
  function bounds() {
    const d = source(index);
    start.value = formatTime(first(index));
    end.value = formatTime(last(index));
    head.max = start.max = end.max = formatTime(d);
    trimAction.hidden = !d;
    updateHead();
  }
  function schedule() {
    if (suspended || interval) return;
    interval = requestAnimationFrame(tick);
  }
  function tick(time) {
    interval = 0;
    if (!alive() || suspended || busy) return;
    if (deadline > time + 1) {
      schedule();
      return;
    }
    const dt = 1000 / rate;
    if (!deadline || time - deadline > dt * 2) deadline = time;
    deadline += dt;
    showFrame();
  }
  async function showFrame() {
    const rev = latest;
    const now = performance.now(),
      d = duration();
    const delta = previous && !paused ? Math.min(250, now - previous) : 0;
    previous = now;
    t += ((delta / 1000) * cfg.speed) / 100;
    if (index === 1 && !d) holdTime += delta;
    if (d && t >= d) t = cfg.loop[index] && !paused ? t % d : d;
    if (!d) t = 0;
    if (from) {
      lerp = cfg.blendMs ? Math.min(1, lerp + delta / cfg.blendMs) : 1;
      if (lerp >= 1 || paused) from = null;
    }
    const weight = from ? ease(lerp) : 1,
      target = index ? 1 : 0;
    const transition = from ? { index: from.index, time: from.time, weight } : null;
    busy = true;
    try {
      const bm = await runner.run('frame', { framed: true, cfg, index, time: t, from: transition });
      if (!alive() || rev !== latest || suspended) {
        bm.bitmap.close();
        return;
      }
      current?.bitmap.close();
      current = bm;
      over = from ? from.over + (target - from.over) * weight : target;
      lastRender = { index, time: t, over };
      playTime = d ? t : now * 0.001;
      draw();
      updateHead();
      onFrame();
      const done = performance.now();
      drawCost += done - now;
      frames++;
      if (paused) meter.textContent = '已暂停';
      else if (done - lastMeasure >= 850) {
        meter.textContent =
          ((frames * 1000) / (done - lastMeasure)).toFixed(1) +
          ' FPS · ' +
          (drawCost / frames).toFixed(1) +
          ' ms/帧';
        lastMeasure = done;
        drawCost = frames = 0;
      }
      if (!paused && index === 1 && (d ? t >= d : holdTime >= 650)) {
        // 编辑起止点时保持当前选段，防止输入到一半切回待机。
        if (trimAction.contains(document.activeElement)) pauseAt(true);
        else play(0, true, true);
      } else if (!paused && (from || (d && (cfg.loop[index] || t < d)) || (!d && (cfg.sway || index === 1))))
        schedule();
      else if (!paused) meter.textContent = d ? '播放完毕' : '静止姿势';
    } catch (e) {
      if (alive() && !suspended && rev === latest) warn(e);
    } finally {
      busy = false;
      if (rev !== latest) schedule();
    }
  }
  function play(i, mix = true, resume = false) {
    if (index === 0 && i === 1) idleTime = t;
    from = mix && lastRender && i !== lastRender.index && cfg.blendMs ? { ...lastRender } : null;
    lerp = 0;
    latest++;
    index = i;
    t = resume ? Math.min(idleTime, duration()) : 0;
    holdTime = 0;
    previous = 0;
    resetMeter();
    for (const b of all('[data-testclip]'))
      b.setAttribute('aria-pressed', Number(b.dataset.testclip) === index);
    $('#clickHelp').hidden = !cfg.actions[2];
    $('[data-testclip="2"]').disabled = !cfg.actions[2];
    bounds();
    schedule();
  }
  function pauseAt(value) {
    paused = value;
    pause.textContent = paused ? '播放' : '暂停';
    pause.setAttribute('aria-pressed', paused);
    previous = 0;
    latest++;
    from = null;
    resetMeter();
    schedule();
  }
  pause.onclick = () => {
    if (paused && t >= duration()) t = 0;
    pauseAt(!paused);
  };
  head.oninput = () => {
    t = Math.max(0, Math.min(duration(), Number(head.value) - first(index)));
    pauseAt(true);
    updateHead();
  };
  function setSpan(a, b) {
    const max = ms(source(index));
    a = Math.max(0, Math.min(max, ms(a)));
    b = Math.max(0, Math.min(max, ms(b)));
    if (!Number.isFinite(a + b) || b - a < Math.min(16, max)) {
      bounds();
      toast('结束时间需要晚于起点，最短 0.016 秒');
      return;
    }
    cfg.starts[index] = a;
    cfg.ends[index] = b === max ? 0 : b;
    play(index, false);
  }
  start.onchange = () => setSpan(start.valueAsNumber, last(index));
  end.onchange = () => setSpan(first(index), end.valueAsNumber);
  $('#leftMark').onclick = () => setSpan(first(index) + t, last(index));
  $('#rightMark').onclick = () => setSpan(first(index), first(index) + t);
  $('#clearMarks').onclick = () => setSpan(0, source(index));
  const sway = $('#swayModel'),
    blend = $('#mixModel');
  sway.checked = cfg.sway;
  sway.onchange = () => {
    cfg.sway = sway.checked;
    draw();
    schedule();
  };
  blend.value = cfg.blendMs;
  blend.oninput = () => {
    cfg.blendMs = Number(blend.value);
    blend.nextElementSibling.textContent = cfg.blendMs + ' ms';
  };
  blend.oninput();
  const trim = $('#trimModel');
  trim.checked = !!cfg.trim;
  trim.onchange = () => {
    cfg.trim = trim.checked;
    play(index, false);
  };
  picker.onchange = () => {
    cfg.skin = picker.value;
    play(index, false);
  };
  for (const b of all('[data-testclip]'))
    b.onclick = () => {
      if (paused) pauseAt(false);
      play(Number(b.dataset.testclip));
    };
  for (let i = 0; i < 3; i++) {
    const sel = $('#rigAct' + i);
    if (i === 2) sel.add(new Option('立即展开', ''));
    for (const a of animations) sel.add(new Option(a.name + ' · ' + a.seconds.toFixed(2) + 's', a.name));
    sel.value = cfg.actions[i];
    sel.onchange = () => {
      cfg.starts[i] = cfg.ends[i] = 0;
      cfg.actions[i] = sel.value;
      if (paused) pauseAt(false);
      play(sel.value ? i : 0, false);
    };
    if (i === 0) {
      const box = $('#loop0');
      box.checked = cfg.loop[i];
      box.onchange = () => {
        cfg.loop[i] = box.checked;
        play(i);
      };
    }
  }
  setRate(rate);

  const speed = $('#rigSpeed');
  speed.value = cfg.speed;
  speed.oninput = () => {
    cfg.speed = Number(speed.value);
    speed.nextElementSibling.textContent = cfg.speed + '%';
  };
  speed.oninput();

  function refresh() {
    latest++;
    previous = 0;
    schedule();
  }
  function suspend() {
    suspended = true;
    latest++;
    cancelAnimationFrame(interval);
    interval = 0;
  }
  function resume() {
    suspended = false;
    refresh();
  }
  function dispose() {
    suspend();
    current?.bitmap.close();
    current = null;
  }
  play(0);
  return {
    draw,
    refresh,
    suspend,
    resume,
    dispose,
    get rate() {
      return rate;
    },
  };
}
