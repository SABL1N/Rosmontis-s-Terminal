'use strict';

// 本机角色、源素材和动作缓存在独立的模型包中。备忘录只记住选择。
const modelRepository = (() => {
  const call = (op, s = '') => desktopApp.modelRequest('model' + op, s);
  const valid = figureOptions.local;
  const encode = s => new TextEncoder().encode(JSON.stringify(s));
  const decode = b => JSON.parse(new TextDecoder().decode(b));
  const int = n => new Uint32Array([n]);
  const chunk = 384 * 1024;
  const to64 = b =>
    new Promise((ok, no) => {
      const reader = new FileReader();
      reader.onerror = () => no(Error('无法读取模型包。'));
      reader.onload = () => ok(reader.result.split(',')[1]);
      reader.readAsDataURL(b);
    });
  async function read(id, header) {
    const { profile, length } = header || JSON.parse(await call('Read', id));
    const data = new Uint8Array(length);
    for (let i = 0; i < length; i += chunk) {
      const text = atob(await call('Read', id + ',' + i));
      if (text.length !== Math.min(chunk, length - i)) throw Error('模型包缺失，请重新导入。');
      for (let j = 0; j < text.length; j++) data[i + j] = text.charCodeAt(j);
    }
    const n = new DataView(data.buffer).getUint32(0, true);
    let start = 4 + n;
    const files = decode(data.subarray(4, start)).map(({ name, size }) => {
      if (!Number.isSafeInteger(size) || size < 0 || start + size > data.length)
        throw Error('素材索引损坏。');
      const f = new File([data.subarray(start, start + size)], name);
      start += size;
      return f;
    });
    if (start !== length || !files.length) throw Error('素材索引与文件大小不一致。');
    return { profile, files };
  }
  async function store(id, cfg, files, cache, progress) {
    const meta = encode(cfg),
      list = encode(files.map(f => ({ name: f.name, size: f.size })));
    const raw = new Blob([int(list.length), list, ...files]);
    const pack = new Blob([int(meta.length), meta, int(raw.size), raw, cache]);
    const key = await call('Start', id);
    if (!valid(key)) throw Error('本机没有可用的模型存储接口。');
    try {
      for (let i = 0; i < pack.size; i += chunk) {
        progress(Math.floor((i * 100) / pack.size));
        await call('Part', key + ',' + (await to64(pack.slice(i, i + chunk))));
      }
      const saved = await call('Done', key);
      maps.delete(key);
      return saved;
    } catch (e) {
      await call('Cancel', key).catch(() => {});
      throw e;
    }
  }
  function engine() {
    const url = URL.createObjectURL(
      new Blob(['(', memoModelEngine.toString(), ')()'], { type: 'text/javascript' })
    );
    let worker;
    try {
      worker = new Worker(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    let seq = 0,
      closed = false;
    const requests = new Map();
    function stop(reason = '预览已关闭') {
      closed = true;
      worker.terminate();
      for (const r of requests.values()) {
        clearTimeout(r.timer);
        r.reject(Error(reason));
      }
      requests.clear();
    }
    worker.onerror = e => {
      e.preventDefault();
      stop('无法启动模型引擎，请检查 WebView2 版本。');
    };
    worker.onmessage = ({ data: d }) => {
      const r = requests.get(d.id);
      if (!r) {
        d.value?.bitmap?.close();
        d.value?.close?.();
        return;
      }
      requests.delete(d.id);
      clearTimeout(r.timer);
      if (d.error) r.reject(Error(d.error));
      else r.resolve(d.value);
    };
    function run(op, args) {
      if (closed) return Promise.reject(Error('引擎已停止，请重新导入。'));
      return new Promise((resolve, reject) => {
        const id = ++seq,
          timer = setTimeout(
            () => stop('模型解析超时，请检查素材是否损坏或过大。'),
            op === 'bake' ? 90000 : 15000
          );
        requests.set(id, { resolve, reject, timer });
        try {
          worker.postMessage({ id, op, ...args });
        } catch (error) {
          clearTimeout(timer);
          requests.delete(id);
          reject(error);
        }
      });
    }
    return { run, stop };
  }
  // 同一角色的主题卡片和桌面共享一次旧缓存检测。新版包只读配置头。
  const maps = new Map();
  function alignment(id) {
    if (!valid(id)) return null;
    if (!maps.has(id)) {
      if (maps.size >= 12) maps.delete(maps.keys().next().value);
      const task = (async () => {
        const meta = JSON.parse(await call('Read', id));
        if (meta.profile.fixedScale) return null;
        const { profile, files } = await read(id, meta);
        const runner = engine();
        try {
          await runner.run('open', { files });
          return await runner.run('legacyMap', { cfg: profile });
        } finally {
          runner.stop();
        }
      })();
      maps.set(id, task);
      task.catch(() => {
        if (maps.get(id) === task) maps.delete(id);
      });
    }
    return maps.get(id);
  }

  async function remove(id) {
    await call('Delete', id);
    maps.delete(id);
    if (live?.id === id) resetLive();
  }
  async function entries() {
    return JSON.parse(await call('List')) || [];
  }
  // Worker 只在需要一段新曲线时解析本机原素材。旧版模型无需再次导入。
  let live = null;
  function resetLive() {
    if (live) {
      live.runner.stop();
      live = null;
    }
  }
  async function solve(m) {
    const reply = data => window.chrome.webview.postMessage('pose17|' + m.number + '|' + data);
    try {
      if (!valid(m.id)) throw Error();
      if (!live || live.version !== m.version || live.id !== m.id) {
        resetLive();
        const runner = engine();
        const task = (live = { version: m.version, id: m.id, runner });
        task.ready = read(m.id).then(async ({ profile, files }) => {
          if (task !== live) throw Error();
          // 保留旧包中的待机选项，互动按非循环时间轴求值，包含最后一帧。
          profile.loop = [!!profile.loop[0], false, false];
          delete profile.thumb;
          const model = await runner.run('open', { files });
          task.animations = model.animations;
          return profile;
        });
      }
      const task = live,
        cfg = await task.ready;
      if (task !== live) return;
      // 额外动作取原始完整循环，不修改已保存的三项动作或待机坐标系。
      let { index, total } = m, header = '', options = cfg;
      if (index === 3 || index === 4) {
        const name = index === 3 ? 'move' : 'relax';
        const action = task.animations.find(a => a.name.toLowerCase() === name && a.seconds > 0);
        if (!action) return reply('0|0|');
        const ms = Math.max(1, Math.round(action.seconds * 1000));
        total = Math.min(120, Math.max(2, Math.ceil(ms * 0.03)));
        header = ms + '|' + total + '|';
        options = { ...cfg, actions: [...cfg.actions, action.name], loop: [...cfg.loop, true] };
        index = 3;
      }
      const buffer = await task.runner.run('segment', {
        cfg: options,
        index,
        total,
        offset: m.offset,
        amount: m.amount,
      });
      const payload = await to64(new Blob([buffer]));
      if (task === live) reply(header + payload);
    } catch {
      if (live?.version === m.version && live.id === m.id) resetLive();
      reply('');
    }
  }

  return { valid, entries, remove, read, store, engine, solve, resetLive, alignment };
})();
