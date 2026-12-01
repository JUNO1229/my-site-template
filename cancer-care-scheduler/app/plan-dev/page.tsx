"use client";
import { useEffect, useMemo, useState } from "react";
import { useStore } from "@/lib/store";
import { api } from "@/lib/api";
import { canEditPatients } from "@/lib/perm";
import { applyCatalog, parsePlan, shortOf, type CatEntry, type PlanItem } from "@/lib/planParse";
import { useFitRows } from "@/lib/ui";
import { Icon } from "@/components/Icons";
import type { Patient } from "@/lib/types";

/** 개발용 환자명부 — 현재 치료정보(원문)와 새 표기(구조화 요약)를 나란히 보고, 치료정보 입력 화면(시안)을 직접 써 보는 페이지.
 *  여기서 고친 내용은 이 브라우저에만 임시 저장되며 실제 환자명부의 치료정보는 바뀌지 않는다. */
interface Cat extends CatEntry { category: string; unit: string; variants: string[]; maxStage: number; followable: boolean; followTargets: string[]; defaultPerWeek: number | null; defaultPerMonth: number | null }
type It = PlanItem & { memo?: string };
type Style = "line" | "rows" | "chips";
const FOLLOW = ["도수", "림프", "파동", "역박동"];
const OPTS: [string, string][] = [["", "J"], ["K", "K"], ["C", "C"], ["S", "S"], ["기타", "기타"]];
const KEY = "ccs-plan-drafts";

/** 새 표기 한 항목: 약식 + 종류·단계 + 횟수(또는 수량) + (후속) + 옵션 */
function fmtItem(it: It, showMonth: boolean): string {
  let s = shortOf(it.code);
  if (it.code === "abn" || it.code === "isk") s += (it.variant ?? "") + (it.stage ?? "");
  if (it.code === "mes" && it.variant === "F") s = "메시마F";
  if (it.qty) s += `${it.qty}${it.unit ?? ""}`;
  else {
    s += it.everyOtherWeek ? `격주${it.everyOtherWeek}` : it.perWeek ? `주${it.perWeek}` : it.perMonth ? `월${it.perMonth}` : it.total ? `총${it.total}회` : "";
    if (showMonth && it.perWeek && it.perMonth && it.perMonth !== it.perWeek * 4) s += `(월${it.perMonth})`;
  }
  const fl = (it.follow ?? []).filter((f) => f.n == null || f.n > 0);
  if (fl.length) s += `(${fl.map((f) => f.item.slice(0, 1) + (f.n ?? "") + (f.opt ?? "")).join("·")}${it.followBasis === "month" ? "/월" : ""})`;
  if (it.option) s += it.option;
  return s;
}
const num = (v: string) => { const n = Number(v.replace(/\D/g, "")); return v.trim() === "" || !Number.isFinite(n) ? undefined : n; };

