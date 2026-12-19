import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Event } from '../database/schema.js';
import { CacheService } from '../cache/cache.service.js';
import { MemoryCacheStore } from '../cache/memory-cache.store.js';
import { EventsRepository } from './events.repository.js';
import { EventsService } from './event.service.js';

describe('EventsService', () => {
  const startAt = new Date(Date.now() + 24 * 3600_000);
  const endAt = new Date(Date.now() + 48 * 3600_000);

  const event: Event = {
    id: 'f14d9120-9306-4f79-ae48-75c45245ea31',
    creatorId: '4dfaa9a7-4ab1-4e77-a5e2-b9ce9bdf3e12',
    title: 'Lagos Jazz Night',
    slug: 'lagos-jazz-night-a1b2c3',
    description: 'An evening of live jazz music.',
    category: 'CONCERT',
    venue: 'Eko Convention Centre',
    address: 'Victoria Island',
    onlineUrl: null,
    imageUrl: null,
    startAt,
    endAt,
    timezone: 'Africa/Lagos',
    price: 500000,
    currency: 'NGN',
    capacity: 200,
    ticketsSold: 0,
    status: 'PUBLISHED',
    publishedAt: new Date('2026-12-17T00:00:00.000Z'),
    cancelledAt: null,
    createdAt: new Date('2026-12-17T00:00:00.000Z'),
    updatedAt: new Date('2026-12-17T00:00:00.000Z'),
  };

  const repo = {
    findById: vi.fn(),
    findBySlug: vi.fn(),
    update: vi.fn(),
    findPublic: vi.fn(),
    transition: vi.fn(),
  };
  let cache: CacheService;
  let service: EventsService;

  beforeEach(() => {
    vi.clearAllMocks();
    cache = new CacheService(new MemoryCacheStore());
    repo.findById.mockResolvedValue(event);
    repo.update.mockResolvedValue(event);
    service = new EventsService(repo as unknown as EventsRepository, cache);
  });

  it('rejects an empty update', async () => {
    await expect(
      service.update(event.creatorId, event.id, {}),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects null values in an update', async () => {
    await expect(
      service.update(event.creatorId, event.id, { venue: null } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects updating only endAt to a past time', async () => {
    await expect(
      service.update(event.creatorId, event.id, {
        endAt: new Date(Date.now() - 3600_000).toISOString(),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects clearing the only venue', async () => {
    await expect(
      service.update(event.creatorId, event.id, { venue: '' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('passes an atomic no-sales guard when changing price', async () => {
    repo.update.mockResolvedValue({ ...event, price: 600_000 });

    await service.update(event.creatorId, event.id, { price: 600_000 });

    expect(repo.update).toHaveBeenCalledWith(
      event.id,
      expect.objectContaining({ price: 600_000 }),
      { requireNoSales: true },
    );
  });

  it('rejects a price change if a purchase reserves tickets during the update', async () => {
    repo.findById
      .mockResolvedValueOnce(event)
      .mockResolvedValueOnce({ ...event, ticketsSold: 1 });
    repo.update.mockResolvedValue(undefined);

    await expect(
      service.update(event.creatorId, event.id, { price: 600_000 }),
    ).rejects.toThrow('Price cannot change after tickets have been sold');
  });

  it('rejects a capacity reduction if sales race with the update', async () => {
    repo.findById
      .mockResolvedValueOnce(event)
      .mockResolvedValueOnce({ ...event, ticketsSold: 60 });
    repo.update.mockResolvedValue(undefined);

    await expect(
      service.update(event.creatorId, event.id, { capacity: 50 }),
    ).rejects.toThrow(
      'Capacity cannot be lower than the 60 tickets already sold',
    );
  });

  it('rejects a range where from is after to', async () => {
    await expect(
      service.listPublic({
        from: '2027-04-01T00:00:00.000Z',
        to: '2027-03-01T00:00:00.000Z',
        page: 1,
        limit: 20,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('exposes cancelled events through direct public links', async () => {
    repo.findById.mockResolvedValue({ ...event, status: 'CANCELLED' });
    await expect(service.getPublicById(event.id)).resolves.toMatchObject({
      status: 'CANCELLED',
    });
  });

  it('exposes ended published events through direct public links', async () => {
    repo.findById.mockResolvedValue({
      ...event,
      startAt: new Date('2025-01-01T18:00:00.000Z'),
      endAt: new Date('2025-01-01T22:00:00.000Z'),
    });
    await expect(service.getPublicById(event.id)).resolves.toMatchObject({
      status: 'PUBLISHED',
    });
  });

  it('keeps draft events private through public direct links', async () => {
    repo.findById.mockResolvedValue({ ...event, status: 'DRAFT' });
    await expect(service.getPublicById(event.id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('keeps getByIdOrThrow unfiltered for ticket and analytics modules', async () => {
    repo.findById.mockResolvedValue({ ...event, status: 'CANCELLED' });
    await expect(service.getByIdOrThrow(event.id)).resolves.toMatchObject({
      status: 'CANCELLED',
    });
  });

  it('caches public event lists and uses a new cache version after publishing', async () => {
    repo.findPublic.mockResolvedValue({ items: [event], total: 1 });
    const query = { page: 1, limit: 20 };

    await service.listPublic(query);
    await service.listPublic(query);
    expect(repo.findPublic).toHaveBeenCalledTimes(1);

    repo.findById.mockResolvedValue({ ...event, status: 'DRAFT' });
    repo.transition.mockResolvedValue(event);
    await service.publish(event.creatorId, event.id);
    await service.listPublic(query);

    expect(repo.findPublic).toHaveBeenCalledTimes(2);
  });
});
