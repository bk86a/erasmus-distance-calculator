#!/usr/bin/env node
// Assemble dist/custom.js (Webtools wcloud map widget) from src/. Node 18+, no dependencies.
const fs = require("fs"), path = require("path");
const root = __dirname, src = path.join(root, "src"), dist = path.join(root, "dist");
fs.mkdirSync(dist, { recursive: true });
const body = ["countries.js", "extra.js", "i18n.js", "core.js", "ui.js"]
  .map((f) => fs.readFileSync(path.join(src, f), "utf8")).join("\n");
const js = "(function () {\n" + body + '\n$wt.map.render({ map: { center: [48, 9], zoom: 4, maxZoom: 18, background: ["osmec"] } })'
  + ".ready(function (map) { initCalculator(map); });\n})();\n";
fs.writeFileSync(path.join(dist, "custom.js"), js);
fs.copyFileSync(path.join(src, "calc.css"), path.join(dist, "calc.css"));
fs.writeFileSync(path.join(dist, "uec.json"), '{\n  "service": "map",\n  "version": "3.0",\n  "path": "{widget_path}",\n  "custom": ["{widget_path}/custom.js", "{widget_path}/calc.css"]\n}\n');
console.log("dist/custom.js", Buffer.byteLength(js), "bytes");
