/*
  An in-memory stand-in for the Supabase query builder, for unit tests that read tables without a
  database (the admin events list). Moved from lib/db/prod-stub.ts when the pages switched to the
  real client (A-2) and session (D2-4).
*/

type Row = Record<string, unknown>

/** PostgREST answers no request with more rows than this (max_rows in supabase/config.toml) */
const MAX_ROWS = 1000
type Result<T> = { data: T; error: { message: string } | null }

class MemoryQuery implements PromiseLike<Result<Row[] | null>> {
  private filters: ((row: Row) => boolean)[] = []
  private sorts: { column: string; ascending: boolean }[] = []
  private window: [number, number] | null = null
  private cap: number | null = null
  private columns: string[] | null = null

  constructor(private readonly rows: Row[] | undefined, private readonly table: string) {}

  select(columns: string): this {
    this.columns = columns === '*' ? null : columns.split(',').map((c) => c.trim())
    return this
  }

  eq(column: string, value: unknown): this {
    this.filters.push((row) => row[column] === value)
    return this
  }

  gt(column: string, value: unknown): this {
    this.filters.push((row) => compare(row[column], value) > 0)
    return this
  }

  in(column: string, values: readonly unknown[]): this {
    this.filters.push((row) => values.includes(row[column]))
    return this
  }

  order(column: string, options: { ascending?: boolean } = {}): this {
    this.sorts.push({ column, ascending: options.ascending ?? true })
    return this
  }

  limit(count: number): this {
    this.cap = count
    return this
  }

  /** inclusive, like PostgREST */
  range(from: number, to: number): this {
    this.window = [from, to]
    return this
  }

  async maybeSingle(): Promise<Result<Row | null>> {
    const { data, error } = this.run()
    if (error || !data) return { data: null, error }
    if (data.length > 1) return { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned' } }
    return { data: data[0] ?? null, error: null }
  }

  then<A = Result<Row[] | null>, B = never>(
    onfulfilled?: ((value: Result<Row[] | null>) => A | PromiseLike<A>) | null,
    onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return Promise.resolve(this.run()).then(onfulfilled, onrejected)
  }

  private run(): Result<Row[] | null> {
    if (!this.rows) return { data: null, error: { message: `relation "public.${this.table}" does not exist` } }
    let out = this.rows.filter((row) => this.filters.every((keep) => keep(row)))
    for (const { column, ascending } of [...this.sorts].reverse()) {
      out = [...out].sort((a, b) => compare(a[column], b[column]) * (ascending ? 1 : -1))
    }
    if (this.window) out = out.slice(this.window[0], this.window[1] + 1)
    out = out.slice(0, Math.min(this.cap ?? MAX_ROWS, MAX_ROWS))
    const columns = this.columns
    return { data: columns ? out.map((row) => Object.fromEntries(columns.map((c) => [c, row[c]]))) : out, error: null }
  }
}

function compare(a: unknown, b: unknown): number {
  if (a === b) return 0
  if (a === null || a === undefined) return 1
  if (b === null || b === undefined) return -1
  return (a as number | string) < (b as number | string) ? -1 : 1
}

/** an in-memory database answering the query calls the admin code makes */
export function memoryClient(tables: Record<string, Row[]>) {
  return { from: (table: string) => new MemoryQuery(tables[table], table) }
}

