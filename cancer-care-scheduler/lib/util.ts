import type { Appt, Item, Patient } from "./types";

export const pad = (n: number) => String(n).padStart(2, "0");
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parse = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (s: string, n: number) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const DOW = ["일", "월", "화", "수", "목", "금", "토"];
export const dow = (s: string) => DOW[parse(s).getDay()];
export const label = (s: string) => `${s}(${dow(s)})`;
export const mondayOf = (s: string) => { const d = parse(s); const k = (d.getDay() + 6) % 7; return addDays(s, -k); };
export const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
/** 위험한 작업 전 확인 문구를 직접 입력하게 한다 */
export const confirmType = (msg: string, word: string) => (window.prompt(`${msg}\n\n계속하려면 '${word}' 를 입력하세요.`) ?? "").trim() === word;
export const uid = () => Math.random().toString(36).slice(2, 10);
export const todayStr = () => ymd(new Date());

export const pname = (p?: Patient) => (p ? (p.source === "temp" ? `${p.name}[임시]` : p.ward ? `${p.name}(${p.ward === "외" ? "외래" : p.ward})` : p.name) : "?");

/** 충돌 검사: 치료항목별 동시 수용 인원 초과, 같은 환자 시간 겹침 */
export function findConflicts(appts: Appt[], items: Item[], date?: string): Map<string, string> {
  const out = new Map<string, string>();
  const day = appts.filter((a) => (!date || a.date === date) && a.status !== "취소" && a.status !== "연기");
  const it = (a: Appt) => items.find((i) => i.id === a.itemId);
  const dur = (a: Appt) => it(a)?.duration ?? 50;
  const overlap = (a: Appt, b: Appt) => toMin(a.time) < toMin(b.time) + dur(b) && toMin(b.time) < toMin(a.time) + dur(a);
  for (const a of day) {
    const cap = it(a)?.capacity ?? 1;
    const sameAtStart = day.filter((b) => b.date === a.date && b.itemId === a.itemId && toMin(b.time) <= toMin(a.time) && toMin(a.time) < toMin(b.time) + dur(b));
    if (sameAtStart.length > cap) { out.set(a.id, cap > 1 ? `동시 수용 인원(${cap}명) 초과` : "같은 치료항목 시간 중복"); }
  }
  for (let i = 0; i < day.length; i++) for (let j = i + 1; j < day.length; j++) {
    const a = day[i], b = day[j];
    if (a.date === b.date && a.patientId === b.patientId && a.itemId !== b.itemId && overlap(a, b)) {
      out.set(a.id, "환자 다른 치료와 시간 겹침"); out.set(b.id, "환자 다른 치료와 시간 겹침");
    }
  }
  return out;
}
export function csvEscape(v: string) { return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }

/** 만원 단위 금액을 읽기 쉽게: 315 → "315만원", 12345 → "1억 2,345만원", 20000 → "2억원" */
export function fmtMan(n: number): string {
  if (!n) return "0원";
  const eok = Math.floor(n / 10000), man = n % 10000;
  if (eok === 0) return `${man.toLocaleString("ko-KR")}만원`;
  return man === 0 ? `${eok.toLocaleString("ko-KR")}억원` : `${eok.toLocaleString("ko-KR")}억 ${man.toLocaleString("ko-KR")}만원`;
}

/** 같은 사람의 환자 기록 모두(병동 이동·퇴원 후 재입원·외래 전환·예전 자동 생성 기록 포함).
 *  이름이 같고 차트번호가 같거나 한쪽이 비어 있으면 같은 사람으로 본다(차트번호가 서로 다르면 동명이인). */
export function samePerson(patients: Patient[], p?: Patient): Patient[] {
  if (!p) return [];
  const charts = new Set(patients.filter((x) => x.name === p.name && x.chartNo).map((x) => x.chartNo));
  return patients.filter((x) => x.id === p.id || (x.name === p.name && (x.chartNo === p.chartNo || ((!x.chartNo || !p.chartNo) && charts.size <= 1))));
}
/** 기록 구분 표시: "3병동(퇴원)", "외래" 등 */
export const recLabel = (p: Patient) => `${p.ward === "외" ? "외래" : p.ward ? p.ward + "병동" : "병동 없음"}${p.status === "discharged" ? "(퇴원)" : ""}`;
