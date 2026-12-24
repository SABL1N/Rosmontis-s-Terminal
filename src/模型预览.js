'use strict';

const modelPreview = (() => {
  // 动作预览居中展示完整模型，三个停靠方向只使用贴边取景。
  function portraitView(outline, w, h) {
    let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
    for (const [x, y] of outline) {
      l = Math.min(l, x);
      r = Math.max(r, x);
      t = Math.min(t, y);
      b = Math.max(b, y);
    }
    const z = Math.min((w - 18) / Math.max(1, r - l), (h - 18) / Math.max(1, b - t));
    return { x: (w - (l + r) * z) / 2, y: (h - (t + b) * z) / 2, z };
  }
  // 沿屏幕边缘测量。法线 d 朝屏幕内部，切线 a 沿屏幕边走。
  // 只对 d >= 0 的轮廓与边界交点取范围，屏外部分仍自然隐藏。
  function peekView(outline, w, h, e, edge, over, swing, sway) {
    const top = edge === 1,
      mx = e.mirror ? -1 : 1,
      right = edge === 2;
    const centerDepth = top ? 83 + e.y : 52 + (right ? -e.x : e.x);
    const limit = centerDepth + (top ? 15 : 14) + (sway ? 2.5 : 0) + 1;
    const base = e.angle,
      ang = base + (sway ? swing * (top ? 2.4 : 1.5) - (top ? 0 : over * 2) : 0);
    let low = Infinity,
      high = -Infinity,
      far = 0;
    const include = (a, d) => {
      low = Math.min(low, a);
      high = Math.max(high, a);
      far = Math.max(far, d);
    };
    for (const angle of sway ? [base, base - (top ? 2.4 : 3.5), base + (top ? 2.4 : 1.5)] : [base]) {
      const co = (Math.cos((angle * Math.PI) / 180) * e.zoom) / 100,
        si = (Math.sin((angle * Math.PI) / 180) * e.zoom) / 100;
      let prevA, prevD;
      for (let i = 0; i <= outline.length; i++) {
        const [u, v] = outline[i % outline.length],
          x = mx * (u * co - v * si),
          y = u * si + v * co;
        const a = top ? x : y,
          d = limit + (top ? y : right ? -x : x);
        if (d >= 0) include(a, d);
        if (i && prevD < 0 !== d < 0) include(prevA + ((a - prevA) * prevD) / (prevD - d), 0);
        prevA = a;
        prevD = d;
      }
    }
    if (low > high) return null;
    const pad = 9,
      length = top ? w : h,
      depthLimit = top ? h : w;
    const fit = Math.min(
      1,
      (depthLimit - pad) / Math.max(1, far),
      (length - 2 * pad) / Math.max(1, high - low)
    );
    let center = Math.max(pad - fit * low, Math.min(top ? 148 + e.x : 155 + e.y, length - pad - fit * high));
    center += swing * (top ? 2.2 : 2);
    const depth = fit * (centerDepth + (top ? 15 : 14) * over + 2.5 * swing);
    return {
      x: top ? center : right ? w - depth : depth,
      y: top ? depth : center,
      z: (fit * e.zoom) / 100,
      mx,
      ang,
    };
  }
  function paint(canvas, view, cfg, edge, over, phase = 0) {
    const { bitmap: bm, span, cx, cy, outline } = view;
    const ctx = canvas.getContext('2d'),
      portrait = edge === -1,
      top = edge === 1;
    const w = portrait ? 384 : top ? 296 : 210,
      h = portrait ? 444 : top ? 224 : 334;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.imageSmoothingQuality = 'high';
    ctx.scale(canvas.width / w, canvas.height / h);
    const swing = cfg.sway && !portrait ? Math.sin(phase * Math.PI) : 0;
    if (portrait) {
      const { x, y, z } = portraitView(outline, w, h);
      ctx.translate(x, y);
      ctx.scale(z, z);
    } else {
      const scene = peekView(outline, w, h, cfg.edges[edge], edge, over, swing, cfg.sway);
      if (!scene) {
        ctx.restore();
        return;
      }
      ctx.translate(scene.x, scene.y);
      ctx.scale(scene.mx * scene.z, scene.z);
      ctx.rotate((scene.ang * Math.PI) / 180);
    }
    ctx.drawImage(
      bm,
      edge >= 0 && bm.width > bm.height ? bm.height : 0,
      0,
      bm.height,
      bm.height,
      cx - span / 2,
      cy - span / 2,
      span,
      span
    );
    ctx.restore();
  }
  return { paint };
})();
