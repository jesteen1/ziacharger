export const PASSWORD_MIN_LENGTH = 8;

export const PASSWORD_HINT =
  "At least 8 characters, including 1 special character (e.g. ! @ # $ %). Add a capital letter and a number for a strong password.";

export type PasswordStrength = "weak" | "medium" | "strong";

export interface PasswordCheck {
  valid: boolean;
  level: PasswordStrength;
  error: string | null;
}

const SPECIAL_CHARACTER_RE = /[^A-Za-z0-9\s]/;
const CAPITAL_LETTER_RE = /[A-Z]/;
const NUMBER_RE = /\d/;

export function checkPassword(password: string): PasswordCheck {
  switch (true) {
    case password.length < PASSWORD_MIN_LENGTH:
      return {
        valid: false,
        level: "weak",
        error: "Password must be at least 8 characters long.",
      };

    case !SPECIAL_CHARACTER_RE.test(password):
      return {
        valid: false,
        level: "weak",
        error: "Password must include at least one special character (e.g. ! @ # $ %).",
      };

    // Strong requires BOTH a capital letter and a number.
    case CAPITAL_LETTER_RE.test(password) && NUMBER_RE.test(password):
      return { valid: true, level: "strong", error: null };

    default:
      // Valid (8+ chars + special character), but missing a capital letter or number.
      return { valid: true, level: "medium", error: null };
  }
}
