// Each decal lives in its own face's flat coordinate system. For simple
// monochrome triangles fit a vector outline; otherwise sample the actual photo.
const Decal = (() => {
  const { abs, min, max, hypot, round, floor } = Math;
  const { mul, add, sub } = Nets;
  const mid = (a, b) => mul(add(a, b), 0.5);
  const clamp = (n) => min(255, max(0, n));
  const det = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  function inside(ps, p) {
    let side = 0;
    for (let i = 0; i < ps.length; i++) {
      const v = det(ps[i], ps[(i + 1) % ps.length], p);
      if (abs(v) < 1e-8) continue;
      const d = v > 0 ? 1 : -1;
      if (!side) side = d;
      else if (side !== d) return false;
    }
    return true;
  }
  function stats(ctx, box) {
    const hist = new Uint32Array(256);
    let n = 0;
    for (let i = 0; i < 90; i++)
      for (let j = 0; j < 90; j++) {
        const [x, y] = Scan.xy(box, (i + 0.5) / 90, (j + 0.5) / 90),
          k = round(x) + round(y) * ctx.w;
        if (ctx.grey[k] == null) continue;
        hist[ctx.grey[k]]++;
        n++;
      }
    function q(t) {
      let r = 0;
      for (let i = 0; i < 256; i++) {
        r += hist[i];
        if (r >= n * t) return i;
      }
      return 255;
    }
    const light = q(0.845),
      dark = min(q(0.018), light - 80);
    return { light, dark, threshold: dark * 0.52 + light * 0.48 };
  }
  function mapping(ctx, hit, f) {
    const [x0, y0] = f.flat[0],
      a = f.uv[0],
      P = hit.plan,
      box = hit.box;
    const toPhoto = (x, y) => Scan.xy(box, a[0] + (x - x0) / P.W, a[1] - (y - y0) / P.H);
    const from = toPhoto(0, 0),
      dx = sub(toPhoto(1, 0), from),
      dy = sub(toPhoto(0, 1), from);
    return { from, dx, dy, toPhoto, scale: (box.w / P.W + box.h / P.H) * 0.5 };
  }
  function bilinear(ctx, x, y, channel = -1) {
    x = max(0, min(ctx.w - 1.000001, x));
    y = max(0, min(ctx.h - 1.000001, y));
    const X = floor(x),
      Y = floor(y),
      u = x - X,
      v = y - Y,
      d = channel < 0 ? 1 : 4,
      b = channel < 0 ? ctx.grey : ctx.img.data;
    const q = (Y * ctx.w + X) * d + max(channel, 0),
      p = q + ctx.w * d;
    return (b[q] * (1 - u) + b[q + d] * u) * (1 - v) + (b[p] * (1 - u) + b[p + d] * u) * v;
  }
  function fitVector(ctx, map, ps, bounds, palette) {
    const { l, b, w, h } = bounds,
      n = ps.length,
      samples = [];
    let colored = 0,
      inkCount = 0,
      midtone = 0;
    for (let y = 0; y < 34; y++)
      for (let x = 0; x < 34; x++) {
        const p = [l + (w * (x + 0.5)) / 34, b + (h * (y + 0.5)) / 34];
        if (!inside(ps, p)) continue;
        let edge = Infinity;
        for (let i = 0; i < n; i++) {
          const a = ps[i],
            c = ps[(i + 1) % n];
          edge = min(edge, abs(det(a, c, p)) / hypot(c[0] - a[0], c[1] - a[1]));
        }
        if (edge < min(0.105 * min(w, h), max(1.25 / map.scale, 0.044 * min(w, h)))) continue;
        const [u, v] = map.toPhoto(...p),
          value = bilinear(ctx, u, v);
        if (ctx.contrast[round(v) * ctx.w + round(u)] > 36) colored++;
        if (abs(value - palette.threshold) < (palette.light - palette.dark) * 0.2) midtone++;
        const black = value < palette.threshold;
        if (black) inkCount++;
        samples.push([p, black]);
      }
    const size = samples.length;
    if (size < 25 || colored > size * 0.01 || midtone > size * 0.23) return null;
    if (!inkCount && midtone < size * 0.015) return { type: "plain", ink: [] };
    if (inkCount === size) return { type: "solid", ink: [ps] };
    if (n !== 4 || inkCount < size * 0.09 || inkCount > size * 0.91) return null;
    const patterns = [];
    for (let i = 0; i < 4; i++) {
      const a = ps[i],
        b = ps[(i + 1) % 4],
        c = ps[(i + 2) % 4],
        d = ps[(i + 3) % 4],
        m = mid(c, d);
      patterns.push(
        [[a, b, c]],
        [[a, b, m]],
        [
          [a, m, d],
          [b, c, m],
        ],
      );
    }
    const center = mid(mid(ps[0], ps[1]), mid(ps[2], ps[3]));
    for (let i = 0; i < 2; i++)
      patterns.push([
        [ps[i], ps[i + 1], center],
        [ps[i + 2], ps[(i + 3) % 4], center],
      ]);
    let best = min(w, h) * map.scale < 42 ? 0.096 : 0.052,
      match = null;
    for (const triangles of patterns) {
      let bad = 0;
      for (const [p, black] of samples) {
        if (black !== triangles.some((tri) => inside(tri, p))) bad++;
        if (bad >= best * size) break;
      }
      if (bad / size < best) {
        best = bad / size;
        match = triangles;
      }
    }
    return match ? { type: "vector", ink: match, error: best } : null;
  }
  function image(ctx, map, ps, bounds, palette, exact) {
    const { l, t, w, h } = bounds;
    const scale = min(420 / max(w, h), max(126 / max(w, h), map.scale * 1.4));
    const W = max(4, round(w * scale)),
      H = max(4, round(h * scale));
    const tile = document.createElement("canvas");
    tile.width = W;
    tile.height = H;
    const g = tile.getContext("2d"),
      im = g.createImageData(W, H),
      data = im.data;
    const { from, dx, dy } = map;
    let colors = 0;
    const center = mul(ps.reduce(add), 1 / ps.length);
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        let x = l + ((i + 0.5) * w) / W,
          y = t - ((j + 0.5) * h) / H;
        if (!exact) {
          // Sample a hair inside each outline so printed borders aren't doubled.
          const f = min(0.055, 0.96 / (map.scale * min(w, h)));
          x += (center[0] - x) * f;
          y += (center[1] - y) * f;
        }
        const u = from[0] + dx[0] * x + dy[0] * y,
          v = from[1] + dx[1] * x + dy[1] * y;
        const k = (j * W + i) * 4;
        const chroma = ctx.contrast[round(v) * ctx.w + round(u)];
        if (chroma > 34) colors++;
        if (exact || chroma > 28) {
          for (let c = 0; c < 3; c++) data[k + c] = bilinear(ctx, u, v, c);
        } else {
          const val = bilinear(ctx, u, v);
          const level = clamp(((val - palette.dark) / (palette.light - palette.dark) - 0.09) * 317);
          data[k] = 26 + level * 0.898;
          data[k + 1] = 34 + level * 0.866;
          data[k + 2] = 48 + level * 0.812;
        }
        data[k + 3] = 255;
      }
    g.putImageData(im, 0, 0);
    return { type: "texture", tile, bounds, colors };
  }
  function decorate(ctx, hit, exact = false) {
    const palette = stats(ctx, hit.box);
    return hit.plan.faces.map((f) => {
      const ps = f.flat,
        map = mapping(ctx, hit, f);
      const xs = ps.map((v) => v[0]),
        ys = ps.map((v) => v[1]),
        l = min(...xs),
        b = min(...ys),
        t = max(...ys),
        w = max(...xs) - l,
        h = t - b;
      const bounds = { l, b, t, w, h };
      if (!exact) {
        const vec = fitVector(ctx, map, ps, bounds, palette);
        if (vec) return vec;
      }
      return image(ctx, map, ps, bounds, palette, exact);
    });
  }
  return { decorate, stats, fitVector, mapping };
})();
