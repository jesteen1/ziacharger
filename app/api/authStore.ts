import { useEffect, useState } from "react";
import bcrypt from "bcryptjs";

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
  /** Legacy field from the earlier SHA-256 demo scheme; only used to migrate on login, then removed. */
  passwordSalt?: string;
}

const USERS_KEY = "ziacharger-users-v1";
const SESSION_KEY = "ziacharger-session-v1";
const BCRYPT_ROUNDS = 10;
const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OTP_MAX_ATTEMPTS = 5;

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
export async function signUp({ name, email, password, role }: SignUpInput): Promise<SignUpResult> {
  const cleanName = name.trim();
  const cleanEmail = email.trim().toLowerCase();

  if (cleanName.length < 2) {
    throw new Error("Please enter your name (at least 2 characters).");
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error("Please enter a valid email address.");
  }
  if (password.length < 8) {
    throw new Error("Password must be at least 8 characters long.");
  }

  const users = readUsers();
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
export async function verifyOtp(email: string, code: string): Promise<AuthUser> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanCode = code.replace(/\D/g, "");
  const users = readUsers();
  const index = users.findIndex((u) => u.email === cleanEmail);

  if (index < 0) throw new Error("No pending account found for this email.");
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
    throw new Error("This code has expired. Request a new OTP.");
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
export async function resendOtp(email: string): Promise<OtpChallenge> {
  const cleanEmail = email.trim().toLowerCase();
  const users = readUsers();
  const index = users.findIndex((u) => u.email === cleanEmail);

  if (index < 0) throw new Error("No account found for this email.");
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
export async function logIn({ email, password }: LogInInput): Promise<AuthUser> {
  const cleanEmail = email.trim().toLowerCase();
  const users = readUsers();
  const record = users.find((u) => u.email === cleanEmail);

  if (!record) {
    throw new Error("No account found for this email. Create an account first.");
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
      "Email not verified. Enter the OTP code sent to your email to verify your account."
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
