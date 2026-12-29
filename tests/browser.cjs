const fs = require("node:fs"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url"),
  { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  sharp = require("sharp");
const root = path.resolve(__dirname, "..");
const temp = path.join(root, "test-results");
fs.mkdirSync(temp, { recursive: true });
process.chdir(temp);
const example = (name) => path.join(root, "examples", name + ".png");
const url = pathToFileURL(path.join(root, "index.html")).href;
const source = example("frustum");
const errors = [],
  requests = [];
function watch(p) {
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  p.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  p.on("request", (r) => {
    if (!/^(data:|file:|blob:)/.test(r.url())) requests.push(r.url());
  });
  p.setDefaultTimeout(6000);
}
async function run() {
  const b = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || undefined,
    headless: true,
  });
  try {
    const p = await b.newPage({ viewport: { width: 1366, height: 768 }, offline: true });
    watch(p);
    const status = () => p.textContent("#status");
    const wait = async (text) =>
      p.waitForFunction((v) => document.getElementById("status").textContent.includes(v), text);
    const seek = (n) =>
      p.locator("#time").evaluate((t, v) => {
        t.value = v;
        t.dispatchEvent(new Event("input"));
      }, n);
    // Compare the rendered pixels, independent of the browser's PNG encoder.
    const state = async () => {
      const image = await p.locator("#scene").evaluate((c) => c.toDataURL().split(",")[1]);
      return sharp(Buffer.from(image, "base64")).ensureAlpha().raw().toBuffer();
    };
    function difference(a, b) {
      assert.equal(a.length, b.length);
      let total = 0;
      for (let i = 0; i < a.length; i++) total += Math.abs(a[i] - b[i]);
      return total / a.length;
    }
    const rect = async (x1, y1, x2, y2) => {
      const r = await p.locator("#source").boundingBox();
      await p.mouse.move(r.x + r.width * x1, r.y + r.height * y1);
      await p.mouse.down();
      await p.mouse.move(r.x + r.width * x2, r.y + r.height * y2, { steps: 12 });
      await p.mouse.up();
    };
    const dispatch = async (file, type) =>
      p.evaluate(
        ({ base, type }) => {
          const data = new DataTransfer();
          data.items.add(
            new File([Uint8Array.from(atob(base), (x) => x.charCodeAt(0))], "image.png", {
              type: "image/png",
            }),
          );
          window.dispatchEvent(
            type === "drop"
              ? new DragEvent(type, { dataTransfer: data, cancelable: true })
              : new ClipboardEvent(type, { clipboardData: data, cancelable: true }),
          );
        },
        { base: fs.readFileSync(file).toString("base64"), type },
      );
    await p.goto(url);
    await wait("内置示例 · 四棱台");
    await p.screenshot({ path: "start.png" });
    const start = Date.now();
    await p.locator("#file").setInputFiles(source);
    await wait("已识别 · 四棱台");
    await p.waitForFunction(() => parseInt(document.getElementById("time").value) > 12);
    console.log("time to first motion", Date.now() - start, "ms", await status());
    await p.click("#play");
    const value = await p.inputValue("#time");
    await p.waitForTimeout(100);
    assert.equal(await p.inputValue("#time"), value);
    await p.click("#showQuestion");
    await rect(0.06, 0.06, 0.94, 0.94);
    assert.match(await p.textContent("#result"), /已识别 四棱台/);
    await p.click("#raw");
    await p.click("#apply");
    await wait("原样贴图");
    await seek(0);
    await p.screenshot({ path: "clip.png" });
    await p.click("#ids");
    assert.equal(await p.getAttribute("#ids", "aria-pressed"), "true");
    await p.click("#ids");
    await p.click("#showQuestion");
    await p.click("#rotate");
    assert.match(await p.textContent("#result"), /四棱台/);
    await p.click("#cancel");
    await dispatch(example("cube"), "paste");
    await wait("已识别 · 正方体");
    await seek(1000);
    await p.mouse.move(0, 0);
    await p.waitForTimeout(200);
    await p.screenshot({ path: "preview.png" });
    await seek(780);
    const old = await state(),
      r = await p.locator("#scene").boundingBox();
    await p.mouse.move(r.x + 200, r.y + 130);
    await p.mouse.down();
    await p.mouse.move(r.x + 320, r.y + 250, { steps: 12 });
    await p.mouse.up();
    const turnDelta = difference(old, await state());
    assert(turnDelta > 2, "Dragging must rotate the model");
    await p.click("#reset");
    await p.waitForTimeout(600);
    const resetDelta = difference(old, await state());
    console.log({ turnDelta, resetDelta });
    assert(resetDelta < 0.1, "Reset should restore the starting view");
    await p.click("#full");
    await p.waitForFunction(() => document.fullscreenElement || document.querySelector(".enlarge"));
    await p.click("#full");
    await p.waitForFunction(() => !document.fullscreenElement && !document.querySelector(".enlarge"));
    await dispatch(example("octa"), "drop");
    await wait("已识别 · 正八面体");
    await p.locator("#file").setInputFiles({
      name: "blank.png",
      mimeType: "image/png",
      buffer: await sharp({ create: { width: 400, height: 280, channels: 3, background: "white" } })
        .png()
        .toBuffer(),
    });
    await p.waitForSelector("#question[open]");
    assert(await p.locator("#apply").isDisabled());
    await p.selectOption("#kind", "cube");
    await p.click("#choose");
    await p.click("#nextPlan");
    assert.equal(await p.textContent("#which"), "2 / 64");
    await p.click("#cancel");
    await wait("已识别 · 正八面体");
    console.log(
      "crop, raw photo, rotate, cancel, ids, paste/drop events, drag, reset, fullscreen and invalid upload OK",
    );
    for (const [key, name] of Object.entries({
      cube: "正方体",
      box: "长方体",
      pyramid: "四棱锥",
      prism: "三棱柱",
      octa: "正八面体",
      tetra: "正四面体",
      frustum: "四棱台",
    })) {
      await p.selectOption("#samples", key);
      await wait("内置示例 · " + name);
      await seek(1000);
      if (key === "tetra" || key === "prism")
        await p.locator("#stage").screenshot({ path: key + "-finished.png" });
    }
    await p.click("#rewind");
    await p.selectOption("#speed", "2");
    await p.click("#play");
    await p.waitForFunction(() => document.querySelector("#time").value === "1000");
    assert.equal(await p.getAttribute("#play", "aria-label"), "重新播放");
    await p.locator(".step").first().click();
    await p.waitForFunction(() => document.querySelector("#time").value === "0");
    console.log("7 demo images, full playback, replay state, direct step OK");
    for (const [width, height] of [
      [320, 568],
      [360, 740],
      [375, 667],
      [390, 844],
      [430, 932],
      [620, 900],
      [768, 1024],
      [844, 390],
      [951, 740],
      [1024, 768],
      [1280, 720],
      [1366, 768],
      [1536, 864],
      [1920, 1080],
    ]) {
      await p.setViewportSize({ width, height });
      await p.waitForTimeout(60);
      const sizes = await p.evaluate(() => [
        document.documentElement.scrollWidth,
        document.querySelector(".control").getBoundingClientRect().bottom,
        document.getElementById("time").clientWidth,
        document.querySelector("#scene").width,
      ]);
      assert(
        sizes[0] <= width && sizes[1] <= height + 3 && sizes[2] >= 20 && sizes[3] >= 200,
        JSON.stringify({ width, height, sizes }),
      );
    }
    console.log("14 viewport sizes passed");
    const mobile = await b.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
      offline: true,
    });
    watch(mobile);
    await mobile.goto(url);
    await mobile.waitForFunction(() =>
      document.querySelector("#status").textContent.includes("内置示例"),
    );
    await mobile.locator("#file").setInputFiles(example("cube"));
    await mobile.waitForFunction(() =>
      document.querySelector("#status").textContent.includes("正方体"),
    );
    await mobile.tap("#play");
    await mobile.tap("#showQuestion");
    await mobile.tap("#apply");
    await mobile.tap("#rewind");
    assert.equal(await mobile.inputValue("#time"), "0");
    console.log("touch simulation", await mobile.textContent("#status"), { errors, requests });
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
  } finally {
    await b.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
