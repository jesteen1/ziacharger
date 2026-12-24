import { useEffect, useState } from "react";
import bcrypt from "bcryptjs";
import { checkPassword } from "./passwordRules";

export type UserRole = "user" | "maintenance";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  emailVerified: boolean;
  createdAt: string;
}

interface StoredUser extends AuthUser {
  /** bcrypt hash (`$2b$…`) — the only password value stored. */
  passwordHash: string;
  /** bcrypt hash of the active 6-digit email OTP (only while unverified). */
  otpHash?: string;
  otpExpiresAt?: number;
  otpAttempts?: number;
  /** Deadline by which an unverified signup must be verified (signup + 2 h). */
  verificationExpiresAt?: number;
  /** Legacy field from the earlier SHA-256 demo scheme; only used to migrate on login, then removed. */
  passwordSalt?: string;
}

const USERS_KEY = "ziacharger-users-v1";
const SESSION_KEY = "ziacharger-session-v1";
const BCRYPT_ROUNDS = 10;
const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const PENDING_VERIFY_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const OTP_MAX_ATTEMPTS = 5;
const COMMON_NOT_REGISTERED_MESSAGE =
  "This email is not registered in our network. Please sign up first.";

const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function isBrowser() {
  return typeof window !== "undefined";
}

function normalizeRole(role: unknown): UserRole {
  return role === "maintenance" ? "maintenance" : "user";
}

function toPublicUser(record: StoredUser): AuthUser {
  return {
    id: record.id,
    name: record.name,
    email: record.email,
    role: normalizeRole(record.role),
    // Older accounts created before OTP existed count as verified.
    emailVerified: record.emailVerified !== false,
    createdAt: record.createdAt,
  };
}

function readUsers(): StoredUser[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(USERS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as StoredUser[]) : [];
  } catch {
    return [];
  }
}

function writeUsers(users: StoredUser[]) {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(USERS_KEY, JSON.stringify(users));
  } catch {
    // Storage blocked — auth can't persist in this browser.
  }
}

export function getSession(): AuthUser | null {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthUser>;
    if (!parsed || typeof parsed.email !== "string" || typeof parsed.name !== "string") {
      return null;
    }
    return {
      id: parsed.id ?? "",
      name: parsed.name,
      email: parsed.email,
      role: normalizeRole(parsed.role),
      emailVerified: parsed.emailVerified !== false,
      createdAt: parsed.createdAt ?? "",
    };
  } catch {
    return null;
  }
}

function setSession(user: AuthUser | null) {
  if (!isBrowser()) return;
  try {
    if (user) {
      window.localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    } else {
      window.localStorage.removeItem(SESSION_KEY);
    }
  } finally {
    emit();
  }
}

/** Legacy SHA-256 check kept only to migrate old demo accounts on login. */
async function legacySha256(password: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  let hash = 0;
  for (let i = 0; i < data.length; i += 1) {
    hash = (hash * 31 + data[i]) >>> 0;
  }
  return hash.toString(16);
}

function generateOtp(): string {
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return String(100000 + (arr[0] % 900000));
  }
  return String(Math.floor(100000 + Math.random() * 900000));
}

async function createOtpChallenge(): Promise<{ otp: string; otpHash: string; expiresAt: number }> {
  const otp = generateOtp();
  const otpHash = await bcrypt.hash(otp, BCRYPT_ROUNDS);
  return { otp, otpHash, expiresAt: Date.now() + OTP_TTL_MS };
}

