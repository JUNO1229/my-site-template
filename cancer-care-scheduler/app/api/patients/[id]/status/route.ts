import { audit, body, HttpError, route } from "@/lib/server/auth";
import { q } from "@/lib/server/db";
import { isDate, str, WARDS } from "@/lib/server/validate";
import crypto from "node:crypto";

/** 퇴원한 기록은 그대로 두고(이전환자기록에 남김), 같은 환자의 새 기록을 시작일부터 만든다. 시작일 이후 스케줄은 새 기록으로 옮긴다. */
async function startNewRecord(p: any, ward: string, bed: string, start: string, who: string) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const wl = ward === "외" ? "외래" : `${ward}병동`;
  const same = await q("SELECT id,source FROM patients WHERE name=$1 AND ward=$2 AND id<>$3 AND status<>'discharged'", [p.name, ward, p.id]);
  if (same.some((x) => x.source !== "auto" && x.source !== "temp")) throw new HttpError(409, `'${p.name}' 님의 ${wl} 기록이 이미 있습니다 (환자명부에서 확인해 주세요)`);
  const from = `${p.ward === "외" ? "외래" : p.ward ? p.ward + "병동" : ""}${p.bed ? " " + p.bed + "호" : ""} ${p.admit_date || "?"}~${p.discharge_date || "?"}`.replace(/\s+/g, " ").trim();
  const hist = `이전 ${from} 퇴원 후 ${ward === "외" ? "외래" : "재입원"}`;
  const notes = [p.notes, hist].filter(Boolean).join(" / ").slice(0, 500);
  let nid: string;
  if (same[0]) { // 스케줄 기록에서 자동 생성된(숨겨진) 기록이 같은 이름·병동에 있으면 그 기록을 정식 기록으로 쓴다(그 스케줄 유지)
    nid = same[0].id as string;
    await q("UPDATE patients SET chart_no=$2,bed=$3,admit_date=$4,discharge_date='',plan=$5,notes=$6,contract_amount=NULL,source='registry',status='active' WHERE id=$1", [nid, p.chart_no, bed, start, p.plan, notes]);
  } else {
    nid = crypto.randomUUID();
    await q("INSERT INTO patients(id,chart_no,name,ward,bed,admit_date,discharge_date,plan,notes,contract_amount,source,status) VALUES($1,$2,$3,$4,$5,$6,'',$7,$8,NULL,'registry','active')", [nid, p.chart_no, p.name, ward, bed, start, p.plan, notes]);
  }
  // 치료정보 입력 내용(새 표기)도 새 기록으로 이어 준다
  await q(`INSERT INTO plan_drafts(patient_id,items,updated_by,updated_name,plan_src,plan_orig) SELECT $2,items,updated_by,updated_name,plan_src,plan_orig FROM plan_drafts WHERE patient_id=$1
    ON CONFLICT (patient_id) DO UPDATE SET items=EXCLUDED.items,updated_by=EXCLUDED.updated_by,updated_name=EXCLUDED.updated_name,plan_src=EXCLUDED.plan_src,plan_orig=EXCLUDED.plan_orig,updated_at=now()`, [p.id, nid]).catch(() => {});
  const mv = await q("WITH u AS (UPDATE appts SET patient_id=$2 WHERE patient_id=$1 AND appt_date>=$3 RETURNING 1) SELECT count(*)::int AS n FROM u", [p.id, nid, start]);
  await audit(who, ward === "외" ? "patient_to_outpatient" : "patient_readmit", `${p.name} ${hist} · ${wl} 시작 ${start} · 스케줄 ${mv[0].n}건 이동 (${p.id} → ${nid})`);
  return { ok: true, id: nid, moved: mv[0].n as number };
}

/** 퇴원/종료 처리, 퇴원 후 외래 전환, 퇴원 기록에서 새로 시작(병동 재입원·외래). 퇴원 기록은 항상 이전환자기록에 남는다. */
export const PUT = route(async (req, ctx, me) => {
  const { id } = await ctx.params; const b = await body(req);
  const p = (await q("SELECT * FROM patients WHERE id=$1", [id]))[0];
  if (!p) throw new HttpError(404, "환자를 찾을 수 없습니다");
  const date = typeof b.date === "string" && isDate(b.date) ? b.date : "";
  const start = typeof b.start === "string" && isDate(b.start) ? b.start : "";

  if (b.status === "outpatient") { // 재원 → 퇴원 처리 + 다음 날부터 외래 기록 시작
    if (p.status === "discharged") throw new HttpError(400, "이미 퇴원 처리된 환자입니다. 이전환자기록에서 '외래 시작'을 이용해 주세요");
    if (p.ward === "외") throw new HttpError(400, "이미 외래 환자입니다");
    if (!date) throw new HttpError(400, "퇴원일을 입력해 주세요");
    if (!start) throw new HttpError(400, "외래 시작일을 입력해 주세요");
    if (start <= date) throw new HttpError(400, "외래 시작일은 퇴원일 다음 날부터 가능합니다");
    await q("UPDATE patients SET status='discharged', discharge_date=$2 WHERE id=$1", [id, date]);
    try { return await startNewRecord({ ...p, discharge_date: date }, "외", "", start, me.username); }
    catch (e) { await q("UPDATE patients SET status=$2, discharge_date=$3 WHERE id=$1", [id, p.status, p.discharge_date]); throw e; }
  }
  if (b.status === "restart") { // 퇴원 기록에서 병동 복귀(재입원) 또는 외래 시작 — 퇴원 기록은 그대로 둔다
    if (p.status !== "discharged") throw new HttpError(400, "퇴원 처리된 환자만 새로 시작할 수 있습니다");
    const ward = str(b.ward, 5), bed = ward === "외" ? "" : str(b.bed, 20);
    if (!ward || !WARDS.includes(ward)) throw new HttpError(400, "병동을 선택해 주세요");
    if (!start) throw new HttpError(400, "시작일을 입력해 주세요");
    if (p.discharge_date && start <= p.discharge_date) throw new HttpError(400, "시작일은 퇴원일 다음 날부터 가능합니다");
    return await startNewRecord(p, ward, bed, start, me.username);
  }
  if (b.status !== "discharged") throw new HttpError(400, "잘못된 요청입니다");
  if (!date) throw new HttpError(400, "퇴원/종료일을 입력해 주세요");
  await q("UPDATE patients SET status='discharged', discharge_date=$2 WHERE id=$1", [id, date]);
  await audit(me.username, "patient_discharge", `${id} ${date}`);
}, { roles: ["admin", "manager"] });
