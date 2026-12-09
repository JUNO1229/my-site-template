"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Appt, ApptChange, DB, Patient, Sickroom } from "./types";
import type { Me } from "./perm";
import { api } from "./api";

type PatientInput = Omit<Patient, "id"> & { id?: string };
type ApptInput = Omit<Appt, "id"> & { id?: string };
interface Ctx {
  db: DB; me: Me | null; ready: boolean; rev: number; apptRev: string; chgRev: string; apptV: string; chgV: string; refresh: (force?: boolean) => Promise<void>;
  saveAppt: (a: ApptInput) => Promise<void>; deleteAppt: (id: string) => Promise<void>;
  savePatient: (p: PatientInput) => Promise<string>; deletePatient: (id: string) => Promise<void>;
  setPatientStatus: (id: string, status: "discharged" | "outpatient" | "restart", date: string, extra?: { start?: string; ward?: string; bed?: string }) => Promise<void>;
  saveSickroom: (r: Sickroom, isNew: boolean) => Promise<void>; deleteSickroom: (roomNo: string) => Promise<void>;
}
const C = createContext<Ctx | null>(null);
export const useStore = () => { const c = useContext(C); if (!c) throw new Error("store"); return c; };

export function StoreProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<DB>({ rooms: [], items: [], patients: [], sickrooms: [] });
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  const [rev, setRev] = useState(0);
  const path = usePathname(); const router = useRouter();
  const isLogin = path.startsWith("/login");

  /* 자료 갱신 방식 (DB 전송량 절감):
     화면은 15초마다 가벼운 '변경 확인 번호'(/api/rev)만 확인하고, 번호가 바뀐 자료만 다시 받아 온다.
     - patients·base 번호가 바뀌면 기본 자료(환자·치료실·항목·병실)를, appts 번호가 바뀌면 일정을, changes 번호가 바뀌면 당일 변경을 다시 받는다.
     - 창이 가려져 있으면(다른 탭·최소화) 확인을 멈추고, 다시 보이면 바로 확인한다.
     - 번호 확인이 2분 넘게 실패하면 예전처럼 전체를 주기적으로 다시 받는다(화면이 멈춰 보이지 않게). */
  type Revs = { appts: string; patients: string; base: string; changes: string };
  const [revs, setRevs] = useState<Revs | null>(null); const revRef = useRef<Revs | null>(null); const failSince = useRef(0); const [tick, setTick] = useState(0);
  const lastAct = useRef(Date.now()); const lastPoll = useRef(0);
  const loadBoot = useCallback(async (v = "") => {
    const r = await api<{ me: Me } & DB>(`/api/bootstrap${v ? `?v=${encodeURIComponent(v)}` : ""}`);
    setMe(r.me); setDb({ rooms: r.rooms, items: r.items, patients: r.patients, sickrooms: r.sickrooms ?? [] }); setRev((x) => x + 1);
  }, []);
  const refresh = useCallback(async (force = false) => {
    let r: Revs; lastPoll.current = Date.now();
    try { r = (await api<{ revs: Revs }>("/api/rev")).revs; failSince.current = 0; }
    catch {
      if (!failSince.current) failSince.current = Date.now();
      if (force || !revRef.current || Date.now() - failSince.current > 120000) { revRef.current = null; setRevs(null); await loadBoot(); setTick((x) => x + 1); }
      return;
    }
    const prev = revRef.current; revRef.current = r;
    if (force || !prev || prev.patients !== r.patients || prev.base !== r.base) await loadBoot(`${r.patients}_${r.base}`);
    if (!prev || prev.appts !== r.appts || prev.patients !== r.patients || prev.base !== r.base || prev.changes !== r.changes) setRevs(r);
  }, [loadBoot]);

  useEffect(() => {
    if (isLogin) return;
    refresh(true).then(() => setReady(true)).catch(() => {});
    // 5분 넘게 조작이 없는 화면은 확인 간격을 15초 → 60초로 늦추고, 다시 조작하면 바로 확인한다
    const idle = () => Date.now() - lastAct.current > 300000;
    const go = () => { if (document.hidden) return; if (idle() && Date.now() - lastPoll.current < 58000) return; refresh().catch(() => {}); };
    const act = () => { const was = idle(); lastAct.current = Date.now(); if (was && Date.now() - lastPoll.current > 14000) go(); };
    const evs = ["pointerdown", "keydown", "wheel", "touchstart", "mousemove"] as const;
    const t = setInterval(go, 15000); document.addEventListener("visibilitychange", go); evs.forEach((e) => window.addEventListener(e, act, { passive: true }));
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", go); evs.forEach((e) => window.removeEventListener(e, act)); };
  }, [isLogin, refresh]);
  useEffect(() => { if (me?.mustChange && path !== "/account") router.replace("/account"); }, [me, path, router]);

  const value = useMemo<Ctx>(() => ({
    db, me, ready, rev, refresh, apptRev: `${revs?.appts ?? 0}-${revs?.patients ?? 0}-${tick}`, chgRev: `${revs?.changes ?? 0}-${tick}`, apptV: revs?.appts ?? "", chgV: revs?.changes ?? "",
    saveAppt: async (a) => { await (a.id ? api(`/api/appts/${a.id}`, "PUT", a) : api("/api/appts", "POST", a)); await refresh(); },
    deleteAppt: async (id) => { await api(`/api/appts/${id}`, "DELETE"); await refresh(); },
    savePatient: async (p) => { const r = p.id ? (await api(`/api/patients/${p.id}`, "PUT", p), { id: p.id }) : await api<{ id: string }>("/api/patients", "POST", p); await refresh(); return r.id; },
    deletePatient: async (id) => { await api(`/api/patients/${id}`, "DELETE"); await refresh(); },
    setPatientStatus: async (id, status, date, extra) => { await api(`/api/patients/${id}/status`, "PUT", { status, date, ...extra }); await refresh(); },
    saveSickroom: async (r, isNew) => { await (isNew ? api("/api/sickrooms", "POST", r) : api(`/api/sickrooms/${encodeURIComponent(r.roomNo)}`, "PUT", r)); await refresh(); },
    deleteSickroom: async (no) => { await api(`/api/sickrooms/${encodeURIComponent(no)}`, "DELETE"); await refresh(); },
  }), [db, me, ready, rev, refresh, revs, tick]);
  return <C.Provider value={value}>{children}</C.Provider>;
}

