"use client";
import { Fragment, useMemo, useState } from "react";
import DatePicker from "@/components/DatePicker";
import ApptCard from "@/components/ApptCard";
import { PageSkeleton } from "@/components/Ui";
import { useAppts, useChanges, useStore } from "@/lib/store";
import { useFitRows, useNow, useStatusChange, useUi } from "@/lib/ui";
import { canEditRoom } from "@/lib/perm";
import { isOff } from "@/lib/types";
import { addDays, findConflicts, label, mondayOf, todayStr, toMin } from "@/lib/util";

export default function RoomPage() {
  const { db, ready, me } = useStore(); const { openAppt } = useUi(); const setStatus = useStatusChange();
  const [roomId, setRoomId] = useState("");
  const [date, setDate] = useState(todayStr());
  const rooms = db.rooms.filter((r) => r.active);
  const own = me?.role === "therapist" ? (rooms.find((r) => r.id === me.roomIds[0]) ?? rooms.find((r) => me.roomIds.includes(r.id))) : undefined; // 담당 치료실이 여러 개면 첫 번째(본인 치료실)를 먼저 보여준다
  const room = rooms.find((r) => r.id === roomId) ?? own ?? rooms[0];
  const mon = mondayOf(date); const days = [0, 1, 2, 3, 4].map((i) => addDays(mon, i));
  const appts = useAppts(mon, addDays(mon, 4)); const changes = useChanges(mon, addDays(mon, 4));
  const chgOf = useMemo(() => { const m = new Map<string, typeof changes>(); changes.forEach((c) => m.set(c.apptId, [...(m.get(c.apptId) ?? []), c])); return m; }, [changes]);
  const now = useNow(); const today = todayStr(); const nowMin = now.getHours() * 60 + now.getMinutes();
  const conflicts = useMemo(() => findConflicts(appts, db.items), [appts, db.items]);
  const weekRef = useFitRows([ready, room?.id, date, appts.length]);
  if (!ready || !room) return <PageSkeleton />;
  const lanes = db.items.filter((i) => i.roomId === room.id);
  return (
    <div className="mon roomweek">
      <div className="toolbar"><h2>치료실별 스케줄</h2>
        <div className="seg">{rooms.map((r) => <button key={r.id} className={r.id === room.id ? "on" : ""} onClick={() => setRoomId(r.id)}>{r.name}</button>)}</div>
        {room.therapist && <span className="hint">담당 {room.therapist}</span>}</div>
      <DatePicker date={date} setDate={setDate} />
      {(() => {
        // 통합모니터링과 같은 형태: 요일 칸들이 같은 시간 줄(8~11시, 13~16시)을 함께 쓴다. 그 밖의 시간은 일정이 있을 때만 줄이 생긴다
        const mine = appts.filter((a) => lanes.some((l) => l.id === a.itemId)).sort((a, b) => toMin(a.time) - toMin(b.time));
        const hours = [...new Set([8, 9, 10, 11, 13, 14, 15, 16, ...mine.map((a) => Math.floor(toMin(a.time) / 60))])].sort((x, y) => x - y);
        const nowH = Math.floor(nowMin / 60); const can = canEditRoom(me, room.id); let ci = 0;
        return (
          <div className="tgrid" ref={weekRef} style={{ "--n": 5, gridTemplateRows: `auto repeat(${hours.length},minmax(min-content,1fr)) auto` } as React.CSSProperties}>
            <div className="tg-corner">시간</div>
            {days.map((d) => { const list = mine.filter((a) => a.date === d);
              return <header key={d} className={`tg-day ${d === date ? "sel" : ""}`} role="button" tabIndex={0} aria-pressed={d === date} onClick={() => setDate(d)} onKeyDown={(e) => { if (e.key === "Enter") setDate(d); }}>
                <div><b className="dh-compact">{Number(d.slice(5, 7))}월 {Number(d.slice(8))}일 ({label(d).slice(-2, -1)})</b>{d === today && <small>오늘</small>}</div><span className="mini">{list.filter((a) => a.status === "완료").length}/{list.filter((a) => !isOff(a.status)).length}</span></header>; })}
            {hours.map((h) => <Fragment key={h}>
              <div className={`tg-time ${days.includes(today) && h === nowH ? "now" : ""}`}>{h}시</div>
              {days.map((d) => { const l = mine.filter((a) => a.date === d && Math.floor(toMin(a.time) / 60) === h);
                return <div key={d} className={`tg-cell ${d === today && h === nowH ? "now" : ""} ${l.length ? "" : "free"} ${d === date ? "seld" : ""}`}>
                  {l.map((a) => <ApptCard key={a.id} changes={chgOf.get(a.id)} a={a} patient={db.patients.find((p) => p.id === a.patientId)} item={db.items.find((x) => x.id === a.itemId)} room={room} conflict={conflicts.get(a.id)}
                    today={today} nowMin={nowMin} me={me} onOpen={openAppt} onStatus={setStatus} showRoom={false} delay={Math.min(ci++, 10) * 35} compact hideItem={lanes.length <= 1} />)}
                  {!l.length && can && <button className="tg-add" aria-label={`${d} ${h}시에 스케줄 등록`} title="이 시간에 스케줄 등록" onClick={() => openAppt({ date: d, itemId: lanes[0]?.id, time: `${String(h).padStart(2, "0")}:00` })}>+</button>}</div>; })}
            </Fragment>)}
            <div className="tg-foot0" />
            {days.map((d) => <div key={d} className={`tg-foot ${d === date ? "seld" : ""}`}>{can && <button className="add" onClick={() => openAppt({ date: d, itemId: lanes[0]?.id })}>+ 추가</button>}</div>)}
          </div>);
      })()}
    </div>
  );
}
