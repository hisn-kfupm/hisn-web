import 'server-only'
import type { ReactElement } from 'react'
import { render } from '@react-email/render'
import nodemailer, { type Transporter } from 'nodemailer'
import { Resend } from 'resend'
import { CONTACT_EMAIL } from '@/lib/config/contact'
import { normalizeEmail } from '@/lib/email/normalize'
import { serverEnv } from '@/lib/env'

/*
  Sends email (dev-2 D2-8, spec §10.3 and §10.5): EMAIL_TRANSPORT=smtp sends to the local mail catcher
  (locally and in CI), EMAIL_TRANSPORT=resend through Resend. When EMAIL_ALLOWLIST is set (previews), only
  those addresses get mail. Every email has an html and a plain-text body.
*/

export type Attachment = { filename: string; content: string | Buffer; contentId?: string }

export type OutgoingEmail = {
  to: string
  subject: string
  react: ReactElement
  headers?: Record<string, string>
  /** with a contentId, an image shown inside the email: its html has <img src="cid:<contentId>"> */
  attachments?: Attachment[]
}

export const FROM = 'حصن <noreply@hisn-sa.org>'

/**
 * A refusal from the provider, with its error name as `code` (Resend's names, e.g. 'validation_error',
 * 'rate_limit_exceeded', 'invalid_idempotent_request'), so a caller can tell a reused idempotency key apart (D2-14).
 */
export class SendError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message)
    this.name = 'SendError'
  }
}

/** an .ics file is a calendar entry, so mail clients offer to add it; a .png is the inline check-in QR */
function contentType(filename: string): { contentType?: string } {
  if (filename.endsWith('.ics')) return { contentType: 'text/calendar; charset=utf-8; method=PUBLISH' }
  return filename.endsWith('.png') ? { contentType: 'image/png' } : {}
}

/** EMAIL_ALLOWLIST: comma-separated addresses, compared normalized; unset → everyone */
function allowed(to: string): boolean {
  const list = serverEnv().EMAIL_ALLOWLIST
  if (!list) return true
  return list.split(',').map(normalizeEmail).filter(Boolean).includes(normalizeEmail(to))
}

async function bodies(m: OutgoingEmail): Promise<{ html: string; text: string }> {
  const [html, text] = await Promise.all([render(m.react), render(m.react, { plainText: true })])
  return { html, text }
}

let smtp: Transporter | undefined
function smtpTransport(): Transporter {
  const { SMTP_HOST, SMTP_PORT } = serverEnv()
  smtp ??= nodemailer.createTransport({ host: SMTP_HOST, port: SMTP_PORT })
  return smtp
}

let resendClient: Resend | undefined
function resend(): Resend {
  const key = serverEnv().RESEND_API_KEY
  if (!key) throw new SendError('EMAIL_TRANSPORT=resend needs RESEND_API_KEY', 'missing_api_key')
  resendClient ??= new Resend(key)
  return resendClient
}

/** the provider's message id */
async function viaSmtp(m: OutgoingEmail): Promise<string> {
  const { html, text } = await bodies(m)
  const info = await smtpTransport().sendMail({
    from: FROM,
    replyTo: CONTACT_EMAIL,
    to: m.to,
    subject: m.subject,
    html,
    text,
    headers: m.headers,
    attachments: m.attachments?.map((a) => ({ filename: a.filename, content: a.content, ...contentType(a.filename), ...(a.contentId ? { cid: a.contentId } : {}) })),
  })
  return info.messageId
}

async function resendPayload(m: OutgoingEmail) {
  const { html, text } = await bodies(m)
  return {
    from: FROM,
    replyTo: CONTACT_EMAIL,
    to: m.to,
    subject: m.subject,
    html,
    text,
    headers: m.headers,
    // Resend reads a string attachment as base64, so the text goes as bytes
    ...(m.attachments?.length
      ? {
          attachments: m.attachments.map((a) => ({
            filename: a.filename,
            content: typeof a.content === 'string' ? Buffer.from(a.content, 'utf8') : a.content,
            ...contentType(a.filename),
            ...(a.contentId ? { contentId: a.contentId } : {}),
          })),
        }
      : {}),
  }
}

