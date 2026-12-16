import { z } from "zod";
import { buildPageResult } from "./backlinksRowMappers";

const BACKLINKS_TAB_TTL_SECONDS = 6 * 60 * 60;

export type BacklinksCache = {
  get(key: string): Promise<unknown>;
  set(key: string, data: unknown, ttlSeconds: number): Promise<void>;
};

export type PageKey = (page: number) => Promise<string>;
type PageInput = { page: number; pageSize: number; refresh?: boolean };
const refreshedCount = z.number().int().nonnegative();

export async function readPage<T>(
  cache: BacklinksCache,
  pageKey: PageKey,
  input: PageInput,
  schema: z.ZodType<T>,
) {
  if (input.refresh) return;
  const offset = (input.page - 1) * input.pageSize;
  if (offset > 0) {
    // Use the first page's scoped key to fence off older pages after a shrink.
    const total = refreshedCount.safeParse(
      await cache.get(`${await pageKey(1)}:total`),
    );
    if (total.success && offset >= total.data) {
      return buildPageResult(input, offset, {
        rows: [],
        totalCount: total.data,
      });
    }
  }
  const cached = schema.safeParse(await cache.get(await pageKey(input.page)));
  if (cached.success) return cached.data;
}

export async function writePage<
  T extends { hasMore: boolean; rows: unknown[]; totalCount: number | null },
>(cache: BacklinksCache, pageKey: PageKey, input: PageInput, result: T) {
  await cacheValue(
    cache,
    await pageKey(input.page),
    result,
    BACKLINKS_TAB_TTL_SECONDS,
  );
  if (input.refresh && !result.hasMore) {
    const total =
      result.totalCount ??
      (input.page - 1) * input.pageSize + result.rows.length;
    await cacheValue(
      cache,
      `${await pageKey(1)}:total`,
      total,
      BACKLINKS_TAB_TTL_SECONDS,
    );
  }
}

export async function cacheValue(
  cache: BacklinksCache,
  key: string,
  data: unknown,
  ttlSeconds: number,
) {
  await cache.set(key, data, ttlSeconds).catch((error: unknown) => {
    console.error("backlinks.cache-write failed:", error);
  });
}
