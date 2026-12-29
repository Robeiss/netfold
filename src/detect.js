// Local line and silhouette matcher. No network or image uploads.
const Scan = (() => {
  const { min, max, abs, round, cos, sin, exp, log, hypot, PI } = Math;
  const clamp = (n, a = 0, b = 1) => max(a, min(b, n));
  function prepare(img) {
    const { width: w, height: h, data } = img,
      n = w * h;
    const grey = new Uint8Array(n),
      hist = new Uint32Array(256),
      contrast = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const j = i * 4,
        r = data[j],
        g = data[j + 1],
        b = data[j + 2];
      const k = (grey[i] = (r * 75 + g * 150 + b * 31) >> 8);
      hist[k]++;
      contrast[i] = max(r, g, b) - min(r, g, b);
    }
    function quantile(q) {
      let count = 0;
      for (let i = 0; i < 256; i++) {
        count += hist[i];
        if (count >= q * n) return i;
      }
      return 255;
    }
    const invert = quantile(0.55) < 96;
    if (invert) for (let i = 0; i < n; i++) grey[i] = 255 - grey[i];
    const paper = invert ? 255 - quantile(0.15) : quantile(0.83);
    const black = invert ? 255 - quantile(0.995) : quantile(0.005);
    const cutoff = paper - clamp((paper - black) * 0.21, 26, 48);
    const dark = new Uint8Array(n),
      weak = new Uint8Array(n),
      dist = new Uint16Array(n);
    const integral = new Int32Array((w + 1) * (h + 1)),
      off = w + 1,
      rad = clamp(round(min(w, h) / 45), 6, 24);
    for (let y = 0; y < h; y++) {
      let line = 0;
      for (let x = 0; x < w; x++) {
        line += grey[y * w + x];
        integral[(y + 1) * off + x + 1] = line + integral[y * off + x + 1];
      }
    }
    let count = 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x,
          u = max(x - rad, 0),
          v = max(y - rad, 0),
          r = min(w, x + rad + 1),
          b = min(h, y + rad + 1);
        const mean =
          (integral[b * off + r] -
            integral[b * off + u] -
            integral[v * off + r] +
            integral[v * off + u]) /
          ((r - u) * (b - v));
        const val = grey[i],
          local = mean - val;
        dark[i] = (val < cutoff && val < paper - 22) || local > 37 ? 1 : 0;
        weak[i] =
          dark[i] || local > 20 || (val < paper - 23 && contrast[i] < 52) || contrast[i] > 76 ? 1 : 0;
        dist[i] = weak[i] ? 0 : 6000;
        count += dark[i];
      }
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (x) dist[i] = min(dist[i], dist[i - 1] + 3);
        if (y)
          dist[i] = min(
            dist[i],
            dist[i - w] + 3,
            x ? dist[i - w - 1] + 4 : 6000,
            x + 1 < w ? dist[i - w + 1] + 4 : 6000,
          );
      }
    for (let y = h - 1; y >= 0; y--)
      for (let x = w - 1; x >= 0; x--) {
        const i = y * w + x;
        if (x + 1 < w) dist[i] = min(dist[i], dist[i + 1] + 3);
        if (y + 1 < h)
          dist[i] = min(
            dist[i],
            dist[i + w] + 3,
            x ? dist[i + w - 1] + 4 : 6000,
            x + 1 < w ? dist[i + w + 1] + 4 : 6000,
          );
      }
    return { img, w, h, grey, contrast, paper, black, invert, dark, weak, dist, count };
  }
  function components(ctx, mask, limit) {
    const { w, h } = ctx,
      pixels = mask.slice(),
      stack = new Int32Array(w * h),
      out = [];
    const sel = limit || { x: 0, y: 0, w, h };
    const x0 = clamp(round(sel.x), 0, w - 1),
      x1 = clamp(round(sel.x + sel.w), 1, w);
    const y0 = clamp(round(sel.y), 0, h - 1),
      y1 = clamp(round(sel.y + sel.h), 1, h);
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const start = y * w + x;
        if (!pixels[start]) continue;
        let a = x,
          b = x,
          c = y,
          d = y,
          head = 0,
          end = 1;
        stack[0] = start;
        pixels[start] = 0;
        while (head < end) {
          const i = stack[head++],
            px = i % w,
            py = (i / w) | 0;
          a = min(a, px);
          b = max(b, px);
          c = min(c, py);
          d = max(d, py);
          for (let row = max(y0, py - 1); row <= min(y1 - 1, py + 1); row++)
            for (let col = max(x0, px - 1); col <= min(x1 - 1, px + 1); col++) {
              const j = row * w + col;
              if (pixels[j]) {
                pixels[j] = 0;
                stack[end++] = j;
              }
            }
        }
        const W = b - a + 1,
          H = d - c + 1;
        if (
          min(W, H) < max(22, min(sel.h, sel.w) * 0.032) ||
          max(W / H, H / W) > 4.2 ||
          end < 1.36 * (W + H) ||
          end > 0.9 * W * H
        )
          continue;
        const rim = [],
          seen = new Int32Array(2 * H + 2 * W).fill(-1);
        for (let i = 0; i < end; i++) {
          const p = stack[i],
            u = (p % w) - a,
            v = ((p / w) | 0) - c;
          if (seen[v] < 0 || u < seen[v]) seen[v] = u;
          if (u > seen[v + H]) seen[v + H] = u;
          if (seen[2 * H + u] < 0 || v < seen[2 * H + u]) seen[2 * H + u] = v;
          if (v > seen[2 * H + W + u]) seen[2 * H + W + u] = v;
        }
        for (let v = 0; v < H; v++) rim.push([a + seen[v], c + v], [a + seen[v + H], c + v]);
        for (let u = 0; u < W; u++)
          rim.push([a + u, c + seen[2 * H + u]], [a + u, c + seen[2 * H + W + u]]);
        out.push({ x: a, y: c, w: W, h: H, rim, area: W * H });
      }
    return out;
  }
  function boxFor(ob, a) {
    const c = cos(a),
      s = sin(a);
    let l = 1e6,
      r = -1e6,
      t = 1e6,
      b = -1e6;
    for (const [x, y] of ob.rim) {
      const u = x * c + y * s,
        v = y * c - x * s;
      l = min(l, u);
      r = max(r, u);
      t = min(t, v);
      b = max(b, v);
    }
    const x = (l + r) / 2,
      y = (t + b) / 2;
    return { cx: x * c - y * s, cy: x * s + y * c, w: r - l, h: b - t, a };
  }
  function manualBox(sel) {
    return {
      cx: sel.x + (sel.w - 1) / 2,
      cy: sel.y + (sel.h - 1) / 2,
      w: sel.w - 1,
      h: sel.h - 1,
      a: 0,
    };
  }
  function xy(box, u, v) {
    const dx = box.w * (u - 0.5),
      dy = box.h * (v - 0.5),
      c = cos(box.a),
      s = sin(box.a);
    return [box.cx + dx * c - dy * s, box.cy + dy * c + dx * s];
  }
  const samples = new WeakMap();
  function probe(net) {
    if (samples.has(net)) return samples.get(net);
    const segments = net.edges
      .map((edge) => {
        const a = edge.a,
          b = edge.b,
          dx = b[0] - a[0],
          dy = b[1] - a[1];
        // UV winding is clockwise in Cartesian coordinates. Exterior is to the left.
        return [a[0] - 0.5, a[1] - 0.5, dx, dy, edge.fold];
      })
      .sort((a, b) => Number(a[4]) - Number(b[4]));
    samples.set(net, segments);
    return segments;
  }
  function evaluate(ctx, box, plan, detail = 0) {
    const { dist, dark, w, h } = ctx,
      { cx, cy, w: W, h: H, a } = box;
    const err = abs(log(W / H / plan.ratio));
    if (err > 0.22) return -1;
    const c = cos(a),
      s = sin(a),
      size = min(W, H);
    const tol = max(1.15, size * (detail === 0 ? 0.025 : 0.015)),
      rad = 3 * tol;
    let pos = 0,
      neg = 0,
      inner = 0,
      body = 0,
      least = 1,
      miss = 0;
    const items = probe(plan);
    for (let j = 0; j < items.length; j++) {
      const e = items[j],
        gx = e[0] * W,
        gy = e[1] * H;
      const x0 = cx + gx * c - gy * s,
        y0 = cy + gx * s + gy * c;
      const dx = e[2] * W * c - e[3] * H * s,
        dy = e[2] * W * s + e[3] * H * c;
      const len = Math.sqrt(dx * dx + dy * dy);
      const n = detail === 0 ? 5 : clamp(round(len / 3.5), 9, 25);
      const offset = max(3.1, min(size * 0.045, len * 0.23)),
        ox = (-dy * offset) / len,
        oy = (dx * offset) / len;
      let score = 0,
        bad = 0;
      for (let k = 0; k < n; k++) {
        const f = (k + 0.5) / n,
          x = x0 + dx * f,
          y = y0 + dy * f;
        const u = round(x),
          v = round(y);
        const kdist = u < 0 || v < 0 || u >= w || v >= h ? 1000 : dist[v * w + u];
        score += max(0, 1 - (kdist / rad) * 0.75);
        if (!e[4]) {
          const q = round(x + ox),
            r = round(y + oy);
          if (q >= 0 && q < w && r >= 0 && r < h && dark[r * w + q]) bad += 1;
        }
      }
      score /= n;
      least = min(least, score);
      if (e[4]) inner += score;
      else {
        pos += score;
        neg += bad / n;
        body++;
      }
      if (score < 0.38) miss++;
      if (!detail && (miss >= 3 || (j === 5 && pos < 2.9))) return -1;
    }
    const cover = pos / body,
      inside = inner / (items.length - body),
      outside = neg / body;
    if (detail === 1 && (cover < 0.65 || inside < 0.47 || outside > 0.31 || miss >= 4)) return -1;
    return 0.57 * cover + 0.33 * inside + 0.1 * least - 0.48 * outside - 0.47 * err - 0.016 * miss;
  }
  let boxBank;
  function moreBoxes() {
    if (boxBank) return boxBank;
    boxBank = [];
    for (const c of Nets.cubes)
      for (const v of [0.48, 0.68, 1.45, 2.0])
        for (const k of [0, 1, 2]) {
          const dims = [1, 1, 1];
          dims[k] = v;
          boxBank.push(Nets.cube(c.meta.cells, dims));
        }
    for (const c of Nets.cubes)
      for (const [u, v] of [
        [0.58, 1.55],
        [0.76, 1.3],
      ]) {
        for (const dims of [
          [u, 1, v],
          [u, v, 1],
          [1, u, v],
          [1, v, u],
          [v, u, 1],
          [v, 1, u],
        ]) {
          boxBank.push(Nets.cube(c.meta.cells, dims));
        }
      }
    return boxBank;
  }
  function bank(kind) {
    if (kind === "cube") return Nets.cubes;
    if (kind === "box") return moreBoxes();
    if (kind === "prism") return Nets.special;
    if (kind === "octa") return Nets.octa();
    if (kind) return Nets.common.filter((p) => p.kind === kind);
    return Nets.common;
  }
  function improve(ctx, guess, ob) {
    let { box, plan } = guess;
    let best = evaluate(ctx, box, plan, 2);
    const consider = (p, b) => {
      if (!p) return;
      const score = evaluate(ctx, b, p, 2);
      if (score > best + 0.000001) {
        box = b;
        plan = p;
        best = score;
      }
    };
    const step = max(1, min(box.w, box.h) * 0.012);
    for (let iteration = 0; iteration < 3; iteration++) {
      const f = [1, 0.52, 0.25][iteration],
        amp = step * f;
      if (ob) {
        for (let a of [-1, 1]) {
          const other = boxFor(ob, box.a + 0.024 * f * a);
          consider(plan, other);
        }
      }
      const backup = box;
      for (const a of [-1, 1])
        consider(plan, { ...backup, w: backup.w + a * amp * 2, h: backup.h + a * amp * 2 });
      for (const param of ["a", "cx", "cy", "w", "h"]) {
        const b = box;
        for (const k of [-1, 1])
          consider(plan, { ...b, [param]: b[param] + k * (param === "a" ? 0.018 * f : amp) });
      }
      const { kind, meta, turn } = plan;
      if (kind === "frustum" || kind === "pyramid") {
        if (meta.r)
          for (const k of [-1, 1]) consider(Nets.star(meta.r + k * 0.043 * f, meta.s, turn), box);
        for (const k of [-1, 1])
          consider(Nets.star(plan.meta.r, meta.s + k * 0.075 * f * max(1, meta.s), turn), box);
      }
      if (kind === "prism")
        for (const k of [-1, 1])
          consider(Nets.prism(meta.a, meta.b, meta.h * (1 + k * 0.12 * f), turn), box);
      if (kind === "box")
        for (const i of [0, 1, 2]) {
          const dims = plan.meta.dims;
          for (const k of [-1, 1])
            consider(
              Nets.cube(
                meta.cells,
                dims.map((v, j) => (i === j ? v * (1 + k * 0.14 * f) : v)),
              ),
              box,
            );
        }
    }
    return { plan, box, score: evaluate(ctx, box, plan, 1) };
  }
  function fit(ctx, ob, library, kind) {
    const options = [];
    function tryBox(box) {
      const ratio = box.w / box.h;
      for (const plan of library) {
        if (plan.ratio < ratio * 0.81 || plan.ratio > ratio * 1.24) continue;
        const score = evaluate(ctx, box, plan);
        if (score < 0.42 || (options.length >= 6 && score <= options[5].score)) continue;
        options.push({ score, box, plan });
        options.sort((a, b) => b.score - a.score);
        if (options.length > 6) options.pop();
      }
    }
    tryBox(boxFor(ob, 0));
    if (!options.length || options[0].score < 0.942) {
      for (const a of [-0.045, 0.045, -0.104, 0.104, -0.18, 0.18, -0.265, 0.265])
        tryBox(boxFor(ob, a));
    }
    let best = null;
    for (const guess of options.slice(0, 4)) {
      const cand = improve(ctx, guess, ob);
      if (!best || cand.score > best.score) best = cand;
    }
    return best;
  }
  function detect(ctx, sel = null, kind = "") {
    if (ctx.count < 45 || ctx.count > ctx.w * ctx.h * 0.98) return null;
    const groups = components(ctx, ctx.dark, sel).concat(components(ctx, ctx.weak, sel));
    const obs = [];
    for (const ob of groups.sort((a, b) => b.area - a.area)) {
      if (
        !obs.some(
          (o) =>
            abs(o.x - ob.x) + abs(o.y - ob.y) + abs(o.w - ob.w) + abs(o.h - ob.h) <
            max(3, min(ob.w, ob.h) * 0.018),
        )
      )
        obs.push(ob);
      if (obs.length >= 15) break;
    }
    if (sel) {
      const { x, y, w, h } = sel;
      obs.push({
        rim: [
          [x, y],
          [x + w - 1, y],
          [x, y + h - 1],
          [x + w - 1, y + h - 1],
        ],
        area: w * h,
      });
    }
    if (!obs.length) return null;
    let best = null;
    function pass(library, objects) {
      for (const ob of objects) {
        const cand = fit(ctx, ob, library, kind);
        if (!cand) continue;
        const score = cand.score,
          rank = score + min(0.048, Math.sqrt(ob.area / (ctx.w * ctx.h)) * 0.09);
        if (!best || rank > best.rank) best = { ...cand, ob, rank };
      }
    }
    pass(bank(kind), obs);
    if (!kind && (!best || best.score < 0.91)) {
      pass(Nets.special, obs.slice(0, 9));
      if (!best || best.score < 0.88) pass(Nets.octa(), obs.slice(0, 8));
      if (!best || best.score < 0.9 || best.plan.meta.r > 0.85) pass(moreBoxes(), obs.slice(0, 7));
    }
    if (!best || best.score < (sel ? 0.715 : 0.752)) return null;
    return best;
  }
  return { prepare, components, detect, bank, manualBox, evaluate, xy, boxFor, improve };
})();
