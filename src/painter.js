const $ = (id) => document.getElementById(id);
const scene = $("scene"),
  paper = scene,
  player = $("player"),
  dialog = $("question");
const steps = [...document.querySelectorAll(".step")];
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
const clamp = (x) => Math.min(1, Math.max(0, x));
const { smooth, stops } = Paper;
let t = 0,
  extra = Paper.identity,
  playing = false,
  seeking = null,
  easingView = null;
let dragging = null,
  frame = 0,
  last = 0,
  prevStep = -1,
  endMarker = false;
let width = 0,
  height = 0,
  speed = 1;
let current = null,
  pending = null,
  showIds = false,
  loading = 0;
const duration = 7500;
function outline(g, ps) {
  g.beginPath();
  for (let i = 0; i < ps.length; i++) i ? g.lineTo(...ps[i]) : g.moveTo(...ps[0]);
  g.closePath();
}
function color(a, b, k) {
  return "rgb(" + a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(",") + ")";
}
function canvasContext(host, w, h, quality) {
  const dpr = quality || Math.min(2.5, Math.max(1.3, devicePixelRatio || 1));
  const W = Math.max(1, Math.round(w * dpr)),
    H = Math.max(1, Math.round(h * dpr));
  if (host.width !== W || host.height !== H) {
    host.width = W;
    host.height = H;
  }
  const g = host.getContext("2d");
  g.setTransform(W / w, 0, 0, H / h, 0, 0);
  g.clearRect(0, 0, w, h);
  g.lineJoin = "round";
  g.lineCap = "round";
  g.imageSmoothingEnabled = true;
  return g;
}
function paint(root, pct, q, w, h, mini = false) {
  if (w <= 0 || h <= 0 || !current) return;
  const { hit, art } = current,
    plan = hit.plan;
  const transform = Paper.view(pct, q, plan);
  const faces = Nets.folded(plan, pct).map((f) => {
    const points = f.points.map(transform);
    const normal = Nets.unit(
      Nets.cross(Nets.sub(points[1], points[0]), Nets.sub(points[2], points[0])),
    );
    return { ...f, points, normal };
  });
  const points = faces.flatMap((f) => f.points);
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const left = Math.min(...xs),
    right = Math.max(...xs),
    low = Math.min(...ys),
    high = Math.max(...ys);
  const cx = (left + right) / 2,
    cy = (low + high) / 2;
  const availWidth = mini ? w - 5 : w * (w < 530 ? 0.89 : 0.79);
  const availHeight = mini ? h - 6 : Math.max(h - 112, h * 0.59);
  const room = mini ? Math.min(w, h) : Math.min(availWidth, availHeight * 1.6);
  const scale =
    1 /
    Math.pow(
      ((right - left) / availWidth) ** 12 + ((high - low) / availHeight) ** 12 + (2.24 / room) ** 12,
      1 / 12,
    );
  const screen = ([x, y]) => [w / 2 + (x - cx) * scale, h / 2 + (mini ? 0 : 1) - (y - cy) * scale];
  const sorted = Paper.sort(faces);
  const g = canvasContext(root, w, h, mini ? 2 : undefined);
  const mainWeight = mini ? 0.95 : w < 500 ? 1.23 : 1.55;
  const pts = sorted.length ? sorted : faces.slice(0, 1);
  for (const f of pts) {
    const front = f.normal[2] >= 0;
    const light = Paper.dot(f.normal, [-0.38, 0.88, 0.2]) * (front ? 1 : -1);
    const bright = clamp((0.065 + light) * 1.08 + (1 - smooth(pct, 0.05, 0.45)) * 0.74);
    const white = front
      ? color([187, 200, 219], [255, 255, 255], bright)
      : color([158, 174, 197], [210, 221, 239], bright);
    const black = color([9, 14, 23], [34, 42, 57], bright);
    const poly = f.points.map(screen),
      decal = art[f.id];
    const uv = (pt) => screen(transform(f.transform(pt)));
    outline(g, poly);
    g.fillStyle = white;
    g.fill();
    if (front && decal && Math.abs(f.normal[2]) > 1e-7) {
      g.save();
      g.clip();
      if (decal.tile) {
        const { l, t, w: tw, h: th } = decal.bounds;
        const a = uv([l, t, 0]),
          b = uv([l + tw, t, 0]),
          c = uv([l, t - th, 0]);
        g.save();
        g.transform(b[0] - a[0], b[1] - a[1], c[0] - a[0], c[1] - a[1], a[0], a[1]);
        g.drawImage(decal.tile, 0, 0, 1, 1);
        g.restore();
        if (bright < 1) {
          g.fillStyle = "rgba(30,51,90," + (1 - bright) * 0.29 + ")";
          g.fillRect(0, 0, w, h);
        }
      } else {
        g.fillStyle = black;
        for (const tri of decal.ink) {
          outline(g, tri.map(uv));
          g.fill();
        }
      }
      g.restore();
    }
    outline(g, poly);
    g.strokeStyle = front ? "#212c3f" : "#657997";
    g.lineWidth = mainWeight;
    g.stroke();
    for (const idx of f.ref.creases) {
      const other = f.ref.adj.find((k) => k.idx === idx),
        depth = Math.max(f.ref.depth, plan.faces[other.to].depth);
      const at =
        plan.depth === 1 ? 0.8 : depth === 1 ? 0.51 : 0.51 + (0.29 * (depth - 1)) / (plan.depth - 1);
      if (pct >= at) continue;
      g.save();
      g.globalAlpha = 1 - smooth(pct, at - 0.065, at);
      g.beginPath();
      g.moveTo(...poly[idx]);
      g.lineTo(...poly[(idx + 1) % poly.length]);
      g.lineWidth = mini ? 1.2 : w < 520 ? 2.9 : 3.7;
      g.strokeStyle = "#f6f9ff";
      g.stroke();
      g.lineWidth = mini ? 0.9 : w < 520 ? 1.75 : 2.25;
      g.strokeStyle = "#386bf4";
      g.setLineDash(mini ? [2.2, 1.8] : w < 520 ? [5, 4] : [7, 5.4]);
      g.stroke();
      g.restore();
    }
    if (showIds && !mini && Math.abs(f.normal[2]) > 0.095) {
      const [x, y] = Nets.mul(poly.reduce(Nets.add), 1 / poly.length);
      const r = Math.min(14, w * 0.032);
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fillStyle = front ? "#2d5ce7" : "#586980";
      g.fill();
      g.strokeStyle = "white";
      g.lineWidth = 1.6;
      g.stroke();
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = "bold " + r * 1.1 + "px Arial";
      g.fillStyle = "white";
      g.fillText(String(f.id + 1), x, y + 0.6);
    }
  }
}
function setSteps() {
  const { plan } = current.hit;
  const first = plan.depth === 1;
  const lines = [
    ["展开图", plan.name + "由 " + plan.faces.length + " 个面组成。"],
    ["折起侧面", "沿蓝色虚线向纸背折。"],
    [
      plan.kind === "frustum" ? "合上顶面" : "合拢各面",
      plan.kind === "frustum"
        ? "沿梯形短边合上小正方形。"
        : first
          ? "让相邻的棱互相贴合。"
          : "外侧各面随折痕逐步合拢。",
    ],
    ["旋转观察", "拖动模型，核对相邻图案。"],
  ];
  steps.forEach((step, i) => {
    step.querySelector(".step-title").textContent = lines[i][0];
    step.querySelector(".desc").textContent = lines[i][1];
  });
  prevStep = -1;
  endMarker = false;
}
function update() {
  if (!current) return;
  paint(paper, t, extra, width, height);
  const value = Math.round(t * 1000);
  const percent = (t >= 1 ? 100 : Math.min(99, Math.round(100 * t))) + "%";
  $("time").value = value;
  $("time").style.setProperty("--pct", value / 10 + "%");
  $("time").setAttribute("aria-valuetext", percent);
  $("value").textContent = percent;
  const stage = seeking ? seeking.index : t <= 0.018 ? 0 : t <= 0.51 ? 1 : t <= 0.8 ? 2 : 3;
  const complete = t >= 1;
  if (stage !== prevStep || endMarker !== complete) {
    steps.forEach((button, index) => {
      if (index === stage) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    });
    $("caption").textContent = steps[stage].querySelector(".desc").textContent;
    $("spoken").textContent = steps[stage].textContent.trim();
    prevStep = stage;
    endMarker = complete;
  }
  const message = (current.demo ? "示例 · " : "") + current.hit.plan.name;
  $("mark").textContent = t >= 0.8 ? current.hit.plan.name + " · 已合拢" : message;
  $("mark").className = t >= 0.8 ? "mark done" : "mark";
  $("hint").textContent = dragging ? "松开后可继续观察" : "拖动图形旋转视角";
  updateButtons();
}
function resize() {
  width = scene.clientWidth;
  height = scene.clientHeight;
  if (!current) return;
  steps.forEach((button, index) => {
    const chart = button.querySelector("canvas");
    paint(chart, stops[index], Paper.identity, chart.clientWidth, chart.clientHeight, true);
  });
  if (dialog.open && pending) drawEditor();
  update();
}