function Editor({ p, cats, init, parsedQ, showMonth, onSave, onReset, onClose }: { p: Patient; cats: Cat[]; init: It[]; parsedQ: string[]; showMonth: boolean; onSave: (items: It[]) => void; onReset: () => void; onClose: () => void }) {
  const [items, setItems] = useState<It[]>(() => init.map((x) => ({ ...x, follow: x.follow?.map((f) => ({ ...f })) })));
  const cat = (code: string) => cats.find((c) => c.code === code);
  const up = (i: number, patch: Partial<It>) => setItems((a) => a.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const add = (c: Cat) => setItems((a) => [...a, { code: c.code, name: c.name, raw: "", q: [], ...(c.kind === "qty" ? { unit: c.unit || "포" } : { perWeek: c.defaultPerWeek ?? undefined, perMonth: c.defaultPerMonth ?? (c.defaultPerWeek ? c.defaultPerWeek * 4 : undefined) }), ...(c.variants.length === 1 ? { variant: c.variants[0] } : {}) }]);
  const move = (i: number, d: number) => setItems((a) => { const b = [...a]; const j = i + d; if (j < 0 || j >= b.length) return a; [b[i], b[j]] = [b[j], b[i]]; return b; });
  const setFollow = (i: number, name: string, v: string) => { const it = items[i]; const n = num(v); const rest = (it.follow ?? []).filter((f) => f.item !== name); up(i, { follow: n ? [...rest, { item: name, n }].sort((x, y) => FOLLOW.indexOf(x.item) - FOLLOW.indexOf(y.item)) : rest, followBasis: it.followBasis && it.followBasis !== "unknown" ? it.followBasis : "week" }); };
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; document.addEventListener("keydown", k); return () => document.removeEventListener("keydown", k); }, [onClose]);
  return (
    <div className="overlay" onClick={onClose}><div className="modal pdmodal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
      <div className="pdhead"><h3>치료정보 입력 (시안)</h3><span className="hint">{p.name} · {p.ward === "외" ? "외래" : `${p.ward}병동 ${p.bed}`}</span><span style={{ flex: 1 }} /><button className="icon-btn" aria-label="닫기" onClick={onClose}><Icon name="x" /></button></div>
      <div className="pdcompare">
        <div><small>현재 치료정보 (원문)</small><p>{p.plan || "-"}</p></div>
        <div><small>새 표기 미리보기</small><p className="new">{items.map((x) => fmtItem(x, showMonth)).join(" · ") || "-"}</p></div>
      </div>
      {parsedQ.length > 0 && <ol className="pdq">{parsedQ.map((q, i) => <li key={i}>{q}</li>)}</ol>}
      <div className="pdadd"><small>항목 추가</small>{cats.filter((c) => c.active !== false && !c.followOnly).map((c) => <button key={c.code} type="button" className="chip" title={c.name} onClick={() => add(c)}>+ {c.short}</button>)}</div>
      <div className="pdrows">
        {items.length === 0 && <p className="empty">위의 항목 버튼을 눌러 치료를 추가하세요.</p>}
        {items.map((it, i) => { const c = cat(it.code); const qty = c?.kind === "qty"; const sum = (it.follow ?? []).reduce((t, f) => t + (f.n ?? 0), 0); const base = it.followBasis === "month" ? it.perMonth : it.perWeek;
          return (
            <div key={i} className={`pdrow ${it.q.length ? "flag" : ""}`}>
              <div className="pdline">
                <select className="pd-item" value={it.code} aria-label="치료항목" onChange={(e) => { const n = cat(e.target.value)!; up(i, { code: n.code, name: n.name, variant: n.variants.length === 1 ? n.variants[0] : undefined, stage: undefined, ...(n.kind === "qty" ? { perWeek: undefined, perMonth: undefined, everyOtherWeek: undefined, unit: n.unit || "포" } : { qty: undefined, unit: undefined }), ...(n.followable ? {} : { follow: undefined }) }); }}>
                  {cats.filter((x) => (x.active !== false && !x.followOnly) || x.code === it.code).map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}</select>
                {c && c.variants.length > 0 && <label>종류<select value={it.variant ?? ""} onChange={(e) => up(i, { variant: e.target.value || undefined })}><option value="">-</option>{c.variants.map((v) => <option key={v}>{v}</option>)}</select></label>}
                {c && c.maxStage > 0 && <label>단계<select value={it.stage ?? ""} onChange={(e) => up(i, { stage: e.target.value ? Number(e.target.value) : undefined })}><option value="">-</option>{Array.from({ length: c.maxStage }, (_, k) => k + 1).map((v) => <option key={v}>{v}</option>)}</select></label>}
                {qty ? <label>수량<span className="pdunit"><input inputMode="numeric" value={it.qty ?? ""} onChange={(e) => up(i, { qty: num(e.target.value) })} />{it.unit || c?.unit || "포"}</span></label> : <>
                  <label>주기<select value={it.everyOtherWeek ? "eo" : it.perWeek ? "wk" : it.perMonth ? "mo" : it.total ? "tot" : "wk"} onChange={(e) => { const n = it.perWeek ?? it.everyOtherWeek ?? it.perMonth ?? it.total; const v = e.target.value; up(i, { perWeek: v === "wk" ? n : undefined, everyOtherWeek: v === "eo" ? n ?? 1 : undefined, perMonth: v === "mo" ? n : v === "wk" && n ? n * 4 : v === "eo" ? (n ?? 1) * 2 : undefined, total: v === "tot" ? n : undefined }); }}>
                    <option value="wk">주</option><option value="eo">격주</option><option value="mo">월</option><option value="tot">총</option></select></label>
                  <label>횟수<input inputMode="numeric" value={it.everyOtherWeek ?? it.perWeek ?? (it.total ? it.total : it.perWeek ? "" : it.perMonth ?? "")} onChange={(e) => { const n = num(e.target.value); if (it.everyOtherWeek !== undefined) up(i, { everyOtherWeek: n, perMonth: n ? n * 2 : undefined }); else if (it.total !== undefined && !it.perWeek) up(i, { total: n }); else if (it.perWeek !== undefined || (!it.perMonth && !it.total)) up(i, { perWeek: n, perMonth: n ? n * 4 : undefined }); else up(i, { perMonth: n }); }} /></label>
                  {(it.perWeek !== undefined || it.everyOtherWeek !== undefined) && <label>월 합계<input inputMode="numeric" value={it.perMonth ?? ""} onChange={(e) => up(i, { perMonth: num(e.target.value) })} /></label>}
                </>}
                <div className="pdopt" role="group" aria-label="옵션">{OPTS.map(([v, l]) => <button key={l} type="button" className={`chip ${(it.option ?? "") === v ? "on" : ""}`} onClick={() => up(i, { option: v as It["option"] })}>{l}</button>)}</div>
                <span className="pdact"><button type="button" aria-label="위로" onClick={() => move(i, -1)}>▲</button><button type="button" aria-label="아래로" onClick={() => move(i, 1)}>▼</button><button type="button" aria-label="삭제" className="del" onClick={() => setItems((a) => a.filter((_, k) => k !== i))}>✕</button></span>
              </div>
              {c?.followable && <div className="pdfollow"><small>후속치료</small>{(c.followTargets.length ? c.followTargets : FOLLOW).map((f) => <label key={f}>{f}<input inputMode="numeric" value={it.follow?.find((x) => x.item === f)?.n ?? ""} onChange={(e) => setFollow(i, f, e.target.value)} /></label>)}
                <label>기준<select value={it.followBasis === "month" ? "month" : "week"} onChange={(e) => up(i, { followBasis: e.target.value as "week" | "month" })}><option value="week">주당</option><option value="month">월</option></select></label>
                {sum > 0 && base !== undefined && <span className={`pdsum ${sum === base ? "ok" : "warn"}`}>합 {sum} {sum === base ? "= " : "≠ "}{it.followBasis === "month" ? "월" : "주"} {base}{sum === base ? " ✓" : ""}</span>}</div>}
              <input className="pdmemo" placeholder="메모 (조건·특이사항, 예: 항암 후에만)" value={it.memo ?? ""} onChange={(e) => up(i, { memo: e.target.value })} />
              {it.q.length > 0 && <small className="pdflag">확인: {it.q.join(" / ")}</small>}
            </div>); })}
      </div>
      <div className="actions"><small className="hint">시안입니다. 저장하면 이 브라우저에만 임시 보관되고, 환자명부의 실제 치료정보는 바뀌지 않습니다.</small><span style={{ flex: 1 }} />
        <button onClick={onReset}>자동 해석으로 되돌리기</button><button onClick={onClose}>취소</button><button className="primary" onClick={() => onSave(items.map((x) => ({ ...x, q: [] })))}>임시 저장</button></div>
    </div></div>
  );
}

