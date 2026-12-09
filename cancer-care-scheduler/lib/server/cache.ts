/** 서버 공유 보관(메모리). 같은 '변경 확인 번호'(v)로 들어온 조회는 DB에서 한 번만 받아 여러 화면에 나눠 준다(DB 전송량 절감).
 *  v 는 DB 내용의 요약값이라 내용이 바뀌면 v 도 바뀌어 새로 받는다. 만약을 위해 10분이 지나면 버린다. */
type Hit = { at: number; p: Promise<unknown> };
const G = globalThis as unknown as { __ccsCache?: Map<string, Hit> };
const M = (G.__ccsCache ??= new Map<string, Hit>());
const TTL = 10 * 60 * 1000, MAX = 300;
/** 화면이 보낸 v 값 검사 — 형식이 맞지 않으면 보관하지 않는다 */
export const verOf = (u: URL) => { const v = u.searchParams.get("v") ?? ""; return /^[\w:.-]{3,160}$/.test(v) ? v : ""; };
export function cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
  if (!key) return fn();
  const now = Date.now(); const h = M.get(key);
  if (h && now - h.at < TTL) return h.p as Promise<T>;
  const p = fn(); M.delete(key); M.set(key, { at: now, p });
  p.catch(() => { if (M.get(key)?.p === p) M.delete(key); });
  for (const k of M.keys()) { if (M.size <= MAX) break; M.delete(k); }
  return p;
}
