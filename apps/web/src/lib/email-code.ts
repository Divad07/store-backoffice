"use client";

import { useEffect, useState } from "react";

/** Seconds to wait before another code can be emailed (the API also limits this per IP). */
export const RESEND_AFTER_SECONDS = 30;

/** Plain-language message for a failed emailed-code check. */
export function emailCodeError(error: { code?: string; status?: number; message?: string }): string {
  switch (error.code) {
    case "OTP_HAS_EXPIRED":
      return "That code has expired or was already used. Send a new code.";
    case "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE":
      return "Too many wrong tries for that code. Send a new code.";
    case "INVALID_CODE":
      return "That code isn't right. Check the newest message from us and try again.";
  }
  if (error.status === 429) return "Too many tries. Wait a minute, then try again.";
  return error.message ?? "That didn't work. Try again.";
}

export function sendCodeError(error: { status?: number; message?: string }): string {
  if (error.status === 429) return "Too many codes requested. Wait a minute, then send a new one.";
  return error.message ?? "We couldn't send the code. Try again.";
}

/** Countdown that blocks the "Send a new code" button for a short time after each send. */
export function useResendCooldown() {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return { left, start: () => setLeft(RESEND_AFTER_SECONDS) };
}
