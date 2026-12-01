// 포스터 빌드: node poster/build.js  → 원스탑서비스-포스터.html / .pdf / .png
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, ".."), P = (...a) => path.join(ROOT, ...a);
let tpl = fs.readFileSync(path.join(__dirname, "template.html"), "utf8");
const emblem = "data:image/png;base64," + fs.readFileSync(P("public", "emblem.png")).toString("base64");
const qr = "data:image/svg+xml;utf8," + encodeURIComponent(fs.readFileSync(P("presentation", "assets", "qr-demo.svg"), "utf8"));
const fontDir = P("public", "fonts"), css = fs.readFileSync(path.join(fontDir, "noto-sans-kr.css"), "utf8");
const used = new Set(); for (const ch of tpl) used.add(ch.codePointAt(0));
const hit = (range) => range.split(",").some((r) => {
  const m = r.trim().match(/^U\+([0-9a-f?]+)(?:-([0-9a-f]+))?$/i); if (!m) return false;
  let lo, hi; if (m[1].includes("?")) { lo = parseInt(m[1].replace(/\?/g, "0"), 16); hi = parseInt(m[1].replace(/\?/g, "f"), 16); } else { lo = parseInt(m[1], 16); hi = m[2] ? parseInt(m[2], 16) : lo; }
  for (const c of used) if (c >= lo && c <= hi) return true; return false; });
let fontCss = "";
for (const b of css.match(/@font-face\s*{[^}]*}/g) || []) {
  const f = (b.match(/url\(\.\/noto-sans-kr\/([^)]+)\)/) || [])[1], rg = (b.match(/unicode-range:\s*([^;]+);/) || [])[1];
  if (!f || !rg || !hit(rg)) continue;
  fontCss += b.replace(/url\(\.\/noto-sans-kr\/[^)]+\)/, `url(data:font/woff2;base64,${fs.readFileSync(path.join(fontDir, "noto-sans-kr", f)).toString("base64")})`) + "\n";
}
tpl = tpl.replace("{{FONT_CSS}}", () => fontCss).replace("{{EMBLEM}}", emblem).replace("{{QR}}", qr);
const html = P("원스탑서비스-포스터.html"); fs.writeFileSync(html, tpl);
(async () => {
  const { chromium } = require("playwright");
  const br = await chromium.launch(), pg = await br.newPage({ viewport: { width: 1123, height: 1587 }, deviceScaleFactor: 2 });
  await pg.goto("file://" + html); await pg.evaluate(() => document.fonts.ready);
  const over = await pg.evaluate(() => { const p = document.querySelector(".poster"), f = document.querySelector("footer").getBoundingClientRect(); return { ph: p.getBoundingClientRect().height, fb: f.bottom, pb: p.getBoundingClientRect().bottom, sh: document.querySelector("main").scrollHeight, mh: document.querySelector("main").clientHeight }; });
  console.log("layout", JSON.stringify(over));
  await pg.pdf({ path: P("원스탑서비스-포스터.pdf"), width: "297mm", height: "420mm", printBackground: true });
  await pg.screenshot({ path: P("원스탑서비스-포스터.png"), clip: { x: 0, y: 0, width: 1123, height: 1587 } });
  await br.close();
})();
