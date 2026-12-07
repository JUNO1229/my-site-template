import { audit, body, HttpError, route } from "@/lib/server/auth";
import { q } from "@/lib/server/db";
import { str } from "@/lib/server/validate";

export const dynamic = "force-dynamic";
const ensure = () => q(`CREATE TABLE IF NOT EXISTS plan_drafts (patient_id TEXT PRIMARY KEY, items JSONB NOT NULL, updated_by TEXT NOT NULL DEFAULT '', updated_name TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), plan_src TEXT, plan_orig TEXT)`);

/** plan_src = 저장할 때의 치료정보 원문. 원문이 그 뒤에 바뀌면 환자명부는 이 수정본 대신 자동 해석을 보여 준다.
 *  조회는 로그인한 모든 계정(환자명부의 새 표기 표시에 필요), 저장·삭제는 관리자·스케줄관리자만. */
/** 치료정보 입력 시안의 검토용 저장 — 환자명부의 실제 치료정보(patients.plan)는 건드리지 않는다 */
export const GET = route(async () => {
  await ensure();
  const rows = await q("SELECT patient_id,items,updated_by,updated_name,updated_at,plan_src FROM plan_drafts");
  return { drafts: rows.map((r) => ({ patientId: r.patient_id, items: r.items, by: r.updated_name || r.updated_by, at: r.updated_at, planSrc: r.plan_src })) };
});

export const PUT = route(async (req, _c, me) => {
  const b = await body(req); const pid = str(b.patientId, 60);
  if (!pid || !Array.isArray(b.items) || b.items.length > 40) throw new HttpError(400, "잘못된 요청입니다");
  const json = JSON.stringify(b.items); if (json.length > 20000) throw new HttpError(400, "내용이 너무 깁니다");
  await ensure();
  const pt = (await q("SELECT plan FROM patients WHERE id=$1", [pid]))[0]; if (!pt) throw new HttpError(404, "환자를 찾을 수 없습니다");
  await q(`INSERT INTO plan_drafts(patient_id,items,updated_by,updated_name,plan_src,plan_orig) VALUES($1,$2::jsonb,$3,$4,$5,$6)
    ON CONFLICT (patient_id) DO UPDATE SET items=EXCLUDED.items,updated_by=EXCLUDED.updated_by,updated_name=EXCLUDED.updated_name,plan_src=EXCLUDED.plan_src,plan_orig=COALESCE(plan_drafts.plan_orig,EXCLUDED.plan_orig),updated_at=now()`, [pid, json, me.username, me.name, pt.plan ?? "", typeof b.orig === "string" && b.orig.trim() ? str(b.orig, 500) : null]); // plan_orig = 새 입력 방식으로 처음 바꾸기 전의 원문(보관용)
  await audit(me.username, "plan_draft_save", pid);
}, { roles: ["admin", "manager"] });

export const DELETE = route(async (req, _c, me) => {
  const pid = str(new URL(req.url).searchParams.get("patientId"), 60); if (!pid) throw new HttpError(400, "잘못된 요청입니다");
  await ensure(); await q("DELETE FROM plan_drafts WHERE patient_id=$1", [pid]); await audit(me.username, "plan_draft_delete", pid);
}, { roles: ["admin", "manager"] });
