import { NextResponse, type NextRequest } from "next/server";

/**
 * Cheap edge check: send visitors without a session cookie to the sign-in page.
 * Real session validation (expiry, revocation, account status) happens on the server for every
 * request in getContext().
 */
export function proxy(req: NextRequest) {
  const hasSession = req.cookies.has("ir_session");
  const { pathname } = req.nextUrl;
  if (!hasSession && !pathname.startsWith("/login") && !pathname.startsWith("/api/")) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|brand/|favicon.ico|robots.txt).*)"],
};
