"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icons";
import type { Patient } from "@/lib/types";
import { useAppts, useStore } from "@/lib/store";
import { addDays, parse, pad, pname, recLabel, samePerson, todayStr, toMin, ymd } from "@/lib/util";
import { PageSkeleton } from "@/components/Ui";
import { useFitRows } from "@/lib/ui";

const shown1 = (p: Patient) => pname(p) + (p.status === "discharged" ? " · 퇴원" : "");
/** 이름·차트번호로 검색해서 고르는 환자 선택칸 */
function PatientPicker({ list, value, onPick }: { list: Patient[]; value?: Patient; onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false); const [kw, setKw] = useState(""); const [hi, setHi] = useState(0);
  const ref = useRef<HTMLDivElement>(null); const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", off); return () => document.removeEventListener("mousedown", off);
  }, [open]);
  const k = kw.trim().toLowerCase();
  const shown = k ? list.filter((p) => p.name.toLowerCase().includes(k) || p.chartNo.toLowerCase().includes(k)) : list;
  const pick = (p?: Patient) => { if (!p) return; onPick(p.id); setOpen(false); setKw(""); input.current?.blur(); };
  return (
    <div className="ppick" ref={ref}>
      <Icon name="search" size={16} />
      <input ref={input} className="qinput" role="combobox" aria-expanded={open} aria-label="환자 검색" autoComplete="off" placeholder={value ? shown1(value) : "환자 이름·차트번호 검색"}
        value={open ? kw : value ? shown1(value) : ""} onFocus={() => { setOpen(true); setKw(""); setHi(0); }} onChange={(e) => { setKw(e.target.value); setHi(0); setOpen(true); }}
        onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(h + 1, shown.length - 1)); } else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
          else if (e.key === "Enter") { e.preventDefault(); pick(shown[hi]); } else if (e.key === "Escape") { setOpen(false); input.current?.blur(); } e.stopPropagation(); }} />
      {open && <div className="ppick-pop" role="listbox">
        {shown.length === 0 && <p className="empty">검색 결과가 없습니다</p>}
        {shown.slice(0, 80).map((p, i) => <button key={p.id} type="button" role="option" aria-selected={p.id === value?.id} className={`${i === hi ? "hi" : ""} ${p.id === value?.id ? "on" : ""}`} onMouseEnter={() => setHi(i)} onMouseDown={(e) => { e.preventDefault(); pick(p); }}>
          <b>{p.name}{p.status === "discharged" && <em className="tmpbadge" style={{ background: "var(--field)", color: "var(--text2)" }}>퇴원</em>}</b><span>{p.ward === "외" ? "외래" : p.ward ? `${p.ward}병동` : ""}{p.bed ? ` ${p.bed}` : ""}</span><small>{p.status === "discharged" && p.dischargeDate ? `${p.dischargeDate} 퇴원` : p.chartNo ? `차트 ${p.chartNo}` : ""}</small></button>)}
      </div>}
    </div>
  );
}

export default function CalendarPage() {
  const { db, ready } = useStore();
  const [pid, setPid] = useState("");
  const [ym, setYm] = useState(todayStr().slice(0, 7));
  const current = db.patients.filter((p) => p.source !== "auto" && p.status !== "discharged");
  // 검색 목록: 현재 환자 + 퇴원한 환자. 한 사람의 기록이 여러 개면 하나만(현재 기록 우선, 없으면 가장 최근 퇴원 기록) 보여준다
  const pickList = (() => {
    const names = new Set(current.map((p) => p.name)); const best = new Map<string, Patient>();
    for (const p of db.patients) {
      if (p.source === "auto" || p.source === "temp" || p.status !== "discharged" || names.has(p.name)) continue;
      const o = best.get(p.name); if (!o || (p.dischargeDate || "") > (o.dischargeDate || "")) best.set(p.name, p);
    }
    return [...current, ...[...best.values()].sort((a, b) => a.name.localeCompare(b.name, "ko"))];
  })();
  const patient = db.patients.find((p) => p.id === pid) ?? current[0] ?? db.patients[0];
  const first = parse(`${ym}-01`);
  const gridStart = addDays(ymd(first), -((first.getDay() + 6) % 7));
  // 병동을 옮기거나 퇴원 후 다시 등록되면 환자 기록이 나뉘므로, 같은 사람의 모든 기록 일정을 함께 보여준다
  const recs = samePerson(db.patients, patient); const recIds = recs.map((r) => r.id);
  const appts = useAppts(gridStart, addDays(gridStart, 41), recIds.join(",") || "none");
  const calRef = useFitRows([ready, ym, patient?.id, appts.length]); // 달력을 화면 아래 끝까지 채운다
  if (!ready) return <PageSkeleton />;
  const cells = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i)).filter((_, i, a) => i < 35 || a[35].startsWith(ym));
  const shift = (n: number) => { const d = new Date(first); d.setMonth(d.getMonth() + n); setYm(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`); };
  return (
    <div className="pcal">
      <div className="toolbar no-print"><h2>환자별 치료캘린더</h2>
        <PatientPicker list={pickList} value={patient} onPick={setPid} />
        <div className="datebar"><button onClick={() => shift(-1)}>◀</button><b>{ym}</b><button onClick={() => shift(1)}>▶</button></div>
        <button onClick={() => window.print()}>인쇄</button>
        {recs.length > 1 && <span className="hint no-print">이전 기록 포함: {recs.filter((r) => r.id !== patient?.id).map(recLabel).join(", ")}</span>}</div>
      <h3 className="print-title">무등산생태요양병원 {pname(patient)} 님의 {Number(ym.slice(5))}월 치료스케줄</h3>
      <div className="cal fit" ref={calRef} style={{ "--weeks": cells.length / 7 } as React.CSSProperties}>
        {["월", "화", "수", "목", "금", "토", "일"].map((d) => <div key={d} className="dh">{d}</div>)}
        {cells.map((d) => {
          const list = appts.filter((a) => a.date === d && recIds.includes(a.patientId) && a.status !== "취소").sort((a, b) => toMin(a.time) - toMin(b.time));
          return (
            <div key={d} className={`day ${d.startsWith(ym) ? "" : "out"} ${d === todayStr() ? "today" : ""}`}>
              <div className="dn">{Number(d.slice(8))}</div>
              <div className="evs">{list.map((a) => <div key={a.id} className={`ev s-${a.status}`} title={`${a.time} ${db.items.find((i) => i.id === a.itemId)?.name ?? ""}${a.option ? " · " + a.option : ""} (${a.status})`}><b>{a.time}</b> {db.items.find((i) => i.id === a.itemId)?.name}{a.option && <em>{a.option}</em>}</div>)}</div>
            </div>);
        })}
      </div>
    </div>
  );
}
