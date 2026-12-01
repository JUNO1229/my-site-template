import { audit, body, HttpError, route } from "@/lib/server/auth";
import { q } from "@/lib/server/db";
import { str } from "@/lib/server/validate";

export const dynamic = "force-dynamic";
const ensure = () => q(`CREATE TABLE IF NOT EXISTS plan_drafts (patient_id TEXT PRIMARY KEY, items JSONB NOT NULL, updated_by TEXT NOT NULL DEFAULT '', updated_name TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);

/** 치료정보 입력 시안의 검토용 저장 — 환자명부의 실제 치료정보(patients.plan)는 건드리지 않는다 */
export const GET = route(async () => {
  await ensure();
  const rows = await q("SELECT patient_id,items,updated_by,updated_name,updated_at FROM plan_drafts");
  return { drafts: rows.map((r) => ({ patientId: r.patient_id, items: r.items, by: r.updated_name || r.updated_by, at: r.updated_at })) };
}, { roles: ["admin", "manager"] });

export const PUT = route(async (req, _c, me) => {
  const b = await body(req); const pid = str(b.patientId, 60);
  if (!pid || !Array.isArray(b.items) || b.items.length > 40) throw new HttpError(400, "잘못된 요청입니다");
  const json = JSON.stringify(b.items); if (json.length > 20000) throw new HttpError(400, "내용이 너무 깁니다");
  await ensure();
  if (!(await q("SELECT 1 FROM patients WHERE id=$1", [pid])).length) throw new HttpError(404, "환자를 찾을 수 없습니다");
  await q(`INSERT INTO plan_drafts(patient_id,items,updated_by,updated_name) VALUES($1,$2::jsonb,$3,$4)
    ON CONFLICT (patient_id) DO UPDATE SET items=EXCLUDED.items,updated_by=EXCLUDED.updated_by,updated_name=EXCLUDED.updated_name,updated_at=now()`, [pid, json, me.username, me.name]);
  await audit(me.username, "plan_draft_save", pid);
}, { roles: ["admin", "manager"] });

export const DELETE = route(async (req, _c, me) => {
  const pid = str(new URL(req.url).searchParams.get("patientId"), 60); if (!pid) throw new HttpError(400, "잘못된 요청입니다");
  await ensure(); await q("DELETE FROM plan_drafts WHERE patient_id=$1", [pid]); await audit(me.username, "plan_draft_delete", pid);
}, { roles: ["admin", "manager"] });
