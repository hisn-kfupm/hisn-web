/*
  Whether an email that failed can't have gone out. It matters because nobody may get the same email twice: after a clear
  refusal another attempt is safe, while one whose answer was lost may have arrived.
*/

/**
 * Resend's error names for a request it turned down. Not here, so it may have gone out: 'application_error' (also the
 * SDK's name for no answer at all), 'internal_server_error', 'concurrent_idempotent_requests' (the same email is being
 * sent right now), and any name this list doesn't know.
 */
const REFUSALS = new Set([
  'invalid_idempotency_key',
  'invalid_idempotent_request',
  'validation_error',
  'missing_api_key',
  'restricted_api_key',
  'invalid_api_key',
  'not_found',
  'method_not_allowed',
  'invalid_attachment',
  'invalid_from_address',
  'invalid_access',
  'invalid_parameter',
  'invalid_region',
  'missing_required_field',
  'monthly_quota_exceeded',
  'daily_quota_exceeded',
  'rate_limit_exceeded',
  'security_error',
])

/** true for a SendError (lib/email/send.ts) whose code says the provider did not take the email */
export function wasRefused(thrown: unknown): boolean {
  if (!(thrown instanceof Error) || thrown.name !== 'SendError') return false
  const code = (thrown as { code?: unknown }).code
  return typeof code === 'string' && REFUSALS.has(code)
}
