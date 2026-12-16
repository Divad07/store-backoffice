import { NextResponse, type NextRequest } from "next/server";

/**
 * Fast first check: send people without a session cookie to the login page.
 * The API still validates every request (expiry, idle timeout, disabled staff).
 */
const PUBLIC_PATHS = ["/login", "/forgot-password", "/reset-password", "/unsubscribe"];

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const hasSession =
    req.cookies.has("backoffice.session_token") || req.cookies.has("__Secure-backoffice.session_token");
  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  if (!hasSession && !isPublic) {
    const url = new URL("/login", req.url);
    if (pathname !== "/") url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }
  if (hasSession && pathname === "/login") {
    return NextResponse.redirect(new URL("/", req.url));
  }
  return NextResponse.next();
}

export const config = {
  // Everything except the API proxy, Next internals and static files.
  matcher: ["/((?!api/|_next/|favicon.ico|.*\\.(?:svg|png|ico|webp|woff2?)$).*)"],
};
