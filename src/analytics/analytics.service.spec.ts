import { CacheService } from '../cache/cache.service.js';
import { EventsService } from '../events/event.service.js';
import { AnalyticsRepository } from './analytics.repository.js';
import { AnalyticsService } from './analytics.service.js';

describe('AnalyticsService cache', () => {
  it('keeps creator overview cache entries isolated by creator', async () => {
    const repo = {
      eventCountsByStatus: vi.fn(async () => [
        { status: 'PUBLISHED' as const, count: 2 },
      ]),
      ticketTotals: vi.fn(async () => ({
        issued: 4,
        uniqueBuyers: 3,
        checkedIn: 1,
        buyersCheckedIn: 1,
      })),
      paymentsByStatus: vi.fn(async () => []),
    };
    const values = new Map<string, unknown>();
    const cache = {
      getOrSet: async <T>(
        key: string,
        _ttlMs: number,
        load: () => Promise<T>,
      ): Promise<T> => {
        if (values.has(key)) return values.get(key) as T;
        const value = await load();
        values.set(key, value);
        return value;
      },
    };
    const service = new AnalyticsService(
      repo as unknown as AnalyticsRepository,
      {} as EventsService,
      cache as unknown as CacheService,
    );

    await service.overview('creator-a');
    await service.overview('creator-a');
    await service.overview('creator-b');

    expect(repo.eventCountsByStatus).toHaveBeenCalledTimes(2);
    expect(repo.ticketTotals).toHaveBeenCalledTimes(2);
  });
});
