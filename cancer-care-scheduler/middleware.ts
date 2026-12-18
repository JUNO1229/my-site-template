import { NextResponse, type NextRequest } from "next/server";

/** 운영 종료(2026-12-18): 본 서버(모두의플랫폼)로 이전했다. 이 주소는 모든 화면에 이전 안내만 보여 주고, 자료 조회·저장(API)은 모두 막는다.
 *  DB 자료는 그대로 두었다. 다시 열려면 CLOSED 를 false 로 바꿔 배포한다. */
const CLOSED = true;
const NEW_URL = "https://app.moduplat.com/eco";
const MSG = `이 주소는 운영이 종료되었습니다. 새 주소(${NEW_URL})에서 이용해 주세요.`;
const PAGE = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>리즈허브-C 주소 변경 안내</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f1f5f9;color:#0f172a;font-family:system-ui,-apple-system,"Malgun Gothic","Apple SD Gothic Neo",sans-serif;line-height:1.6}
main{max-width:460px;margin:16px;padding:32px 28px;background:#fff;border:1px solid #e2e8f0;border-radius:16px;text-align:center}
h1{font-size:21px;margin:0 0 12px}p{margin:0 0 10px;font-size:15px;color:#334155}
a.go{display:block;margin:22px 0 14px;padding:14px;border-radius:10px;background:#2563eb;color:#fff;font-weight:700;font-size:16px;text-decoration:none}
.u{font-size:14px;word-break:break-all;color:#1d4ed8}.s{font-size:13px;color:#64748b}</style></head>
<body><main><h1>리즈허브-C 접속 주소가 바뀌었습니다</h1>
<p>무등산생태요양병원 치료실 관리 시스템은 본 서버로 이전했습니다.<br>이 주소는 더 이상 사용할 수 없습니다.</p>
<a class="go" href="${NEW_URL}">새 주소로 이동</a>
<p class="u">${NEW_URL}</p>
<p class="s">즐겨찾기와 바탕화면 바로가기를 새 주소로 바꿔 주세요.<br>로그인이 안 되면 담당자에게 문의해 주세요.</p></main></body></html>`;

export function middleware(req: NextRequest) {
  if (CLOSED) {
    if (req.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: MSG, code: "closed" }, { status: 410, headers: { "cache-control": "no-store" } });
    return new NextResponse(PAGE, { status: 410, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  }
  const has = req.cookies.has("ccs_session");
  if (!has && !req.nextUrl.pathname.startsWith("/login")) return NextResponse.redirect(new URL("/login", req.url));
  if (has && req.nextUrl.pathname.startsWith("/login") && !req.nextUrl.searchParams.has("expired")) return NextResponse.redirect(new URL("/", req.url));
  return NextResponse.next();
}
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
