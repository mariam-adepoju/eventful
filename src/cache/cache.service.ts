import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { VERSION_TTL_SECONDS } from './cache.constants.js';
import { CACHE_STORE, type CacheStore } from './cache.store.js';

/** JSON turns Dates into strings; these fields are turned back into Dates on the way out. */
const DATE_FIELDS = new Set([
  'startAt',
  'endAt',
  'createdAt',
  'updatedAt',
  'publishedAt',
  'cancelledAt',
]);
const reviver = (key: string, value: unknown) =>
  DATE_FIELDS.has(key) &&
  typeof value === 'string' &&
  !Number.isNaN(Date.parse(value))
    ? new Date(value)
    : value;

@Injectable()
export class CacheService implements OnModuleDestroy {
  private readonly logger = new Logger(CacheService.name);
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private lastWarn = 0;

  constructor(@Inject(CACHE_STORE) private readonly store: CacheStore) {}

  get kind() {
    return this.store.kind;
  }

  async getOrSet<T>(
    key: string,
    ttlSeconds: number,
    loader: () => Promise<T>,
  ): Promise<T> {
    const cached = await this.read<T>(key);
    if (cached !== undefined) return cached;

    const running = this.inFlight.get(key) as Promise<T> | undefined;
    if (running) return running; // single-flight

    const load = (async () => {
      const value = await loader();
      if (value !== undefined && value !== null)
        await this.write(key, value, ttlSeconds);
      return value;
    })().finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, load);
    return load;
  }

  /** `events:8f3a1c2d:list:...` : the namespace's current version is part of the key. */
  async versionedKey(namespace: string, rest: string): Promise<string> {
    return `${namespace}:${await this.version(namespace)}:${rest}`;
  }

  /** Makes every cached entry of the namespace unreachable. */
  async invalidate(namespace: string): Promise<void> {
    await this.safely(() =>
      this.store.set(`${namespace}:version`, newToken(), VERSION_TTL_SECONDS),
    );
  }

  async onModuleDestroy() {
    await this.store.close?.();
  }

  private async version(namespace: string): Promise<string> {
    const key = `${namespace}:version`;
    const existing = await this.safely(() => this.store.get(key));
    if (existing) return existing;
    const token = newToken();
    await this.safely(() => this.store.set(key, token, VERSION_TTL_SECONDS));
    return token;
  }

  private async read<T>(key: string): Promise<T | undefined> {
    const raw = await this.safely(() => this.store.get(key));
    if (raw === null || raw === undefined) return undefined;
    try {
      return JSON.parse(raw, reviver) as T;
    } catch {
      return undefined;
    }
  }

  private async write(key: string, value: unknown, ttlSeconds: number) {
    await this.safely(() =>
      this.store.set(key, JSON.stringify(value), ttlSeconds),
    );
  }

  private async safely<R>(action: () => Promise<R>): Promise<R | null> {
    try {
      return await action();
    } catch (error) {
      if (Date.now() - this.lastWarn > 30_000) {
        this.lastWarn = Date.now();
        this.logger.warn(
          `Cache unavailable, serving from the database: ${(error as Error).message}`,
        );
      }
      return null;
    }
  }
}

const newToken = () => randomBytes(4).toString('hex');
