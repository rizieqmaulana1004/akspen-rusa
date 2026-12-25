// Pure helpers for the register flow (account-type choice,
// username/full-name/payment validation, Google start URL, safe
// return path). Kept framework-free so the rules are unit-tested
// without rendering the form (lib/registerFlow.test.ts).

export type AccountType = "reader" | "creator";

/** ?type=reader|creator from the register URL; anything else = no
 *  choice made yet (the chooser dialog opens). */
export function parseAccountType(raw: string | null | undefined): AccountType | null {
  return raw === "reader" || raw === "creator" ? raw : null;
}

/**
 * Only allow internal return paths. Reject protocol-relative and
 * backslash variants ("/\evil.example" normalizes off-site in
 * some browsers) and anything with a scheme or whitespace.
 */
export function safeNextPath(raw: string | null | undefined): string {
  if (
    raw &&
    raw.startsWith("/") &&
    !raw.startsWith("//") &&
    !raw.startsWith("/\\") &&
    !/[\\\s]/.test(raw)
  ) {
    return raw;
  }
  return "/";
}

/** Usernames are stored lowercase without the leading @. */
export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@/, "");
}

// Same format the profile settings enforce (PengaturanClient):
// 3–30 chars, lowercase letters/digits/underscore, starts with a
// letter. The server re-validates (invalid_username).
export const USERNAME_PATTERN = /^[a-z][a-z0-9_]{2,29}$/;

export function isValidUsername(raw: string): boolean {
  return USERNAME_PATTERN.test(normalizeUsername(raw));
}

export type FullNameProblem = "fullNameInvalid" | "fullNameTooLong";

/** Full name = payout holder name for creators, so it is required
 *  and locked after registration (admin-only change). The server
 *  owns the exact cap (full_name_too_long); 120 mirrors the payout
 *  account-name field so the client never accepts more than the
 *  payout form can hold. */
export const FULL_NAME_MAX = 120;

export function fullNameProblem(raw: string): FullNameProblem | null {
  const name = raw.trim();
  if (name.length < 2) return "fullNameInvalid";
  if (name.length > FULL_NAME_MAX) return "fullNameTooLong";
  return null;
}

export type PaymentProblem =
  | "paymentMethodRequired"
  | "paymentDestinationRequired"
  | "paymentDestinationInvalid";

/** Creator payout destination (method free text like PayoutPanel,
 *  e.g. "BCA"/"DANA"). The destination number is only sanity-
 *  checked here (length); the server validates the real format
 *  per method (invalid_destination). */
export function paymentProblem(input: {
  method: string;
  destination: string;
}): { method?: PaymentProblem; destination?: PaymentProblem } {
  const problems: { method?: PaymentProblem; destination?: PaymentProblem } = {};
  if (input.method.trim().length === 0) {
    problems.method = "paymentMethodRequired";
  }
  const destination = input.destination.trim();
  if (destination.length === 0) {
    problems.destination = "paymentDestinationRequired";
  } else if (destination.length < 6 || destination.length > 64) {
    problems.destination = "paymentDestinationInvalid";
  }
  return problems;
}

/**
 * Google OAuth start URL on the API origin. Omitting accountType
 * (login page) lets the backend default a brand-new Google user
 * to reader; the register flow always passes the chosen type.
 * `next` is sanitized here so an off-site return path can never
 * ride along; referral code is forwarded trimmed/capped.
 */
export function googleStartUrl(
  apiBase: string,
  input: {
    accountType?: AccountType | null;
    next?: string | null;
    referralCode?: string | null;
  } = {},
): string {
  const params = new URLSearchParams();
  if (input.accountType) params.set("account_type", input.accountType);
  const next = safeNextPath(input.next);
  if (next !== "/") params.set("next", next);
  const ref = (input.referralCode ?? "").trim().slice(0, 64);
  if (ref) params.set("ref", ref);
  const query = params.toString();
  return `${apiBase.replace(/\/$/, "")}/api/v1/auth/google/start${query ? `?${query}` : ""}`;
}
