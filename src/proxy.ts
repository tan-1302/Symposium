import { NextResponse, type NextRequest } from "next/server";

import {
  HOME_PATH,
  INTRO_COOKIE,
  parseIntroSeen,
} from "@/features/entry/entry-state";

/**
 * Entry-route redirect at the request boundary. Reading the intro cookie here
 * returns a real pre-paint 307 to Home for returning visitors; the page keeps
 * its own server-side check as defence in depth.
 */
export function proxy(request: NextRequest) {
  if (parseIntroSeen(request.cookies.get(INTRO_COOKIE)?.value)) {
    return NextResponse.redirect(new URL(HOME_PATH, request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: "/",
};
