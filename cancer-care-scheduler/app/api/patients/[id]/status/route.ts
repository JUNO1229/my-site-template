import { audit, body, HttpError, route } from "@/lib/server/auth";
import { q } from "@/lib/server/db";
import { isDate } from "@/lib/server/validate";
import crypto from "node:crypto";

/** 퇴원/종료 처리 또는 복귀. 퇴원/종료일(discharge_date)은 처리일로 기록한다. */
export const PUT = route(async (req, ctx, me) => {
  const { id } = await ctx.params; const b = await body(req);
  if (b.status === "outpatient") {
    // 퇴원 후 외래로 이어지는 경우: 입원 기록은 퇴원 처리해 이전환자기록에 남기고, 외래 기록을 새로 만든다(시작일부터). 시작일 이후 스케줄은 외래 기록으로 옮긴다.
    const p = (await q("SELECT * FROM patients WHERE id=$1", [id]))[0];
    if (!p) throw new HttpError(404, "환자를 찾을 수 없습니다");
    if (p.ward === "외") throw new HttpError(400, "이미 외래 환자입니다");
    const wasActive = p.status !== "discharged";
    const date = wasActive ? (typeof b.date === "string" && isDate(b.date) ? b.date : "") : (p.discharge_date as string);
    if (wasActive && !date) throw new HttpError(400, "퇴원일을 입력해 주세요");
    const start = typeof b.start === "string" && isDate(b.start) ? b.start : "";
    if (!start) throw new HttpError(400, "외래 시작일을 입력해 주세요");
    if (date && start <= date) throw new HttpError(400, "외래 시작일은 퇴원일 다음 날부터 가능합니다");
    const same = await q("SELECT id,source,status FROM patients WHERE name=$1 AND ward='외' AND id<>$2", [p.name, id]);
    const reg = same.find((x) => x.source !== "auto" && x.source !== "temp");
    if (reg) throw new HttpError(409, `'${p.name}' 님의 외래 기록이 이미 있습니다${reg.status === "discharged" ? " (이전환자기록에 있음 — 그 외래 기록을 복귀시켜 주세요)" : " (환자명부 외래 탭에서 확인해 주세요)"}`);
    const hist = `입원 ${p.ward ? p.ward + "병동" : ""}${p.bed ? " " + p.bed + "호" : ""} ${p.admit_date || "?"}~${date || "?"} 퇴원 후 외래`.replace(/\s+/g, " ").trim();
    const notes = [p.notes, hist].filter(Boolean).join(" / ").slice(0, 500);
    let nid: string;
    if (same[0]) { // 스케줄 기록에서 자동 생성된(숨겨진) 외래 기록이 있으면 그 기록을 정식 외래 기록으로 쓴다(그 스케줄 유지)
      nid = same[0].id as string;
      await q("UPDATE patients SET chart_no=$2,bed='',admit_date=$3,discharge_date='',plan=$4,notes=$5,contract_amount=NULL,source='registry',status='active' WHERE id=$1", [nid, p.chart_no, start, p.plan, notes]);
    } else {
      nid = crypto.randomUUID();
      await q("INSERT INTO patients(id,chart_no,name,ward,bed,admit_date,discharge_date,plan,notes,contract_amount,source,status) VALUES($1,$2,$3,'외','',$4,'',$5,$6,NULL,'registry','active')", [nid, p.chart_no, p.name, start, p.plan, notes]);
    }
    if (wasActive) await q("UPDATE patients SET status='discharged', discharge_date=$2 WHERE id=$1", [id, date]);
    const mv = await q("WITH u AS (UPDATE appts SET patient_id=$2 WHERE patient_id=$1 AND appt_date>=$3 RETURNING 1) SELECT count(*)::int AS n FROM u", [id, nid, start]);
    await audit(me.username, "patient_to_outpatient", `${p.name} ${hist} · 외래 시작 ${start} · 스케줄 ${mv[0].n}건 이동 (${id} → ${nid})`);
    return { ok: true, id: nid, moved: mv[0].n };
  }
  const status = b.status === "discharged" ? "discharged" : b.status === "active" ? "active" : "";
  if (!status) throw new HttpError(400, "잘못된 요청입니다");
  const date = typeof b.date === "string" ? b.date : "";
  if (status === "discharged" && !isDate(date)) throw new HttpError(400, "퇴원/종료일을 입력해 주세요");
  const r = await q("UPDATE patients SET status=$2, discharge_date=$3 WHERE id=$1 RETURNING name", [id, status, status === "discharged" ? date : ""]);
  if (!r.length) throw new HttpError(404, "환자를 찾을 수 없습니다");
  await audit(me.username, status === "discharged" ? "patient_discharge" : "patient_restore", `${id} ${date}`);
}, { roles: ["admin", "manager"] });
