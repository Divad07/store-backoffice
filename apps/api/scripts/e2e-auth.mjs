// End-to-end check of staff login/logout against a running API.
// Usage: API_URL=http://localhost:4000 ORIGIN=http://localhost:3000 node scripts/e2e-auth.mjs
// Expects a fresh database seeded with SEED_OWNER_EMAIL / SEED_OWNER_PASSWORD.
import { createHmac } from "node:crypto";
import { execSync } from "node:child_process";

const API = process.env.API_URL ?? "http://localhost:4000";
const ORIGIN = process.env.ORIGIN ?? "http://localhost:3000";
const OWNER = { email: process.env.SEED_OWNER_EMAIL ?? "owner@example.com", password: process.env.SEED_OWNER_PASSWORD ?? "ChangeMe-123!" };
const API_LOG = process.env.API_LOG ?? "/tmp/api.log";

let failures = 0;
const ok = (cond, label, extra) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${!cond && extra !== undefined ? `  -> ${JSON.stringify(extra)}` : ""}`);
  if (!cond) failures++;
};

class Client {
  jar = new Map();
  async req(method, path, body) {
    const headers = { Origin: ORIGIN, "User-Agent": "e2e-test" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.jar.size) headers.Cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(";");
      const i = pair.indexOf("=");
      const name = pair.slice(0, i).trim();
      const value = pair.slice(i + 1).trim();
      const expired = attrs.some((a) => /max-age=0/i.test(a)) || value === "";
      if (expired) this.jar.delete(name);
      else this.jar.set(name, value);
    }
    const text = await res.text();
    let json;
    try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    return { status: res.status, json };
  }
}

function base32Decode(s) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of s.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
function totp(secretB32, offset = 0) {
  const counter = Math.floor(Date.now() / 30000) + offset;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", base32Decode(secretB32)).update(buf).digest();
  const o = h[h.length - 1] & 0xf;
  const code = ((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0");
  return code;
}
const DB_URL = process.env.DATABASE_URL ?? "postgresql://postgres@localhost:5432/backoffice";
const psql = (sql) => execSync(`psql ${JSON.stringify(DB_URL)} -tAc ${JSON.stringify(sql)}`).toString().trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function enable2fa(c, password) {
  const en = await c.req("POST", "/api/auth/two-factor/enable", { password });
  ok(en.status === 200 && en.json?.totpURI?.startsWith("otpauth://"), "2FA enable returns otpauth URI and backup codes", en);
  const secret = new URL(en.json.totpURI).searchParams.get("secret");
  const v = await c.req("POST", "/api/auth/two-factor/verify-totp", { code: totp(secret) });
  ok(v.status === 200, "First TOTP code confirms 2FA setup", v);
  return { secret, backupCodes: en.json.backupCodes };
}

async function signInWith2fa(c, email, password, secret) {
  const s = await c.req("POST", "/api/auth/sign-in/email", { email, password });
  ok(s.status === 200 && s.json?.twoFactorRedirect === true, `Sign-in for ${email} asks for the 2FA code`, s);
  ok(JSON.stringify(s.json?.twoFactorMethods) === '["totp"]', `Sign-in for ${email} offers only the authenticator app`, s.json);
  // Avoid reusing a code from the same 30s window.
  await sleep(31000 - (Date.now() % 30000));
  const v = await c.req("POST", "/api/auth/two-factor/verify-totp", { code: totp(secret) });
  ok(v.status === 200, `2FA code completes sign-in for ${email}`, v);
}

(async () => {
  // --- Owner first sign-in, forced 2FA setup ---
  const owner = new Client();
  let r = await owner.req("GET", "/api/me");
  ok(r.status === 401, "Anonymous /api/me is rejected");

  r = await owner.req("POST", "/api/auth/sign-in/email", { email: OWNER.email, password: "wrong-password-1" });
  ok(r.status === 401 && r.json?.message === "Invalid email or password", "Wrong password is rejected with a generic message", r);

  r = await owner.req("POST", "/api/auth/sign-in/email", { email: OWNER.email, password: OWNER.password });
  ok(r.status === 200 && !r.json?.twoFactorRedirect, "Owner signs in with password (2FA not set up yet)", r);
  ok(psql(`select "failedAttempts" from login_throttle where email='${OWNER.email}'`) === "", "Successful sign-in clears failed attempts");

  r = await owner.req("GET", "/api/me");
  ok(r.status === 200 && r.json?.user?.role === "OWNER" && r.json?.user?.twoFactorEnabled === false, "/api/me works while 2FA is pending", r);
  r = await owner.req("GET", "/api/dashboard/summary");
  ok(r.status === 403 && r.json?.code === "TWO_FACTOR_SETUP_REQUIRED", "Dashboard is blocked until 2FA is set up", r);

  const { secret: ownerSecret } = await enable2fa(owner, OWNER.password);
  r = await owner.req("GET", "/api/dashboard/summary");
  ok(r.status === 200 && r.json?.salesByDay?.length === 14, "Dashboard opens after 2FA setup", r.status);

  // --- Logout ends the session on the server ---
  const tokenBefore = owner.jar.get("backoffice.session_token");
  r = await owner.req("POST", "/api/auth/sign-out", {});
  ok(r.status === 200, "Sign-out succeeds", r);
  const stolen = new Client();
  stolen.jar.set("backoffice.session_token", tokenBefore);
  r = await stolen.req("GET", "/api/me");
  ok(r.status === 401, "Old session cookie no longer works after logout (server-side)", r);

  // --- Sign in again with 2FA ---
  await signInWith2fa(owner, OWNER.email, OWNER.password, ownerSecret);
  r = await owner.req("GET", "/api/me");
  ok(r.status === 200 && r.json?.user?.twoFactorEnabled === true, "Owner is signed in with 2FA", r.status);

  // --- Invite a support agent ---
  r = await owner.req("POST", "/api/staff/invite", { name: "Sam Support", email: "sam@example.com", role: "SUPPORT_AGENT" });
  ok(r.status === 201 && r.json?.status === "INVITED", "Owner invites a support agent", r);
  const samId = r.json?.id;
  await sleep(300);
  const log = execSync(`cat ${API_LOG}`).toString();
  const token = [...log.matchAll(/reset-password\?token=([A-Za-z0-9_-]+)&invite=1/g)].pop()?.[1];
  ok(Boolean(token), "Invite link is emailed (console mailer)");

  const sam = new Client();
  r = await sam.req("POST", "/api/auth/sign-in/email", { email: "sam@example.com", password: "anything-123" });
  ok(r.status === 401, "Invited staff can't sign in before choosing a password", r);
  r = await sam.req("POST", "/api/auth/reset-password", { token, newPassword: "Sam-Password-42" });
  ok(r.status === 200, "Invite link sets the first password", r);
  ok(psql(`select status from "user" where id='${samId}'`) === "ACTIVE", "Accepting the invite activates the account");
  r = await sam.req("POST", "/api/auth/sign-in/email", { email: "sam@example.com", password: "Sam-Password-42" });
  ok(r.status === 200, "New staff member signs in", r);
  const { secret: samSecret } = await enable2fa(sam, "Sam-Password-42");
  r = await sam.req("GET", "/api/staff");
  ok(r.status === 403, "Support agent can't open staff management", r.status);
  r = await sam.req("GET", "/api/dashboard/summary");
  ok(r.status === 200, "Support agent can open the dashboard", r.status);

  // --- Idle timeout ---
  psql(`update session set "lastActiveAt" = (now() at time zone 'utc') - interval '31 minutes' where "userId"='${samId}'`);
  r = await sam.req("GET", "/api/me");
  ok(r.status === 401 && r.json?.code === "SESSION_IDLE_TIMEOUT", "Session ends after 30 minutes idle", r);

  // --- Admin ends sessions / disables account ---
  await signInWith2fa(sam, "sam@example.com", "Sam-Password-42", samSecret);
  r = await owner.req("DELETE", `/api/staff/${samId}/sessions`);
  ok(r.status === 200 && r.json?.sessionsEnded >= 1, "Owner ends a staff member's sessions", r);
  r = await sam.req("GET", "/api/me");
  ok(r.status === 401, "Their session stops working immediately", r.status);

  r = await owner.req("POST", `/api/staff/${samId}/disable`);
  ok(r.status === 201, "Owner disables the account", r);
  r = await sam.req("POST", "/api/auth/sign-in/email", { email: "sam@example.com", password: "Sam-Password-42" });
  ok(r.status === 401, "Disabled staff can't sign in", r);
  r = await owner.req("POST", `/api/staff/${samId}/enable`);
  ok(r.status === 201, "Owner re-enables the account", r);

  // --- Lockout after 5 failed attempts ---
  const mallory = new Client();
  for (let i = 1; i <= 5; i++) await mallory.req("POST", "/api/auth/sign-in/email", { email: "sam@example.com", password: `bad-guess-${i}` });
  r = await mallory.req("POST", "/api/auth/sign-in/email", { email: "sam@example.com", password: "Sam-Password-42" });
  ok(r.status === 429 && /locked/i.test(r.json?.message ?? ""), "Account locks for 15 minutes after 5 failed tries (even with the right password)", r);
  ok(/Back office account locked: sam@example.com/.test(execSync(`cat ${API_LOG}`).toString()), "Owner is alerted about the lockout");

  // --- Log out everywhere ---
  const second = new Client();
  await signInWith2fa(second, OWNER.email, OWNER.password, ownerSecret);
  r = await owner.req("POST", "/api/auth/revoke-sessions", {});
  ok(r.status === 200, "Owner logs out everywhere", r);
  r = await second.req("GET", "/api/me");
  ok(r.status === 401, "Other device is signed out too", r.status);

  // --- Two-step sign-in by email, SMS or app, changed from the profile ---
  const erinEmail = "erin@example.com";
  const erinPhone = "+15551234567";
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // One console-printed message: from "[mail] To: x" / "[sms] To: x" up to the dashed line that closes it.
  const lastMessage = async (kind, to, subjectPattern = "") => {
    await sleep(300);
    const out = execSync(`cat ${API_LOG}`).toString();
    const re = new RegExp(`\\[${kind}\\] To: ${esc(to)}\\n${subjectPattern}((?:(?!\\n-{20})[\\s\\S])*)`, "g");
    return [...out.matchAll(re)].pop()?.[1] ?? "";
  };
  const codeIn = (text) => text.match(/: (\d{6})\b/)?.[1];
  const lastEmailedCode = async (to) => codeIn(await lastMessage("mail", to, "\\[mail\\] Subject: [^\\n]*(?:sign-in code|Confirm your sign-in method)\\n"));
  const lastTextedCode = async (to) => codeIn(await lastMessage("sms", to));
  const countMessages = (kind, to) => (execSync(`cat ${API_LOG}`).toString().match(new RegExp(`\\[${kind}\\] To: ${esc(to)}\\n`, "g")) ?? []).length;
  const erinState = () => psql(`select coalesce("twoFactorMethod",'-') || '|' || coalesce("phoneNumber",'-') || '|' || (select count(*) from "twoFactor" t where t."userId"=u.id) from "user" u where email='${erinEmail}'`);

  const admin = new Client();
  await signInWith2fa(admin, OWNER.email, OWNER.password, ownerSecret);
  r = await admin.req("POST", "/api/staff/invite", { name: "Erin Email", email: erinEmail, role: "SUPPORT_AGENT" });
  ok(r.status === 201, "Owner invites a staff member who will use email and SMS codes", r);
  const erinId = r.json?.id;
  await sleep(300);
  const erinToken = [...execSync(`cat ${API_LOG}`).toString().matchAll(/reset-password\?token=([A-Za-z0-9_-]+)&invite=1/g)].pop()?.[1];
  const erin = new Client();
  await erin.req("POST", "/api/auth/reset-password", { token: erinToken, newPassword: "Erin-Password-42" });
  r = await erin.req("POST", "/api/auth/sign-in/email", { email: erinEmail, password: "Erin-Password-42" });
  ok(r.status === 200 && !r.json?.twoFactorRedirect, "Erin signs in before setup", r);

  // Loopholes stay closed.
  r = await erin.req("POST", "/api/auth/two-factor/enable", { password: "Erin-Password-42", method: "otp" });
  ok(r.status === 400, "Better Auth's 'otp' enable (no code check) is blocked", r);
  r = await erin.req("GET", "/api/dashboard/summary");
  ok(r.status === 403, "...so the dashboard is still blocked", r.status);

  // Set up email codes.
  r = await erin.req("POST", "/api/me/two-factor/start", { method: "email", password: "wrong-password" });
  ok(r.status === 400 && r.json?.code === "INVALID_PASSWORD", "Setup needs the right password", r);
  r = await erin.req("POST", "/api/me/two-factor/start", { method: "email", password: "Erin-Password-42" });
  ok(r.status === 200 && r.json?.sentTo === erinEmail, "Setup: a code is emailed", r);
  const setupCode = await lastEmailedCode(erinEmail);
  ok(/^\d{6}$/.test(setupCode ?? ""), "Setup: the email contains a 6-digit code");
  r = await erin.req("POST", "/api/me/two-factor/resend");
  ok(r.status === 429, "Asking for another code straight away is refused", r);
  r = await erin.req("POST", "/api/me/two-factor/confirm", { code: setupCode === "000000" ? "111111" : "000000" });
  ok(r.status === 400 && r.json?.code === "INVALID_CODE", "Setup: a wrong code is rejected", r);
  r = await erin.req("POST", "/api/me/two-factor/confirm", { code: setupCode });
  ok(r.status === 200, "Setup: the emailed code turns on two-step sign-in", r);
  r = await erin.req("GET", "/api/me");
  ok(r.json?.user?.twoFactorEnabled === true && r.json?.user?.twoFactorMethod === "email", "/api/me reports the email method", r.json?.user);
  r = await erin.req("GET", "/api/dashboard/summary");
  ok(r.status === 200, "Dashboard opens after email setup", r.status);
  r = await erin.req("POST", "/api/auth/two-factor/disable", { password: "Erin-Password-42" });
  ok(r.status === 403, "Two-step sign-in can't be switched off", r);
  await erin.req("POST", "/api/auth/sign-out", {});

  // Sign in with an emailed code.
  const successesBefore = psql(`select count(*) from audit_log where action='SIGN_IN_SUCCESS' and "actorId"='${erinId}'`);
  r = await erin.req("POST", "/api/auth/sign-in/email", { email: erinEmail, password: "Erin-Password-42" });
  ok(r.json?.twoFactorRedirect === true && JSON.stringify(r.json?.twoFactorMethods) === '["otp"]' && r.json?.codeChannel === "email", "Sign-in asks for an emailed code only", r.json);
  ok(psql(`select count(*) from audit_log where action='SIGN_IN_SUCCESS' and "actorId"='${erinId}'`) === successesBefore, "A correct password alone is not logged as a successful sign-in");
  r = await erin.req("GET", "/api/me");
  ok(r.status === 401, "No session until the code is entered", r.status);
  await erin.req("POST", "/api/auth/two-factor/send-otp", {});
  const signInCode = await lastEmailedCode(erinEmail);
  ok(signInCode && signInCode !== setupCode, "Sign-in: a fresh code is emailed");
  r = await erin.req("POST", "/api/auth/two-factor/verify-otp", { code: signInCode });
  ok(r.status === 200, "Sign-in: the emailed code completes sign-in", r);
  ok(psql(`select count(*) from audit_log where action='SIGN_IN_SUCCESS' and "actorId"='${erinId}'`) === String(Number(successesBefore) + 1), "Sign-in is logged once, after the code");

  // Switch to SMS from the profile.
  r = await erin.req("POST", "/api/me/two-factor/start", { method: "email", password: "Erin-Password-42" });
  ok(r.status === 400 && r.json?.code === "ALREADY_IN_USE", "Choosing the current method again is refused", r);
  r = await erin.req("POST", "/api/me/two-factor/start", { method: "sms", password: "Erin-Password-42", phoneNumber: "555-1234" });
  ok(r.status === 400 && r.json?.code === "INVALID_PHONE", "A phone number without a country code is refused", r);
  r = await erin.req("POST", "/api/me/two-factor/start", { method: "sms", password: "Erin-Password-42", phoneNumber: "+1 (555) 123-4567" });
  ok(r.status === 200 && r.json?.sentTo === "•••• 4567", "Switching to SMS texts a code to the new number", r);
  ok(erinState().startsWith("email|"), "The method doesn't change before the texted code is entered", erinState());
  const smsSetupCode = await lastTextedCode(erinPhone);
  r = await erin.req("POST", "/api/me/two-factor/confirm", { code: smsSetupCode });
  ok(r.status === 200 && erinState() === `sms|${erinPhone}|0`, "The texted code switches to SMS and saves the number", erinState());
  r = await erin.req("GET", "/api/me");
  ok(r.json?.user?.twoFactorMethod === "sms" && r.json?.user?.phoneHint === "•••• 4567", "/api/me reports SMS and the masked number", r.json?.user);
  ok(/now signs in with a code sent by text message/.test(await lastMessage("mail", erinEmail, "\\[mail\\] Subject: [^\\n]*method was changed\\n")), "Erin is emailed a notice about the change");
  await erin.req("POST", "/api/auth/sign-out", {});

  // Sign in with a texted code.
  const emailsBefore = countMessages("mail", erinEmail);
  r = await erin.req("POST", "/api/auth/sign-in/email", { email: erinEmail, password: "Erin-Password-42" });
  ok(r.json?.codeChannel === "sms" && r.json?.phoneHint === "•••• 4567", "Sign-in says the code goes by SMS, with only the last digits", r.json);
  await erin.req("POST", "/api/auth/two-factor/send-otp", {});
  const smsSignInCode = await lastTextedCode(erinPhone);
  ok(smsSignInCode && smsSignInCode !== smsSetupCode && countMessages("mail", erinEmail) === emailsBefore, "Sign-in: the code is texted, not emailed");
  r = await erin.req("POST", "/api/auth/two-factor/verify-otp", { code: smsSignInCode });
  ok(r.status === 200, "Sign-in: the texted code completes sign-in", r);

  // Switch to an authenticator app, then back to email.
  const en = await erin.req("POST", "/api/auth/two-factor/enable", { password: "Erin-Password-42" });
  ok(en.status === 200 && en.json?.totpURI, "Switching to an app starts authenticator setup", en);
  ok(erinState().startsWith("sms|"), "SMS stays in use until the app code is confirmed", erinState());
  const erinSecret = new URL(en.json.totpURI).searchParams.get("secret");
  r = await erin.req("POST", "/api/auth/two-factor/verify-totp", { code: totp(erinSecret) });
  ok(r.status === 200 && erinState() === "totp|-|1", "The app code switches to the authenticator app and forgets the number", erinState());
  r = await erin.req("POST", "/api/me/two-factor/start", { method: "email", password: "Erin-Password-42" });
  const backCode = await lastEmailedCode(erinEmail);
  r = await erin.req("POST", "/api/me/two-factor/confirm", { code: backCode });
  ok(r.status === 200 && erinState() === "email|-|0", "Switching back to email removes the authenticator secret and backup codes", erinState());
  const changes = psql(`select count(*) from audit_log where action='TWO_FACTOR_METHOD_CHANGED' and "actorId"='${erinId}'`);
  ok(changes === "3", "Each method change is in the audit log", changes);

  r = await admin.req("GET", "/api/staff");
  ok(r.json?.find?.((s) => s.email === erinEmail)?.twoFactorMethod === "email" && r.json?.find?.((s) => s.email === OWNER.email)?.twoFactorMethod === "totp", "Staff list shows each person's method", r.json);

  // An authenticator user must never get a code by email or SMS, even if a client asks for one.
  const ownerChallenge = new Client();
  r = await ownerChallenge.req("POST", "/api/auth/sign-in/email", { email: OWNER.email, password: OWNER.password });
  // (send-otp allows 3 calls a minute per IP: this is the third in this part of the test.)
  const refusals = () => (execSync(`cat ${API_LOG}`).toString().match(/refused to send a sign-in code to owner@example\.com/g) ?? []).length;
  const refusedBefore = refusals();
  r = await ownerChallenge.req("POST", "/api/auth/two-factor/send-otp", {});
  await sleep(300);
  ok(r.status === 200 && refusals() === refusedBefore + 1 && !(await lastEmailedCode(OWNER.email)), "Authenticator users are never sent a sign-in code", r);

  // --- Audit log ---
  const third = new Client();
  await signInWith2fa(third, OWNER.email, OWNER.password, ownerSecret);
  r = await third.req("GET", "/api/audit-logs?pageSize=100");
  const actions = new Set((r.json?.items ?? []).map((i) => i.action));
  for (const a of ["SIGN_IN_SUCCESS", "SIGN_IN_FAILED", "SIGN_OUT", "TWO_FACTOR_ENABLED", "ACCOUNT_LOCKED", "SESSION_IDLE_TIMEOUT", "STAFF_INVITED", "STAFF_DISABLED", "SIGN_OUT_EVERYWHERE", "PASSWORD_RESET"]) {
    ok(actions.has(a), `Audit log records ${a}`);
  }
  const withDevice = (r.json?.items ?? []).find((i) => i.action === "SIGN_IN_SUCCESS");
  ok(withDevice?.userAgent === "e2e-test", "Audit entries keep the device (user agent)", withDevice);

  console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
