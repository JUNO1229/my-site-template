"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./Icons";
import { Avatar } from "./Ui";
import { useStore, useAppts, useChanges } from "@/lib/store";
import { CHANGE_LABEL, roomName } from "./Changes";
import { useToast } from "@/lib/toast";
import { useUi, useNow } from "@/lib/ui";
import { roleLabel } from "@/lib/perm";
import { api } from "@/lib/api";
import { menuFor } from "@/lib/menu";
import { findConflicts, toMin, todayStr } from "@/lib/util";
import LiveClock from "./LiveClock";
import TitleTips from "./TitleTips";

export default function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname(); const router = useRouter();
  const { me, db, ready, refresh } = useStore(); const { openAppt, theme, toggleTheme } = useUi();
  const [drawer, setDrawer] = useState(false); const [bell, setBell] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);
  const today = todayStr(); const now = useNow(); const nowMin = now.getHours() * 60 + now.getMinutes();
  const appts = useAppts(today, today);
  // 당일 변경 알림: 내 담당 치료실(담당자) 또는 전체(그 외)의 오늘 일정 변경. 숫자는 아직 보지 않은, 다른 사람이 바꾼 건수
  const allChanges = useChanges(today, today); const [seen, setSeen] = useState(0);
  useEffect(() => { try { setSeen(Number(localStorage.getItem("ccs-chg-seen") || 0)); } catch { /* ignore */ } }, []);
  const mineOnly = me?.role === "therapist" && !me.allRooms;
  const myChanges = useMemo(() => allChanges.filter((c) => !mineOnly || me!.roomIds.includes(c.roomId)), [allChanges, mineOnly, me]);
  const unseen = myChanges.filter((c) => c.id > seen && c.by !== me?.username).length;
  const openBell = () => setBell((b) => { if (!b && myChanges.length) { const mx = Math.max(...myChanges.map((c) => c.id)); setTimeout(() => { setSeen(mx); try { localStorage.setItem("ccs-chg-seen", String(mx)); } catch { /* ignore */ } }, 1500); } return !b; });
  const canNew = !!me && me.role !== "viewer";
  useEffect(() => setDrawer(false), [path]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement; const typing = /INPUT|SELECT|TEXTAREA/.test(t.tagName);
      if (e.key.toLowerCase() === "n" && !typing && canNew && !e.metaKey && !e.ctrlKey) { e.preventDefault(); openAppt({ date: todayStr() }); }
      else if (e.key === "Escape") { setDrawer(false); setBell(false); }
    };
    const click = (e: MouseEvent) => { if (bell && !bellRef.current?.contains(e.target as Node)) setBell(false); };
    document.addEventListener("keydown", k); document.addEventListener("mousedown", click);
    return () => { document.removeEventListener("keydown", k); document.removeEventListener("mousedown", click); };
  }, [canNew, openAppt, bell]);

  const alerts = useMemo(() => {
    const dur = (id: string) => db.items.find((i) => i.id === id)?.duration ?? 50;
    const unhandled = appts.filter((a) => a.status === "예약" && toMin(a.time) + dur(a.itemId) <= nowMin).length;
    const left = appts.filter((a) => a.status === "예약" && toMin(a.time) + dur(a.itemId) > nowMin).length;
    const conflicts = new Set(findConflicts(appts, db.items).keys()).size;
    return { unhandled, left, conflicts, total: unhandled + conflicts };
  }, [appts, db.items, nowMin]);

  if (path.startsWith("/login")) return <>{children}</>;
  const menu: [string, string, string][] = menuFor(me?.role).map((m) => [m.href, m.label, m.icon]);
  const tabs: [string, string, string][] = [["/patients", "환자명부", "users"], ["/", "치료실 통합모니터링", "activity"], ["/rooms", "치료실", "grid"], ["/calendar", "환자별 치료캘린더", "calendar"]];
  const on = (h: string) => (h === "/" ? path === "/" : path.startsWith(h));
  const { toast } = useToast();
  const toggleRw = async () => { try { await api("/api/admin/viewas", "POST", { username: me!.username.split("(")[0], rw: !me!.viewAs!.rw }); await refresh(true); } catch (e) { toast((e as Error).message, "err"); } };
  const endView = async () => { try { await api("/api/admin/viewas", "POST", { username: "" }); location.href = "/devmon"; } catch (e) { toast((e as Error).message, "err"); } };
  const logout = async () => { await api("/api/auth/logout", "POST").catch(() => {}); location.href = "/login"; };
  const Item = ({ h, t, ic }: { h: string; t: string; ic: string }) => (
    <Link href={h} className={`nav-item ${on(h) ? "on" : ""}`} aria-current={on(h) ? "page" : undefined}><Icon name={ic} filled={false} /><span>{t}</span></Link>);

  return (
    <div className="shell">
      <TitleTips />
      <div className={`scrim ${drawer ? "show" : ""}`} onClick={() => setDrawer(false)} />
      <aside className={`sidebar ${drawer ? "open" : ""}`} aria-label="주 메뉴">
        <div className="brand"><span className="logo" aria-hidden="true"><Icon name="activity" size={20} /></span><div><b>ResHub-C<span className="ko">리즈허브-C</span></b><small>무등산생태요양병원</small></div></div>
        {canNew && <button className="cta side-cta" onClick={() => openAppt({ date: todayStr() })}><Icon name="plus" size={18} />스케줄 등록<kbd>N</kbd></button>}
        <nav>{menu.map(([h, t, ic]) => <Item key={h} h={h} t={t} ic={ic} />)}</nav>
        <div className="side-foot">
          {me && <div className="usercard"><Avatar name={me.name} size={40} /><div><b>{me.name}</b><small>{roleLabel(me)}</small></div></div>}
          <div className="side-actions">
            <button className="btn-soft" onClick={toggleTheme} aria-label="테마 전환"><Icon name={theme === "dark" ? "sun" : "moon"} size={18} />{theme === "dark" ? "라이트" : "다크"}</button>
            <button className="btn-soft" onClick={logout}><Icon name="logout" size={18} />로그아웃</button>
          </div>
        </div>
      </aside>

      <div className="main-col">
        {me?.viewAs && (
          <div className="viewas-bar" role="status">
            <Icon name="eye" size={18} /><span><b>{me.name}</b>({roleLabel(me)}{me.role === "therapist" && me.roomIds.length ? ` · ${me.roomIds.map((id) => db.rooms.find((r) => r.id === id)?.name ?? id).join(", ")}` : ""}) 화면으로 보는 중 — {me.viewAs.rw ? "저장 허용(실제 데이터가 바뀝니다)" : "읽기 전용"}</span>
            <button onClick={toggleRw}>{me.viewAs.rw ? "읽기 전용으로" : "저장 허용"}</button>
            <button className="end" onClick={endView}>점검 종료</button>
          </div>)}
        <header className="topbar">
          <button className="icon-btn menu-btn" aria-label="메뉴 열기" onClick={() => setDrawer(true)}><Icon name="menu" /></button>
          <Link href="/account" className="greet" aria-label="내 계정">
            <div><b>안녕하세요, {me?.name ?? ""}님</b><small><span className="role">{me ? roleLabel(me) : ""} · </span><LiveClock /></small></div>
          </Link>
          <div className="popwrap" ref={bellRef} style={{ marginLeft: "auto" }}>
            <button className="icon-btn bellbtn" aria-label={`알림 ${alerts.total + unseen}건`} aria-expanded={bell} onClick={openBell}>
              <Icon name="bell" />{alerts.total + unseen > 0 && <span className="badge-dot">{alerts.total + unseen > 9 ? "9+" : alerts.total + unseen}</span>}
            </button>
            {bell && <div className="popmenu bellmenu" role="dialog" aria-label="알림">
              <h4>오늘의 알림</h4>
              <Link href="/" onClick={() => setBell(false)}><Icon name="clock" size={18} /><div><b>남은 예약 {alerts.left}건</b><small>오늘 아직 진행하지 않은 치료</small></div></Link>
              <Link href="/" onClick={() => setBell(false)} className={alerts.unhandled ? "alert" : ""}><Icon name="alert" size={18} /><div><b>처리 안 된 예약 {alerts.unhandled}건</b><small>시간이 지났지만 완료/취소 처리가 없음</small></div></Link>
              <Link href="/" onClick={() => setBell(false)} className={alerts.conflicts ? "alert" : ""}><Icon name="alert" size={18} /><div><b>일정 충돌 {alerts.conflicts}건</b><small>동시 수용 인원 초과 · 환자 시간 겹침</small></div></Link>
              <Link href="/?changes=1" onClick={() => setBell(false)} className={unseen ? "alert" : ""}><Icon name="clock" size={18} /><div><b>{mineOnly ? "내 담당 치료실 " : ""}당일 변경 {myChanges.length}건{unseen > 0 && <em className="newcnt">새 변경 {unseen}</em>}</b><small>전날 18시 이후 신규·변경·취소·연기·삭제</small>
                {myChanges.slice(0, 5).map((c) => <small key={c.id} className={`chgmini ${c.id > seen && c.by !== me?.username ? "new" : ""}`}>{new Date(c.at).toTimeString().slice(0, 5)} {roomName(db, c)} {c.patientName} · {CHANGE_LABEL[c.action]}{c.detail ? ` ${c.detail}` : ""} ({c.byName})</small>)}</div></Link>
            </div>}
          </div>
        </header>
        <main id="main">{ready || path === "/account" ? children : children}</main>
      </div>

      <nav className="tabbar" aria-label="하단 메뉴">
        {tabs.slice(0, 2).map(([h, t, ic]) => <Link key={h} href={h} className={`tab ${on(h) ? "on" : ""}`}><Icon name={ic} filled={on(h)} /><span>{t}</span></Link>)}
        {canNew ? <button className="fab" aria-label="스케줄 등록" onClick={() => openAppt({ date: todayStr() })}><Icon name="plus" size={26} /></button> : <span className="fab-gap" />}
        {tabs.slice(2).map(([h, t, ic]) => <Link key={h} href={h} className={`tab ${on(h) ? "on" : ""}`}><Icon name={ic} filled={on(h)} /><span>{t}</span></Link>)}
      </nav>
    </div>
  );
}
