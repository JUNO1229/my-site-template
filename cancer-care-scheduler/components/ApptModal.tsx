"use client";
import { useEffect, useRef, useState } from "react";
import { useStore } from "@/lib/store";
import { useToast } from "@/lib/toast";
import { OPTIONS, OPTION_LABEL, STATUSES, type Appt } from "@/lib/types";
import { addDays, dow, parse, pname } from "@/lib/util";
import { canEditRoom } from "@/lib/perm";
import { useCancelFollowing, useUi } from "@/lib/ui";
import { Icon } from "./Icons";
import { api } from "@/lib/api";
import DateField from "./DateField";
import { PlanChips, usePlanNotation } from "@/lib/planView";

export type Draft = Partial<Appt> & { date: string };
export default function ApptModal({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const { db, me, saveAppt, deleteAppt, refresh } = useStore(); const { openMove } = useUi(); const cancelFollowing = useCancelFollowing();
  // 반복 예약: 시작일부터 weeks주 동안 고른 요일마다 같은 시간으로 등록
  const [rep, setRep] = useState(false); const [repDays, setRepDays] = useState<number[] | null>(null); /* null = 아직 고르지 않음(치료일자의 요일이 기본) */ const [repWeeks, setRepWeeks] = useState(4); const [notice, setNotice] = useState("");
  const [tmpOpen, setTmpOpen] = useState(false); const [tmpName, setTmpName] = useState(""); const [tmpBusy, setTmpBusy] = useState(false);
  const { toast } = useToast(); const pn = usePlanNotation();
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(""); const [canForce, setCanForce] = useState(false);
  const [lastKeep, setLastKeep] = useState(false); const [q, setQ] = useState(""); const [added, setAdded] = useState<string[]>([]);
  const openedAt = useRef(Date.now()); const qRef = useRef<HTMLInputElement>(null);
  const [f, setF] = useState<Draft>({ time: "09:00", option: "", status: "예약", memo: "", itemId: db.items.find((i) => canEditRoom(me, i.roomId))?.id ?? db.items[0]?.id, patientId: "", ...draft });
  const set = (k: keyof Appt, v: string) => setF((p) => ({ ...p, [k]: v }));
  const item = db.items.find((i) => i.id === f.itemId);
  const patient = db.patients.find((p) => p.id === f.patientId);
  const writable = canEditRoom(me, item?.roomId);
  const repOn = rep && !f.id;
  const days = repDays ?? (f.date ? [parse(f.date).getDay()] : []);
  const repDates = repOn && f.date && repWeeks >= 1 && repWeeks <= 12 ? Array.from({ length: repWeeks * 7 }, (_, i) => addDays(f.date, i)).filter((d) => days.includes(parse(d).getDay())) : [];
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}(${dow(d)})`;
  const valid = !!f.patientId && !!f.itemId && !!f.time && !!f.date && (!repOn || repDates.length > 0);
  const addTemp = async () => {
    if (tmpBusy || tmpName.trim().length < 2) return; setTmpBusy(true); setErr("");
    try {
      const r = await api<{ id: string; reused?: boolean }>("/api/patients/temp", "POST", { name: tmpName.trim() });
      await refresh(); setF((p) => ({ ...p, patientId: r.id })); setTmpOpen(false); setTmpName(""); setQ("");
      toast(r.reused ? "이미 임시 등록된 환자입니다. 선택했습니다" : "임시 환자로 등록했습니다 — 상담실에서 정보를 입력하면 자동으로 합쳐집니다");
    } catch (e) { setErr((e as Error).message); } finally { setTmpBusy(false); }
  };
  const close = () => { setClosing(true); setTimeout(onClose, 180); };
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") close(); }; document.addEventListener("keydown", k); return () => document.removeEventListener("keydown", k); }); // eslint-disable-line
  /** keep=true: 등록 후 창을 닫지 않고 환자만 비워 다음 환자를 이어서 입력한다 */
  const submit = async (keep = false, force = false) => {
    if (!valid || busy) return;
    if (!f.id && Date.now() - openedAt.current < 600) return; // 창이 막 열릴 때의 더블클릭 오입력 방지
    setBusy(true); setErr(""); setCanForce(false); setNotice("");
    try {
      if (repOn) {
        const r = await api<{ created: string[]; skipped: { date: string; reason: string }[] }>("/api/appts/repeat", "POST", { ...f, status: "예약", days, weeks: repWeeks });
        await refresh();
        const who = `${pname(patient!)} ${f.time}${item ? ` · ${item.name}` : ""}`;
        if (r.created.length) setAdded((a) => [...a, `${who} 반복 ${r.created.length}건(${md(r.created[0])}~${md(r.created[r.created.length - 1])})`]);
        if (r.skipped.length) { // 겹쳐서 만들지 못한 날짜가 있으면 창을 닫지 않고 알려준다
          setNotice(`${r.created.length}건 등록, ${r.skipped.length}건은 겹쳐서 건너뛰었습니다 — ${r.skipped.map((x) => `${md(x.date)}: ${x.reason}`).join(" / ")}. 건너뛴 날짜는 시간을 바꿔 따로 등록해 주세요.`);
          toast(`반복 예약 ${r.created.length}건 등록 (${r.skipped.length}건 건너뜀)`); setRep(false); setBusy(false); return;
        }
        toast(`반복 예약 ${r.created.length}건을 등록했습니다`);
        if (keep) { setF((p) => ({ ...p, patientId: "", memo: "" })); setQ(""); setBusy(false); setTimeout(() => qRef.current?.focus(), 30); } else close();
        return;
      }
      await saveAppt({ ...f, force } as unknown as Appt);
      if (f.id && f.status === "취소" && draft.status !== "취소") cancelFollowing(f as Appt, true);
      if (keep && !f.id) {
        setAdded((a) => [...a, `${pname(patient!)} ${f.time}${item ? ` · ${item.name}` : ""}`]);
        toast(`${pname(patient!)}님 등록 — 다음 환자를 선택하세요`); setF((p) => ({ ...p, patientId: "", memo: "" })); setQ(""); setBusy(false);
        setTimeout(() => qRef.current?.focus(), 30);
      } else { toast(force ? "겹친 상태로 저장했습니다 — 충돌(⚠) 표시를 보고 나중에 정리해 주세요" : f.id ? "스케줄을 수정했습니다" : "스케줄을 등록했습니다"); close(); }
    } catch (e) { setErr((e as Error).message); setCanForce((e as Error & { code?: string }).code === "conflict"); setLastKeep(keep); setBusy(false); }
  };
  const del = async () => { if (!f.id || !confirm("이 스케줄을 삭제할까요?")) return; try { await deleteAppt(f.id); toast("스케줄을 삭제했습니다"); close(); } catch (e) { setErr((e as Error).message); } };
  const allowed = db.items.filter((i) => canEditRoom(me, i.roomId) || i.id === f.itemId);
  return (
    <div className={`overlay ${closing ? "out" : ""}`} onClick={close}>
      <div className="modal sheet" role="dialog" aria-modal="true" aria-label={f.id ? "스케줄 수정" : "스케줄 등록"} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><span className="grab" /><h3>{f.id ? "스케줄 수정" : "스케줄 등록"}</h3>
          <button className="icon-btn" aria-label="닫기" onClick={close}><Icon name="x" /></button></div>
        <div className="sheet-body">
          {!f.id && <label>환자 검색<input ref={qRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름·차트번호로 찾기" autoComplete="off" /></label>}
          <label>환자<select value={f.patientId} onChange={(e) => set("patientId", e.target.value)}>
            <option value="" disabled>환자를 선택하세요</option>
            {db.patients.filter((p) => (p.source !== "auto" && p.status !== "discharged" && (!q.trim() || (pname(p) + " " + p.chartNo).toLowerCase().includes(q.trim().toLowerCase()))) || p.id === f.patientId).map((p) => <option key={p.id} value={p.id}>{pname(p)} · 차트 {p.chartNo || "-"}</option>)}</select></label>
          {!f.id && (tmpOpen ? (
            <div className="tmpreg"><small className="hint">상담실에서 아직 환자명부에 입력하지 않은 환자입니다. 이름만 먼저 입력하면 임시 환자로 등록되고, 나중에 상담실이 등록하면 스케줄이 자동으로 합쳐집니다.</small>
              <div className="row"><input value={tmpName} onChange={(e) => setTmpName(e.target.value)} placeholder="환자 이름 (예: 홍길동)" maxLength={30} autoFocus onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTemp(); } }} />
                <button type="button" className="btn-soft" disabled={tmpBusy || tmpName.trim().length < 2} onClick={addTemp}>{tmpBusy ? "등록 중…" : "임시 등록"}</button>
                <button type="button" className="btn-ghost" onClick={() => setTmpOpen(false)}>취소</button></div></div>
          ) : <button type="button" className="linkbtn" onClick={() => setTmpOpen(true)}>+ 명단에 없는 환자 (이름만 먼저 임시 등록)</button>)}
          {patient && (patient.plan || patient.notes) && (() => { const v = pn.of(patient); const chips = !!patient.plan && pn.ready && v.items.length > 0;
            return <div className="hint planhint" title={patient.plan ? `원문: ${patient.plan}` : undefined}>{chips ? <PlanChips items={v.items} notes={v.notes} cats={pn.cats} /> : patient.plan}{patient.notes && <span className="plannote">{chips || !patient.plan ? "" : " / "}{patient.notes}</span>}</div>; })()}
          <div className="row">
            <label>치료일자<DateField value={f.date} onChange={(v) => set("date", v)} /></label>
            <label>시작시간<input type="time" value={f.time} onChange={(e) => set("time", e.target.value)} /></label>
          </div>
          {!f.id && <label className="chk repchk"><input type="checkbox" checked={rep} onChange={(e) => { setRep(e.target.checked); if (e.target.checked) set("status", "예약"); }} />반복 예약 (요일·기간을 정해 한 번에 등록)</label>}
          {repOn && <div className="repbox">
            <div className="fieldlabel">반복 요일</div>
            <div className="chips">{[1, 2, 3, 4, 5, 6, 0].map((d) => <button key={d} type="button" className={`chip ${days.includes(d) ? "on" : ""}`} aria-pressed={days.includes(d)}
              onClick={() => setRepDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])}>{"일월화수목금토"[d]}</button>)}</div>
            <div className="row repweeks"><label>반복 기간<span className="unitin"><input type="number" inputMode="numeric" min={1} max={12} value={repWeeks || ""} onChange={(e) => setRepWeeks(Math.floor(Number(e.target.value)))} />주</span></label>
              <small className="hint">치료일자 {f.date ? md(f.date) : "-"}부터 {repWeeks || "?"}주 동안, 시작시간 {f.time}에 등록합니다. (최대 12주)</small></div>
            <p className="hint repprev">{repDates.length ? <><b>총 {repDates.length}건</b> · {repDates.map(md).join(", ")}</> : repWeeks >= 1 && repWeeks <= 12 ? "요일을 하나 이상 선택해 주세요." : "반복 기간은 1~12주로 입력해 주세요."}</p>
          </div>}
          <label>치료<select value={f.itemId} onChange={(e) => set("itemId", e.target.value)}>
            {db.rooms.filter((r) => allowed.some((i) => i.roomId === r.id)).map((r) => <optgroup key={r.id} label={r.name}>
              {allowed.filter((i) => i.roomId === r.id).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</optgroup>)}</select></label>
          {item && item.slots.length > 0 && <div className="chips" aria-label="추천 시작시간">{item.slots.map((s) =>
            <button key={s} type="button" className={f.time === s ? "chip on" : "chip"} onClick={() => set("time", s)}>{s}</button>)}</div>}
          <div className="fieldlabel">치료상태</div>
          <div className="chips">{STATUSES.map((s) => <button key={s} type="button" disabled={repOn && s !== "예약"} className={`chip ${f.status === s ? "on" : ""}`} onClick={() => set("status", s)}>{s}</button>)}</div>
          <div className="fieldlabel">치료옵션</div>
          <div className="chips">{OPTIONS.map((o) => <button key={o || "none"} type="button" className={`chip ${(f.option === o || (o === "" && f.option === "J")) ? "on" : ""}`} onClick={() => set("option", o)}>{OPTION_LABEL[o]}</button>)}</div>
          <label>비고<input value={f.memo} onChange={(e) => set("memo", e.target.value)} placeholder="필요한 메모를 입력하세요" /></label>
          {added.length > 0 && <p className="hint addedlist"><b>이번에 등록한 스케줄 {added.length}건</b><br />{added.join(" / ")}</p>}
          {notice && <p className="err warn"><Icon name="alert" size={16} /> {notice}</p>}
          {err && <p className="err"><Icon name="alert" size={16} /> {err}</p>}
          {canForce && <button type="button" className="btn-ghost danger" disabled={busy} onClick={() => submit(lastKeep, true)}>겹쳐도 일단 등록</button>}
          {canForce && <small className="hint">겹친 일정은 충돌(⚠)로 표시됩니다. 등록 후 안 하시는 분의 일정을 취소·삭제해 정리해 주세요.</small>}
          {!writable && <p className="hint">조회 권한만 있어 수정할 수 없습니다.</p>}
        </div>
        <div className="sheet-foot">
          {f.id && writable && <button className="btn-ghost danger" onClick={del}><Icon name="trash" size={18} />삭제</button>}
          {f.id && writable && (draft.status === "예약" || (draft.status === "연기" && !/로 옮김/.test(draft.memo ?? ""))) && <button className="btn-ghost" onClick={() => { close(); setTimeout(() => openMove(draft as Appt), 200); }}>다른 날로 옮기기</button>}
          {writable && !f.id && <button className="btn-ghost" disabled={!valid || busy} onClick={() => submit(true)}>등록 후 계속 입력</button>}
          {writable && <button className="cta" disabled={!valid || busy} onClick={() => submit(false)}>{busy ? "저장 중…" : f.id ? "저장" : repOn ? `반복 ${repDates.length}건 등록` : added.length ? "등록 후 닫기" : "등록"}</button>}
        </div>
      </div>
    </div>
  );
}