export default function PlanDev() {
  const { db, me, ready } = useStore();
  const [cats, setCats] = useState<Cat[]>([]); const [ver, setVer] = useState(0);
  const [style, setStyle] = useState<Style>("line"); const [showMonth, setShowMonth] = useState(true);
  const [filter, setFilter] = useState<"all" | "check" | "draft">("all"); const [kw, setKw] = useState("");
  const [drafts, setDrafts] = useState<Record<string, It[]>>({}); const [editId, setEditId] = useState<string | null>(null);
  useEffect(() => { api<{ items: Cat[] }>("/api/treatments").then((r) => { applyCatalog(r.items); setCats(r.items); setVer((v) => v + 1); }).catch(() => setVer((v) => v + 1)); }, []);
  useEffect(() => { try { setDrafts(JSON.parse(localStorage.getItem(KEY) || "{}")); } catch { /* ignore */ } }, []);
  const saveDrafts = (d: Record<string, It[]>) => { setDrafts(d); try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* ignore */ } };
  const rows = useMemo(() => db.patients.filter((p) => p.source === "registry" && p.status !== "discharged")
    .sort((a, b) => Number(a.ward === "외") - Number(b.ward === "외") || a.bed.localeCompare(b.bed, "ko", { numeric: true }) || a.name.localeCompare(b.name, "ko"))
    .map((p) => { const r = parsePlan(p.plan || ""); return { p, parsed: r }; }), [db.patients, ver]); // eslint-disable-line
  const tblRef = useFitRows([ready, ver, rows.length, filter, kw, style]);
  if (!ready || !ver) return <div className="card"><p>불러오는 중…</p></div>;
  if (!canEditPatients(me)) return <div className="card"><p>시스템관리자·스케줄관리자만 볼 수 있는 화면입니다.</p></div>;
  const shown = rows.filter(({ p, parsed }) => (filter === "check" ? parsed.questions.length > 0 && !drafts[p.id] : filter === "draft" ? !!drafts[p.id] : true) && (!kw || p.name.includes(kw) || (p.plan || "").includes(kw)));
  const nCheck = rows.filter((r) => r.parsed.questions.length > 0 && !drafts[r.p.id]).length, nDraft = rows.filter((r) => drafts[r.p.id]).length;
  const ed = rows.find((r) => r.p.id === editId);
  const view = (items: It[]) => style === "line" ? <span className="pdnew">{items.map((x) => fmtItem(x, showMonth)).join(" · ")}</span>
    : style === "rows" ? <span className="pdnew rows">{items.map((x, i) => <span key={i}>{fmtItem(x, showMonth)}{x.memo ? <em> {x.memo}</em> : null}</span>)}</span>
    : <span className="pdchips">{items.map((x, i) => <span key={i} className={`pdchip k-${cats.find((c) => c.code === x.code)?.category === "주사" ? "inj" : cats.find((c) => c.code === x.code)?.kind === "qty" ? "med" : "room"} ${x.q.length ? "q" : ""}`} title={x.name}>{fmtItem(x, showMonth)}</span>)}</span>;
  return (
    <div className="plandev">
      <div className="toolbar"><h2>치료정보 표기 확인 <small className="devtag">개발용</small></h2>
        <div className="seg">{([["all", `전체 ${rows.length}`], ["check", `확인 필요 ${nCheck}`], ["draft", `직접 수정 ${nDraft}`]] as const).map(([k, t]) => <button key={k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>{t}</button>)}</div>
        <div className="seg" title="새 표기 모양">{([["line", "A 한 줄"], ["rows", "B 줄바꿈"], ["chips", "C 칩"]] as const).map(([k, t]) => <button key={k} className={style === k ? "on" : ""} onClick={() => setStyle(k)}>{t}</button>)}</div>
        <label className="chk"><input type="checkbox" checked={showMonth} onChange={(e) => setShowMonth(e.target.checked)} />월 횟수 표시(주×4와 다를 때)</label>
        <span className="qwrap"><Icon name="search" size={16} /><input className="qinput" placeholder="이름·치료 검색" value={kw} onChange={(e) => setKw(e.target.value)} /></span>
        <span className="hint">행을 누르면 치료정보 입력 화면(시안)이 열립니다. 실제 환자명부는 바뀌지 않습니다.</span>
      </div>
      <div className="tblwrap fixhead" ref={tblRef}><table className="tbl compact pdtbl">
        <thead><tr><th>병동</th><th>병실</th><th>환자명</th><th>현재 치료정보</th><th>새 표기</th><th>확인 필요</th></tr></thead>
        <tbody>{shown.map(({ p, parsed }) => { const d = drafts[p.id]; const items: It[] = d ?? parsed.items;
          return (
            <tr key={p.id} className="clickable" tabIndex={0} onClick={() => setEditId(p.id)} onKeyDown={(e) => { if (e.key === "Enter") setEditId(p.id); }}>
              <td>{p.ward}</td><td>{p.ward === "외" && !p.bed ? "외래" : p.bed}</td><td>{p.name}</td>
              <td className="pdold">{p.plan || <span className="hint">(없음)</span>}</td>
              <td>{items.length ? view(items) : <span className="hint">-</span>}{d && <em className="tmpbadge" style={{ background: "#dbeafe", color: "#1e40af" }}>직접 수정</em>}</td>
              <td className="pdqs">{d ? <span className="hint">수정함</span> : parsed.questions.length ? <ul>{parsed.questions.map((q, i) => <li key={i}>{q}</li>)}</ul> : <span className="ok">✓</span>}</td>
            </tr>); })}
          {!shown.length && <tr><td colSpan={6} className="empty">해당하는 환자가 없습니다.</td></tr>}</tbody></table></div>
      {ed && <Editor key={ed.p.id} p={ed.p} cats={cats} init={drafts[ed.p.id] ?? ed.parsed.items} parsedQ={drafts[ed.p.id] ? [] : ed.parsed.questions} showMonth={showMonth}
        onSave={(items) => { saveDrafts({ ...drafts, [ed.p.id]: items }); setEditId(null); }} onReset={() => { const n = { ...drafts }; delete n[ed.p.id]; saveDrafts(n); setEditId(null); }} onClose={() => setEditId(null)} />}
    </div>
  );
}
