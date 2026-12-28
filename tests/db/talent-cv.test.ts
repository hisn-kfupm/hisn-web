// A-10 · The private talent-cvs bucket (spec §8.9): the site's key may add a file, and nothing else (HR-1).
// Local stack only: the talent schema and the site's own database are the same one here.
import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { anonClient, clientAs, createUser } from './helpers'

const BUCKET = 'talent-cvs'
const PDF = '%PDF-1.4\n%%EOF\n'
const MAX_BYTES = 5_242_880

const files = (client: SupabaseClient) => client.storage.from(BUCKET)
const pdf = (content: BlobPart = PDF) => new Blob([content], { type: 'application/pdf' })
const newPath = (folder = randomUUID()) => `${folder}/${randomUUID()}.pdf`

let anon: ReturnType<typeof files>
let owner: ReturnType<typeof files> // the service key: what the owner's scripts use
const uploaded: string[] = []

beforeAll(() => {
  anon = files(anonClient())
  owner = files(createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }))
})

afterAll(async () => {
  if (uploaded.length) await owner.remove(uploaded)
})

/** A one-time link made with the anon key, as the server action will make it. */
async function link(path: string): Promise<{ path: string; token: string }> {
  const { data, error } = await anon.createSignedUploadUrl(path)
  expect(error).toBeNull()
  uploaded.push(path)
  return data!
}

async function stored(path: string): Promise<string | null> {
  const { data } = await owner.download(path)
  return data ? data.text() : null
}

describe('uploading through a signed link', () => {
  it('accepts a small PDF', async () => {
    const { path, token } = await link(newPath())
    const { error } = await anon.uploadToSignedUrl(path, token, pdf())
    expect(error).toBeNull()
    expect(await stored(path)).toBe(PDF)
  })

  it('accepts exactly 5 MB and refuses one byte more', async () => {
    const full = await link(newPath())
    expect((await anon.uploadToSignedUrl(full.path, full.token, pdf(new Uint8Array(MAX_BYTES)))).error).toBeNull()

    const over = await link(newPath())
    const { error } = await anon.uploadToSignedUrl(over.path, over.token, pdf(new Uint8Array(MAX_BYTES + 1)))
    expect(error).toMatchObject({ statusCode: '413' })
    expect(await stored(over.path)).toBeNull()
  })

  it('refuses image/png', async () => {
    const { path, token } = await link(newPath())
    const { error } = await anon.uploadToSignedUrl(path, token, new Blob([PDF], { type: 'image/png' }))
    expect(error).toMatchObject({ statusCode: '415' })
    expect(await stored(path)).toBeNull()
  })

  it('works once: the same link cannot replace the file', async () => {
    const { path, token } = await link(newPath())
    expect((await anon.uploadToSignedUrl(path, token, pdf())).error).toBeNull()
    expect((await anon.uploadToSignedUrl(path, token, pdf('%PDF-other'))).error).not.toBeNull()
    expect((await anon.uploadToSignedUrl(path, token, pdf('%PDF-other'), { upsert: true })).error).not.toBeNull()
    expect(await stored(path)).toBe(PDF)
  })

  it('a link is good for its own path only', async () => {
    const { token } = await link(newPath())
    const other = newPath()
    expect((await anon.uploadToSignedUrl(other, token, pdf())).error).not.toBeNull()
    expect(await stored(other)).toBeNull()
  })
})

describe('paths outside <uuid>/<uuid>.pdf', () => {
  it.each([
    ['no folder', () => `${randomUUID()}.pdf`],
    ['a name that is not a uuid', () => `${randomUUID()}/cv.pdf`],
    ['another extension', () => `${randomUUID()}/${randomUUID()}.png`],
    ['a folder that is not a uuid', () => `cvs/${randomUUID()}.pdf`],
    ['a deeper folder', () => `${randomUUID()}/x/${randomUUID()}.pdf`],
  ])('refuses %s, by link and directly', async (_name, make) => {
    const path = make()
    expect((await anon.createSignedUploadUrl(path)).error).not.toBeNull()
    expect((await anon.upload(path, pdf())).error).not.toBeNull()
    expect(await stored(path)).toBeNull()
  })
})

describe('an uploaded file', () => {
  let path: string
  let folder: string
  let name: string

  beforeAll(async () => {
    const signed = await link(newPath())
    path = signed.path
    ;[folder, name] = path.split('/')
    expect((await anon.uploadToSignedUrl(path, signed.token, pdf())).error).toBeNull()
  })

  // Runs after every refusal below: the file is still there, unchanged
  const unchanged = async () => expect(await stored(path)).toBe(PDF)

  // Each caller is refused in the same way: the site's key, and a signed-in person
  describe.each([
    ['the anon key', async () => anon],
    ['a signed-in person', async () => files(clientAs(await createUser()))],
  ])('%s', (_who, make) => {
    let caller: ReturnType<typeof files>
    beforeAll(async () => {
      caller = await make()
    })

    it('cannot download it, publicly either, or make a download link', async () => {
      expect((await caller.download(path)).data).toBeNull()
      expect((await caller.createSignedUrl(path, 60)).data).toBeNull()
      expect((await fetch(caller.getPublicUrl(path).data.publicUrl)).ok).toBe(false)
    })

    it('cannot list it', async () => {
      expect((await caller.list()).data ?? []).toEqual([])
      expect((await caller.list(folder)).data ?? []).toEqual([])
      // the owner's key does see it, so the empty lists above mean something
      expect((await owner.list(folder)).data?.map((file) => file.name)).toEqual([name])
    })

    it('cannot replace it', async () => {
      expect((await caller.update(path, pdf('%PDF-other'))).error).not.toBeNull()
      expect((await caller.upload(path, pdf('%PDF-other'), { upsert: true })).error).not.toBeNull()
      expect((await caller.upload(path, pdf('%PDF-other'))).error).not.toBeNull()
      expect((await caller.createSignedUploadUrl(path, { upsert: true })).error).not.toBeNull()
      await unchanged()
    })

    it('cannot move or copy it', async () => {
      expect((await caller.move(path, newPath())).error).not.toBeNull()
      expect((await caller.copy(path, newPath())).error).not.toBeNull()
      await unchanged()
    })

    it('cannot delete it', async () => {
      expect((await caller.remove([path])).data ?? []).toEqual([])
      await unchanged()
    })
  })

  it('a signed-in person cannot upload: only the site can', async () => {
    const person = files(clientAs(await createUser()))
    expect((await person.createSignedUploadUrl(newPath())).error).not.toBeNull()
    expect((await person.upload(newPath(), pdf())).error).not.toBeNull()
  })
})
