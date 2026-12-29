function updateButtons() {
  const run = playing || !!seeking;
  const icon = run ? "pause" : t >= 1 ? "reset" : "play";
  const text = run ? "暂停" : t >= 1 ? "重播" : t > 0 ? "继续" : "播放";
  const label = run ? "暂停折叠" : t >= 1 ? "重新播放" : text + "折叠";
  if ($("play").getAttribute("aria-label") !== label) {
    $("play").setAttribute("aria-label", label);
    $("play")
      .querySelector("use")
      .setAttribute("href", "#i-" + icon);
    $("playText").innerHTML =
      text + '<span class="wide">' + (t >= 1 && !run ? "动画" : "折叠") + "</span>";
  }
}
function request() {
  if (!frame) {
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
}
function tick(now) {
  frame = 0;
  const elapsed = Math.max(0, Math.min(now - last, 90));
  last = now;
  if (seeking) {
    const jump = seeking;
    jump.age += elapsed;
    const s = clamp(jump.age / jump.duration);
    t = jump.from + (stops[jump.index] - jump.from) * smooth(s);
    if (s >= 1) {
      t = stops[jump.index];
      seeking = null;
    }
  } else if (playing) {
    t = clamp(t + (elapsed * speed) / duration);
    if (t >= 1) playing = false;
  }
  if (easingView) {
    easingView.age += elapsed;
    const s = clamp(easingView.age / 360);
    extra = Paper.unwind(easingView.from, smooth(s));
    if (s === 1) {
      extra = Paper.identity;
      easingView = null;
    }
  }
  update();
  if (playing || seeking || easingView) frame = requestAnimationFrame(tick);
}
function pause() {
  playing = false;
  seeking = null;
  easingView = null;
  if (frame) {
    cancelAnimationFrame(frame);
    frame = 0;
  }
}
function resetView() {
  if (Math.abs(extra[0]) > 0.9999999 || reduced.matches) {
    extra = Paper.identity;
    easingView = null;
    update();
    return;
  }
  easingView = { from: extra, age: 0 };
  request();
}
function jumpTo(index) {
  pause();
  const dist = Math.abs(t - stops[index]);
  if (reduced.matches || dist < 0.002) {
    t = stops[index];
    extra = Paper.identity;
  } else {
    seeking = { index, from: t, age: 0, duration: Math.min(2100, 360 + dist * 1950) };
    resetView();
    request();
  }
  update();
}
function toggle() {
  if (!current) return;
  if (playing || seeking) {
    pause();
    update();
    return;
  }
  if (t >= 1) {
    t = 0;
    extra = Paper.identity;
  }
  playing = true;
  resetView();
  update();
  request();
}
$("play").addEventListener("click", toggle);
$("reset").addEventListener("click", resetView);
$("rewind").addEventListener("click", () => {
  pause();
  t = 0;
  extra = Paper.identity;
  update();
});
$("time").addEventListener("pointerdown", () => {
  pause();
  update();
});
$("time").addEventListener("input", (event) => {
  pause();
  t = event.target.valueAsNumber / 1000;
  update();
});
$("speed").addEventListener("change", (e) => {
  speed = Number(e.target.value);
});
steps.forEach((button, i) => button.addEventListener("click", () => jumpTo(i)));

scene.addEventListener("pointerdown", (e) => {
  if (dragging || e.button !== 0) return;
  dragging = { id: e.pointerId, x: e.clientX, y: e.clientY };
  scene.setPointerCapture(e.pointerId);
  scene.classList.add("grabbing");
  pause();
  update();
});
scene.addEventListener("pointermove", (e) => {
  if (!dragging || dragging.id !== e.pointerId) return;
  const factor = 3.5 / Math.max(200, Math.min(width, height));
  const dx = e.clientX - dragging.x,
    dy = e.clientY - dragging.y;
  extra = Paper.drag(extra, dx * factor, dy * factor);
  dragging.x = e.clientX;
  dragging.y = e.clientY;
  update();
});
function finishDrag(e) {
  if (dragging && dragging.id === e.pointerId) {
    dragging = null;
    scene.classList.remove("grabbing");
    update();
  }
}
for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
  scene.addEventListener(event, finishDrag);
scene.addEventListener("keydown", (e) => {
  const move = {
    ArrowRight: [0.13, 0],
    ArrowLeft: [-0.13, 0],
    ArrowUp: [0, -0.13],
    ArrowDown: [0, 0.13],
  }[e.key];
  if (move) {
    e.preventDefault();
    pause();
    extra = Paper.drag(extra, ...move);
    update();
  }
});
function fullState() {
  const full = !!document.fullscreenElement || player.classList.contains("enlarge");
  $("full").title = full ? "退出全屏" : "全屏";
  $("full").setAttribute("aria-label", $("full").title);
  $("full")
    .querySelector("use")
    .setAttribute("href", full ? "#i-shrink" : "#i-full");
  document.body.style.overflow = full ? "hidden" : "";
  resize();
}
$("full").addEventListener("click", async () => {
  if (document.fullscreenElement) {
    await document.exitFullscreen();
    return;
  }
  if (player.classList.contains("enlarge")) {
    player.classList.remove("enlarge");
    fullState();
    return;
  }
  try {
    await player.requestFullscreen();
  } catch (err) {
    player.classList.add("enlarge");
    fullState();
  }
});
document.addEventListener("fullscreenchange", fullState);
document.addEventListener("keydown", (e) => {
  if (!current || dialog.open || $("info").open || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === "Space" && !e.target.closest("button,select,input")) {
    e.preventDefault();
    if (!e.repeat) toggle();
  }
  if (e.key === "Escape" && player.classList.contains("enlarge")) {
    player.classList.remove("enlarge");
    fullState();
  }
});
