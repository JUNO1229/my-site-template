import { audit, body, HttpError, route } from "@/lib/server/auth";
import { q } from "@/lib/server/db";
import { checkConflicts, validAppt } from "@/lib/server/appt";
import crypto from "node:crypto";
import { logChange } from "@/lib/server/change";

export const dynamic = "force-dynamic";
const MAX_WEEKS = 12;
const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const add = (s: string, n: number) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const dayOf = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };

/** 반복 예약 — 시작일부터 N주 동안, 고른 요일마다 같은 시간·치료로 예약을 만든다.
 *  겹치는 날짜는 건너뛰고(만들지 않고) 이유와 함께 돌려준다. 만든 일정은 같은 series_id 로 묶인다. */
export const POST = route(async (req, _c, me) => {
  const b = await body(req); const v = await validAppt(b, me);
  const days = Array.isArray(b.days) ? [...new Set(b.days.map(Number).filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 6))] as number[] : [];
  const weeks = Number(b.weeks);
  if (!days.length) throw new HttpError(400, "반복할 요일을 선택해 주세요");
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > MAX_WEEKS) throw new HttpError(400, `반복 기간은 1~${MAX_WEEKS}주로 입력해 주세요`);
  if (v.status !== "예약") throw new HttpError(400, "반복 예약은 '예약' 상태로만 등록할 수 있습니다");
  const dates: string[] = [];
  for (let i = 0; i < weeks * 7; i++) { const d = add(v.date, i); if (days.includes(dayOf(d))) dates.push(d); }
  if (!dates.length) throw new HttpError(400, "선택한 기간에 해당 요일이 없습니다");
  const series = crypto.randomUUID(); const created: string[] = []; const skipped: { date: string; reason: string }[] = [];
  for (const date of dates) {
    try { await checkConflicts({ ...v, date }, undefined, me, false); }
    catch (e) { if (e instanceof HttpError && e.status === 409) { skipped.push({ date, reason: e.message }); continue; } throw e; }
    const nid = crypto.randomUUID();
    await q("INSERT INTO appts(id,patient_id,appt_date,appt_time,item_id,opt,status,memo,created_by,series_id) VALUES($1,$2,$3,$4,$5,$6,'예약',$7,$8,$9)",
      [nid, v.patientId, date, v.time, v.itemId, v.opt, v.memo, me.username, series]);
    await logChange(me, { apptId: nid, date, time: v.time, patientId: v.patientId, itemId: v.itemId, action: "create", detail: "반복 예약" });
    created.push(date);
  }
  await audit(me.username, "appt_repeat", `${v.date}부터 ${weeks}주 ${days.sort().map((d) => DOW[d]).join("")} ${v.time} ${v.itemId} patient=${v.patientId} 등록 ${created.length}건${skipped.length ? `, 겹쳐서 건너뜀 ${skipped.length}건` : ""}`);
  return { created, skipped };
}, { roles: ["admin", "manager", "therapist"] });
