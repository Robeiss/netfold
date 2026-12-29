const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict"),
  sharp = require("sharp");
process.chdir(__dirname);
const { Scan: S, Nets: N } = vm.runInThisContext(
  ["nets", "detect"].map((f) => fs.readFileSync("../src/" + f + ".js", "utf8")).join("\n") +
    ";({Scan,Nets})",
);
const shapes = [...N.cubes, ...N.special, ...N.common.filter((n) => n.kind !== "cube"), ...N.octa()];
function signature(net) {
  return net.faces
    .map((f) => f.uv.map(N.key).sort().join(";"))
    .sort()
    .join("|");
}
assert.equal(N.cubes.length, 64);
assert.equal(N.classes.length, 11);
const counts = {};
for (const n of shapes) {
  counts[n.kind] = (counts[n.kind] || 0) + 1;
  for (const phase of [0, 0.21, 0.51, 0.617, 0.73, 0.8, 1]) {
    const frames = N.folded(n, phase);
    if (phase >= 0.8)
      assert.equal(
        new Set(frames.flatMap((f) => f.points.map(N.key))).size,
        { cube: 8, box: 8, prism: 6, tetra: 4, pyramid: 5, frustum: 8, octa: 6 }[n.kind],
        n.kind,
      );
    for (const f of frames) {
      const p = f.ref;
      f.points.forEach((v, i) => {
        const b = p.flat[(i + 1) % p.flat.length],
          d = f.points[(i + 1) % f.points.length];
        assert(Math.abs(Math.hypot(...N.sub(b, p.flat[i])) - Math.hypot(...N.sub(d, v))) < 1e-8);
      });
      if (p.parent === undefined) continue;
      const g = frames[p.parent];
      assert.equal(
        g.points.filter((a) => f.points.some((b) => Math.hypot(...N.sub(a, b)) < 1e-8)).length,
        2,
      );
    }
  }
}
console.log("Rigid folds and closure", counts, "cube groups", N.classes.length);
const colors = [
  "#2464d8",
  "#f6b73c",
  "#eb6654",
  "#2cb58f",
  "#8966eb",
  "#f3f6ff",
  "#f4e5af",
  "#4cafbb",
];
function svg(p, col, slant = 0) {
  const W = p.W * 50,
    H = p.H * 50,
    w = Math.ceil(W + 100),
    h = Math.ceil(H + 100);
  const polys = p.faces
    .map((f, i) => {
      const points = f.uv.map(([x, y]) => [x * W + 50, y * H + 50]),
        cx = points.reduce((s, a) => s + a[0], 0) / points.length,
        cy = points.reduce((s, a) => s + a[1], 0) / points.length;
      return (
        '<polygon points="' +
        points.map((x) => x.join(",")).join(" ") +
        '" fill="' +
        (col ? colors[i] : "#fff") +
        '" stroke="#132231" stroke-width="2.5" stroke-linejoin="round"/><text x="' +
        cx +
        '" y="' +
        (cy + 8) +
        '" text-anchor="middle" fill="' +
        (col && i % 2 === 0 ? "#fff" : "#000") +
        '" font-size="24" font-family="Arial" font-weight="bold">' +
        (i + 1) +
        "</text>"
      );
    })
    .join("");
  return Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      w +
      '" height="' +
      h +
      '"><rect width="100%" height="100%" fill="white"/><g transform="rotate(' +
      slant +
      "," +
      w / 2 +
      "," +
      h / 2 +
      ')">' +
      polys +
      "</g></svg>",
  );
}
const models = N.cubes.map((c, i) => ["cube" + i, c, i % 2 === 0, 0]);
models.push(["box3", N.cube(N.cubes[18].meta.cells, [1.5, 1, 0.6]), false]);
models.push(
  ["tetra", N.common.find((n) => n.kind === "tetra"), true],
  ["octa", N.octa()[23], false],
  ["frustum", N.star(0.62, 0.83, 2), true],
  ["pyramid", N.star(0, 1.6), false],
  ["prism", N.prism(2, 1, 3.5, 1), false],
  ["box", N.cube(N.cubes[7].meta.cells, [1, 1, 0.68]), false],
  ["tilt", N.cubes[0], true, 7],
);
(async () => {
  const problems = [];
  let total = 0;
  for (const [name, plan, color, skew] of models) {
    const png = await sharp(svg(plan, color, skew))
      .png()
      .toBuffer();

    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const start = performance.now(),
      result = S.detect(S.prepare({ ...info, data }));
    total += performance.now() - start;
    if (
      !result ||
      result.plan.kind !== plan.kind ||
      (plan.kind === "cube" && signature(result.plan) !== signature(plan))
    ) {
      problems.push([name, plan.kind, result?.plan.kind, result?.score]);
    }
    if (!name.includes("cube"))
      console.log(name, result?.plan.name, result?.score?.toFixed(3), result?.plan.meta);
  }
  const blank = Buffer.alloc(300 * 200 * 4, 255);
  assert.equal(S.detect(S.prepare({ width: 300, height: 200, data: blank })), null);
  console.log({ problems, total: models.length, seconds: total / 1000 });
  if (problems.length) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
