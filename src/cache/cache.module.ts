import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CacheService } from './cache.service.js';
import { CACHE_STORE, type CacheStore } from './cache.store.js';
import { MemoryCacheStore } from './memory-cache.store.js';
import { RedisCacheStore } from './redis-cache.store.js';

@Global()
@Module({
  providers: [
    {
      provide: CACHE_STORE,
      inject: [ConfigService],
      useFactory: (config: ConfigService): CacheStore => {
        const url = config.get<string>('REDIS_URL');
        const store = url ? new RedisCacheStore(url) : new MemoryCacheStore();
        new Logger('Cache').log(`Using ${store.kind} cache`);
        return store;
      },
    },
    CacheService,
  ],
  exports: [CacheService],
})
export class CacheModule {}
