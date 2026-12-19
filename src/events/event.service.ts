import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PUBLIC_EVENT_TTL_SECONDS } from '../cache/cache.constants.js';
import { CacheService } from '../cache/cache.service.js';
import { Paginated } from '../common/dto/paginated.js';
import { isUniqueViolation } from '../common/utils/db-errors.js';
import { uniqueSlug } from '../common/utils/slug.js';
import type { Event } from '../database/schema.js';
import { CreateEventDto } from './dto/create-event.dto.js';
import { ListEventsQueryDto } from './dto/list-event-query.dto.js';
import { MyEventsQueryDto } from './dto/my-events-query.dto.js';
import { UpdateEventDto } from './dto/update-event.dto.js';
import { EventsRepository } from './events.repository.js';
import {
  assertEditable,
  assertLocation,
  assertSalesConstraints,
  assertSchedule,
  assertValidPatch,
  resolveUpdatedSchedule,
} from './events.rules.js';

/** Every cached public event entry carries this namespace's version; invalidate() retires them all. */
const CACHE_NAMESPACE = 'events';

/**
 * Business rules for events. Throws HTTP exceptions; never touches the DB directly.
 * Public reads (list, detail) are cached briefly; every write drops that cache at once.
 */
@Injectable()
export class EventsService {
  constructor(
    private readonly eventsRepo: EventsRepository,
    private readonly cache: CacheService,
  ) {}

  // ---------- writes ----------

