import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import crypto from "node:crypto";
import { q } from "@/lib/server/db";
import { COOKIE } from "@/lib/server/auth";

export const dynamic = "force-dynamic";
/** 변경 확인용 번호(가벼운 조회). 화면은 이 번호를 주기적으로 확인하고, 번호가 바뀐 자료만 다시 받아 온다.
 *  번호는 DB 안에서 각 테이블 내용을 요약한 값(행 해시 합계)이라, 무엇이든 바뀌면 값이 달라진다. DB 구조 변경(트리거)은 필요 없다.
 *  DB 전송량을 줄이기 위해 로그인 확인과 번호 조회를 한 번의 조회로 처리한다. */
export async function GET() {
  try {
    const t = (await cookies()).get(COOKIE)?.value;
    if (!t) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
    const r = await q(`SELECT (SELECT u.id FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.active) AS uid,
      (SELECT count(*)::text||':'||coalesce(sum(hashtext(t::text)::bigint),0)::text FROM appts t) AS appts,
      (SELECT count(*)::text||':'||coalesce(sum(hashtext(t::text)::bigint),0)::text FROM patients t) AS patients,
      (SELECT coalesce(sum(hashtext(t::text)::bigint),0) FROM rooms t)::text||':'||(SELECT coalesce(sum(hashtext(t::text)::bigint),0) FROM items t)::text||':'||
        (SELECT coalesce(sum(hashtext(t::text)::bigint),0) FROM sickrooms t)::text||':'||(SELECT coalesce(sum(hashtext(t.id::text||t.username||t.name||t.role||t.active::text||t.room_ids::text)::bigint),0) FROM users t)::text AS base,
      (SELECT count(*)::text||':'||coalesce(max(id),0)::text FROM appt_changes) AS changes`, [crypto.createHash("sha256").update(t).digest("hex")]);
    if (!r[0]?.uid) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
    return NextResponse.json({ revs: { appts: String(r[0].appts), patients: String(r[0].patients), base: String(r[0].base), changes: String(r[0].changes) } });
  } catch (e) { console.error(e); return NextResponse.json({ error: "서버 오류가 발생했습니다" }, { status: 500 }); }
}
