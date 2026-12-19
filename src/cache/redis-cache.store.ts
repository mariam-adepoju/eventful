import { Logger } from '@nestjs/common';
import { Redis } from 'ioredis';
import type { CacheStore } from './cache.store.js';

/** Built to FAIL FAST: if Redis is down, commands error at once and CacheService treats that as a miss. */
export class RedisCacheStore implements CacheStore {
  readonly kind = 'redis' as const;
  private readonly logger = new Logger('RedisCache');
  private readonly client: Redis;
  private lastErrorLog = 0;

  constructor(url: string) {
    this.client = new Redis(url, {
      keyPrefix: 'eventful:',
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 5_000,
      commandTimeout: 1_000,
      retryStrategy: (attempt) => Math.min(attempt * 200, 5_000),
    });
    // Without a listener an 'error' event would crash the process.
    this.client.on('error', (error: Error) => {
      if (Date.now() - this.lastErrorLog > 30_000) {
        this.lastErrorLog = Date.now();
        this.logger.warn(
          `Redis error (cache is bypassed until it recovers): ${error.message}`,
        );
      }
    });
  }

  get(key: string) {
    return this.client.get(key);
  }
  async set(key: string, value: string, ttlSeconds: number) {
    await this.client.set(key, value, 'EX', ttlSeconds);
  }
  async del(...keys: string[]) {
    if (keys.length) await this.client.del(...keys);
  }
  async close() {
    this.client.disconnect();
  }
}
