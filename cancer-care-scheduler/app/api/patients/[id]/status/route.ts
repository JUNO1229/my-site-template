import { audit, body, HttpError, route } from "@/lib/server/auth";
import { q } from "@/lib/server/db";
import { isDate } from "@/lib/server/validate";
import { clearNameWard } from "@/lib/server/patient";

/** 퇴원/종료 처리 또는 복귀. 퇴원/종료일(discharge_date)은 처리일로 기록한다. */
export const PUT = route(async (req, ctx, me) => {
  const { id } = await ctx.params; const b = await body(req);
  if (b.status === "outpatient") { // 퇴원하면서 외래로 전환: 같은 환자 기록을 유지해 스케줄이 이어진다
    const date = typeof b.date === "string" && isDate(b.date) ? b.date : "";
    if (!date) throw new HttpError(400, "퇴원일을 입력해 주세요");
    const p = (await q("SELECT name,ward,bed,admit_date,notes FROM patients WHERE id=$1", [id]))[0];
    if (!p) throw new HttpError(404, "환자를 찾을 수 없습니다");
    if (p.ward === "외") throw new HttpError(400, "이미 외래 환자입니다");
    const moved = await clearNameWard(id, p.name, "외");
    const hist = `입원 ${p.ward ? p.ward + "병동" : ""}${p.bed ? " " + p.bed + "호" : ""} ${p.admit_date || "?"}~${date} 퇴원 후 외래 전환`.replace(/\s+/g, " ").trim();
    await q("UPDATE patients SET ward='외', bed='', status='active', discharge_date='', notes=$2 WHERE id=$1", [id, [p.notes, hist].filter(Boolean).join(" / ").slice(0, 500)]);
    await audit(me.username, "patient_to_outpatient", `${id} ${p.name} ${hist}${moved ? ` (자동 생성 외래 기록 합침 · 스케줄 ${moved}건)` : ""}`);
    return { ok: true };
  }
  const status = b.status === "discharged" ? "discharged" : b.status === "active" ? "active" : "";
  if (!status) throw new HttpError(400, "잘못된 요청입니다");
  const date = typeof b.date === "string" ? b.date : "";
  if (status === "discharged" && !isDate(date)) throw new HttpError(400, "퇴원/종료일을 입력해 주세요");
  const r = await q("UPDATE patients SET status=$2, discharge_date=$3 WHERE id=$1 RETURNING name", [id, status, status === "discharged" ? date : ""]);
  if (!r.length) throw new HttpError(404, "환자를 찾을 수 없습니다");
  await audit(me.username, status === "discharged" ? "patient_discharge" : "patient_restore", `${id} ${date}`);
}, { roles: ["admin", "manager"] });
