"use client";
import { useEffect, useState } from "react";
import { type CatEntry } from "@/lib/planParse";
import { chipsOf as chipsOf0, type It } from "@/lib/planView";
import { Icon } from "@/components/Icons";
import type { Patient } from "@/lib/types";

const chipsOf = (it: It, _m: boolean) => chipsOf0(it); // eslint-disable-line @typescript-eslint/no-unused-vars
export interface Cat extends CatEntry { category: string; unit: string; variants: string[]; maxStage: number; followable: boolean; followTargets: string[]; defaultPerWeek: number | null; defaultPerMonth: number | null }
const FOLLOW = ["도수", "림프", "파동", "역박동"];
const OPTS: [string, string][] = [["", "J"], ["K", "K"], ["C", "C"], ["S", "S"], ["기타", "기타"]];
export interface Draft { items: It[]; by: string; at: string }
export const when = (s: string) => new Date(s).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

const num = (v: string) => { const n = Number(v.replace(/\D/g, "")); return v.trim() === "" || !Number.isFinite(n) ? undefined : n; };

/** 치료정보 입력 화면. live=환자명부의 실제 수정(적용하면 환자 수정 창으로 돌아가고, 환자 정보를 저장할 때 반영), 아니면 표기 확인 화면의 검토용 시안 */
export default function PlanEditor({ p, cats, init, parsedQ, showMonth, saved, live, onSave, onReset, onClose }: { p: Pick<Patient, "name" | "ward" | "bed" | "plan">; cats: Cat[]; init: It[]; parsedQ: string[]; showMonth: boolean; saved?: Draft; live?: boolean; onSave: (items: It[]) => Promise<void>; onReset?: () => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<It[]>(() => init.map((x) => ({ ...x, follow: x.follow?.map((f) => ({ ...f })) })));
  const cat = (code: string) => cats.find((c) => c.code === code);
  const up = (i: number, patch: Partial<It>) => setItems((a) => a.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const add = (c: Cat) => setItems((a) => [...a, { code: c.code, name: c.name, raw: "", q: [], ...(c.kind === "qty" ? { unit: c.unit || "포" } : { perWeek: c.defaultPerWeek ?? undefined, perMonth: c.defaultPerMonth ?? undefined }), }]); // 종류(A·F 등)는 자동으로 고르지 않는다 — 종류가 하나뿐이어도 해당 없는 경우가 있음(예: 메시마/메시마F)
  const move = (i: number, d: number) => setItems((a) => { const b = [...a]; const j = i + d; if (j < 0 || j >= b.length) return a; [b[i], b[j]] = [b[j], b[i]]; return b; });
  const setFollow = (i: number, name: string, v: string) => { const it = items[i]; const n = num(v); const rest = (it.follow ?? []).filter((f) => f.item !== name); const old = (it.follow ?? []).find((f) => f.item === name); up(i, { follow: n ? [...rest, { ...old, item: name, n }].sort((x, y) => FOLLOW.indexOf(x.item) - FOLLOW.indexOf(y.item)) : rest, followBasis: it.followBasis && it.followBasis !== "unknown" ? it.followBasis : "week" }); };
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; document.addEventListener("keydown", k); return () => document.removeEventListener("keydown", k); }, [onClose]);
  return (
    <div className="overlay" onClick={onClose}><div className="modal pdmodal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
      <div className="pdhead"><h3>{live ? "치료정보 수정" : "치료정보 입력 (시안)"}</h3><span className="hint">{p.name || "새 환자"} · {p.ward === "외" ? "외래" : `${p.ward}병동 ${p.bed}`}</span><span style={{ flex: 1 }} /><button className="icon-btn" aria-label="닫기" onClick={onClose}><Icon name="x" /></button></div>
      <div className="pdcompare">
        {!live && <div><small>현재 치료정보 (원문)</small><p>{p.plan || "-"}</p></div>}
        <div><small>새 표기 미리보기</small><p className="new">{items.length ? <span className="pdchips">{items.map((x, i) => { const c = cats.find((y) => y.code === x.code); return <span key={i} className="pdgrp">{chipsOf(x, showMonth).map((ch, j) => <span key={j} className={`pdchip k-${c?.category === "주사" ? "inj" : c?.kind === "qty" ? "med" : "room"} ${ch.fol ? "fol" : ""}`}><b>{ch.h}</b>{ch.t && <><i>·</i>{ch.t}</>}</span>)}</span>; })}</span> : "-"}</p></div>
      </div>
      {parsedQ.length > 0 && <ol className="pdq">{parsedQ.map((q, i) => <li key={i}>{q}</li>)}</ol>}
      <div className="pdadd"><small>항목 추가</small>{cats.filter((c) => c.active !== false && !c.followOnly).map((c) => <button key={c.code} type="button" className="chip" title={c.name} onClick={() => add(c)}>+ {c.short}</button>)}</div>
      <div className="pdrows">
        {items.length === 0 && <p className="empty">위의 항목 버튼을 눌러 치료를 추가하세요.</p>}
        {items.map((it, i) => { const c = cat(it.code); const qty = c?.kind === "qty"; const sum = (it.follow ?? []).reduce((t, f) => t + (f.n ?? 0), 0); const base = it.followBasis === "month" ? it.perMonth : it.perWeek;
          return (
            <div key={i} className={`pdrow ${it.q.length ? "flag" : ""}`}>
              <div className="pdline">
                <select className="pd-item" value={it.code} aria-label="치료항목" onChange={(e) => { const n = cat(e.target.value)!; up(i, { code: n.code, name: n.name, variant: undefined, stage: undefined, ...(n.kind === "qty" ? { perWeek: undefined, perMonth: undefined, everyOtherWeek: undefined, unit: n.unit || "포" } : { qty: undefined, unit: undefined }), ...(n.followable ? {} : { follow: undefined }) }); }}>
                  {cats.filter((x) => (x.active !== false && !x.followOnly) || x.code === it.code).map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}</select>
                {c && c.variants.length > 0 && <label>종류<select value={it.variant ?? ""} onChange={(e) => up(i, { variant: e.target.value || undefined })}><option value="">-</option>{c.variants.map((v) => <option key={v}>{v}</option>)}</select></label>}
                {c && c.maxStage > 0 && <label>단계<select value={it.stage ?? ""} onChange={(e) => up(i, { stage: e.target.value ? Number(e.target.value) : undefined })}><option value="">-</option>{Array.from({ length: c.maxStage }, (_, k) => k + 1).map((v) => <option key={v}>{v}</option>)}</select></label>}
                {qty ? <label>수량<span className="pdunit"><input inputMode="numeric" value={it.qty ?? ""} onChange={(e) => up(i, { qty: num(e.target.value) })} />{it.unit || c?.unit || "포"}</span></label> : <>
                  <label>주기<select value={it.everyOtherWeek ? "eo" : it.perWeek ? "wk" : it.perMonth ? "mo" : it.total ? "tot" : "wk"} onChange={(e) => { const n = it.perWeek ?? it.everyOtherWeek ?? it.perMonth ?? it.total; const v = e.target.value; up(i, { perWeek: v === "wk" ? n : undefined, everyOtherWeek: v === "eo" ? n ?? 1 : undefined, perMonth: v === "mo" ? n : v === "wk" || v === "eo" ? (it.perWeek || it.everyOtherWeek ? it.perMonth : undefined) : undefined, total: v === "tot" ? n : undefined }); }}>
                    <option value="wk">주</option><option value="eo">격주</option><option value="mo">월</option><option value="tot">총</option></select></label>
                  <label>횟수<input inputMode="numeric" value={it.everyOtherWeek ?? it.perWeek ?? (it.total ? it.total : it.perWeek ? "" : it.perMonth ?? "")} onChange={(e) => { const n = num(e.target.value); if (it.everyOtherWeek !== undefined) up(i, { everyOtherWeek: n }); else if (it.total !== undefined && !it.perWeek) up(i, { total: n }); else if (it.perWeek !== undefined || (!it.perMonth && !it.total)) up(i, { perWeek: n }); else up(i, { perMonth: n }); }} /></label>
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
      <div className="actions"><small className="hint">{live ? "적용한 뒤 환자 수정 창에서 저장을 눌러야 환자명부에 반영됩니다." : "시안입니다. 저장하면 관리자·스케줄관리자가 함께 볼 수 있고, 환자명부의 실제 치료정보는 바뀌지 않습니다."}{saved ? ` · 마지막 저장 ${saved.by} ${when(saved.at)}` : ""}</small><span style={{ flex: 1 }} />
        {saved && onReset && !live && <button disabled={busy} onClick={async () => { if (!confirm("저장된 수정 내용을 지우고 자동 해석으로 되돌릴까요? 다른 사람에게도 지워집니다.")) return; setBusy(true); await onReset(); setBusy(false); }}>자동 해석으로 되돌리기</button>}<button onClick={onClose}>취소</button><button className="primary" disabled={busy} onClick={async () => { setBusy(true); await onSave(items.map((x) => ({ ...x, q: [] }))); setBusy(false); }}>{busy ? "저장 중…" : live ? "적용" : "저장"}</button></div>
    </div></div>
  );
}

