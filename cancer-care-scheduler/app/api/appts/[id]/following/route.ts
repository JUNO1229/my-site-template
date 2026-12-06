import { audit, HttpError, route } from "@/lib/server/auth";
import { q } from "@/lib/server/db";
import { canEditRoom, type Me } from "@/lib/perm";
import { logChange } from "@/lib/server/change";

export const dynamic = "force-dynamic";
/** 이 일정 '이후'의 예약: 반복 예약으로 만든 일정이면 같은 반복 묶음, 아니면 같은 환자·같은 치료의 이후 날짜 일정 (상태가 '예약'인 것만) */
async function following(id: string, me: Me) {
  const a = (await q("SELECT a.id,a.patient_id,a.item_id,a.appt_date,a.appt_time,a.series_id,i.room_id FROM appts a JOIN items i ON i.id=a.item_id WHERE a.id=$1", [id]))[0];
  if (!a) throw new HttpError(404, "스케줄을 찾을 수 없습니다");
  if (!canEditRoom(me, a.room_id)) throw new HttpError(403, "이 치료실의 스케줄을 수정할 권한이 없습니다");
  const after = "(appt_date>$2 OR (appt_date=$2 AND appt_time>$3)) AND status='예약' AND id<>$1";
  const rows = a.series_id
    ? await q(`SELECT id,appt_date,appt_time FROM appts WHERE series_id=$4 AND ${after} ORDER BY appt_date,appt_time`, [id, a.appt_date, a.appt_time, a.series_id])
    : await q(`SELECT id,appt_date,appt_time FROM appts WHERE patient_id=$4 AND item_id=$5 AND ${after} ORDER BY appt_date,appt_time`, [id, a.appt_date, a.appt_time, a.patient_id, a.item_id]);
  return { rows, series: !!a.series_id, patientId: a.patient_id as string, itemId: a.item_id as string };
}
export const GET = route(async (_r, ctx, me) => {
  const { id } = await ctx.params; const f = await following(id, me);
  return { series: f.series, appts: f.rows.map((r) => ({ id: r.id, date: r.appt_date, time: r.appt_time })) };
}, { roles: ["admin", "manager", "therapist"] });

/** 이후 예약을 모두 '취소'로 바꾼다 (삭제하지 않으므로 되돌릴 수 있다) */
export const POST = route(async (_r, ctx, me) => {
  const { id } = await ctx.params; const f = await following(id, me);
  if (f.rows.length) await q("UPDATE appts SET status='취소', updated_at=now() WHERE id = ANY($1::text[]) AND status='예약'", [f.rows.map((r) => r.id)]);
  for (const r of f.rows) await logChange(me, { apptId: r.id, date: r.appt_date, time: r.appt_time, patientId: f.patientId, itemId: f.itemId, action: "cancel", detail: "이후 일정 함께 취소" });
  await audit(me.username, "appt_cancel_following", `${id} 이후 ${f.rows.length}건 취소`);
  return { cancelled: f.rows.length };
}, { roles: ["admin", "manager", "therapist"] });
