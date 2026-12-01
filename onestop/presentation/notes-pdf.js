"use strict";
/* 발표 대본 PDF 만들기 — 발표자료(원스탑서비스-발표자료.html) 안의 슬라이드별 대본을 모아 PDF 로 냅니다.

     node presentation/build.js        (먼저 발표자료를 최신으로)
     node presentation/notes-pdf.js    → 원스탑서비스-발표대본.pdf

   개발용입니다(playwright 필요). 병원 PC 에는 필요 없습니다. */
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "원스탑서비스-발표자료.html");
const OUT = path.join(ROOT, "원스탑서비스-발표대본.pdf");

(async () => {
  const html = fs.readFileSync(SRC, "utf8");
  // 발표자료에 담긴 글꼴(@font-face)을 그대로 재사용
  const fontCss = html.slice(html.indexOf("<style>") + 7, html.indexOf(":root{"));
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto("file://" + SRC);
  await page.waitForTimeout(800);
  const data = await page.evaluate(() => {
    const clean = (h) => h.replace(/\s+/g, " ").trim();
    return {
      main: mainTotal,
      slides: slides.map((s, i) => ({
        n: i + 1, id: s.dataset.id, title: s.dataset.title, sec: s.dataset.sec, time: +s.dataset.time,
        demo: s.hasAttribute("data-demo"), mf: maxF(s), last: i === slides.length - 1,
        // 대본 문단: 하나가 → 한 번. 낭독 분량은 소제목·→ 표시를 뺀 글자로 센다
        paras: [...s.querySelectorAll(".notes p")].map((p) => {
          const c = p.cloneNode(true); c.querySelectorAll(".cue,.sc").forEach((e) => e.remove());
          return { nx: p.classList.contains("nx"), cue: !!p.querySelector(".cue"), html: p.innerHTML, text: c.textContent };
        }),
        steps: [...s.querySelectorAll(".step")].map((e) => [clean(e.querySelector("h4").textContent), clean(e.querySelector("p").textContent)]),
        qa: [...s.querySelectorAll("[data-qa]")].map((q) => [clean(q.querySelector("h3").textContent), clean(q.querySelector("[data-a]").innerHTML)]),
      })),
    };
  });

  // → 횟수 검증: 화면에서 눌러야 하는 횟수(항목 수 + 다음 슬라이드)와 대본의 → 개수가 같아야 합니다
  const syll = (t) => (t.match(/[가-힣]/g) || []).length + (t.match(/\d/g) || []).length + 0.5 * (t.match(/[A-Za-z]/g) || []).length;
  let bad = 0;
  for (const s of data.slides) {
    s.presses = s.mf + (s.last ? 0 : 1);
    s.cues = s.paras.filter((p) => p.cue).length;
    s.read = Math.round(s.paras.filter((p) => !p.nx).reduce((a, p) => a + syll(p.text), 0) / 5.0);
    if (s.cues !== s.presses) { bad++; console.error(`✗ ${s.n}. ${s.title}: 눌러야 하는 횟수 ${s.presses}번인데 대본의 → 는 ${s.cues}개`); }
  }
  if (bad) { await browser.close(); process.exit(1); }
  const mmss = (sec) => `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
  let cum = 0;
  const rows = data.slides.slice(0, data.main).map((s) => { cum += s.time; return `<tr><td>${s.n}</td><td>${s.title}</td><td>${s.presses}</td><td>약 ${s.read}초</td><td>${s.time}초</td><td>${mmss(cum)}</td></tr>`; }).join("");
  const total = cum;

  const body = data.slides.map((s) => {
    const appendix = s.n > data.main;
    const steps = s.steps.length ? `<div class="steps"><b>시연 단계</b> (→ 키를 누를 때마다 자동 진행)<ol>${s.steps.map(([h, p]) => `<li><b>${h}</b> — ${p}</li>`).join("")}</ol></div>` : "";
    const qa = s.qa.length ? `<div class="qa">${s.qa.map(([q, a]) => `<div class="q"><b>${q}</b><p>${a}</p></div>`).join("")}</div>` : "";
    const paras = s.paras.map((p) => `<p class="${p.nx ? "nx" : ""}">${p.html}</p>`).join("");
    return `<section class="sl ${appendix ? "ap" : ""}">
      <div class="hd"><span class="no">${appendix ? "부록" : `${s.n}/${data.main}`}</span><h2>${s.title}</h2>${s.time ? `<span class="tm">→ ${s.presses}번 · 낭독 약 ${s.read}초 / 목표 ${s.time}초</span>` : `<span class="tm">→ ${s.presses}번</span>`}</div>
      ${s.sec ? `<div class="sec">${s.sec}</div>` : ""}
      <div class="nt">${paras || "<i>(대본 없음)</i>"}</div>${steps}${qa}</section>`;
  }).join("");

  const doc = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>
${fontCss}
@page{size:A4;margin:16mm 15mm 18mm}
*{box-sizing:border-box}
body{font-family:'Noto Sans KR','Malgun Gothic',sans-serif;color:#1F1D2B;font-size:11.5pt;line-height:1.75;word-break:keep-all}
b{font-weight:600}
h1{font-size:23pt;font-weight:600;line-height:1.28;margin:0 0 2pt}
h1 em{font-style:normal;color:#6E4FA8}
.sub{color:#6E6E82;font-size:12pt;margin-bottom:14pt}
.info{display:flex;gap:10pt;margin:8pt 0 8pt}
.info div{flex:1;background:#ECE6F6;border-radius:8pt;padding:8pt 12pt;font-size:10.5pt;line-height:1.5}
.info b{display:block;color:#6E4FA8;font-size:9pt;letter-spacing:.04em}
h3.t{font-size:12pt;font-weight:600;margin:10pt 0 4pt;color:#6E4FA8}
table{width:100%;border-collapse:collapse;font-size:9pt}
th{background:#6E4FA8;color:#fff;font-weight:600;text-align:left;padding:3.5pt 8pt}
td{padding:2.2pt 7pt;border-bottom:.5pt solid #ddd;line-height:1.4}
tr:nth-child(even) td{background:#F6F4FB}
td:first-child,td:nth-child(n+3){white-space:nowrap}
td:nth-child(3),th:nth-child(3){text-align:center}
tfoot td{font-weight:600;background:#ECE6F6!important}
.keys{font-size:9.5pt;line-height:1.75;color:#444}
.keys kbd{display:inline-block;min-width:22pt;text-align:center;padding:0 5pt;border:.6pt solid #B9A2DA;border-radius:4pt;background:#F6F4FB;font-family:inherit;font-size:9pt;margin-right:4pt}
.sl{break-inside:avoid;margin:0 0 12pt;border:.7pt solid #D9D0EC;border-radius:10pt;padding:10pt 14pt 11pt;background:#fff}
.sl.ap{background:#FAF9FD}
.hd{display:flex;align-items:center;gap:9pt}
.no{background:linear-gradient(135deg,#8E6BBF,#6E4FA8);color:#fff;border-radius:6pt;padding:1pt 8pt;font-size:9.5pt;font-weight:600;white-space:nowrap}
h2{font-size:13.5pt;font-weight:600;margin:0;flex:1}
.tm{font-size:9.5pt;color:#6E4FA8;font-weight:600;white-space:nowrap}
.sec{font-size:9pt;color:#8a8a9c;margin:1pt 0 0}
.nt{margin-top:7pt;font-size:11.5pt}
.nt b{color:#6E4FA8}
.nt p{margin:0 0 5pt}
.nt p.nx{font-size:9.5pt;color:#8a8a9c;margin-bottom:0}
.cue{display:inline-block;min-width:20pt;text-align:center;background:#6E4FA8;color:#fff;border-radius:5pt;padding:0 6pt;margin-right:5pt;font-weight:600;font-size:10.5pt}
.sc{font-style:normal;font-size:8.5pt;color:#8E6BBF;margin-right:5pt;font-weight:600}
.legend{margin-top:8pt;font-size:9.5pt;line-height:1.7;color:#444;background:#F6F4FB;border-radius:7pt;padding:7pt 12pt}
.steps{margin-top:8pt;background:#F6F4FB;border-radius:7pt;padding:6pt 12pt;font-size:10pt;line-height:1.6}
.steps ol{margin:3pt 0 0 14pt;padding:0}
.qa .q{margin-top:7pt;padding-top:6pt;border-top:.5pt dashed #ccc}
.qa .q p{margin:2pt 0 0;font-size:10.5pt}
.cover{break-after:page}
</style></head><body>
<div class="cover">
  <h1>직원 자원봉사모집<br><em>원스탑 서비스</em> — 발표 대본</h1>
  <div class="sub">2026 AI 실무활용 경진대회 · 예선전 · 효사랑가족요양병원 사회사업실</div>
  <div class="info">
    <div><b>발표 순서</b>2번 · 1번팀</div>
    <div><b>시간</b>발표 10분 + Q&amp;A 5분<br>(09:45–09:55 / 09:55–10:00)</div>
    <div><b>멘토</b>코어솔루션 전준호 팀장</div>
  </div>
  <h3 class="t">슬라이드별 시간 배분 (본 발표 ${data.main}장)</h3>
  <table><thead><tr><th>#</th><th>슬라이드</th><th>→</th><th>낭독</th><th>목표</th><th>누적</th></tr></thead><tbody>${rows}</tbody>
    <tfoot><tr><td></td><td>합계</td><td>${data.slides.slice(0, data.main).reduce((a, s) => a + s.presses, 0)}</td><td>약 ${data.slides.slice(0, data.main).reduce((a, s) => a + s.read, 0)}초</td><td>${total}초</td><td>${mmss(total)}</td></tr></tfoot></table>
  <div class="legend"><span class="cue">→</span> 는 <b>키보드 → (또는 Space)를 누르는 때</b>입니다. 같은 줄의 <span class="sc">작은 보라 글씨</span>는 그때 화면에 나타나는 것이고,
    <span class="cue">→</span> 가 없는 첫 문단은 슬라이드가 나타난 직후에 말하는 도입입니다. 맨 아래 <span class="cue">→</span> 는 다음 슬라이드로 넘어가는 시점입니다.
    표의 <b>→</b> 열은 그 슬라이드에서 누르는 횟수, <b>낭독</b>은 대본을 읽는 데 걸리는 예상 시간(1초에 약 5음절)입니다.</div>
  <h3 class="t">발표자료 단축키</h3>
  <div class="keys"><kbd>→</kbd><kbd>Space</kbd> 다음 (항목 · 시연 단계 → 다음 슬라이드) &nbsp; <kbd>←</kbd> 이전<br>
    <kbd>N</kbd> 대본 보기 &nbsp; <kbd>T</kbd> 10분 타이머 &nbsp; <kbd>G</kbd> 슬라이드 목록 &nbsp; <kbd>F</kbd> 전체화면<br>
    <kbd>R</kbd> 시연 자료 처음으로 &nbsp; <kbd>B</kbd> 화면 끄기 &nbsp; <kbd>?</kbd> 도움말<br>
    시연 슬라이드는 <b>→</b> 를 누를 때마다 로그인 · 신청 · 승인이 자동으로 진행됩니다. 시연 중 이름은 모두 <b>가명</b>입니다.</div>
</div>
${body}
</body></html>`;

  await page.setContent(doc, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({
    path: OUT, format: "A4", printBackground: true,
    displayHeaderFooter: true,
    headerTemplate: "<span></span>",
    footerTemplate: `<div style="width:100%;font-size:8px;color:#8a8a9c;text-align:center;font-family:sans-serif">원스탑 서비스 발표 대본 · <span class="pageNumber"></span> / <span class="totalPages"></span></div>`,
    margin: { top: "16mm", bottom: "18mm", left: "15mm", right: "15mm" },
  });
  await browser.close();
  console.log(`발표 대본 PDF를 만들었습니다 → ${path.basename(OUT)} (${(fs.statSync(OUT).size / 1024).toFixed(0)}KB)`);
})();
