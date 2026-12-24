import bcrypt from "bcryptjs";
import { randomInt } from "node:crypto";
import {
  connect,
  isMongoConfigured,
  resetMongoConnection,
  verifyMongoConnection,
} from "@/db";
import { User } from "@/app/models";
import { isMailConfigured, sendMail } from "./mailer";
import { buildOtpEmail } from "./emailTemplates";
import { checkPassword } from "./passwordRules";

export type AuthRole = "user" | "maintenance";

export interface PublicAuthUser {
  id: string;
  name: string;
  email: string;
  role: AuthRole;
  emailVerified: boolean;
  createdAt: string;
}

const BCRYPT_ROUNDS = 10;
const OTP_TTL_MS = 10 * 60 * 1000;
const PENDING_VERIFY_TTL_MS = 2 * 60 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_RE = /^\d{6}$/;

const COMMON_NOT_REGISTERED_MESSAGE =
  "This email is not registered in our network. Please sign up first.";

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

const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;

type GlobalWithAuthLimits = typeof globalThis & {
  __ziachargerAuthOtpBuckets?: Map<string, number[]>;
};
const g = globalThis as GlobalWithAuthLimits;

class AuthError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "AuthError";
    this.status = status;
  }
}

type UserDocLike = {
  _id: unknown;
  name: string;
  email: string;
  role?: string | null;
  emailVerified?: boolean | null;
  createdAt?: Date | string | null;
};

