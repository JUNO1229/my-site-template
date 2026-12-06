import { q } from "./db";

/** 일정 변경 기록(당일 변경 표시용). 접속기록(audit_log)과 달리 무엇이 어떻게 바뀌었는지를 치료일자·치료실 기준으로 남긴다.
 *  action: create 신규 / update 변경(시간·치료·환자) / cancel 취소 / postpone 연기 / restore 예약으로 되돌림 / delete 삭제 */
export type ChangeAction = "create" | "update" | "cancel" | "postpone" | "restore" | "delete";
export const mmdd = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;

export async function logChange(me: { username: string; name: string }, c: { apptId: string; date: string; time: string; patientId: string; itemId: string; action: ChangeAction; detail?: string }) {
  try {
    await q(`INSERT INTO appt_changes(appt_id,appt_date,appt_time,patient_id,patient_name,item_id,room_id,action,detail,by_username,by_name)
      SELECT $1,$2,$3,$4,coalesce((SELECT name FROM patients WHERE id=$4),''),$5,coalesce((SELECT room_id FROM items WHERE id=$5),''),$6,$7,$8,$9`,
      [c.apptId, c.date, c.time, c.patientId, c.itemId, c.action, (c.detail ?? "").slice(0, 300), me.username, me.name]);
  } catch (e) { console.error("logChange", e); } // 기록 실패가 일정 저장을 막지 않도록
}
