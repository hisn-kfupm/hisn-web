/*
  The local mail catcher (Mailpit) for the end-to-end journeys (dev-2 D2-16). Supabase Auth's sign-in codes and the
  app's own emails (EMAIL_TRANSPORT=smtp) both land there. MAIL_CATCHER_URL comes from .env.local
  (`npm run env:local`, from `supabase status`), which playwright.config.ts loads.
  If `supabase status` shows Inbucket instead of Mailpit, upgrade the Supabase CLI.
*/

type Summary = { ID: string; Subject: string; Created: string }
type Message = { HTML: string; Text: string; Subject: string; Inline: { PartID: string; ContentID: string }[] | null }

function catcher(): string {
  const url = process.env.MAIL_CATCHER_URL
  if (!url) throw new Error('MAIL_CATCHER_URL is not set: run `npm run env:local` with local Supabase running')
  return url.replace(/\/+$/, '')
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${catcher()}${path}`)
  if (!res.ok) throw new Error(`mail catcher: ${path} answered ${res.status}`)
  return (await res.json()) as T
}

/** the messages to this address, newest first */
async function messagesTo(email: string): Promise<Summary[]> {
  const { messages } = await get<{ messages: Summary[] }>(`/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)
  return messages ?? []
}

const read = (id: string) => get<Message>(`/api/v1/message/${id}`)

/** asks again every half second until `find` answers, or throws after `timeoutMs` */
async function poll<T>(what: string, timeoutMs: number, find: () => Promise<T | null>): Promise<T> {
  const until = Date.now() + timeoutMs
  for (;;) {
    const found = await find()
    if (found !== null) return found
    if (Date.now() > until) throw new Error(`mail catcher: no ${what} within ${timeoutMs} ms`)
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
}

/** the sign-in code in the newest message to `email`: the first six-digit number in its text */
export async function latestCodeFor(email: string, timeoutMs = 15_000): Promise<string> {
  return poll(`sign-in code for ${email}`, timeoutMs, async () => {
    const [newest] = await messagesTo(email)
    if (!newest) return null
    const code = /\b\d{6}\b/.exec((await read(newest.ID)).Text)
    return code ? code[0] : null
  })
}

/** an inline image's bytes, by the contentId its html names (`cid:…`) */
async function inlineImage(messageId: string, inline: Message['Inline'], contentId: string): Promise<Buffer> {
  const part = inline?.find((p) => p.ContentID === contentId)
  if (!part) throw new Error(`no inline image «${contentId}» in the email`)
  const res = await fetch(`${catcher()}/api/v1/message/${messageId}/part/${part.PartID}`)
  if (!res.ok) throw new Error(`mail catcher: part ${part.PartID} answered ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}

/** the newest message to `email` whose subject contains `subjectIncludes`, once it has arrived */
export async function waitForEmail(email: string, subjectIncludes: string, timeoutMs = 15_000): Promise<{ html: string; text: string; image: (contentId: string) => Promise<Buffer> }> {
  return poll(`email to ${email} with «${subjectIncludes}» in its subject`, timeoutMs, async () => {
    const match = (await messagesTo(email)).find((m) => m.Subject.includes(subjectIncludes))
    if (!match) return null
    const message = await read(match.ID)
    return { html: message.HTML, text: message.Text, image: (contentId) => inlineImage(match.ID, message.Inline, contentId) }
  })
}

/** how many messages to `email` have `subjectIncludes` in their subject, now */
export async function countEmails(email: string, subjectIncludes: string): Promise<number> {
  return (await messagesTo(email)).filter((m) => m.Subject.includes(subjectIncludes)).length
}
