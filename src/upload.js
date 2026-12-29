let toastId = 0;
function toast(msg, duration = 2700) {
  clearTimeout(toastId);
  $("toast").textContent = msg;
  $("toast").hidden = !msg;
  if (duration) toastId = setTimeout(() => ($("toast").hidden = true), duration);
}
const afterPaint = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 15)));
function status(msg, bad = false) {
  $("status").classList.toggle("failed", bad);
  $("status").textContent = msg;
}
function raster(drawable, turn = false) {
  const W = drawable.naturalWidth || drawable.width,
    H = drawable.naturalHeight || drawable.height;
  if (!W || !H) throw Error("empty");
  const factor = Math.min(1, 1700 / Math.max(W, H));
  const w = Math.max(1, Math.round(W * factor)),
    h = Math.max(1, Math.round(H * factor));
  const c = document.createElement("canvas");
  c.width = turn ? h : w;
  c.height = turn ? w : h;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  if (turn) {
    g.translate(0, w);
    g.rotate(-Math.PI / 2);
  }
  g.imageSmoothingQuality = "high";
  g.drawImage(drawable, 0, 0, w, h);
  return c;
}
function contextFor(canvas) {
  return Scan.prepare(canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height));
}
function acceptModel(data, run = true) {
  const art = Decal.decorate(data.ctx, data.hit, data.raw);
  pause();
  current = { ...data, art };
  pending = null;
  extra = Paper.identity;
  t = 0;
  setSteps();
  resize();
  const label =
    (data.demo ? "内置示例" : data.hit.manual ? "已按所选布局折叠" : "已识别") +
    " · " +
    data.hit.plan.name +
    " · " +
    data.hit.plan.faces.length +
    " 个面";
  status(label + (data.raw ? " · 原样贴图" : ""));
  scene.setAttribute(
    "aria-label",
    data.hit.plan.name + "折叠演示。拖动或用方向键旋转，空格播放或暂停。",
  );
  if (run && !reduced.matches) toggle();
}
async function loadPhoto(source, demo = false, run = true) {
  const ticket = ++loading,
    picture = new Image(),
    file = typeof source !== "string";
  if (
    file &&
    !/^image\/(png|jpg|jpeg|webp|avif|bmp|gif)$/i.test(source.type) &&
    !(!source.type && /\.(png|jpe?g|webp|bmp|gif|avif)$/i.test(source.name))
  ) {
    toast("请选择 PNG、JPG 或 WebP 等图片");
    return;
  }
  if (dialog.open) dialog.close();
  if ($("info").open) $("info").close();
  pause();
  update();
  const url = file ? URL.createObjectURL(source) : source;
  if (run) {
    toast("正在识别展开图…", 0);
    status("正在读取图片…");
  }
  try {
    picture.src = url;
    await picture.decode();
    if (ticket !== loading) return;
    if (run) await afterPaint();
    if (ticket !== loading) return;
    let canvas = raster(picture),
      ctx = contextFor(canvas),
      hit = Scan.detect(ctx);
    // A sideways photo of a horizontal test page often has the little square on top.
    if (
      hit &&
      hit.plan.kind === "frustum" &&
      hit.plan.turn === 3 &&
      ctx.h > ctx.w * 1.35 &&
      hit.box.w < ctx.w * 0.62
    ) {
      const fixed = raster(canvas, true),
        other = contextFor(fixed),
        candidate = Scan.detect(other);
      if (candidate?.plan.kind === "frustum" && candidate.score > hit.score - 0.03) {
        canvas = fixed;
        ctx = other;
        hit = candidate;
      }
    }
    const data = { canvas, ctx, hit, demo, sel: null, kind: "", raw: false };
    toast("");
    if (hit) acceptModel(data, run);
    else {
      status("未找到完整展开图，请在原图中框选。", true);
      openEditor(data);
    }
  } catch (e) {
    if (ticket !== loading) return;
    const msg = "无法读取这张图，请换一张 PNG、JPG 或 WebP 试试。";
    toast(msg);
    status(msg, true);
    if (!file) console.error(e);
  } finally {
    if (file) URL.revokeObjectURL(url);
  }
}
$("upload").addEventListener("click", () => $("file").click());
$("file").addEventListener("change", (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (file) loadPhoto(file);
});
window.addEventListener("paste", (e) => {
  const file = Array.from(e.clipboardData?.files || []).find((f) => f.type.startsWith("image/"));
  if (file) {
    e.preventDefault();
    loadPhoto(file);
  }
});
let depth = 0;
function containsFiles(e) {
  return Array.from(e.dataTransfer?.types || []).includes("Files");
}
window.addEventListener("dragenter", (e) => {
  if (!containsFiles(e)) return;
  e.preventDefault();
  depth++;
  $("drop").hidden = false;
});
window.addEventListener("dragover", (e) => {
  if (containsFiles(e)) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  }
});
window.addEventListener("dragleave", () => {
  depth = Math.max(0, depth - 1);
  if (!depth) $("drop").hidden = true;
});
window.addEventListener("drop", (e) => {
  e.preventDefault();
  depth = 0;
  $("drop").hidden = true;
  const file = e.dataTransfer?.files?.[0];
  if (file) loadPhoto(file);
});
$("ids").addEventListener("click", () => {
  showIds = !showIds;
  $("ids").setAttribute("aria-pressed", String(showIds));
  update();
});
$("samples").addEventListener("change", (e) => {
  const src = photos[e.target.value];
  e.target.value = "";
  if (src) loadPhoto(src, true);
});
$("help").addEventListener("click", () => {
  pause();
  update();
  $("info").showModal();
});
$("closeInfo").addEventListener("click", () => $("info").close());
for (const op of $("samples").options) {
  const src = photos[op.value];
  if (!src) continue;
  const b = document.createElement("button"),
    img = new Image();
  img.src = src;
  img.alt = "";
  b.append(img, document.createTextNode(op.textContent.split(" ·")[0]));
  b.addEventListener("click", () => loadPhoto(src, true));
  $("examples").appendChild(b);
}
let marquee = null,
  proposals = null,
  position = 0;
