import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CacheService } from './cache.service.js';
import type { CacheStore } from './cache.store.js';
import { MemoryCacheStore } from './memory-cache.store.js';

const makeCache = () => new CacheService(new MemoryCacheStore());

describe('CacheService', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('serves cached values until their TTL expires', async () => {
    const cache = makeCache();
    const loader = vi.fn(async () => ({ value: 1 }));

    await expect(cache.getOrSet('key', 10, loader)).resolves.toEqual({
      value: 1,
    });
    await cache.getOrSet('key', 10, loader);
    expect(loader).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(11_000);
    await cache.getOrSet('key', 10, loader);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('does not cache undefined results or rejected loaders', async () => {
    const cache = makeCache();
    const missing = vi.fn(async () => undefined);
    await cache.getOrSet('missing', 10, missing);
    await cache.getOrSet('missing', 10, missing);
    expect(missing).toHaveBeenCalledTimes(2);

    const failing = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('database unavailable'))
      .mockResolvedValueOnce('fresh');
    await expect(cache.getOrSet('failure', 10, failing)).rejects.toThrow(
      'database unavailable',
    );
    await expect(cache.getOrSet('failure', 10, failing)).resolves.toBe('fresh');
  });

  it('runs one loader for concurrent cache misses', async () => {
    vi.useRealTimers();
    const cache = makeCache();
    const loader = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return 'value';
    });

    const results = await Promise.all(
      Array.from({ length: 25 }, () => cache.getOrSet('key', 10, loader)),
    );

    expect(results).toEqual(Array(25).fill('value'));
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('restores date fields after serialization without converting other strings', async () => {
    const cache = makeCache();
    const date = new Date('2027-01-01T10:00:00.000Z');
    await cache.getOrSet('key', 10, async () => ({
      title: date.toISOString(),
      startAt: date,
      nested: [{ endAt: date }],
    }));

    type Cached = { title: string; startAt: Date; nested: { endAt: Date }[] };
    const value = await cache.getOrSet<Cached>('key', 10, async () => {
      throw new Error('cache miss');
    });

    expect(value.startAt).toBeInstanceOf(Date);
    expect(value.nested[0]?.endAt).toBeInstanceOf(Date);
    expect(value.title).toBe(date.toISOString());
  });

  it('makes old namespace entries unreachable after invalidation', async () => {
    const cache = makeCache();
    let value = 0;
    const load = async () =>
      cache.getOrSet(
        await cache.versionedKey('events', 'item'),
        60,
        async () => ++value,
      );

    await expect(load()).resolves.toBe(1);
    await expect(load()).resolves.toBe(1);
    await cache.invalidate('events');
    await expect(load()).resolves.toBe(2);
  });

  it('does not let a slow old-version load populate the new version', async () => {
    vi.useRealTimers();
    const cache = makeCache();
    const oldKey = await cache.versionedKey('events', 'item');
    const slowLoad = cache.getOrSet(oldKey, 60, async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return 'old';
    });

    await cache.invalidate('events');
    await slowLoad;
    await expect(
      cache.getOrSet(
        await cache.versionedKey('events', 'item'),
        60,
        async () => 'new',
      ),
    ).resolves.toBe('new');
  });

  it('fails open when the backing store is unavailable', async () => {
    const fail = async () => {
      throw new Error('ECONNREFUSED');
    };
    const store: CacheStore = {
      kind: 'redis',
      get: fail,
      set: fail,
      del: fail,
    };
    const cache = new CacheService(store);

    await expect(
      cache.getOrSet(
        await cache.versionedKey('events', 'item'),
        10,
        async () => 'from database',
      ),
    ).resolves.toBe('from database');
    await expect(cache.invalidate('events')).resolves.toBeUndefined();
  });

  it('replaces corrupt cached values with a fresh result', async () => {
    const store = new MemoryCacheStore();
    await store.set('key', '{not json', 10);

    await expect(
      new CacheService(store).getOrSet('key', 10, async () => 'fresh'),
    ).resolves.toBe('fresh');
  });

  it('keeps the in-memory cache within its configured size', async () => {
    const store = new MemoryCacheStore(3);
    for (const key of ['a', 'b', 'c', 'd']) await store.set(key, key, 60);

    expect(store.size).toBe(3);
    await expect(store.get('a')).resolves.toBeNull();
    await expect(store.get('d')).resolves.toBe('d');
  });
});
