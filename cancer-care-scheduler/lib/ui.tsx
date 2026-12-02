"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import ApptModal, { type Draft } from "@/components/ApptModal";
import MoveModal from "@/components/MoveModal";
import { useStore } from "./store";
import { useToast } from "./toast";
import type { Appt, Status } from "./types";
import { api } from "./api";
import { dow } from "./util";

type Theme = "light" | "dark";
interface Ctx { openAppt: (d: Draft) => void; openMove: (a: Appt) => void; theme: Theme; toggleTheme: () => void }
const C = createContext<Ctx | null>(null);
export const useUi = () => { const c = useContext(C); if (!c) throw new Error("ui"); return c; };

export function UiProvider({ children }: { children: ReactNode }) {
  const [draft, setDraft] = useState<Draft | null>(null); const [move, setMove] = useState<Appt | null>(null);
  const [theme, setTheme] = useState<Theme>("light");
  useEffect(() => {
    const saved = document.documentElement.dataset.theme as Theme | undefined;
    setTheme(saved ?? (window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  }, []);
  const toggleTheme = useCallback(() => setTheme((t) => {
    const n: Theme = t === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = n; try { localStorage.setItem("ccs-theme", n); } catch { /* ignore */ }
    return n;
  }), []);
  const v = useMemo<Ctx>(() => ({ openAppt: setDraft, openMove: setMove, theme, toggleTheme }), [theme, toggleTheme]);
  return <C.Provider value={v}>{children}{draft && <ApptModal draft={draft} onClose={() => setDraft(null)} />}{move && <MoveModal appt={move} onClose={() => setMove(null)} />}</C.Provider>;
}

/** 현재 시각 (기본 1분 간격 갱신) */
export function useNow(ms = 60000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

/** 이후 예약 일정 취소. after=true: 방금 한 건을 취소한 뒤 "이후 예약도 함께 취소할까요?"를 묻는다(없으면 조용히 끝). after=false: 메뉴에서 직접 고른 경우 */
export function useCancelFollowing() {
  const { refresh } = useStore(); const { toast } = useToast();
  return useCallback(async (a: Appt, after = false) => {
    try {
      const r = await api<{ series: boolean; appts: { id: string; date: string; time: string }[] }>(`/api/appts/${a.id}/following`);
      if (!r.appts.length) { if (!after) toast("이후 예약 일정이 없습니다"); return; }
      const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}(${dow(d)})`;
      const list = r.appts.slice(0, 8).map((x) => `${md(x.date)} ${x.time}`).join(", ") + (r.appts.length > 8 ? ` 외 ${r.appts.length - 8}건` : "");
      const scope = r.series ? "같은 반복 예약" : "같은 환자·같은 치료";
      const msg = after
        ? `이후 예약 일정 ${r.appts.length}건이 더 있습니다 (${scope}).\n${list}\n\n이후 일정도 함께 취소할까요?\n[확인] 이후 일정도 모두 취소  /  [취소] 이번 일정만 취소`
        : `이 일정 이후의 예약 ${r.appts.length}건을 모두 취소할까요? (${scope})\n${list}\n\n이 일정 자체는 그대로 둡니다.`;
      if (!confirm(msg)) return;
      const c = await api<{ cancelled: number }>(`/api/appts/${a.id}/following`, "POST"); await refresh();
      toast(`이후 예약 ${c.cancelled}건을 취소했습니다`);
    } catch (e) { toast((e as Error).message, "err"); }
  }, [refresh, toast]);
}

/** 일정 카드 ⋮ 메뉴의 빠른 상태 변경 (완료 처리 / 연기 / 예약 취소 / 되돌리기) */
export function useStatusChange() {
  const { saveAppt } = useStore(); const { toast } = useToast(); const cancelFollowing = useCancelFollowing();
  return useCallback(async (a: Appt, status: Status) => {
    try { await saveAppt({ ...a, status }); if (status === "취소" && a.status !== "취소") cancelFollowing(a, true); toast(status === "완료" ? "완료 처리했습니다" : status === "취소" ? "예약을 취소했습니다" : status === "연기" ? "연기 처리했습니다" : "예약으로 되돌렸습니다"); }
    catch (e) {
      // 되돌리려는 시간에 다른 일정이 있으면: 확인 후 겹친 채로 되돌릴 수 있다
      if ((e as Error & { code?: string }).code === "conflict" && confirm(`${(e as Error).message}\n\n겹쳐도 일단 되돌릴까요? (충돌로 표시됩니다)`)) {
        try { await saveAppt({ ...a, status, force: true } as unknown as Appt); toast("겹친 상태로 되돌렸습니다 — 나중에 정리해 주세요"); } catch (e2) { toast((e2 as Error).message, "err"); }
      } else toast((e as Error).message, "err");
    }
  }, [saveAppt, toast, cancelFollowing]);
}

/** 일정 영역을 화면 아래 끝까지 채운다: 영역 높이 = 창 높이 − 영역 시작 위치. 한 칸에 10타임이 꽉 차는 줄 높이(--rowh)도 함께 계산 (데스크톱만) */
export function useFitRows(deps: unknown[]) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const fit = () => {
      const el = ref.current; if (!el) return;
      if (window.innerWidth < 961) { el.style.height = ""; el.style.removeProperty("--rowh"); return; }
      const h = Math.max(360, window.innerHeight - el.getBoundingClientRect().top - window.scrollY - 14);
      el.style.height = `${h}px`;
      const list = el.querySelector<HTMLElement>(".list"); if (list) el.style.setProperty("--rowh", `${Math.max(24, (list.clientHeight - 12 - 9 * 4) / 10)}px`);
    };
    fit(); const t = setTimeout(fit, 300); window.addEventListener("resize", fit);
    return () => { clearTimeout(t); window.removeEventListener("resize", fit); };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return ref;
}
