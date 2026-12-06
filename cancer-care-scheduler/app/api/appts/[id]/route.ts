import { audit, body, HttpError, route } from "@/lib/server/auth";
import { q } from "@/lib/server/db";
import { canEditRoom } from "@/lib/perm";
import { checkConflicts, validAppt } from "@/lib/server/appt";
import { isOff } from "@/lib/server/validate";
import { logChange, mmdd } from "@/lib/server/change";

async function existingRoom(id: string) {
  const r = (await q("SELECT i.room_id FROM appts a JOIN items i ON i.id=a.item_id WHERE a.id=$1", [id]))[0];
  if (!r) throw new HttpError(404, "스케줄을 찾을 수 없습니다");
  return r.room_id as string;
}
export const PUT = route(async (req, ctx, me) => {
  const { id } = await ctx.params;
  if (!canEditRoom(me, await existingRoom(id))) throw new HttpError(403, "이 치료실의 스케줄을 수정할 권한이 없습니다");
  const b = await body(req); const v = await validAppt(b, me);
  // 날짜·시간·치료·환자가 바뀌거나 취소·연기를 되돌릴 때만 검사 (이미 겹쳐 있는 기존 일정의 상태 변경은 막지 않는다)
  const old = (await q("SELECT patient_id,appt_date,appt_time,item_id,status FROM appts WHERE id=$1", [id]))[0];
  const moved = old.patient_id !== v.patientId || old.appt_date !== v.date || old.appt_time !== v.time || old.item_id !== v.itemId || (isOff(old.status) && !isOff(v.status));
  const forced = moved ? await checkConflicts(v, id, me, b.force === true) : false;
  await q("UPDATE appts SET patient_id=$2,appt_date=$3,appt_time=$4,item_id=$5,opt=$6,status=$7,memo=$8,updated_at=now() WHERE id=$1",
    [id, v.patientId, v.date, v.time, v.itemId, v.opt, v.status, v.memo]);
  await audit(me.username, "appt_update", `${id} ${v.date} ${v.time} ${v.status}${forced ? " (겹친 채 등록)" : ""}`);
  // 당일 변경 기록: 날짜·시간·치료·환자 변경과 취소·연기·되돌리기만 남긴다 (완료 처리, 비고·옵션 수정은 제외)
  const base = { apptId: id, patientId: v.patientId, itemId: v.itemId };
  if (old.appt_date !== v.date) {
    await logChange(me, { apptId: id, date: old.appt_date, time: old.appt_time, patientId: old.patient_id, itemId: old.item_id, action: "update", detail: `${mmdd(v.date)} ${v.time}(으)로 날짜 변경` });
    await logChange(me, { ...base, date: v.date, time: v.time, action: "create", detail: `${mmdd(old.appt_date)} ${old.appt_time}에서 옮겨 옴` });
  } else {
    const d: string[] = [];
    if (old.appt_time !== v.time) d.push(`${old.appt_time} → ${v.time}`);
    if (old.item_id !== v.itemId) { const nm = await q("SELECT id,name FROM items WHERE id = ANY($1::text[])", [[old.item_id, v.itemId]]); const n = (x: string) => nm.find((r) => r.id === x)?.name ?? x; d.push(`치료 ${n(old.item_id)} → ${n(v.itemId)}`); }
    if (old.patient_id !== v.patientId) { const nm = await q("SELECT id,name FROM patients WHERE id = ANY($1::text[])", [[old.patient_id, v.patientId]]); const n = (x: string) => nm.find((r) => r.id === x)?.name ?? "?"; d.push(`환자 ${n(old.patient_id)} → ${n(v.patientId)}`); }
    if (d.length) await logChange(me, { ...base, date: v.date, time: v.time, action: "update", detail: d.join(", ") });
  }
  if (old.status !== v.status) {
    const act = v.status === "취소" ? "cancel" : v.status === "연기" ? "postpone" : isOff(old.status) ? "restore" : null;
    if (act) await logChange(me, { ...base, date: v.date, time: v.time, action: act, detail: act === "restore" ? `${old.status} → ${v.status}` : "" });
  }
}, { roles: ["admin", "manager", "therapist"] });
export const DELETE = route(async (_r, ctx, me) => {
  const { id } = await ctx.params;
  if (!canEditRoom(me, await existingRoom(id))) throw new HttpError(403, "이 치료실의 스케줄을 삭제할 권한이 없습니다");
  const old = (await q("SELECT patient_id,appt_date,appt_time,item_id,status FROM appts WHERE id=$1", [id]))[0];
  if (old) await logChange(me, { apptId: id, date: old.appt_date, time: old.appt_time, patientId: old.patient_id, itemId: old.item_id, action: "delete", detail: `삭제 전 상태: ${old.status}` });
  await q("DELETE FROM appts WHERE id=$1", [id]);
  await audit(me.username, "appt_delete", id);
}, { roles: ["admin", "manager", "therapist"] });
