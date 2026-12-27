// Supabase returns at most 1000 rows per request: page through until a short page.
// The query must have a stable order (end with a unique column) or pages can overlap.
export async function fetchAll<T, E>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: E | null }>
): Promise<{ data: T[] | null; error: E | null }> {
  const SIZE = 1000
  const rows: T[] = []
  for (let from = 0; ; from += SIZE) {
    const { data, error } = await page(from, from + SIZE - 1)
    if (error) return { data: null, error }
    rows.push(...(data ?? []))
    if ((data?.length ?? 0) < SIZE) return { data: rows, error: null }
  }
}
