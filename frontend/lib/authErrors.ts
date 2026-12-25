// Maps a failed login/register attempt to a specific dictionary
// key, so the form says what actually went wrong (email taken,
// weak password, API unreachable, server error) instead of one
// generic "check your details" for every cause.
//
// Why this matters: a network/CORS failure (fetch never reaches
// the API, e.g. the origin is missing from CORS_ALLOWED_ORIGINS
// or NEXT_PUBLIC_API_URL points at the wrong host) throws a raw
// TypeError, not an ApiError. That used to render the same generic
// message as a validation failure, sending users to re-check a
// form that was fine while the real problem was connectivity.

export type AuthErrorKey =
  | "authEmailTaken"
  | "authInvalidCredentials"
  | "authRateLimited"
  | "authInvalidReferral"
  | "authAccountSuspended"
  | "authInvalidBody"
  | "authInvalidRole"
  | "authInvalidLanguage"
  | "authNetworkError"
  | "authTimeout"
  | "authServerError"
  | "authError"
  | "invalidEmail"
  | "passwordTooShort"
  | "passwordTooLong"
  | "nameTooShort"
  | "nameTooLong"
  // Register flow (account type / full name / username / creator
  // payment) and Google sign-in.
  | "authInvalidAccountType"
  | "fullNameInvalid"
  | "fullNameTooLong"
  | "usernameInvalid"
  | "usernameTaken"
  | "passwordConfirmationMismatch"
  | "paymentRequired"
  | "paymentDestinationInvalid"
  | "paymentNameMismatch"
  // Kode akses AKSPEN RUSA (pendaftaran tertutup grup WA).
  | "authAccessCodeRequired"
  | "authAccessCodeInvalid"
  | "authAccessCodeExpired"
  | "authAccessCodeUsed"
  | "authGoogleEmailExists"
  | "authGoogleFailed"
  | "authGoogleExpired";

const BY_CODE: Record<string, AuthErrorKey> = {
  email_taken: "authEmailTaken",
  invalid_credentials: "authInvalidCredentials",
  invalid_referral_code: "authInvalidReferral",
  referral_not_found: "authInvalidReferral",
  rate_limited: "authRateLimited",
  account_suspended: "authAccountSuspended",
  invalid_body: "authInvalidBody",
  invalid_role: "authInvalidRole",
  invalid_language: "authInvalidLanguage",
  invalid_email: "invalidEmail",
  invalid_display_name: "nameTooShort",
  display_name_too_long: "nameTooLong",
  password_too_short: "passwordTooShort",
  password_too_long: "passwordTooLong",
  invalid_account_type: "authInvalidAccountType",
  invalid_full_name: "fullNameInvalid",
  full_name_too_long: "fullNameTooLong",
  invalid_username: "usernameInvalid",
  username_taken: "usernameTaken",
  password_confirmation_mismatch: "passwordConfirmationMismatch",
  payment_required: "paymentRequired",
  invalid_destination: "paymentDestinationInvalid",
  payment_name_mismatch: "paymentNameMismatch",
  // Google callback bounces to /login?google_error=email_exists;
  // the same code can also surface from complete/exchange.
  access_code_required: "authAccessCodeRequired",
  invalid_access_code: "authAccessCodeInvalid",
  access_code_invalid: "authAccessCodeInvalid",
  access_code_not_found: "authAccessCodeInvalid",
  access_code_inactive: "authAccessCodeInvalid",
  access_code_expired: "authAccessCodeExpired",
  access_code_used: "authAccessCodeUsed",
  access_code_exhausted: "authAccessCodeUsed",
  access_code_already_used: "authAccessCodeUsed",
  email_exists: "authGoogleEmailExists",
  google_email_exists: "authGoogleEmailExists",
  invalid_google_token: "authGoogleExpired",
  google_token_expired: "authGoogleExpired",
  google_pending_not_found: "authGoogleExpired",
  invalid_google_code: "authGoogleFailed",
  google_exchange_failed: "authGoogleFailed",
  google_not_enabled: "authGoogleFailed",
  timeout: "authTimeout",
  internal: "authServerError",
  database_unavailable: "authServerError",
};

/**
 * err is whatever the auth call threw: an ApiError-shaped object
 * ({status, code}) for a definitive API answer, or a raw fetch
 * TypeError when the request never reached the API at all
 * (offline, DNS, CORS preflight blocked, wrong API URL).
 */
export function authErrorKey(err: unknown): AuthErrorKey {
  if (err instanceof TypeError) return "authNetworkError";
  if (err && typeof err === "object") {
    const { status, code } = err as { status?: unknown; code?: unknown };
    if (typeof code === "string" && BY_CODE[code]) return BY_CODE[code];
    if (typeof status === "number") {
      if (status === 429) return "authRateLimited";
      if (status === 409) return "authEmailTaken";
      if (status >= 500) return "authServerError";
    }
  }
  return "authError";
}

/** Register-form field a server error belongs to, so the message
 *  lands under the input that caused it (and the creator flow can
 *  jump back to the payment step) instead of only in the generic
 *  banner. Null = form-level error. */
export type AuthErrorField =
  | "accountType"
  | "fullName"
  | "username"
  | "email"
  | "password"
  | "passwordConfirmation"
  | "accessCode"
  | "payment"
  | "paymentDestination"
  | "paymentAccountName";

const FIELD_BY_CODE: Record<string, AuthErrorField> = {
  invalid_account_type: "accountType",
  invalid_full_name: "fullName",
  full_name_too_long: "fullName",
  invalid_username: "username",
  username_taken: "username",
  email_taken: "email",
  invalid_email: "email",
  password_too_short: "password",
  password_too_long: "password",
  password_confirmation_mismatch: "passwordConfirmation",
  access_code_required: "accessCode",
  invalid_access_code: "accessCode",
  access_code_invalid: "accessCode",
  access_code_not_found: "accessCode",
  access_code_inactive: "accessCode",
  access_code_expired: "accessCode",
  access_code_used: "accessCode",
  access_code_exhausted: "accessCode",
  access_code_already_used: "accessCode",
  payment_required: "payment",
  invalid_destination: "paymentDestination",
  payment_name_mismatch: "paymentAccountName",
};

export function authErrorField(err: unknown): AuthErrorField | null {
  if (err && typeof err === "object") {
    const { code } = err as { code?: unknown };
    if (typeof code === "string" && FIELD_BY_CODE[code]) {
      return FIELD_BY_CODE[code];
    }
  }
  return null;
}