/** Ask the server to email the OTP via Gmail. Returns false if mail isn't configured/failed. */
async function deliverOtpEmail(email: string, name: string, otp: string): Promise<boolean> {
  try {
    const res = await fetch("/api/otp/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, name, otp }),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { sent?: boolean };
    return data.sent === true;
  } catch {
    return false;
  }
}

const BLOCKED_EMAIL_DOMAINS = new Set([
  "example.com", "example.org", "example.net", "example.edu", "test.com",
  "mailinator.com", "yopmail.com", "tempmail.com", "temp-mail.org", "tempmail.net",
  "10minutemail.com", "guerrillamail.com", "guerrillamail.net", "guerrillamail.org",
  "guerrillamail.biz", "guerrillamail.de", "guerrillamail.info", "guerrillamailblock.com",
  "sharklasers.com", "grr.la", "throwawaymail.com", "throwaway.email", "dispostable.com",
  "getnada.com", "nada.email", "fakeinbox.com", "maildrop.cc", "mintemail.com",
  "mohmal.com", "tempr.email", "discard.email", "mailnesia.com", "spamgourmet.com",
  "mailcatch.com", "mytemp.email", "tempinbox.com", "burnermail.io", "trashmail.com",
  "mail-temp.com", "tempmailo.com", "emailondeck.com", "tempmails.org", "1secmail.com",
  "1secmail.net", "1secmail.org", "mailpoof.com", "luxusmail.org", "mail.tm",
  "dropmail.me", "fakermail.com", "generator.email", "mail7.io", "spam4.me",
  "temp-mail.com", "emailfake.com", "mailsac.com", "tempmailaddress.com",
]);
const BLOCKED_EMAIL_TLDS = [
  ".local", ".test", ".invalid", ".example", ".internal", ".localhost", ".lan", ".home.arpa",
];

function isBlockedEmailDomain(email: string): boolean {
  const at = email.lastIndexOf("@");
  const domain = (at >= 0 ? email.slice(at + 1) : "").trim().toLowerCase();
  if (!domain) return true;
  if (BLOCKED_EMAIL_TLDS.some((tld) => domain === tld.slice(1) || domain.endsWith(tld))) {
    return true;
  }
  for (const blocked of BLOCKED_EMAIL_DOMAINS) {
    if (domain === blocked || domain.endsWith(`.${blocked}`)) return true;
  }
  return false;
}

function pendingExpiryAt(record: StoredUser): number {
  if (typeof record.verificationExpiresAt === "number") return record.verificationExpiresAt;
  const created = Date.parse(record.createdAt);
  return Number.isFinite(created) ? created + PENDING_VERIFY_TTL_MS : 0;
}

/** Remove unverified signups whose 2-hour window has passed. */
function pruneExpiredPending(
  users: StoredUser[],
  now = Date.now()
): { kept: StoredUser[]; expiredEmails: Set<string> } {
  const kept: StoredUser[] = [];
  const expiredEmails = new Set<string>();
  for (const user of users) {
    if (user.emailVerified === false && pendingExpiryAt(user) <= now) {
      expiredEmails.add(user.email);
    } else {
      kept.push(user);
    }
  }
  return { kept, expiredEmails };
}

export interface SignUpInput {
  name: string;
  email: string;
  password: string;
  /** Set to "maintenance" only by the admin-password-gated maintenance signup page. */
  role?: UserRole;
}

export interface LogInInput {
  email: string;
  password: string;
}

export interface OtpChallenge {
  expiresAt: number;
  /** True when the code was successfully sent to the user's email via /api/otp/send. */
  emailed: boolean;
}

export interface SignUpResult extends OtpChallenge {
  user: AuthUser;
}

/**
 * Create an account in this browser (demo localStorage auth) in an UNVERIFIED
 * state and return a 6-digit OTP challenge. The account is activated only by
 * verifyOtp(); no session is started here.
 */
async function localSignUp({ name, email, password, role }: SignUpInput): Promise<SignUpResult> {
  const cleanName = name.trim();
  const cleanEmail = email.trim().toLowerCase();

  if (cleanName.length < 2) {
    throw new Error("Please enter your name (at least 2 characters).");
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error("Please enter a valid email address.");
  }
  if (isBlockedEmailDomain(cleanEmail)) {
    throw new Error(
      "Please use a real email address — fake, test or temporary email IDs are not allowed."
    );
  }
  const passwordError = checkPassword(password).error;
  if (passwordError) {
    throw new Error(passwordError);
  }

  const rawUsers = readUsers();
  const { kept: users, expiredEmails } = pruneExpiredPending(rawUsers);
  if (expiredEmails.size > 0) writeUsers(users);
  const existing = users.find((u) => u.email === cleanEmail);
  if (existing) {
    if (existing.emailVerified === false) {
      throw new Error(
        "This email is registered but not verified. Log in to receive a fresh OTP and verify it."
      );
    }
    throw new Error("An account with this email already exists. Try logging in.");
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const challenge = await createOtpChallenge();

  const record: StoredUser = {
    id: `usr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    name: cleanName,
    email: cleanEmail,
    role: normalizeRole(role),
    emailVerified: false,
    createdAt: new Date().toISOString(),
    verificationExpiresAt: Date.now() + PENDING_VERIFY_TTL_MS,
    passwordHash,
    otpHash: challenge.otpHash,
    otpExpiresAt: challenge.expiresAt,
    otpAttempts: 0,
  };

  users.push(record);
  writeUsers(users);

  const emailed = await deliverOtpEmail(cleanEmail, cleanName, challenge.otp);

  return {
    user: toPublicUser(record),
    expiresAt: challenge.expiresAt,
    emailed,
  };
}

/**
 * Verify the 6-digit OTP for an unverified account.
 * On success: marks the email as verified, clears the OTP, starts the session.
 */
async function localVerifyOtp(email: string, code: string): Promise<AuthUser> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanCode = code.replace(/\D/g, "");
  const rawUsers = readUsers();
  const { kept: users, expiredEmails } = pruneExpiredPending(rawUsers);
  if (expiredEmails.size > 0) writeUsers(users);
  const index = users.findIndex((u) => u.email === cleanEmail);

  if (index < 0) {
    if (expiredEmails.has(cleanEmail)) throw new Error(COMMON_NOT_REGISTERED_MESSAGE);
    throw new Error("No pending account found for this email.");
  }
  const record = users[index];

  if (record.emailVerified !== false) {
    const already = toPublicUser(record);
    setSession(already);
    return already;
  }

  if (!record.otpHash || !record.otpExpiresAt) {
    throw new Error("No verification code is active. Request a new OTP.");
  }
  if (Date.now() > record.otpExpiresAt) {
    // OTP is deleted after 10 minutes — user must request a fresh code.
    users[index] = {
      ...record,
      otpHash: undefined,
      otpExpiresAt: undefined,
      otpAttempts: 0,
    };
    writeUsers(users);
    throw new Error("This OTP expired after 10 minutes. Tap Resend code to get a new OTP.");
  }
  if ((record.otpAttempts ?? 0) >= OTP_MAX_ATTEMPTS) {
    throw new Error("Too many incorrect attempts. Request a new OTP.");
  }

  const valid = await bcrypt.compare(cleanCode, record.otpHash);
  if (!valid) {
    users[index] = { ...record, otpAttempts: (record.otpAttempts ?? 0) + 1 };
    writeUsers(users);
    throw new Error("Incorrect code. Check the 6 digits and try again.");
  }

  const verified: StoredUser = {
    ...record,
    emailVerified: true,
    verificationExpiresAt: undefined,
    otpHash: undefined,
    otpExpiresAt: undefined,
    otpAttempts: undefined,
  };
  users[index] = verified;
  writeUsers(users);

  const user = toPublicUser(verified);
  setSession(user);
  return user;
}

/** Generate a fresh OTP for an unverified account (replaces any old code). */
async function localResendOtp(email: string): Promise<OtpChallenge> {
  const cleanEmail = email.trim().toLowerCase();
  const rawUsers = readUsers();
  const { kept: users, expiredEmails } = pruneExpiredPending(rawUsers);
  if (expiredEmails.size > 0) writeUsers(users);
  const index = users.findIndex((u) => u.email === cleanEmail);

  if (index < 0) {
    if (expiredEmails.has(cleanEmail)) throw new Error(COMMON_NOT_REGISTERED_MESSAGE);
    throw new Error(COMMON_NOT_REGISTERED_MESSAGE);
  }
  const record = users[index];
  if (record.emailVerified !== false) {
    throw new Error("This email is already verified. You can log in.");
  }

  const challenge = await createOtpChallenge();
  users[index] = {
    ...record,
    otpHash: challenge.otpHash,
    otpExpiresAt: challenge.expiresAt,
    otpAttempts: 0,
  };
  writeUsers(users);

  const emailed = await deliverOtpEmail(cleanEmail, record.name, challenge.otp);
  return { expiresAt: challenge.expiresAt, emailed };
}

/** Verify email + password against the localStorage account and start a session. */
async function localLogIn({ email, password }: LogInInput): Promise<AuthUser> {
  const cleanEmail = email.trim().toLowerCase();
  const rawUsers = readUsers();
  const { kept: users, expiredEmails } = pruneExpiredPending(rawUsers);
  if (expiredEmails.size > 0) writeUsers(users);
  const record = users.find((u) => u.email === cleanEmail);

  if (!record) {
    throw new Error(COMMON_NOT_REGISTERED_MESSAGE);
  }

  let valid = false;
  let needsRehash = false;

  if (record.passwordHash.startsWith("$2")) {
    valid = await bcrypt.compare(password, record.passwordHash);
  } else if (record.passwordSalt) {
    // Old SHA-256 demo account — verify then upgrade the stored hash to bcrypt.
    const legacyHash = await legacySha256(password, record.passwordSalt);
    valid = legacyHash === record.passwordHash;
    needsRehash = valid;
  }

  if (!valid) {
    throw new Error("Incorrect password. Please try again.");
  }

  if (record.emailVerified === false) {
    throw new Error(
      "Email not verified. A fresh OTP has been sent to your email — you cannot enter ziacharger or see map data until you verify it."
    );
  }

  const user = toPublicUser(record);

  if (needsRehash || record.role !== user.role || record.passwordSalt || record.emailVerified === undefined) {
    const bcryptHash = needsRehash
      ? await bcrypt.hash(password, BCRYPT_ROUNDS)
      : record.passwordHash;
    const index = users.findIndex((u) => u.id === record.id);
    if (index >= 0) {
      users[index] = {
        ...users[index],
        ...user,
        emailVerified: true,
        passwordHash: bcryptHash,
        passwordSalt: undefined,
      };
      writeUsers(users);
    }
  }

  setSession(user);
  return user;
}

interface AuthApiResponse {
  ok?: boolean;
  backend?: string;
  error?: string;
  user?: AuthUser;
  expiresAt?: number;
  emailed?: boolean;
}

async function callAuthApi(
  action: "signup" | "login" | "verify" | "resend",
  payload: Record<string, unknown>
): Promise<AuthApiResponse | null> {
  try {
    const res = await fetch("/api/auth", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, ...payload }),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    const data: unknown = await res.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    return data as AuthApiResponse;
  } catch {
    return null;
  }
}

/**
 * Create an account: MongoDB `users` collection when available, otherwise the
 * previous browser-localStorage flow.
 */
export async function signUp(input: SignUpInput): Promise<SignUpResult> {
  const api = await callAuthApi("signup", {
    name: input.name,
    email: input.email,
    password: input.password,
    role: input.role === "maintenance" ? "maintenance" : "user",
  });
  if (api?.backend === "mongodb") {
    if (!api.ok) throw new Error(api.error || "Unable to create the account.");
    if (!api.user || typeof api.expiresAt !== "number") {
      throw new Error("Unable to create the account.");
    }
    return { user: api.user, expiresAt: api.expiresAt, emailed: api.emailed === true };
  }
  return localSignUp(input);
}

/** Verify the 6-digit OTP in MongoDB when available, else localStorage. */
export async function verifyOtp(email: string, code: string): Promise<AuthUser> {
  const api = await callAuthApi("verify", { email, code });
  if (api?.backend === "mongodb") {
    if (!api.ok || !api.user) {
      throw new Error(api.error || "Unable to verify the code.");
    }
    setSession(api.user);
    return api.user;
  }
  return localVerifyOtp(email, code);
}

/** Request a fresh OTP in MongoDB when available, else localStorage. */
export async function resendOtp(email: string): Promise<OtpChallenge> {
  const api = await callAuthApi("resend", { email });
  if (api?.backend === "mongodb") {
    if (api.ok && typeof api.expiresAt === "number") {
      return { expiresAt: api.expiresAt, emailed: api.emailed === true };
    }
    const cleanEmail = email.trim().toLowerCase();
    if (/not registered in our network/i.test(api.error ?? "")) {
      if (readUsers().some((u) => u.email === cleanEmail && u.emailVerified === false)) {
        return localResendOtp(email);
      }
    }
    throw new Error(api.error || "Unable to resend the code.");
  }
  return localResendOtp(email);
}

/**
 * Log in against MongoDB users first; legacy browser-local accounts keep
 * working when the server reports the email as not registered.
 */
export async function logIn(input: LogInInput): Promise<AuthUser> {
  const api = await callAuthApi("login", { email: input.email, password: input.password });
  if (api?.backend === "mongodb") {
    if (api.ok && api.user) {
      setSession(api.user);
      return api.user;
    }
    const message = api.error || "Unable to log in. Please try again.";
    if (/not registered in our network/i.test(message)) {
      const cleanEmail = input.email.trim().toLowerCase();
      if (readUsers().some((u) => u.email === cleanEmail)) {
        return localLogIn(input);
      }
    }
    throw new Error(message);
  }
  return localLogIn(input);
}

export function logOut() {
  setSession(null);
}

/** Client hook: current logged-in user + whether the session was read yet. */
export function useAuth() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setUser(getSession());
    setReady(true);

    const onChange = () => setUser(getSession());
    listeners.add(onChange);

    const onStorage = (event: StorageEvent) => {
      if (event.key === SESSION_KEY || event.key === USERS_KEY) onChange();
    };
    window.addEventListener("storage", onStorage);

    return () => {
      listeners.delete(onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return { user, ready };
}
