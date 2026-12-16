// Combines the rating requests of every card drawn in the same moment into one call (the website's rating-batcher.ts).

export interface ProductRating {
  avg: number;
  count: number;
}

export interface RatingRow {
  product_id: string;
  average_rating: number;
  review_count: number;
}

interface Waiter {
  resolve: (rating: ProductRating | null) => void;
  reject: (error: unknown) => void;
}

export function createRatingBatcher(fetchRows: (ids: string[]) => Promise<RatingRow[]>) {
  let pending = new Map<string, Waiter[]>();
  let scheduled = false;

  async function flush() {
    scheduled = false;
    const batch = pending;
    pending = new Map();
    const ids = [...batch.keys()];
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      try {
        const rows = await fetchRows(chunk);
        const values = new Map<string, ProductRating>();
        for (const row of rows) {
          const avg = Number(row.average_rating);
          const count = Number(row.review_count);
          // A rating the database did not really give is refused rather than shown.
          if (!chunk.includes(row.product_id) || values.has(row.product_id) || !Number.isFinite(avg) || avg < 1 || avg > 5 || !Number.isSafeInteger(count) || count < 1) {
            throw new Error("Invalid product rating response");
          }
          values.set(row.product_id, { avg, count });
        }
        for (const id of chunk) for (const waiter of batch.get(id) ?? []) waiter.resolve(values.get(id) ?? null);
      } catch (error) {
        for (const id of chunk) for (const waiter of batch.get(id) ?? []) waiter.reject(error);
      }
    }
  }

  return (id: string): Promise<ProductRating | null> =>
    new Promise((resolve, reject) => {
      const waiters = pending.get(id) ?? [];
      waiters.push({ resolve, reject });
      pending.set(id, waiters);
      if (!scheduled) {
        scheduled = true;
        queueMicrotask(() => void flush());
      }
    });
}