  async create(creatorId: string, dto: CreateEventDto): Promise<Event> {
    const startAt = new Date(dto.startAt);
    const endAt = new Date(dto.endAt);
    assertSchedule(startAt, endAt);
    assertLocation(dto.venue, dto.onlineUrl);

    // A slug collision is very unlikely (random suffix) but possible: retry a few times.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.eventsRepo.insert({
          creatorId,
          title: dto.title,
          slug: uniqueSlug(dto.title),
          description: dto.description,
          category: dto.category,
          venue: dto.venue,
          address: dto.address,
          onlineUrl: dto.onlineUrl,
          imageUrl: dto.imageUrl,
          startAt,
          endAt,
          price: dto.price,
          capacity: dto.capacity,
        });
      } catch (error) {
        if (!isUniqueViolation(error) || attempt === 2) throw error;
      }
    }
    throw new ConflictException(
      'Could not generate a unique event URL, please retry',
    );
  }

  async update(
    creatorId: string,
    id: string,
    dto: UpdateEventDto,
  ): Promise<Event> {
    assertValidPatch(dto);
    const event = await this.getOwned(creatorId, id);
    assertEditable(event);

    const { startAt, endAt } = resolveUpdatedSchedule(event, dto);
    assertLocation(dto.venue ?? event.venue, dto.onlineUrl ?? event.onlineUrl);
    assertSalesConstraints(event, dto);

    const { startAt: _ignored1, endAt: _ignored2, ...fields } = dto;
    const updateValues = {
      ...fields,
      ...(dto.startAt ? { startAt } : {}),
      ...(dto.endAt ? { endAt } : {}),
    };
    if (dto.price === event.price) delete updateValues.price;

    const updated = await this.eventsRepo.update(id, updateValues, {
      requireNoSales: dto.price !== undefined && dto.price !== event.price,
    });
    if (!updated) {
      const current = await this.eventsRepo.findById(id);
      if (!current) throw new NotFoundException('Event not found');
      if (current.creatorId !== creatorId)
        throw new ForbiddenException('You do not own this event');
      assertEditable(current);
      assertSalesConstraints(current, dto);
      throw new ConflictException(
        'The event changed while you were editing. Reload and try again',
      );
    }
    await this.cache.invalidate(CACHE_NAMESPACE);
    return updated;
  }

  async publish(creatorId: string, id: string): Promise<Event> {
    const event = await this.getOwned(creatorId, id);
    if (event.status !== 'DRAFT')
      throw new ConflictException('Only draft events can be published');
    if (event.startAt.getTime() <= Date.now()) {
      throw new BadRequestException(
        'Start time has already passed. Update the dates before publishing',
      );
    }
    const published = await this.eventsRepo.transition(
      id,
      ['DRAFT'],
      'PUBLISHED',
    );
    if (!published)
      throw new ConflictException('Only draft events can be published');
    await this.cache.invalidate(CACHE_NAMESPACE);
    return published;
  }

  async cancel(creatorId: string, id: string): Promise<Event> {
    const event = await this.getOwned(creatorId, id);
    if (event.status === 'CANCELLED')
      throw new ConflictException('Event is already cancelled');
    const cancelled = await this.eventsRepo.transition(
      id,
      ['DRAFT', 'PUBLISHED'],
      'CANCELLED',
    );
    if (!cancelled) throw new ConflictException('Event is already cancelled');
    await this.cache.invalidate(CACHE_NAMESPACE);
    return cancelled;
  }

  async remove(creatorId: string, id: string): Promise<void> {
    const event = await this.getOwned(creatorId, id);
    const msg =
      'Only draft events can be deleted. Cancel a published event instead';
    if (event.status !== 'DRAFT') throw new ConflictException(msg);
    if (!(await this.eventsRepo.deleteDraft(id)))
      throw new ConflictException(msg);
    await this.cache.invalidate(CACHE_NAMESPACE);
  }

  // ---------- reads ----------

  async listPublic(query: ListEventsQueryDto): Promise<Paginated<Event>> {
    if (query.from && query.to && new Date(query.from) > new Date(query.to)) {
      throw new BadRequestException('"from" must not be after "to"');
    }
    const filters = {
      search: query.search?.trim() || undefined,
      category: query.category,
      location: query.location?.trim() || undefined,
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
    };
    // Same filters + page => same key. We cache the plain { items, total }, never the Paginated class.
    const key = await this.cache.versionedKey(
      CACHE_NAMESPACE,
      `list:${createHash('sha1')
        .update(JSON.stringify([filters, query.page, query.limit]))
        .digest('hex')}`,
    );
    const { items, total } = await this.cache.getOrSet(
      key,
      PUBLIC_EVENT_TTL_SECONDS,
      () => this.eventsRepo.findPublic(filters, query.page, query.limit),
    );
    return new Paginated(items, total, query.page, query.limit);
  }

  async listMine(
    creatorId: string,
    query: MyEventsQueryDto,
  ): Promise<Paginated<Event>> {
    const { items, total } = await this.eventsRepo.findByCreator(
      creatorId,
      query.status,
      query.page,
      query.limit,
    );
    return new Paginated(items, total, query.page, query.limit);
  }

  /** Direct links: cancelled and ended events stay visible; drafts are private. */
  async getPublicById(id: string): Promise<Event> {
    const key = await this.cache.versionedKey(CACHE_NAMESPACE, `id:${id}`);
    const event = await this.cache.getOrSet(key, PUBLIC_EVENT_TTL_SECONDS, () =>
      this.eventsRepo.findById(id),
    );
    return this.visibleOrThrow(event);
  }

  async getPublicBySlug(slug: string): Promise<Event> {
    const key = await this.cache.versionedKey(CACHE_NAMESPACE, `slug:${slug}`);
    const event = await this.cache.getOrSet(key, PUBLIC_EVENT_TTL_SECONDS, () =>
      this.eventsRepo.findBySlug(slug),
    );
    return this.visibleOrThrow(event);
  }

  /** Creator's own view: any status, never cached. */
  async getMine(creatorId: string, id: string): Promise<Event> {
    return this.getOwned(creatorId, id);
  }

  /** For other modules (purchases, tickets, analytics). Unfiltered by status, never cached. */
  async getByIdOrThrow(id: string): Promise<Event> {
    const event = await this.eventsRepo.findById(id);
    if (!event) throw new NotFoundException('Event not found');
    return event;
  }

  // ---------- helpers ----------

  private async getOwned(creatorId: string, id: string): Promise<Event> {
    const event = await this.eventsRepo.findById(id);
    if (!event) throw new NotFoundException('Event not found');
    if (event.creatorId !== creatorId)
      throw new ForbiddenException('You do not own this event');
    return event;
  }

  private visibleOrThrow(event: Event | undefined): Event {
    if (!event || event.status === 'DRAFT')
      throw new NotFoundException('Event not found');
    return event;
  }
}