/** Resend's email id */
async function viaResend(m: OutgoingEmail, idempotencyKey?: string): Promise<string> {
  const { data, error } = await resend().emails.send(await resendPayload(m), idempotencyKey ? { idempotencyKey } : undefined)
  if (error || !data) throw new SendError(`Resend: ${error?.message ?? 'no email id'}`, error?.name)
  return data.id
}

/**
 * One email, from حصن, replying to the contact address; { skipped: true } when the allowlist holds it back. Under an
 * idempotencyKey Resend sends it once, however often it is asked within 24 hours; SMTP has no such keys.
 */
export async function sendEmail(m: OutgoingEmail, idempotencyKey?: string): Promise<{ id: string } | { skipped: true }> {
  if (!allowed(m.to)) return { skipped: true }
  return { id: serverEnv().EMAIL_TRANSPORT === 'smtp' ? await viaSmtp(m) : await viaResend(m, idempotencyKey) }
}

/** an email of a batch the provider refused on its own: its place in sendBatch's input, and why */
export type Rejected = { index: number; message: string }

/**
 * Emails under one idempotency key (D2-14's batches); ids in the input's order, '' for an email the allowlist
 * holds back or one the provider refused. SMTP sends them one by one. Resend's batch endpoint takes no
 * attachments, so an email with one is sent singly with the key `${idempotencyKey}-${n}` (n = its place in the
 * batch, from 1), which a retry of the same batch repeats; the rest go in one batch call with the key itself.
 *
 * One bad email never refuses the others (review fix, 1 Dec): the batch call asks Resend to check each email on
 * its own (batchValidation 'permissive'), so it takes the good ones and answers an error for each refused one.
 * Those come back in `rejected`, by their place in the input; it is left out when nothing was refused. Through
 * SMTP a message the server refuses is rejected on its own too; when every message fails, the server itself is
 * the problem, so it throws and the caller tries the batch again.
 */
export async function sendBatch(ms: OutgoingEmail[], idempotencyKey: string): Promise<{ ids: string[]; rejected?: Rejected[] }> {
  const ids = ms.map(() => '')
  const rejected: Rejected[] = []
  const answer = () => (rejected.length ? { ids, rejected } : { ids })
  const sending = ms.flatMap((m, i) => (allowed(m.to) ? [i] : []))
  if (serverEnv().EMAIL_TRANSPORT === 'smtp') {
    let lastError: unknown
    for (const i of sending) {
      try {
        ids[i] = await viaSmtp(ms[i])
      } catch (thrown) {
        lastError = thrown
        rejected.push({ index: i, message: thrown instanceof Error ? thrown.message : String(thrown) })
      }
    }
    if (sending.length > 0 && rejected.length === sending.length) throw lastError
    return answer()
  }
  const single = sending.filter((i) => ms[i].attachments?.length)
  const batched = sending.filter((i) => !ms[i].attachments?.length)
  for (const i of single) ids[i] = await viaResend(ms[i], `${idempotencyKey}-${i + 1}`)
  if (batched.length > 0) {
    const payload = await Promise.all(batched.map((i) => resendPayload(ms[i])))
    const { data, error } = await resend().batch.send(payload, { idempotencyKey, batchValidation: 'permissive' })
    if (error || !data) throw new SendError(`Resend: ${error?.message ?? 'no email ids'}`, error?.name)
    // errors[].index is the refused email's place in the payload; data holds the ids of the emails taken, in order
    const refused = new Map((data.errors ?? []).map((e) => [e.index, e.message]))
    const taken = batched.flatMap((i, k) => (refused.has(k) ? [] : [i]))
    taken.forEach((i, n) => (ids[i] = data.data[n]?.id ?? ''))
    for (const [k, message] of refused) if (batched[k] !== undefined) rejected.push({ index: batched[k], message })
    rejected.sort((a, b) => a.index - b.index)
  }
  return answer()
}
