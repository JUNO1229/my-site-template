"use client";
import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import type { ApptChange, DB } from "@/lib/types";
import { dow } from "@/lib/util";
import { Icon } from "./Icons";

export const CHANGE_LABEL: Record<ApptChange["action"], string> = { create: "신규", update: "변경", cancel: "취소", postpone: "연기", restore: "되돌림", delete: "삭제" };
const hm = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const md = (iso: string) => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()}`; };
/** 변경 한 건을 한 줄로: "09:12 김강자 · 변경 10:20 → 11:20" (전날 저녁 변경이면 날짜도 붙인다) */
const localDate = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export const changeAt = (c: ApptChange) => `${localDate(c.at) !== c.date ? md(c.at) + " " : ""}${hm(c.at)}`;
export const changeLine = (c: ApptChange) => `${changeAt(c)} ${c.byName} · ${CHANGE_LABEL[c.action]}${c.detail ? ` ${c.detail}` : ""}`;
export const roomName = (db: DB, c: ApptChange) => db.rooms.find((r) => r.id === c.roomId)?.name ?? "";

/** 당일 변경 내역 창 — 치료일 전날 18시 이후의 신규·변경·취소·연기·삭제를 시간순으로 보여준다 */
export default function ChangesModal({ date, changes, roomId, onClose }: { date: string; changes: ApptChange[]; roomId?: string; onClose: () => void }) {
  const { db } = useStore(); const [room, setRoom] = useState(roomId ?? ""); const [closing, setClosing] = useState(false);
  const close = () => { setClosing(true); setTimeout(onClose, 180); };
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") close(); }; document.addEventListener("keydown", k); return () => document.removeEventListener("keydown", k); }); // eslint-disable-line
  const list = changes.filter((c) => c.date === date); const shown = room ? list.filter((c) => c.roomId === room) : list;
  const rooms = db.rooms.filter((r) => list.some((c) => c.roomId === r.id));
  return (
    <div className={`overlay ${closing ? "out" : ""}`} onClick={close}>
      <div className="modal chgmodal" role="dialog" aria-modal="true" aria-label="당일 변경 내역" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h3>당일 변경 내역 <small>{Number(date.slice(5, 7))}월 {Number(date.slice(8))}일 ({dow(date)}) · {shown.length}건</small></h3><button className="icon-btn" aria-label="닫기" onClick={close}><Icon name="x" /></button></div>
        <p className="hint chghint">치료일 전날 18시 이후에 새로 등록·변경·취소·연기·삭제된 일정입니다. 완료 처리와 비고·옵션 수정은 포함하지 않습니다.</p>
        {rooms.length > 1 && <div className="chips chgrooms"><button className={`chip ${room ? "" : "on"}`} onClick={() => setRoom("")}>전체 {list.length}</button>
          {rooms.map((r) => <button key={r.id} className={`chip ${room === r.id ? "on" : ""}`} onClick={() => setRoom(r.id)}>{r.name} {list.filter((c) => c.roomId === r.id).length}</button>)}</div>}
        <div className="chglist">{shown.length ? shown.map((c) => (
          <div key={c.id} className="chgrow">
            <span className="chg-at">{changeAt(c)}</span>
            <em className={`chgtag a-${c.action}`}>{CHANGE_LABEL[c.action]}</em>
            <div className="chg-main"><b>{c.patientName || "?"}</b> <span>{roomName(db, c)}{db.items.find((i) => i.id === c.itemId && i.name !== roomName(db, c)) ? ` · ${db.items.find((i) => i.id === c.itemId)!.name}` : ""} · {c.time}</span>{c.detail && <small>{c.detail}</small>}</div>
            <span className="chg-by">{c.byName}</span>
          </div>)) : <p className="empty">당일 변경된 일정이 없습니다</p>}</div>
      </div>
    </div>
  );
}
