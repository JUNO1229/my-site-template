"use client";
import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { canEditPatients, canViewSickrooms, isAdmin } from "@/lib/perm";
import { WARDS_LIST } from "@/lib/wards";
import type { Patient } from "@/lib/types";
import { addDays, fmtMan, todayStr } from "@/lib/util";
import { cmpBed, vacantBeds } from "@/lib/sickroom";
import { PageSkeleton } from "@/components/Ui";
import PatientDrawer from "@/components/PatientDrawer";
import DateField from "@/components/DateField";
import { Icon } from "@/components/Icons";
import TodayDate from "@/components/TodayDate";
import { useToast } from "@/lib/toast";
import { useFitRows } from "@/lib/ui";
import { PlanChips, planText, usePlanNotation, type It } from "@/lib/planView";
import PlanEditor, { type Cat } from "@/components/PlanEditor";
import { api } from "@/lib/api";

const blank: Omit<Patient, "id"> = { chartNo: "", name: "", ward: "1", bed: "", admitDate: "", dischargeDate: "", plan: "", notes: "", contractAmount: null };
export default function Patients() {
  const { db, ready, me, savePatient, deletePatient, setPatientStatus } = useStore();
  const [err, setErr] = useState("");
  const pn = usePlanNotation(); // 치료정보는 원문 그대로 저장하고, 화면·출력에서는 새 표기로 보여 준다
  const planCell = (p: { id?: string; plan?: string }) => { if (!p.plan) return null; if (!pn.ready) return p.plan; const v = pn.of(p); return v.items.length ? <PlanChips items={v.items} notes={v.notes} cats={pn.cats} /> : p.plan; };
  const editable = canEditPatients(me);
  const [q, setQ] = useState("");
  const [showVacant, setShowVacant] = useState(false);
  const [view, setView] = useState<"in" | "out" | "ended">("in"); // 재원 / 외래 / 이전환자기록(퇴원·종료)
  const [info, setInfo] = useState<string | null>(null);
  const [end, setEnd] = useState<{ p: Patient; date: string; out?: boolean; start?: string; ward?: string; bed?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();
  useEffect(() => {
    const init = new URLSearchParams(location.search).get("q"); if (init) setQ(init);
    const on = (e: Event) => setQ((e as CustomEvent<string>).detail ?? "");
    window.addEventListener("global-search", on); return () => window.removeEventListener("global-search", on);
  }, []);
  const [edit, setEdit0] = useState<(Omit<Patient, "id"> & { id?: string }) | null>(null);
  // 치료정보 수정(새 입력 화면): 적용한 항목은 환자 정보를 저장할 때 함께 반영한다. planOrig = 수정 창을 열었을 때의 치료정보(처음 바꿀 때 원문 보관용)
  const [planItems, setPlanItems] = useState<It[] | null>(null); const [planOpen, setPlanOpen] = useState(false); const [planOrig, setPlanOrig] = useState("");
  const setEdit: typeof setEdit0 = (v) => { if (typeof v !== "function") { setPlanItems(null); setPlanOpen(false); setPlanOrig(v?.plan ?? ""); } setEdit0(v); };
  const [tempOnly, setTempOnly] = useState(false);
  const [printOpen, setPrintOpen] = useState(false); const [printOff, setPrintOff] = useState<string[]>([]); // 출력에서 뺄 항목
  const [pIn, setPIn] = useState(true); const [pOut, setPOut] = useState(true); // 출력 대상: 재원(입원)·외래
  useEffect(() => { try { setPrintOff(JSON.parse(localStorage.getItem("ccs-print-off") || "[]")); } catch { /* ignore */ } }, []);
  const tblRef = useFitRows([ready, view, q, showVacant, tempOnly, db.patients.length, db.sickrooms.length]); // 표를 화면 아래 끝까지 채운다
  if (!ready) return <PageSkeleton />;
  const registry = db.patients.filter((p) => p.source !== "auto");
  const isEnded = (p: Patient) => p.status === "discharged";
  const isOut = (p: Patient) => p.ward === "외";
  const inN = registry.filter((p) => !isEnded(p) && !isOut(p)).length, outN = registry.filter((p) => !isEnded(p) && isOut(p)).length;
  const inView = (p: Patient) => (view === "ended" ? isEnded(p) : !isEnded(p) && (view === "out") === isOut(p));
  const temps = registry.filter((p) => p.source === "temp" && !isEnded(p));
  const list = registry.filter((p) => (tempOnly ? temps.includes(p) : inView(p)) && (!q || p.name.includes(q) || p.chartNo.includes(q)));
  // 계약금액 합계액: 현재 환자(재원+외래, 퇴원·종료 제외). 금액을 볼 수 있는 계정(editable)에만 표시
  const cur = registry.filter((p) => !isEnded(p)); const totalAmt = cur.reduce((s, p) => s + (p.contractAmount ?? 0), 0); const noAmt = cur.filter((p) => p.contractAmount == null).length;
  const infoP = db.patients.find((p) => p.id === info) ?? null;
  const vacant = vacantBeds(db.sickrooms, db.patients, todayStr());
  type Row = { p?: Patient; bed: string; vacant?: boolean };
  const bedOf = (p: Patient) => (p.ward === "외" && !p.bed ? "외래" : p.bed);
  const patientRows: Row[] = list.map((p) => ({ p, bed: bedOf(p) }));
  const vacantRows: Row[] = view === "in" && showVacant && !q ? vacant.map((v) => ({ bed: v.label, vacant: true })) : [];
  const rows: Row[] = [...patientRows, ...vacantRows]
    .sort((x, y) => cmpBed(x.bed, y.bed) || Number(!!x.vacant) - Number(!!y.vacant) || (x.p?.name ?? "").localeCompare(y.p?.name ?? "", "ko"));
  /** 퇴원한 환자의 외래 시작일 기본값: 오늘과 퇴원 다음 날 중 늦은 날 */
  const outStart = (p: Patient) => { const n = p.dischargeDate ? addDays(p.dischargeDate, 1) : todayStr(); return n > todayStr() ? n : todayStr(); };
  // ----- 출력: 고른 항목만 표로 만들어 인쇄한다 -----
  const printCols: { k: string; label: string; get: (r: Row) => string; cls?: string }[] = [
    { k: "ward", label: "병동", get: (r) => r.p?.ward ?? (/^\d/.test(r.bed) ? r.bed[0] : "") },
    { k: "bed", label: "병실", get: (r) => r.bed },
    { k: "name", label: "환자명", get: (r) => (r.vacant ? "(빈병실)" : (r.p?.name ?? "") + (r.p?.source === "temp" ? " [임시]" : "")) },
    { k: "chart", label: "차트번호", get: (r) => r.p?.chartNo ?? "" },
    { k: "admit", label: "입원일", get: (r) => r.p?.admitDate ?? "" },
    { k: "dis", label: view === "ended" ? "퇴원·종료일" : "퇴원예정", get: (r) => r.p?.dischargeDate ?? "" },
    ...(editable ? [{ k: "amt", label: "계약금액", get: (r: Row) => (r.p?.contractAmount != null ? `${r.p.contractAmount.toLocaleString("ko-KR")}만원` : ""), cls: "r" }] : []),
    { k: "plan", label: "치료정보", get: (r) => { if (!r.p?.plan) return ""; const v = pn.of(r.p); return pn.ready && v.items.length ? planText(v.items, v.notes) : r.p.plan; }, cls: "w" },
    { k: "notes", label: "참고사항", get: (r) => r.p?.notes ?? "", cls: "w" },
  ];
  // 출력 대상: 재원·외래 화면에서는 둘 중 고른 것(기본 둘 다), 이전환자기록·임시 보기에서는 화면 목록 그대로
  const scoped = !tempOnly && view !== "ended";
  const match = (p: Patient) => !q || p.name.includes(q) || p.chartNo.includes(q);
  const printRows: Row[] = !scoped ? rows : ([
    ...registry.filter((p) => !isEnded(p) && match(p) && (isOut(p) ? pOut : pIn)).map((p) => ({ p, bed: bedOf(p) })),
    ...(pIn && showVacant && !q ? vacant.map((v) => ({ bed: v.label, vacant: true })) : []),
  ] as Row[]).sort((x, y) => cmpBed(x.bed, y.bed) || Number(!!x.vacant) - Number(!!y.vacant) || (x.p?.name ?? "").localeCompare(y.p?.name ?? "", "ko"));
  const scopeName = tempOnly ? "임시 환자" : view === "ended" ? "이전환자기록(퇴원·종료)" : pIn && pOut ? "재원·외래" : pOut ? "외래" : "재원";
  const togglePrint = (k: string) => setPrintOff((o) => { const n = o.includes(k) ? o.filter((x) => x !== k) : [...o, k]; try { localStorage.setItem("ccs-print-off", JSON.stringify(n)); } catch { /* ignore */ } return n; });
  const doPrint = () => {
    const cols = printCols.filter((c) => !printOff.includes(c.k)); if (!cols.length || !printRows.length) return;
    const esc = (t: string) => t.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]!));
    const title = `환자명부 — ${scopeName}`;
    const rows = printRows; const n = rows.filter((r) => r.p).length;
    const sub = scoped && pIn && pOut ? ` (재원 ${rows.filter((r) => r.p && !isOut(r.p)).length} · 외래 ${rows.filter((r) => r.p && isOut(r.p)).length})` : "";
    // 계약금액 열을 출력할 때는 출력되는 환자들의 계약금액 합계액을 함께 넣는다
    const hasAmt = cols.some((c) => c.k === "amt"); const sum = rows.reduce((t, r) => t + (r.p?.contractAmount ?? 0), 0);
    const sumText = hasAmt ? `계약금액 합계액 ${fmtMan(sum)}` : ""; const amtIdx = cols.findIndex((c) => c.k === "amt"); // 합계는 계약금액 열 바로 위(오른쪽 끝을 그 열에 맞춤)
    const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
      @page{size:A4 landscape;margin:10mm}*{box-sizing:border-box}body{font-family:"Pretendard","Malgun Gothic","Apple SD Gothic Neo",sans-serif;color:#111;margin:0;font-size:10.5px}
      h1{font-size:16px;margin:0 0 2px}.sub{display:flex;justify-content:space-between;color:#444;font-size:10.5px;margin-bottom:6px}
      table{width:100%;border-collapse:collapse}th,td{border:1px solid #888;padding:3px 5px;text-align:center;vertical-align:middle;white-space:nowrap}
      th{background:#eee;font-weight:700}td.w{white-space:normal;text-align:left;word-break:keep-all;overflow-wrap:anywhere}td.r{text-align:right}
      thead{display:table-header-group}.sumline{text-align:right;font-weight:700;font-size:11.5px;padding:0 5px 3px;white-space:nowrap;box-sizing:border-box}tr{break-inside:avoid}tr.v td{color:#777}
    </style></head><body><h1>무등산생태요양병원 ${esc(title)}</h1><div class="sub"><span>${todayStr()} 기준 · ${n}명${sub}${q ? ` · 검색: ${esc(q)}` : ""}</span><span>ResHub-C</span></div>
    ${hasAmt ? `<div class="sumline" id="sumline">${esc(sumText)}</div>` : ""}<table><thead><tr><th>No</th>${cols.map((c, i) => `<th${i === amtIdx ? ' id="amtcol"' : ""}>${esc(c.label)}</th>`).join("")}</tr></thead><tbody>${rows.map((r, i) => `<tr${r.vacant ? ' class="v"' : ""}><td>${i + 1}</td>${cols.map((c) => `<td${c.cls ? ` class="${c.cls}"` : ""}>${esc(c.get(r))}</td>`).join("")}</tr>`).join("")}</tbody></table></body></html>`;
    document.getElementById("ccs-print-frame")?.remove();
    const f = document.createElement("iframe"); f.id = "ccs-print-frame"; f.setAttribute("aria-hidden", "true"); f.style.cssText = "position:fixed;left:-9999px;top:0;width:277mm;height:100px;border:0;visibility:hidden" /* 인쇄 영역(A4 가로, 여백 10mm)과 같은 폭으로 배치해 열 위치를 잰다 */;
    f.srcdoc = html; f.onload = () => { try {
      // 합계 줄은 표 위(첫 쪽에만)에 두고, 오른쪽 끝을 계약금액 열에 맞춘다
      const d = f.contentDocument; const th = d?.getElementById("amtcol"); const sl = d?.getElementById("sumline");
      if (th && sl) { sl.style.display = "inline-block"; const need = sl.offsetWidth; sl.style.display = "block"; sl.style.width = `${Math.max(th.offsetLeft + th.offsetWidth, need)}px`; }
      f.contentWindow?.focus(); f.contentWindow?.print(); } catch { toast("출력 창을 열지 못했습니다", "err"); } };
    document.body.appendChild(f); setPrintOpen(false);
  };
  const set = (k: keyof Patient, v: string) => setEdit((e) => e && { ...e, [k]: v });
  return (
    <>
      <div className="regpage">
      <div className="toolbar"><h2>환자명부</h2><TodayDate />
        <div className="tabgroup">
        <div className="seg" role="tablist">
          <button className={view === "in" ? "on" : ""} role="tab" aria-selected={view === "in"} onClick={() => setView("in")}>재원 {inN}</button>
          <button className={view === "out" ? "on" : ""} role="tab" aria-selected={view === "out"} onClick={() => setView("out")}>외래 {outN}</button>
          {temps.length > 0 && <button className={`tmpchip ${tempOnly ? "on" : ""}`} aria-pressed={tempOnly} title="치료실에서 임시로 입력한 환자 — 상담실 등록 필요" onClick={() => setTempOnly((v) => !v)}>임시 {temps.length}</button>}
                  </div>
        {editable && <div className="sumbox" title={`현재 환자(재원+외래) ${cur.length}명 · ${totalAmt.toLocaleString("ko-KR")}만원${noAmt ? ` · 계약금액 미입력 ${noAmt}명 제외` : ""}`}><small>계약금액 합계액</small><b>{fmtMan(totalAmt)}</b></div>}
        </div>
        <span className="qwrap"><Icon name="search" size={16} /><input className="qinput" placeholder="이름·차트번호 검색" value={q} onChange={(e) => setQ(e.target.value)} /></span>
        <div className="toolbtns">{editable && <button className="primary" onClick={() => setEdit(blank)}>+ 환자 등록</button>}
        <button className={`histbtn ${view === "ended" ? "on" : ""}`} aria-pressed={view === "ended"} onClick={() => setView(view === "ended" ? "in" : "ended")}><Icon name="clock" size={17} />이전환자기록</button>
        <button className="histbtn" onClick={() => setPrintOpen(true)}><Icon name="printer" size={17} />출력</button>
        {view === "in" && canViewSickrooms(me) && <button className={`histbtn ${showVacant ? "on" : ""}`} aria-pressed={showVacant} onClick={() => setShowVacant((v) => !v)}><Icon name="bed" size={17} />빈병실 표시({vacant.length})</button>}</div></div>
      <div className="tblwrap fixhead" ref={tblRef}>
        <table className="tbl compact"><thead><tr><th>병동</th><th>병실</th><th>환자명</th><th>차트번호</th><th>입원일</th><th>{view === "ended" ? "퇴원·종료일" : "퇴원예정"}</th>{editable && <th title="치료계약금액(본인부담, 만원)">계약금액</th>}<th>치료정보</th><th>참고사항</th><th /></tr></thead>
          <tbody>{rows.map((r, i) => r.vacant || !r.p ? (
            <tr key={`v${i}`} className="vacant"><td>{/^\d/.test(r.bed) ? r.bed[0] : ""}</td><td>{r.bed}</td><td>(빈병실)</td><td colSpan={editable ? 7 : 6} /></tr>
          ) : (() => { const p = r.p; return (
            <tr key={p.id} className={`clickable ${isEnded(p) ? "ended" : ""}`} tabIndex={0} onClick={() => setInfo(p.id)} onKeyDown={(e) => { if (e.key === "Enter") setInfo(p.id); }}><td>{p.ward}</td><td>{r.bed}</td><td>{p.name}{p.source === "temp" && <em className="tmpbadge" title="치료실에서 임시로 입력한 환자 — 상담실 등록 대기">임시</em>}</td><td>{p.chartNo}</td><td>{p.admitDate}</td><td>{p.dischargeDate}</td>
              {editable && <td style={{ textAlign: "right" }}>{p.contractAmount != null ? `${p.contractAmount.toLocaleString("ko-KR")}만원` : ""}</td>}
              <td className="plan">{planCell(p)}</td><td className="notes">{p.notes}</td>
              <td className="rowact" onClick={(e) => e.stopPropagation()}>{editable && (isEnded(p) ? <>{p.ward !== "외" && <button className="btn-soft" onClick={() => setEnd({ p, date: todayStr(), out: true, start: outStart(p), ward: p.ward, bed: p.bed })}>외래 시작</button>}<button className="btn-restore" onClick={() => setEnd({ p, date: todayStr(), out: p.ward === "외", start: outStart(p), ward: p.ward, bed: p.bed })}>복귀</button></> : <button className="btn-end" onClick={() => setEnd({ p, date: todayStr() })}>퇴원/종료</button>)}{editable && <button onClick={() => setEdit(p)}>수정</button>}</td></tr>); })())}</tbody></table>
      </div>
      </div>
      {infoP && <PatientDrawer p={infoP} canSeeAmount={editable} canEdit={editable} onClose={() => setInfo(null)} onEdit={(x) => setEdit(x)} onEnd={(x) => setEnd({ p: x, date: todayStr(), out: isEnded(x) && x.ward === "외", start: outStart(x), ward: x.ward, bed: x.bed })} />}
      {end && (() => {
        const ended = isEnded(end.p), wasOut = end.p.ward === "외";
        const title = ended ? (end.out ? "외래 시작" : "병동 복귀(재입원)") : end.out ? "퇴원 후 외래 전환" : "퇴원/종료 처리";
        const ok = ended ? !!end.start && (end.out || !!end.ward) : !!end.date && (!end.out || !!end.start);
        const run = async () => {
          setBusy(true); setErr("");
          try {
            if (ended) await setPatientStatus(end.p.id, "restart", "", { start: end.start, ward: end.out ? "외" : end.ward, bed: end.out ? "" : end.bed });
            else await setPatientStatus(end.p.id, end.out ? "outpatient" : "discharged", end.date, end.out ? { start: end.start } : undefined);
            toast(ended ? (end.out ? "외래 기록을 새로 시작했습니다 — 퇴원 기록은 이전환자기록에 남아 있습니다" : "재입원 기록을 새로 만들었습니다 — 퇴원 기록은 이전환자기록에 남아 있습니다") : end.out ? "퇴원 처리하고 외래 기록을 만들었습니다" : "퇴원/종료 처리했습니다");
            if (ended || end.out) setView(end.out ? "out" : "in"); setEnd(null); setInfo((i) => (i === end.p.id ? null : i));
          } catch (e) { setErr((e as Error).message); } setBusy(false);
        };
        return (
        <div className="overlay" onClick={() => !busy && setEnd(null)}><div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
          <h3>{title}</h3>
          <p>{ended ? <><b>{end.p.name}</b> 님의 새 기록을 시작합니다. 퇴원 기록({end.p.dischargeDate || "날짜 없음"})은 이전환자기록에 그대로 남습니다.</>
            : end.out ? <><b>{end.p.name}</b> 님을 퇴원 처리하고, 외래 기록을 새로 시작합니다.</>
            : <><b>{end.p.name}</b> 님을 퇴원/종료 처리합니다.{end.p.bed && ` 병실 ${end.p.bed}는 빈병실로 전환됩니다.`} 기존 치료 기록은 그대로 보관되며 "이전환자기록"에서 확인할 수 있습니다.</>}</p>
          {!wasOut && <div className="scopebox">
            <label className="chk"><input type="radio" name="endmode" checked={!end.out} onChange={() => setEnd({ ...end, out: false })} />{ended ? "병동으로 복귀(재입원) — 퇴원 기록은 남기고 입원 기록을 새로 만듦" : "퇴원/종료 — 이전환자기록으로 이동"}</label>
            <label className="chk"><input type="radio" name="endmode" checked={!!end.out} onChange={() => setEnd({ ...end, out: true, start: ended ? end.start || outStart(end.p) : addDays(end.date || todayStr(), 1) })} />{ended ? "외래로 시작 — 퇴원 기록은 남기고 외래 기록을 새로 만듦" : "퇴원 후 외래로 전환 — 퇴원 기록을 남기고 다음 날부터 외래로 이어감"}</label>
            {(ended || end.out) && <small className="hint">새 기록은 차트번호·치료정보·참고사항을 이어받고, 시작일 이후의 스케줄이 새 기록으로 옮겨집니다. 계약금액은 새로 입력해 주세요.</small>}</div>}
          {wasOut && ended && <small className="hint">외래 기록을 새로 시작합니다. 차트번호·치료정보·참고사항을 이어받고, 시작일 이후의 스케줄이 새 기록으로 옮겨집니다.</small>}
          {!ended && <label>{end.out ? "퇴원일" : "퇴원/종료일"}<DateField value={end.date} onChange={(v) => setEnd({ ...end, date: v, ...(end.out && v ? { start: addDays(v, 1) } : {}) })} /></label>}
          {ended && !end.out && <div className="row"><label>병동<select value={end.ward ?? ""} onChange={(e) => setEnd({ ...end, ward: e.target.value })}>{WARDS_LIST.filter((w) => w && w !== "외").map((w) => <option key={w} value={w}>{w}</option>)}</select></label>
            <label>병실<input value={end.bed ?? ""} onChange={(e) => setEnd({ ...end, bed: e.target.value })} placeholder="예: 501" /></label></div>}
          {(ended || end.out) && <label>{end.out ? "외래 시작일" : "입원일"}<DateField value={end.start ?? ""} onChange={(v) => setEnd({ ...end, start: v })} /></label>}
          {err && <p className="err">{err}</p>}
          <div className="actions"><span style={{ flex: 1 }} /><button onClick={() => setEnd(null)} disabled={busy}>취소</button>
            <button className="primary" disabled={busy || !ok} onClick={run}>{ended ? (end.out ? "외래 시작" : "재입원 등록") : end.out ? "퇴원 후 외래 전환" : "퇴원/종료 처리"}</button></div>
        </div></div>); })()}
      {printOpen && (
        <div className="overlay" onClick={() => setPrintOpen(false)}><div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
          <h3>환자명부 출력</h3>
          {scoped ? <>
            <div className="fieldlabel" style={{ margin: 0 }}>출력 대상</div>
            <div className="printcols two">
              <label className="chk"><input type="checkbox" checked={pIn} onChange={(e) => setPIn(e.target.checked)} />입원(재원)</label>
              <label className="chk"><input type="checkbox" checked={pOut} onChange={(e) => setPOut(e.target.checked)} />외래</label>
            </div>
            {(q || (pIn && showVacant)) && <small className="hint">{q ? `검색 "${q}"에 해당하는 환자만 출력됩니다.` : `빈병실 ${vacant.length}곳도 함께 출력됩니다.`}</small>}
          </> : <p className="hint" style={{ margin: 0 }}>지금 화면에 보이는 목록({scopeName} {rows.filter((r) => r.p).length}명{q ? ` · 검색 "${q}"` : ""})을 출력합니다.</p>}
          <div className="fieldlabel" style={{ margin: 0 }}>출력 항목</div>
          <div className="printcols">{printCols.map((c) => <label key={c.k} className="chk"><input type="checkbox" checked={!printOff.includes(c.k)} onChange={() => togglePrint(c.k)} />{c.label}</label>)}</div>
          <div className="actions"><button onClick={() => { setPrintOff([]); try { localStorage.removeItem("ccs-print-off"); } catch { /* ignore */ } }}>전체 선택</button><span style={{ flex: 1 }} />
            <button onClick={() => setPrintOpen(false)}>취소</button><button className="primary" disabled={printCols.every((c) => printOff.includes(c.k)) || !printRows.some((r) => r.p)} onClick={doPrint}><Icon name="printer" size={16} />출력</button></div>
        </div></div>)}
      {edit && planOpen && <PlanEditor live p={edit} cats={pn.cats as Cat[]} init={planItems ?? pn.of(edit).items} parsedQ={[]} showMonth onClose={() => setPlanOpen(false)}
        onSave={async (items) => { setPlanItems(items); setEdit0((e) => e && { ...e, plan: planText(items).slice(0, 500) }); setPlanOpen(false); }} />}
      {edit && (
        <div className="overlay" onClick={() => setEdit(null)}><div className="modal" onClick={(e) => e.stopPropagation()}>
          <h3>{edit.id ? "환자 수정" : "환자 등록"}</h3>
          <div className="row"><label>환자명<input value={edit.name} onChange={(e) => set("name", e.target.value)} /></label>
            <label>차트번호<input value={edit.chartNo} onChange={(e) => set("chartNo", e.target.value)} /></label></div>
          <div className="fieldlabel">구분</div>
          <div className="chips">
            <button type="button" className={`chip ${edit.ward !== "외" ? "on" : ""}`} onClick={() => edit.ward === "외" && setEdit({ ...edit, ward: "1" })}>입원</button>
            <button type="button" className={`chip ${edit.ward === "외" ? "on" : ""}`} onClick={() => setEdit({ ...edit, ward: "외", bed: "" })}>외래</button>
          </div>
          {edit.ward !== "외" && <div className="row"><label>병동<select value={edit.ward} onChange={(e) => set("ward", e.target.value)}>
            {WARDS_LIST.filter((w) => w !== "외").map((w) => <option key={w} value={w}>{w || "(없음)"}</option>)}</select></label>
            <label>병실<input value={edit.bed} onChange={(e) => set("bed", e.target.value)} /></label></div>}
          <div className="row"><label>입원일/시작일<DateField value={edit.admitDate} allowClear onChange={(v) => set("admitDate", v)} /></label>
            <label>퇴원/종료(예정)일<DateField value={edit.dischargeDate} allowClear onChange={(v) => set("dischargeDate", v)} /></label></div>
          <label>치료계약금액(본인부담, 만원 단위)<input type="number" min={0} value={edit.contractAmount ?? ""} onChange={(e) => setEdit((x) => x && { ...x, contractAmount: e.target.value === "" ? null : Number(e.target.value) })} /></label>
          <div className="planfield"><span className="fieldlabel">치료정보</span>
            <div className="planbox">{planItems ? (planItems.length ? <PlanChips items={planItems} cats={pn.cats} /> : <span className="hint">등록된 치료정보가 없습니다</span>) : (planCell(edit) ?? <span className="hint">등록된 치료정보가 없습니다</span>)}
              <button type="button" className="btn-soft" disabled={!pn.ready} onClick={() => setPlanOpen(true)}>치료정보 수정</button></div></div>
          <label>참고사항<input value={edit.notes} onChange={(e) => set("notes", e.target.value)} /></label>
          <div className="actions">
            {edit.id && isAdmin(me) && <button className="danger" onClick={async () => { if (confirm("이 환자 기록을 삭제합니다. (스케줄이 있는 환자는 삭제되지 않으며, 퇴원/종료 처리만 가능합니다)")) { try { await deletePatient(edit.id!); toast("환자를 삭제했습니다"); setEdit(null); } catch (e) { setErr((e as Error).message); } } }}>삭제</button>}
            <span style={{ flex: 1 }} /><button onClick={() => setEdit(null)}>취소</button>
            <button className="primary" onClick={async () => { if (!edit.name) return; try { const id = await savePatient(edit);
              // 치료정보를 새 입력 화면에서 고쳤으면 그 내용(항목)도 함께 저장한다
              if (planItems) { try { await api("/api/plan-drafts", "PUT", { patientId: id, items: planItems, orig: planOrig }); pn.setDraft(id, planItems, edit.plan); } catch (e) { toast(`환자 정보는 저장했지만 치료정보 항목 저장에 실패했습니다: ${(e as Error).message}`, "err"); } }
              toast("환자 정보를 저장했습니다"); setEdit(null); setErr(""); } catch (e) { setErr((e as Error).message); } }}>저장</button></div>{err && <p className="err">{err}</p>}
        </div></div>)}
    </>
  );
}
