// 사용: node --env-file=.env.local scripts/migrate.mjs
import { neon } from "@neondatabase/serverless";
import crypto from "node:crypto";
import fs from "node:fs";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL 이 없습니다");
const sql = neon(url);
const q = (t, p = []) => sql.query(t, p);
const cfg = JSON.parse(fs.readFileSync(new URL("../lib/baseConfig.json", import.meta.url), "utf8"));

for (const st of [`CREATE TABLE IF NOT EXISTS patient_snapshots (
  snap_date TEXT PRIMARY KEY, taken_at TIMESTAMPTZ NOT NULL DEFAULT now(), source TEXT NOT NULL DEFAULT 'cron',
  total INT NOT NULL DEFAULT 0, in_cnt INT NOT NULL DEFAULT 0, out_cnt INT NOT NULL DEFAULT 0, ended_cnt INT NOT NULL DEFAULT 0,
  amount_sum BIGINT NOT NULL DEFAULT 0, added INT, ended_new INT, changed INT, data JSONB NOT NULL)`,
`CREATE TABLE IF NOT EXISTS sickrooms (
  room_no TEXT PRIMARY KEY, beds INT NOT NULL DEFAULT 1, start_date TEXT NOT NULL DEFAULT '', end_date TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '', sort INT NOT NULL DEFAULT 0)`,
`CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','manager','therapist','viewer')),
  room_ids TEXT[] NOT NULL DEFAULT '{}', active BOOLEAN NOT NULL DEFAULT true,
  password_hash TEXT NOT NULL, must_change BOOLEAN NOT NULL DEFAULT true,
  failed INT NOT NULL DEFAULT 0, locked_until TIMESTAMPTZ, last_login TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
`CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
`CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, therapist TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT true, color TEXT NOT NULL DEFAULT '#2563eb', sort INT NOT NULL DEFAULT 0)`,
`CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY, room_id TEXT NOT NULL REFERENCES rooms(id), name TEXT NOT NULL,
  duration INT NOT NULL DEFAULT 50, capacity INT NOT NULL DEFAULT 1, slots TEXT[] NOT NULL DEFAULT '{}', sort INT NOT NULL DEFAULT 0)`,
`CREATE TABLE IF NOT EXISTS patients (
  id TEXT PRIMARY KEY, chart_no TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, ward TEXT NOT NULL DEFAULT '1',
  bed TEXT NOT NULL DEFAULT '', admit_date TEXT NOT NULL DEFAULT '', discharge_date TEXT NOT NULL DEFAULT '',
  plan TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', contract_amount INT, source TEXT NOT NULL DEFAULT 'registry', status TEXT NOT NULL DEFAULT 'active', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
`CREATE TABLE IF NOT EXISTS appts (
  id TEXT PRIMARY KEY, patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  appt_date TEXT NOT NULL, appt_time TEXT NOT NULL, item_id TEXT NOT NULL REFERENCES items(id),
  opt TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT '예약' CHECK (status IN ('예약','완료','연기','취소')),
  memo TEXT NOT NULL DEFAULT '', created_by TEXT, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
`CREATE INDEX IF NOT EXISTS appts_date_idx ON appts(appt_date)`,
`CREATE INDEX IF NOT EXISTS appts_patient_idx ON appts(patient_id)`,
`CREATE TABLE IF NOT EXISTS data_backups (
  id BIGSERIAL PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), reason TEXT NOT NULL DEFAULT '', created_by TEXT,
  n_patients INT NOT NULL DEFAULT 0, n_appts INT NOT NULL DEFAULT 0, patients JSONB NOT NULL, appts JSONB NOT NULL)`,
`CREATE TABLE IF NOT EXISTS plan_survey_answers (
  row_key TEXT NOT NULL, username TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', verdict TEXT NOT NULL DEFAULT '', answer TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (row_key, username))`,
`CREATE TABLE IF NOT EXISTS treatment_catalog (
  code TEXT PRIMARY KEY, name TEXT NOT NULL, short TEXT NOT NULL DEFAULT '', aliases TEXT[] NOT NULL DEFAULT '{}', category TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'session', unit TEXT NOT NULL DEFAULT '', default_per_week INT, default_per_month INT, variants TEXT[] NOT NULL DEFAULT '{}',
  max_stage INT NOT NULL DEFAULT 0, followable BOOLEAN NOT NULL DEFAULT false, follow_targets TEXT[] NOT NULL DEFAULT '{}', follow_only BOOLEAN NOT NULL DEFAULT false,
  room_item_ids TEXT[] NOT NULL DEFAULT '{}', active BOOLEAN NOT NULL DEFAULT true, builtin BOOLEAN NOT NULL DEFAULT false, note TEXT NOT NULL DEFAULT '', sort INT NOT NULL DEFAULT 0)`,
`CREATE TABLE IF NOT EXISTS treatment_cycles (
  id SERIAL PRIMARY KEY, label TEXT NOT NULL, per_week INT, per_month INT, every_other_week INT, sort INT NOT NULL DEFAULT 0)`,
`CREATE TABLE IF NOT EXISTS plan_drafts (patient_id TEXT PRIMARY KEY, items JSONB NOT NULL, updated_by TEXT NOT NULL DEFAULT '', updated_name TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
`ALTER TABLE plan_drafts ADD COLUMN IF NOT EXISTS plan_src TEXT`,
`ALTER TABLE plan_drafts ADD COLUMN IF NOT EXISTS plan_orig TEXT`,
`CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY, ts TIMESTAMPTZ NOT NULL DEFAULT now(), username TEXT, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '')`]) await q(st);

// 같은 이름·병동은 현재 환자(퇴원 제외) 중 한 명만 — 퇴원 기록은 남기고 재입원·외래 기록을 새로 만들 수 있게 한다
await q("DROP INDEX IF EXISTS patients_name_ward_uq");
await q("CREATE UNIQUE INDEX IF NOT EXISTS patients_name_ward_active_uq ON patients(name, ward) WHERE status<>'discharged'");
await q("ALTER TABLE patients ADD COLUMN IF NOT EXISTS contract_amount INT");
await q("ALTER TABLE users ADD COLUMN IF NOT EXISTS all_rooms BOOLEAN NOT NULL DEFAULT false");
await q(`CREATE TABLE IF NOT EXISTS appt_changes (id BIGSERIAL PRIMARY KEY, appt_id TEXT NOT NULL, appt_date TEXT NOT NULL, appt_time TEXT NOT NULL DEFAULT '', patient_id TEXT NOT NULL DEFAULT '', patient_name TEXT NOT NULL DEFAULT '',
  item_id TEXT NOT NULL DEFAULT '', room_id TEXT NOT NULL DEFAULT '', action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', by_username TEXT NOT NULL DEFAULT '', by_name TEXT NOT NULL DEFAULT '', at TIMESTAMPTZ NOT NULL DEFAULT now())`); // 당일 변경 표시용 일정 변경 기록
await q("CREATE INDEX IF NOT EXISTS appt_changes_date_idx ON appt_changes(appt_date)");
await q("ALTER TABLE appts ADD COLUMN IF NOT EXISTS series_id TEXT"); // 반복 예약 묶음
await q("CREATE INDEX IF NOT EXISTS appts_series_idx ON appts(series_id) WHERE series_id IS NOT NULL");
await q("ALTER TABLE appts DROP CONSTRAINT IF EXISTS appts_status_check");
await q("ALTER TABLE appts ADD CONSTRAINT appts_status_check CHECK (status IN ('예약','완료','연기','취소'))");
await q("ALTER TABLE patients ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active'");
await q("ALTER TABLE patients ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'registry'");
await q("ALTER TABLE items ADD COLUMN IF NOT EXISTS capacity INT NOT NULL DEFAULT 1");

if ((await q("SELECT 1 FROM rooms LIMIT 1")).length === 0) {
  let i = 0;
  for (const r of cfg.rooms) await q("INSERT INTO rooms(id,name,therapist,active,color,sort) VALUES($1,$2,$3,$4,$5,$6)", [r.id, r.name, r.therapist, r.active, r.color, i++]);
  i = 0;
  for (const t of cfg.items) await q("INSERT INTO items(id,room_id,name,duration,capacity,slots,sort) VALUES($1,$2,$3,$4,$5,$6,$7)", [t.id, t.roomId, t.name, t.duration, t.capacity ?? 1, t.slots, i++]);
  console.log("치료실/치료항목 기본값 입력 완료");
}

if ((await q("SELECT 1 FROM sickrooms LIMIT 1")).length === 0) {
  const base = JSON.parse(fs.readFileSync(new URL("../lib/baseSickrooms.json", import.meta.url), "utf8"));
  let n = 0;
  for (const r of base) await q("INSERT INTO sickrooms(room_no,beds,sort) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [r.roomNo, r.beds, n++]);
  console.log(`병실 ${base.length}개 기본값 입력 완료`);
}

if ((await q("SELECT 1 FROM users LIMIT 1")).length === 0) {
  const pw = crypto.randomBytes(9).toString("base64url") + "7a";
  const salt = crypto.randomBytes(16);
  const hash = `${salt.toString("hex")}:${crypto.scryptSync(pw, salt, 64).toString("hex")}`;
  await q("INSERT INTO users(username,name,role,password_hash,must_change) VALUES('admin','시스템관리자','admin',$1,true)", [hash]);
  console.log(`\n초기 관리자 계정 생성\n  아이디: admin\n  임시 비밀번호: ${pw}\n  (첫 로그인 시 비밀번호 변경 필요)\n`);
}
console.log("마이그레이션 완료");
