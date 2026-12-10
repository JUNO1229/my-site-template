"use strict";
/* 발표자료 PDF 만들기 — 발표자료(원스탑서비스-발표자료.html)를 슬라이드마다 끝까지 진행시킨 모습으로 찍어 한 쪽씩 PDF 로 냅니다.

     node presentation/build.js        (먼저 발표자료를 최신으로)
     node presentation/pdf.js          → 원스탑서비스-발표자료.pdf

   · 항목은 모두 나타난 상태, 시연 슬라이드는 단계를 끝까지 실행한 화면입니다.
   · 부록 A 의 질문은 답을 펼쳐 둡니다.
   · 개발용입니다(playwright 필요). 병원 PC 에는 필요 없습니다. */
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "원스탑서비스-발표자료.html");
const OUT = path.join(ROOT, "원스탑서비스-발표자료.pdf");

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1.5 });
  const errs = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  await page.goto("file://" + SRC);
  await page.waitForTimeout(1200);
  const info = await page.evaluate(() => ({ n: slides.length, main: mainTotal, titles: slides.map((s) => s.dataset.title) }));

  const shots = [];
  for (let i = 0; i < info.n; i++) {
    // 슬라이드로 가서, 실제 발표와 같이 → 를 끝까지 누른다 (시연 단계도 그대로 실행됨)
    await page.evaluate(async (i) => {
      go(i, 1);
      await sleep(900);
      while (frag < maxF(slides[i])) await next();
      if (slides[i].dataset.title.startsWith("부록 A")) $$("[data-a]", slides[i]).forEach((a) => { a.style.display = "block"; });
    }, i);
    await page.waitForTimeout(1600);               // 나타나는 움직임과 숫자 올라가기가 끝나도록
    const buf = await page.locator("#stage").screenshot({ type: "jpeg", quality: 92 });
    shots.push(buf.toString("base64"));
    console.log(`  ${String(i + 1).padStart(2)}/${info.n}  ${info.titles[i]}`);
  }

  // 사진을 한 쪽씩 PDF 로 묶는다 (한 쪽 = 1920×1080)
  const doc = await browser.newPage();
  await doc.setContent(`<!doctype html><meta charset="utf-8"><style>
    @page{size:1920px 1080px;margin:0}html,body{margin:0;background:#fff}
    img{display:block;width:1920px;height:1080px;page-break-after:always;break-after:page}
    img:last-child{page-break-after:auto;break-after:auto}</style>
    ${shots.map((b) => `<img src="data:image/jpeg;base64,${b}">`).join("")}`);
  await doc.pdf({ path: OUT, width: "1920px", height: "1080px", printBackground: true, preferCSSPageSize: true });
  await browser.close();
  const kb = Math.round(fs.statSync(OUT).size / 1024);
  console.log(`\n발표자료 PDF 를 만들었습니다 → 원스탑서비스-발표자료.pdf  (${info.n}쪽 · ${kb >= 1024 ? (kb / 1024).toFixed(1) + "MB" : kb + "KB"})`);
  if (errs.length) { console.error("화면 오류:", errs); process.exit(1); }
})();
