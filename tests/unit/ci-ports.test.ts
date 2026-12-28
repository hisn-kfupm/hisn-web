// CI starts local Supabase on ports inside Linux's range for outgoing connections (32768–60999). Unless they are
// reserved, one of the runner's own connections can be using the database's port when `supabase start` needs it, and
// the job fails with "address already in use".
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8')

// Every port in config.toml that is in the range (comments don't count)
const ports = [...read('supabase/config.toml').matchAll(/^\s*(?:\w+_)?port\s*=\s*(\d+)/gm)]
  .map((match) => Number(match[1]))
  .filter((port) => port >= 32768 && port <= 60999)

// The jobs of pr.yml that start Supabase, by name, without comment lines
const jobs = read('.github/workflows/pr.yml')
  .replace(/^\s*#.*\n/gm, '')
  .split(/^ {2}(?=[\w-]+:\n)/m)
  .filter((job) => job.includes('run: supabase start'))
  .map((job) => [job.slice(0, job.indexOf(':')), job] as const)

describe('CI reserves the local Supabase ports', () => {
  it('finds the jobs and the ports', () => {
    expect(jobs.map(([name]) => name)).toEqual(['db', 'e2e'])
    expect(ports).toContain(54322)
  })

  it.each(jobs)('%s: in its first step, before anything opens a connection', (_name, job) => {
    const firstStep = job.split(/^ {6}- /m)[1]
    const list = /sysctl -w net\.ipv4\.ip_local_reserved_ports=([\d,-]+)/.exec(firstStep)?.[1] ?? ''
    const ranges = list.split(',').filter(Boolean).map((part) => part.split('-').map(Number))
    const unreserved = ports.filter((port) => !ranges.some(([from, to = from]) => from <= port && port <= to))
    expect(unreserved).toEqual([])
  })
})