/* 같은 주소·같은 변경 번호의 조회는 한 화면 안에서 한 번만 보낸다(상단 틀과 본문이 같은 날짜를 따로 받던 중복 제거) */
const shared = new Map<string, Promise<unknown>>();
function once<T>(url: string, v: string): Promise<T> {
  if (!v) return api<T>(url);
  const full = `${url}&v=${encodeURIComponent(v)}`; const h = shared.get(full);
  if (h) return h as Promise<T>;
  const p = api<T>(full); shared.set(full, p); p.catch(() => shared.delete(full));
  for (const k of shared.keys()) { if (shared.size <= 40) break; shared.delete(k); }
  return p;
}

/** 기간 내 스케줄 조회 — 일정이 바뀌었을 때(변경 확인 번호가 바뀌면)만 다시 받는다 */
export function useAppts(from: string, to: string, patientId?: string) {
  const { apptRev, apptV, ready } = useStore();
  const [appts, setAppts] = useState<Appt[]>([]);
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    const load = () => once<{ appts: Appt[] }>(`/api/appts?from=${from}&to=${to}${patientId ? `&patientId=${patientId}` : ""}`, apptV)
      .then((r) => alive && setAppts(r.appts)).catch(() => {});
    load();
    return () => { alive = false; };
  }, [from, to, patientId, apptRev, apptV, ready]);
  return appts;
}

/** 기간 내 당일 변경 내역 조회 — 변경 기록이 늘었을 때만 다시 받는다 */
export function useChanges(from: string, to: string) {
  const { chgRev, chgV, ready } = useStore();
  const [changes, setChanges] = useState<ApptChange[]>([]);
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    const load = () => once<{ changes: ApptChange[] }>(`/api/appts/changes?from=${from}&to=${to}`, chgV).then((r) => alive && setChanges(r.changes)).catch(() => {});
    load();
    return () => { alive = false; };
  }, [from, to, chgRev, chgV, ready]);
  return changes;
}
