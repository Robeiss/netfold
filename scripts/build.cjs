// Bundle a complete offline page. The browser never needs a server or a CDN.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");
const modules = (files) => files.map((file) => read("src/" + file + ".js").trimEnd()).join("\n\n");
const samples = {};
for (const key of ["frustum", "cube", "box", "prism", "pyramid", "tetra", "octa"]) {
  const bytes = fs.readFileSync(path.join(root, "examples", key + ".png"));
  samples[key] = "data:image/png;base64," + bytes.toString("base64");
}
const script = [
  '"use strict";',
  modules(["nets", "detect", "texture", "camera"]),
  "(() => {",
  "const photos = " + JSON.stringify(samples) + ";",
  modules(["painter", "controls", "upload"]),
  "})();",
].join("\n");
new vm.Script(script);
const html = read("src/page.html")
  .replace("<!-- NETFOLD_CSS -->", () => "<style>\n" + read("src/style.css") + "</style>")
  .replace("<!-- NETFOLD_JS -->", () => "<script>\n" + script + "\n</script>");
if (!html.includes("<script>") || !html.includes("<style>") || html.includes("<!-- NETFOLD_")) {
  throw new Error("Missing or duplicate template slots");
}
fs.writeFileSync(path.join(root, "index.html"), html);
console.log("Built index.html (" + Buffer.byteLength(html) + " bytes)");
