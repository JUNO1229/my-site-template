"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { applyCatalog, parsePlan, shortOf, type CatEntry, type PlanItem } from "./planParse";

/** 치료정보 새 표기(칩) — '치료정보 표기 확인' 화면과 환자명부가 같이 쓴다.
 *  원문(patients.plan)은 그대로 두고, 화면에 보여줄 때만 해석해서 칩으로 바꾼다. */
export type It = PlanItem & { memo?: string };
export interface CatView extends CatEntry { category: string }
export interface Chip { h: string; t: string; fol?: boolean; q?: boolean }

/** 새 표기 한 항목: [치료(약식+종류·단계)] · [횟수 또는 수량 · 옵션] */
export function parts(it: It): [string, string] {
  let head = shortOf(it.code);
  if (it.code === "abn" || it.code === "isk") head += (it.variant ?? "") + (it.stage ?? "");
  if (it.code === "mes" && it.variant === "F") head = "메시마F";
  let tail = "";
  if (it.qty) tail = `${it.qty}${it.unit ?? ""}`;
  else {
    tail = it.everyOtherWeek ? `격주${it.everyOtherWeek > 1 ? it.everyOtherWeek : ""}` : it.perWeek ? `주${it.perWeek}` : it.perMonth ? `월${it.perMonth}` : it.total ? `총${it.total}회` : "";
    if ((it.perWeek || it.everyOtherWeek) && it.perMonth) tail += `/월${it.perMonth}`; // 월 횟수는 입력된 경우에만(자동 계산 없음)
  }
  if (it.option) tail += (tail ? "·" : "") + it.option;
  return [head, tail];
}
/** 한 항목 → 칩 목록. 후속치료(도수·림프·파동·역박동)는 본 치료 뒤에 각각의 칩으로 풀어 적는다 */
export function chipsOf(it: It): Chip[] {
  const [h, t] = parts(it); const qs = it.q ?? [];
  const fl = (it.follow ?? []).filter((f) => f.n == null || f.n > 0);
  // 확인 필요 표시는 해당 칩에만: 본 치료 칩은 후속치료 외의 질문이 있을 때, 후속 칩은 횟수가 없거나 기준을 알 수 없을 때
  return [{ h, t, q: qs.some((x) => !x.startsWith("후속치료")) }, ...fl.map((f) => { const b = f.basis ?? it.followBasis; const known = b === "week" || b === "month" || b === "biweek"; return { q: qs.some((x) => x.startsWith("후속치료")) && (f.n == null || !known), h: f.item, t: [f.n == null ? "" : b === "biweek" ? `격주${f.n > 1 ? f.n : ""}${f.perMonth ? `/월${f.perMonth}` : ""}` : `${b === "month" ? "월" : b === "week" ? "주" : ""}${f.n}${known ? "" : "회"}${b === "week" && f.perMonth ? `/월${f.perMonth}` : ""}`, f.opt ?? ""].filter(Boolean).join("·"), fol: true }; })];
}
const kindOf = (cats: CatView[], code: string) => { const c = cats.find((x) => x.code === code); return c?.category === "주사" ? "inj" : c?.kind === "qty" ? "med" : "room"; };

/** 칩 묶음. notes = 치료 항목으로 해석하지 못한 문구(회색 칩으로 그대로 보여 준다) */
export function PlanChips({ items, cats, notes, flags = false }: { items: It[]; cats: CatView[]; notes?: string[]; flags?: boolean }) {
  return <span className="pdchips">{items.map((x, i) => <span key={i} className="pdgrp">{chipsOf(x).map((ch, j) =>
    <span key={j} className={`pdchip k-${kindOf(cats, x.code)} ${ch.fol ? "fol" : ""} ${flags && ch.q ? "q" : ""}`} title={(ch.fol ? `${x.name} 후속치료: ${ch.h}` : x.name) + (x.memo ? ` — ${x.memo}` : "") + (flags && ch.q ? " (확인 필요)" : "")}><b>{ch.h}</b>{ch.t && <><i>·</i>{ch.t}</>}</span>)}
    {x.memo && <span className="pdchip k-note" title="메모">{x.memo}</span>}</span>)}
    {(notes ?? []).map((n, i) => <span key={`n${i}`} className="pdchip k-note" title="치료 항목으로 해석하지 못한 문구(원문 그대로)">{n}</span>)}</span>;
}
/** 출력용 글자 표기: PJ·주2/월8 (림프·주1, 도수·주1), 메시마·40포 */
export function planText(items: It[], notes: string[] = []): string {
  const one = (c: Chip) => c.h + (c.t ? `·${c.t}` : "");
  return [...items.map((x) => { const [m, ...f] = chipsOf(x); return one(m) + (f.length ? ` (${f.map(one).join(", ")})` : "") + (x.memo ? ` [${x.memo}]` : ""); }), ...notes].join(", ");
}

export interface PlanView { items: It[]; notes: string[]; draft: boolean }
/** 환자의 치료정보를 새 표기로 바꿔 주는 도구. 표기 확인 화면에서 저장한 수정본이 있고 그 뒤로 원문이 바뀌지 않았으면 수정본을, 아니면 자동 해석을 쓴다 */
export function usePlanNotation() {
  const [cats, setCats] = useState<CatView[]>([]); const [ver, setVer] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, { items: It[]; src: string | null }>>({});
  useEffect(() => {
    api<{ items: CatView[] }>("/api/treatments").then((r) => { applyCatalog(r.items); setCats(r.items); }).catch(() => {}).finally(() => setVer((v) => v + 1));
    api<{ drafts: { patientId: string; items: It[]; planSrc: string | null }[] }>("/api/plan-drafts").then((r) => setDrafts(Object.fromEntries(r.drafts.map((d) => [d.patientId, { items: d.items, src: d.planSrc }])))).catch(() => {});
  }, []);
  const cache = useMemo(() => new Map<string, PlanView>(), [ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const of = useCallback((p: { id?: string; plan?: string }): PlanView => {
    const plan = p.plan || ""; const d = p.id ? drafts[p.id] : undefined;
    if (d && (d.src == null || d.src === plan)) return { items: d.items, notes: [], draft: true };
    let v = cache.get(plan); if (!v) { const r = parsePlan(plan); v = { items: r.items, notes: r.notes, draft: false }; cache.set(plan, v); }
    return v;
  }, [drafts, cache]);
  const setDraft = useCallback((id: string, items: It[], src: string) => setDrafts((d) => ({ ...d, [id]: { items, src } })), []);
  return { ready: ver > 0, cats, of, setDraft };
}
