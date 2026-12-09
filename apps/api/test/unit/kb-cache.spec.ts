import type { Redis } from 'ioredis';
import { KbCache } from '../../src/kb/kb-cache';

const ORG_A = 'org-a';
const ORG_B = 'org-b';

function fakeRedis() {
  const store = new Map<string, string>();
  const redis = {
    get: jest.fn(async (key: string) => store.get(key) ?? null),
    set: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    del: jest.fn(async (...keys: string[]) => keys.forEach((k) => store.delete(k))),
  };
  return { store, redis: redis as unknown as Redis };
}

describe('KbCache (tenant isolation)', () => {
  it('never serves an entry stored for another organization and falls back on Redis errors', async () => {
    const { store, redis } = fakeRedis();
    const cache = new KbCache(redis);
    const article = { id: 'a1', title: 'Reset password' } as never;

    await cache.setArticle(ORG_A, article);
    expect(await cache.getArticle(ORG_A, 'a1')).toEqual(article);
    expect(await cache.getArticle(ORG_B, 'a1')).toBeNull();

    // A poisoned entry under tenant B's key that carries tenant A's data is rejected.
    store.set(KbCache.articleKey(ORG_B, 'a1'), store.get(KbCache.articleKey(ORG_A, 'a1'))!);
    expect(await cache.getArticle(ORG_B, 'a1')).toBeNull();

    (redis.get as jest.Mock).mockRejectedValueOnce(new Error('connection lost'));
    expect(await cache.getArticle(ORG_A, 'a1')).toBeNull();
  });
});