const original = $("source");
function drawEditor() {
  if (!pending || !dialog.open) return;
  const { ctx, hit, sel, canvas } = pending;
  const factor = Math.min(
    ($("source").parentElement.clientWidth - 20) / ctx.w,
    Math.max(160, innerHeight * 0.44) / ctx.h,
    4,
  );
  const w = ctx.w * factor,
    h = ctx.h * factor;
  if (w <= 0 || h <= 0) return;
  original.style.width = w + "px";
  original.style.height = h + "px";
  const g = canvasContext(original, w, h, 2);
  g.drawImage(canvas, 0, 0, w, h);
  const box = marquee ? marquee.box : sel;
  if (box) {
    const x = box.x * factor,
      y = box.y * factor,
      width = box.w * factor,
      height = box.h * factor;
    g.beginPath();
    g.rect(0, 0, w, h);
    g.rect(x, y, width, height);
    g.fillStyle = "#17284562";
    g.fill("evenodd");
    g.strokeStyle = "#2057e6";
    g.lineWidth = 1.8;
    g.strokeRect(x, y, width, height);
  }
  if (hit && !marquee && $("overlay").checked) {
    const map = (v) => Scan.xy(hit.box, ...v).map((x) => (x + 0.5) * factor);
    for (const edge of hit.plan.edges) {
      const p = map(edge.a),
        q = map(edge.b);
      g.beginPath();
      g.moveTo(...p);
      g.lineTo(...q);
      g.setLineDash(edge.fold ? [5, 3] : []);
      g.strokeStyle = edge.fold ? "#1b59ec" : "#008c7b";
      g.lineWidth = edge.fold ? 1.6 : 2.1;
      g.stroke();
    }
    if (showIds) {
      g.font = "bold 12px Arial";
      g.textAlign = "center";
      g.textBaseline = "middle";
      for (const f of hit.plan.faces) {
        const c = map(Nets.mul(f.uv.reduce(Nets.add), 1 / f.uv.length));
        g.fillStyle = "#2454d9";
        g.beginPath();
        g.arc(...c, 9, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "white";
        g.fillText(String(f.id + 1), ...c);
      }
    }
  }
}
function refreshEditor() {
  if (!pending) return;
  const { hit, kind } = pending;
  $("result").classList.toggle("fail", !hit);
  $("result").textContent = hit
    ? hit.manual
      ? "手动匹配，请核对绿色轮廓"
      : "已识别 " + hit.plan.name + "，共 " + hit.plan.faces.length + " 个面。"
    : "未识别。请框紧展开图，或指定形状后匹配布局。";
  $("apply").disabled = !hit;
  $("variants").hidden = !kind;
  $("prevPlan").hidden = $("nextPlan").hidden = !proposals || proposals.length < 2;
  $("which").textContent = proposals ? position + 1 + " / " + proposals.length : "";
  drawEditor();
}
function openEditor(data) {
  pending = { ...data };
  marquee = null;
  proposals = null;
  position = 0;
  $("kind").value = data.kind || "";
  $("raw").checked = !!data.raw;
  $("overlay").checked = true;
  dialog.showModal();
  refreshEditor();
}
function rescan() {
  if (!pending) return;
  proposals = null;
  pending.kind = $("kind").value;
  pending.hit = Scan.detect(pending.ctx, pending.sel, pending.kind);
  $("overlay").checked = true;
  refreshEditor();
}
function localPoint(e) {
  const r = original.getBoundingClientRect();
  return [
    clamp((e.clientX - r.x) / r.width) * pending.ctx.w,
    clamp((e.clientY - r.y) / r.height) * pending.ctx.h,
  ];
}
original.addEventListener("pointerdown", (e) => {
  if (marquee || e.button !== 0) return;
  original.setPointerCapture(e.pointerId);
  const [x, y] = localPoint(e);
  marquee = { id: e.pointerId, x, y, box: null };
});
function updateBox(e) {
  if (!marquee || !pending || marquee.id !== e.pointerId) return;
  const [x, y] = localPoint(e),
    a = marquee.x,
    b = marquee.y;
  marquee.box = { x: Math.min(a, x), y: Math.min(b, y), w: Math.abs(a - x), h: Math.abs(b - y) };
  drawEditor();
}
original.addEventListener("pointermove", updateBox);
original.addEventListener("pointerup", (e) => {
  if (!marquee || marquee.id !== e.pointerId) return;
  updateBox(e);
  const box = marquee.box;
  marquee = null;
  if (box.w >= 16 && box.h >= 16) {
    pending.sel = box;
    rescan();
  } else drawEditor();
});
original.addEventListener("pointercancel", () => {
  marquee = null;
  drawEditor();
});
$("kind").addEventListener("change", rescan);
$("overlay").addEventListener("change", drawEditor);
$("all").addEventListener("click", () => {
  pending.sel = null;
  $("kind").value = "";
  rescan();
});
$("rotate").addEventListener("click", () => {
  const { sel, canvas } = pending;
  if (sel) pending.sel = { x: sel.y, y: canvas.width - sel.x - sel.w, w: sel.h, h: sel.w };
  pending.canvas = raster(canvas, true);
  pending.ctx = contextFor(pending.canvas);
  rescan();
});
function chooseVariant(offset) {
  if (!pending) return;
  if (!proposals || offset === 0) {
    const { ctx, sel } = pending;
    const box = Scan.manualBox(sel || { x: 0, y: 0, w: ctx.w, h: ctx.h });
    const list = Scan.bank($("kind").value),
      seen = new Set();
    proposals = list
      .map((plan) => {
        const score = Scan.evaluate(ctx, box, plan, 2);
        return {
          plan,
          box,
          manual: true,
          score: score - 0.16 * Math.abs(Math.log((plan.ratio * box.h) / box.w)),
        };
      })
      .sort((a, b) => b.score - a.score)
      .filter((p) => {
        const { plan: n } = p;
        const key = n.meta.cells
          ? n.meta.cells.join(";")
          : n.kind === "frustum"
            ? n.turn + "-" + Math.round(n.meta.r * 5)
            : n.kind === "prism"
              ? [n.meta.a, n.meta.b, n.turn].join("-")
              : n.kind === "pyramid"
                ? n.meta.s
                : n;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    position = 0;
  } else position = (position + offset + proposals.length) % proposals.length;
  pending.hit = proposals[position];
  $("overlay").checked = true;
  refreshEditor();
}
$("choose").addEventListener("click", () => chooseVariant(0));
$("prevPlan").addEventListener("click", () => chooseVariant(-1));
$("nextPlan").addEventListener("click", () => chooseVariant(1));
$("showQuestion").addEventListener("click", () => {
  if (!current) return;
  pause();
  update();
  openEditor(current);
});
$("apply").addEventListener("click", () => {
  if (!pending?.hit) return;
  const draft = { ...pending, raw: $("raw").checked };
  dialog.close();
  acceptModel(draft, true);
});
$("close").addEventListener("click", () => dialog.close());
$("cancel").addEventListener("click", () => dialog.close());
dialog.addEventListener("close", () => {
  if (dialog.open) return;
  pending = null;
  marquee = null;
  proposals = null;
  if (current)
    status(
      (current.demo ? "内置示例" : current.hit.manual ? "已按所选布局折叠" : "已识别") +
        " · " +
        current.hit.plan.name +
        " · " +
        current.hit.plan.faces.length +
        " 个面" +
        (current.raw ? " · 原样贴图" : ""),
    );
});
for (const d of [dialog, $("info")])
  d.addEventListener("click", (e) => {
    const b = d.getBoundingClientRect();
    if (
      e.target === d &&
      (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
    )
      d.close();
  });
const observer = new ResizeObserver(resize);
observer.observe($("stage"));
observer.observe(steps[0].querySelector("canvas"));
window.addEventListener("resize", resize);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    pause();
    update();
  }
});
resize();
loadPhoto(photos.frustum, true, false);
