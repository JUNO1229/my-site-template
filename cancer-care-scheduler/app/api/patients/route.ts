import { audit, body, HttpError, route } from "@/lib/server/auth";
import { q } from "@/lib/server/db";
import { adoptTemps, validPatient } from "@/lib/server/patient";
import crypto from "node:crypto";

export const POST = route(async (req, _c, me) => {
  const v = validPatient(await body(req)); let id: string = crypto.randomUUID(); let moved = 0;
  // 같은 이름·병동 자리를 이미 차지한 기록이 있는지 먼저 본다 (퇴원 기록 제외)
  const ex = (await q("SELECT id,source,(SELECT count(*)::int FROM appts WHERE patient_id=p.id) AS n FROM patients p WHERE name=$1 AND ward=$2 AND status<>'discharged'", [v.name, v.ward]))[0];
  const vals = [v.chartNo, v.name, v.ward, v.bed, v.admit, v.discharge, v.plan, v.notes, v.contractAmount];
  if (ex && (ex.source === "auto" || ex.source === "temp")) {
    // 스케줄 기록에서 자동 생성된(환자명부에 안 보이는) 환자나 임시 환자 → 그 기록을 정식 환자로 올려 스케줄을 그대로 잇는다
    id = ex.id; moved = ex.n;
    await q("UPDATE patients SET chart_no=$2,name=$3,ward=$4,bed=$5,admit_date=$6,discharge_date=$7,plan=$8,notes=$9,contract_amount=$10,source='registry' WHERE id=$1", [id, ...vals]);
  } else if (ex) {
    const wl = v.ward === "외" ? "외래" : v.ward ? `${v.ward}병동` : "병동 없음";
    throw new HttpError(409, `'${v.name}' 님이 ${wl}(으)로 이미 환자명부에 등록되어 있습니다. 동명이인이면 이름 뒤에 구분 문구(예: ${v.name}B)를 붙여 주세요`);
  } else await q("INSERT INTO patients(id,chart_no,name,ward,bed,admit_date,discharge_date,plan,notes,contract_amount) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [id, ...vals]);
  await audit(me.username, "patient_create", `${id}${ex ? ` (기존 스케줄 기록의 같은 이름 환자를 정식 등록 · 스케줄 ${moved}건 연결)` : ""}`);
  const a = await adoptTemps(); // 같은 이름의 임시 환자가 있으면 스케줄을 옮겨 합친다
  if (a.merged) await audit(me.username, "patient_temp_adopt", `임시 환자 ${a.merged}명 합침 · 스케줄 ${a.moved}건 이동`);
  return { id, merged: a.merged + (ex ? 1 : 0), moved: a.moved + moved };
}, { roles: ["admin", "manager"] });