function toPublicUser(doc: UserDocLike): PublicAuthUser {
  const createdAt = doc.createdAt;
  return {
    id: String(doc._id),
    name: doc.name,
    email: doc.email,
    role: doc.role === "maintenance" ? "maintenance" : "user",
    emailVerified: doc.emailVerified === true,
    createdAt:
      createdAt instanceof Date
        ? createdAt.toISOString()
        : typeof createdAt === "string"
          ? createdAt
          : "",
  };
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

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

function generateOtp(): string {
  return String(randomInt(100000, 1000000));
}

function isOtpRateLimited(email: string): boolean {
  const now = Date.now();
  if (!g.__ziachargerAuthOtpBuckets) g.__ziachargerAuthOtpBuckets = new Map();
  const buckets = g.__ziachargerAuthOtpBuckets;
  const recent = (buckets.get(email) ?? []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX) {
    buckets.set(email, recent);
    return true;
  }
  recent.push(now);
  buckets.set(email, recent);
  return false;
}

async function sendOtpCode(email: string, name: string, otp: string): Promise<boolean> {
  if (!isMailConfigured()) return false;
  if (isOtpRateLimited(email)) return false;
  const built = buildOtpEmail({ name, otp });
  const result = await sendMail({
    to: email,
    subject: built.subject,
    text: built.text,
    html: built.html,
    attachments: built.attachments,
  });
  return result.sent;
}

async function pruneExpiredPending(): Promise<void> {
  const now = Date.now();
  await User.deleteMany({
    emailVerified: { $ne: true },
    $or: [
      { verificationExpiresAt: { $lte: now } },
      {
        verificationExpiresAt: { $exists: false },
        createdAt: { $lte: new Date(now - PENDING_VERIFY_TTL_MS) },
      },
    ],
  });
}

function logAuthState(state: "mongodb" | "local", detail = ""): void {
  const label = state === "mongodb" ? "MongoDB backend" : "localStorage fallback";
  console.log(`[ziacharger] Auth state: ${label}${detail ? ` — ${detail}` : ""}`);
}

type AuthResult = { status: number; payload: Record<string, unknown> };

async function signup(body: Record<string, unknown>): Promise<AuthResult> {
  const name = asString(body.name).trim().slice(0, 80);
  const email = asString(body.email).trim().toLowerCase();
  const password = asString(body.password);
  const role: AuthRole = body.role === "maintenance" ? "maintenance" : "user";

  if (name.length < 2) {
    throw new AuthError("Please enter your name (at least 2 characters).");
  }
  if (!EMAIL_RE.test(email)) {
    throw new AuthError("Please enter a valid email address.");
  }
  if (isBlockedEmailDomain(email)) {
    throw new AuthError(
      "Please use a real email address — fake, test or temporary email IDs are not allowed."
    );
  }
  const passwordError = checkPassword(password).error;
  if (passwordError) {
    throw new AuthError(passwordError);
  }

  await pruneExpiredPending();

  const existing = await User.findOne({ email }).lean();
  if (existing) {
    if (existing.emailVerified !== true) {
      throw new AuthError(
        "This email is registered but not verified. Log in to receive a fresh OTP and verify it."
      );
    }
    throw new AuthError("An account with this email already exists. Try logging in.");
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const otp = generateOtp();
  const otpHash = await bcrypt.hash(otp, BCRYPT_ROUNDS);
  const now = Date.now();
  const expiresAt = now + OTP_TTL_MS;

  let created;
  try {
    created = await User.create({
      name,
      email,
      role,
      emailVerified: false,
      verificationExpiresAt: now + PENDING_VERIFY_TTL_MS,
      passwordHash,
      otpHash,
      otpExpiresAt: expiresAt,
      otpAttempts: 0,
    });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      throw new AuthError("An account with this email already exists. Try logging in.");
    }
    throw error;
  }

  const emailed = await sendOtpCode(email, name, otp);
  return {
    status: 200,
    payload: {
      ok: true,
      backend: "mongodb",
      user: toPublicUser(created),
      expiresAt,
      emailed,
    },
  };
}

async function login(body: Record<string, unknown>): Promise<AuthResult> {
  const email = asString(body.email).trim().toLowerCase();
  const password = asString(body.password);

  if (!email || !password) {
    throw new AuthError("Please enter your email and password.");
  }

  await pruneExpiredPending();

  const user = await User.findOne({ email }).select("+passwordHash");
  if (!user) throw new AuthError(COMMON_NOT_REGISTERED_MESSAGE);

  const valid =
    typeof user.passwordHash === "string" &&
    user.passwordHash.startsWith("$2") &&
    (await bcrypt.compare(password, user.passwordHash));
  if (!valid) throw new AuthError("Incorrect password. Please try again.");

  if (user.emailVerified !== true) {
    throw new AuthError(
      "Email not verified. A fresh OTP has been sent to your email — you cannot enter ziacharger or see map data until you verify it."
    );
  }

  return {
    status: 200,
    payload: { ok: true, backend: "mongodb", user: toPublicUser(user) },
  };
}

async function verify(body: Record<string, unknown>): Promise<AuthResult> {
  const email = asString(body.email).trim().toLowerCase();
  const code = asString(body.code).replace(/\D/g, "");

  if (!OTP_RE.test(code)) {
    throw new AuthError("Enter the 6-digit code from your email.");
  }

  await pruneExpiredPending();

  const user = await User.findOne({ email }).select("+otpHash");
  if (!user) throw new AuthError(COMMON_NOT_REGISTERED_MESSAGE);

  if (user.emailVerified === true) {
    return {
      status: 200,
      payload: { ok: true, backend: "mongodb", user: toPublicUser(user) },
    };
  }

  if (!user.otpHash || typeof user.otpExpiresAt !== "number") {
    throw new AuthError("No verification code is active. Request a new OTP.");
  }

  if (Date.now() > user.otpExpiresAt) {
    // OTP is deleted after 10 minutes — user must request a fresh code.
    user.otpHash = undefined;
    user.otpExpiresAt = undefined;
    user.otpAttempts = 0;
    await user.save();
    throw new AuthError("This OTP expired after 10 minutes. Tap Resend code to get a new OTP.");
  }

  if ((user.otpAttempts ?? 0) >= OTP_MAX_ATTEMPTS) {
    throw new AuthError("Too many incorrect attempts. Request a new OTP.");
  }

  const valid = await bcrypt.compare(code, user.otpHash);
  if (!valid) {
    user.otpAttempts = (user.otpAttempts ?? 0) + 1;
    await user.save();
    throw new AuthError("Incorrect code. Check the 6 digits and try again.");
  }

  user.emailVerified = true;
  user.verificationExpiresAt = undefined;
  user.otpHash = undefined;
  user.otpExpiresAt = undefined;
  user.otpAttempts = 0;
  await user.save();

  return {
    status: 200,
    payload: { ok: true, backend: "mongodb", user: toPublicUser(user) },
  };
}

async function resend(body: Record<string, unknown>): Promise<AuthResult> {
  const email = asString(body.email).trim().toLowerCase();

  await pruneExpiredPending();

  const user = await User.findOne({ email }).select("+otpHash");
  if (!user) throw new AuthError(COMMON_NOT_REGISTERED_MESSAGE);
  if (user.emailVerified === true) {
    throw new AuthError("This email is already verified. You can log in.");
  }

  const otp = generateOtp();
  const expiresAt = Date.now() + OTP_TTL_MS;
  user.otpHash = await bcrypt.hash(otp, BCRYPT_ROUNDS);
  user.otpExpiresAt = expiresAt;
  user.otpAttempts = 0;
  await user.save();

  const emailed = await sendOtpCode(email, user.name, otp);
  return {
    status: 200,
    payload: { ok: true, backend: "mongodb", expiresAt, emailed },
  };
}

/**
 * Server-side auth backed by MongoDB `users`.
 * Returns `{ok:false, backend:"local"}` so the browser can fall back to its
 * localStorage auth only when MongoDB is not configured/unavailable.
 */
export async function handleAuthAction(
  action: unknown,
  body: Record<string, unknown>
): Promise<AuthResult> {
  if (
    action !== "signup" &&
    action !== "login" &&
    action !== "verify" &&
    action !== "resend"
  ) {
    return {
      status: 400,
      payload: { ok: false, error: "Unknown auth action" },
    };
  }

  if (!isMongoConfigured()) {
    logAuthState("local", "MONGODB_URL not configured");
    return {
      status: 200,
      payload: { ok: false, backend: "local", error: "MONGODB_URL is not configured" },
    };
  }

  const status = await verifyMongoConnection();
  if (!status.connected) {
    logAuthState("local", "MongoDB unavailable");
    return {
      status: 200,
      payload: {
        ok: false,
        backend: "local",
        error: "MongoDB unavailable; using localStorage",
      },
    };
  }

  try {
    await connect();
    let result: AuthResult;
    switch (action) {
      case "signup":
        result = await signup(body);
        break;
      case "login":
        result = await login(body);
        break;
      case "verify":
        result = await verify(body);
        break;
      default:
        result = await resend(body);
        break;
    }
    logAuthState("mongodb", `${action} ok`);
    return result;
  } catch (error) {
    if (error instanceof AuthError) {
      return {
        status: 200,
        payload: { ok: false, backend: "mongodb", error: error.message },
      };
    }
    await resetMongoConnection();
    console.warn(
      "MongoDB auth operation failed — client will fall back to localStorage:",
      error instanceof Error ? error.message : error
    );
    logAuthState("local", "MongoDB operation failed");
    return {
      status: 200,
      payload: {
        ok: false,
        backend: "local",
        error: "MongoDB auth failed; using localStorage",
      },
    };
  }
}
