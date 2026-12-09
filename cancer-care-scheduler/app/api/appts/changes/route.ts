import { HttpError, route } from "@/lib/server/auth";
import { q } from "@/lib/server/db";
import { cached, verOf } from "@/lib/server/cache";
import { isDate, need } from "@/lib/server/validate";

export const dynamic = "force-dynamic";
/** 당일 변경 내역 — 치료일 전날 18시(한국 시간) 이후에 일어난 변경만 돌려준다. 로그인한 모든 계정이 볼 수 있다. */
export const GET = route(async (req) => {
  const u = new URL(req.url); const from = u.searchParams.get("from"), to = u.searchParams.get("to");
  need(isDate(from) && isDate(to), "기간이 올바르지 않습니다");
  if ((Date.parse(to!) - Date.parse(from!)) / 86400000 > 40) throw new HttpError(400, "조회 기간이 너무 깁니다");
  const v = verOf(u);
  const rows = await cached(v && `chg|${from}|${to}|${v}`, () => q(`SELECT id,appt_id,appt_date,appt_time,patient_name,item_id,room_id,action,detail,by_username,by_name,at FROM appt_changes
    WHERE appt_date BETWEEN $1 AND $2 AND at >= ((appt_date::date - 1) + time '18:00') AT TIME ZONE 'Asia/Seoul' ORDER BY at DESC, id DESC LIMIT 1000`, [from, to]));
  return { changes: rows.map((r) => ({ id: Number(r.id), apptId: r.appt_id, date: r.appt_date, time: r.appt_time, patientName: r.patient_name, itemId: r.item_id, roomId: r.room_id, action: r.action, detail: r.detail, by: r.by_username, byName: r.by_name || r.by_username, at: r.at })) };
});
