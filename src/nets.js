// Build planar faces and infer the hinges from shared edges. Coordinates are
// Cartesian with the printed side at +z. Image coordinates have y down.
const Nets = (() => {
  const { hypot, PI, abs, min, max, cos, sin, acos, sqrt } = Math;
  const names = {
    cube: "正方体",
    box: "长方体",
    frustum: "四棱台",
    pyramid: "四棱锥",
    tetra: "正四面体",
    prism: "三棱柱",
    octa: "正八面体",
  };
  const dirs = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  const add = (a, b) => a.map((v, i) => v + b[i]),
    sub = (a, b) => a.map((v, i) => v - b[i]),
    mul = (a, k) => a.map((v) => v * k);
  const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  const cross = ([a, b, c], [d, e, f]) => [b * f - c * e, c * d - a * f, a * e - b * d];
  const unit = (a) => mul(a, 1 / (hypot(...a) || 1));
  const key = (p) => p.map((v) => Math.round(v * 1e5)).join(",");
  const smooth = (t, a = 0, b = 1) => {
    const u = max(0, min(1, (t - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  const rotate = (p, n) =>
    [
      [p[0], p[1]],
      [-p[1], p[0]],
      [-p[0], -p[1]],
      [p[1], -p[0]],
    ][n % 4];
  const rect = (x, y, w, h) => [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
  function hinge(p, q, angle) {
    const axis = unit(sub(q, p)),
      a = cos(angle),
      s = sin(angle);
    return (z) => {
      const v = sub(z, p);
      return add(p, add(add(mul(v, a), mul(cross(axis, v), s)), mul(axis, dot(axis, v) * (1 - a))));
    };
  }
  function build(kind, polys, root = 0, turn = 0, meta = {}) {
    const raw = polys.map((f) => f.map((p) => rotate(p, turn)));
    const pts = raw.flat(),
      xs = pts.map((p) => p[0]),
      ys = pts.map((p) => p[1]);
    const L = min(...xs),
      T = max(...ys),
      W = max(...xs) - L,
      H = T - min(...ys);
    const faces = raw.map((poly, i) => ({
      id: i,
      flat: poly.map(([x, y]) => [x, y, 0]),
      uv: poly.map(([x, y]) => [(x - L) / W, (T - y) / H]),
      adj: [],
      creases: [],
      depth: -1,
    }));
    const map = new Map(),
      edges = [];
    for (const f of faces)
      for (let i = 0; i < f.flat.length; i++) {
        const j = (i + 1) % f.flat.length,
          k = [key(f.flat[i]), key(f.flat[j])].sort().join(";");
        if (map.has(k)) {
          const e = map.get(k),
            g = e.f;
          f.adj.push({ to: g.id, idx: i });
          g.adj.push({ to: f.id, idx: e.idx });
          e.fold = true;
          f.creases.push(i);
          g.creases.push(e.idx);
        } else {
          const e = { f, idx: i, a: f.uv[i], b: f.uv[j], fold: false };
          map.set(k, e);
          edges.push(e);
        }
      }
    const order = [faces[root]];
    order[0].depth = 0;
    for (const f of order) {
      for (const pair of f.adj) {
        const g = faces[pair.to];
        if (g.depth >= 0) continue;
        g.parent = f.id;
        g.edge = pair.idx;
        g.depth = f.depth + 1;
        g.angle =
          kind === "frustum"
            ? g.depth === 1
              ? meta.angle
              : PI - meta.angle
            : kind === "pyramid"
              ? meta.angle
              : kind === "tetra"
                ? acos(-1 / 3)
                : kind === "octa"
                  ? acos(1 / 3)
                  : kind === "prism" && g.flat.length === 4
                    ? (2 * PI) / 3
                    : PI / 2;
        order.push(g);
      }
    }
    if (order.length !== faces.length || edges.filter((e) => e.fold).length !== faces.length - 1)
      return null;
    return {
      kind,
      name: names[kind],
      faces,
      edges,
      root,
      order,
      W,
      H,
      ratio: W / H,
      turn,
      meta,
      depth: max(...faces.map((f) => f.depth)),
    };
  }
  function folded(plan, t) {
    const transforms = [],
      frames = [];
    const first = plan.depth === 1 ? 0.8 : 0.51;
    for (const f of plan.order) {
      if (f.depth === 0) transforms[f.id] = (p) => p;
      else {
        const parent = plan.faces[f.parent],
          pts = parent.flat,
          old = transforms[f.parent];
        const t0 = f.depth === 1 ? 0.012 : 0.47 + (0.32 * (f.depth - 2)) / max(1, plan.depth - 1);
        const t1 = f.depth === 1 ? first : 0.51 + (0.29 * (f.depth - 1)) / (plan.depth - 1);
        const fraction = smooth(t, t0, t1);
        const spin = hinge(pts[f.edge], pts[(f.edge + 1) % pts.length], fraction * f.angle);
        transforms[f.id] = (p) => old(spin(p));
      }
      frames[f.id] = {
        id: f.id,
        points: f.flat.map(transforms[f.id]),
        transform: transforms[f.id],
        ref: f,
      };
    }
    return frames;
  }
  // Grow connected sets of six grid cells. A cube net must be a tree with
  // six distinct outward normals after 90-degree folds.
  function normalized(cells) {
    const x = min(...cells.map((v) => v[0])),
      y = min(...cells.map((v) => v[1]));
    return cells.map(([u, v]) => [u - x, v - y]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  }
  function grow() {
    let sets = [[[0, 0]]];
    for (let n = 1; n < 6; n++) {
      const next = new Map();
      for (const set of sets)
        for (const c of set)
          for (const dir of dirs) {
            const p = add(c, dir);
            if (set.some((v) => v[0] === p[0] && v[1] === p[1])) continue;
            const q = normalized([...set, p]);
            next.set(q.join(";"), q);
          }
      sets = [...next.values()];
    }
    return sets;
  }
  function cube(cells, dims = [1, 1, 1]) {
    const graph = cells.map((a) =>
      dirs.map((d) => cells.findIndex((b) => a[0] + d[0] === b[0] && a[1] + d[1] === b[1])),
    );
    if (graph.flat().filter((x) => x >= 0).length !== 10) return null;
    const rank = graph.map((row, i) => {
      const dist = new Array(6).fill(99);
      dist[i] = 0;
      for (let step = 0; step < 6; step++)
        graph.forEach((nb, j) =>
          nb.forEach((k) => {
            if (k >= 0) dist[k] = min(dist[k], dist[j] + 1);
          }),
        );
      return max(...dist) * 100 + dist.reduce((a, b) => a + b) * 3 - row.filter((k) => k >= 0).length;
    });
    const root = rank.indexOf(min(...rank)),
      queue = [root],
      frames = [],
      polys = [];
    frames[root] = [1, 2, 3, 0, 0];
    const length = (k) => dims[abs(k) - 1] * 2;
    for (const i of queue) {
      const [a, b, n, x, y] = frames[i],
        w = length(a),
        h = length(b);
      polys[i] = rect(x, y, w, h);
      const children = [
        [-n, b, a, x + w, y],
        [a, -n, b, x, y + h],
        [n, b, -a, x - length(n), y],
        [a, n, -b, x, y - length(n)],
      ];
      graph[i].forEach((j, k) => {
        if (j !== -1 && !frames[j]) {
          frames[j] = children[k];
          queue.push(j);
        }
      });
    }
    if (queue.length !== 6 || new Set(frames.map((f) => f[2])).size !== 6) return null;
    const box = max(...dims) - min(...dims) > 0.0001;
    return build(box ? "box" : "cube", polys, root, 0, { cells, dims });
  }
  function star(r = 0.5, s = 0.67, turn = 0) {
    const polys = [rect(-1, -1, 2, 2)];
    for (const [x, y] of [
      [-1, 0],
      [0, 1],
      [1, 0],
      [0, -1],
    ]) {
      const p = [x, y],
        v = [-y, x],
        q = mul(p, 1 + s),
        u = mul(v, r);
      const group = r ? [sub(p, v), sub(q, u), add(q, u), add(p, v)] : [sub(p, v), q, add(p, v)];
      polys.push(group);
    }
    if (r) polys.push(rect(-1 - s - 2 * r, -r, 2 * r, 2 * r));
    const angle = acos((r - 1) / s);
    if (!isFinite(angle) || angle >= PI - 0.015) return null;
    return build(r ? "frustum" : "pyramid", polys, 0, turn, { r, s, angle });
  }
  function prism(a, b, h, turn) {
    const polys = [
      rect(0, 0, 2, h),
      rect(2, 0, 2, h),
      rect(4, 0, 2, h),
      [
        [a * 2, h],
        [a * 2 + 2, h],
        [a * 2 + 1, h + sqrt(3)],
      ],
      [
        [b * 2, 0],
        [b * 2 + 1, -sqrt(3)],
        [b * 2 + 2, 0],
      ],
    ];
    return build("prism", polys, 1, turn, { a, b, h });
  }
  // Generate both forms of a tetrahedral net and all octahedron nets.
  function triangular(count) {
    const kind = count === 4 ? "tetra" : "octa";
    let now = [
      [
        [
          [0, 0],
          [2, 0],
          [1, sqrt(3)],
        ],
      ],
      [
        [
          [0, 0],
          [1, -sqrt(3)],
          [2, 0],
        ],
      ],
    ];
    for (let n = 1; n < count; n++) {
      const next = new Map();
      for (const group of now) {
        const centers = group.map((f) => mul(f.reduce(add), 1 / 3));
        for (const f of group)
          for (let j = 0; j < 3; j++) {
            const a = f[j],
              b = f[(j + 1) % 3],
              c = f[(j + 2) % 3],
              v = sub(add(a, b), c),
              center = mul(add(add(a, b), v), 1 / 3);
            if (centers.some((p) => hypot(...sub(p, center)) < 0.01)) continue;
            const all = [...centers, center],
              origin = [min(...all.map((v) => v[0])), min(...all.map((v) => v[1]))];
            const k = all
              .map((p) => key(sub(p, origin)))
              .sort()
              .join(";");
            if (!next.has(k)) next.set(k, [...group, [b, a, v]]);
          }
      }
      now = [...next.values()];
    }
    const ok = [];
    for (const polys of now) {
      let net = build(kind, polys);
      if (!net) continue;
      const model = folded(net, 1),
        cs = new Set(model.map((f) => key(f.points.reduce(add))));
      if (
        cs.size !== count ||
        new Set(model.flatMap((f) => f.points.map(key))).size !== (count === 4 ? 4 : 6)
      )
        continue;
      const distances = net.faces.map((f) => {
        const v = [f],
          used = new Set([f.id]);
        let cost = 0;
        for (const u of v)
          for (const { to } of u.adj)
            if (!used.has(to)) {
              used.add(to);
              v.push(net.faces[to]);
              cost += used.size;
            }
        return cost - f.adj.length;
      });
      let root = 0,
        depth = 1e4;
      for (let i = 0; i < polys.length; i++) {
        const test = build(kind, polys, i);
        const score = test.depth * 10 + distances[i];
        if (score < depth) {
          root = i;
          depth = score;
        }
      }
      ok.push(build(kind, polys, root, 0), build(kind, polys, root, 1));
    }
    return ok;
  }
  const cubes = grow()
    .map((s) => cube(s))
    .filter(Boolean);
  const families = new Map();
  for (const net of cubes) {
    const group = [];
    for (let i = 0; i < 4; i++)
      for (const m of [1, -1]) {
        group.push(normalized(net.meta.cells.map(([x, y]) => rotate([x * m, y], i))).join(";"));
      }
    const k = group.sort()[0];
    if (!families.has(k)) families.set(k, []);
    families.get(k).push(net);
  }
  const classes = [...families.values()];
  const common = [...cubes],
    special = [];
  for (let i = 0; i < 4; i++) {
    for (const r of [0.46, 0.5, 0.56, 0.64, 0.74, 0.84, 0.36])
      for (const s of [0.52, 0.66, 0.76, 0.92, 1.12, 1.42, 1.85, 2.4]) {
        if (s > 1 - r + 0.035) common.push(star(r, s, i));
      }
    for (const a of [0, 1, 2])
      for (const b of [0, 1, 2])
        for (const h of [1.4, 2, 3.2, 5, 7.5]) {
          special.push(prism(a, b, h, i));
        }
  }
  for (const s of [1.13, 1.3, 1.53, sqrt(3), 2, 2.4, 2.95]) common.push(star(0, s, 0));
  common.push(...triangular(4));
  let oct;
  function octa() {
    return oct || (oct = triangular(8));
  }
  return {
    common,
    cubes,
    classes,
    special,
    cube,
    star,
    prism,
    octa,
    folded,
    names,
    build,
    key,
    unit,
    cross,
    dot,
    sub,
    add,
    mul,
    smooth,
  };
})();
