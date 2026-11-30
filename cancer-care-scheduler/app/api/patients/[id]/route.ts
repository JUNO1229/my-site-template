import { audit, body, route } from "@/lib/server/auth";
import { q } from "@/lib/server/db";
import { clearNameWard, validPatient } from "@/lib/server/patient";

export const PUT = route(async (req, ctx, me) => {
  const { id } = await ctx.params; const v = validPatient(await body(req));
  const cur = (await q("SELECT status FROM patients WHERE id=$1", [id]))[0];
  const moved = cur && cur.status !== "discharged" ? await clearNameWard(id, v.name, v.ward) : 0; // 숨겨진 자동 생성 환자가 같은 이름·병동을 차지하고 있으면 합친다
  await q("UPDATE patients SET chart_no=$2,name=$3,ward=$4,bed=$5,admit_date=$6,discharge_date=$7,plan=$8,notes=$9,contract_amount=$10,source=CASE WHEN source='temp' THEN 'registry' ELSE source END WHERE id=$1",
    [id, v.chartNo, v.name, v.ward, v.bed, v.admit, v.discharge, v.plan, v.notes, v.contractAmount]);
  await audit(me.username, "patient_update", `${id}${moved ? ` (자동 생성 환자 합침 · 스케줄 ${moved}건)` : ""}`);
}, { roles: ["admin", "manager"] });
export const DELETE = route(async (_r, ctx, me) => {
  const { id } = await ctx.params;
  const p = (await q("SELECT name,ward,chart_no,(SELECT count(*)::int FROM appts WHERE patient_id=$1) AS n FROM patients WHERE id=$1", [id]))[0];
  await q("DELETE FROM patients WHERE id=$1", [id]);
  await audit(me.username, "patient_delete", p ? `${p.name}(${p.ward}) 차트${p.chart_no || "-"} · 스케줄 ${p.n}건 함께 삭제` : id);
}, { roles: ["admin"] });
