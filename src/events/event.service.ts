import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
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

/**
 * Orchestrates event use-cases: load -> check rules (events.rules.ts) -> save (repository).
 * No SQL here, and no validation details: those live in the repository and the rules file.
 */
@Injectable()
export class EventsService {
  constructor(private readonly repo: EventsRepository) {}

  // ---------- writes ----------

  async create(creatorId: string, dto: CreateEventDto): Promise<Event> {
    const startAt = new Date(dto.startAt);
    const endAt = new Date(dto.endAt);
    assertSchedule(startAt, endAt);
    assertLocation(dto.venue, dto.onlineUrl);

    // A slug collision is very unlikely (random suffix) but possible: retry a few times.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.repo.insert({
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
    const updated = await this.repo.update(id, {
      ...fields,
      ...(dto.startAt ? { startAt } : {}),
      ...(dto.endAt ? { endAt } : {}),
    });
    if (!updated)
      throw new ConflictException('A cancelled event cannot be edited');
    return updated;
  }

  async publish(creatorId: string, id: string): Promise<Event> {
    const event = await this.getOwned(creatorId, id);
    if (event.status !== 'DRAFT') {
      throw new ConflictException('Only draft events can be published');
    }
    if (event.startAt.getTime() <= Date.now()) {
      throw new BadRequestException(
        'Start time has already passed. Update the dates before publishing',
      );
    }
    const published = await this.repo.transition(id, ['DRAFT'], 'PUBLISHED');
    if (!published)
      throw new ConflictException('Only draft events can be published');
    return published;
  }

  async cancel(creatorId: string, id: string): Promise<Event> {
    const event = await this.getOwned(creatorId, id);
    if (event.status === 'CANCELLED')
      throw new ConflictException('Event is already cancelled');
    const cancelled = await this.repo.transition(
      id,
      ['DRAFT', 'PUBLISHED'],
      'CANCELLED',
    );
    if (!cancelled) throw new ConflictException('Event is already cancelled');
    return cancelled;
  }

  async remove(creatorId: string, id: string): Promise<void> {
    const event = await this.getOwned(creatorId, id);
    const msg =
      'Only draft events can be deleted. Cancel a published event instead';
    if (event.status !== 'DRAFT') throw new ConflictException(msg);
    if (!(await this.repo.deleteDraft(id))) throw new ConflictException(msg);
  }

  // ---------- reads ----------

  async listPublic(query: ListEventsQueryDto): Promise<Paginated<Event>> {
    const from = query.from ? new Date(query.from) : undefined;
    const to = query.to ? new Date(query.to) : undefined;
    if (from && to && to.getTime() < from.getTime()) {
      throw new BadRequestException('"from" must be before or equal to "to"');
    }
    const { items, total } = await this.repo.findPublic(
      {
        search: query.search?.trim() || undefined,
        category: query.category,
        location: query.location?.trim() || undefined,
        from,
        to,
      },
      query.page,
      query.limit,
    );
    return new Paginated(items, total, query.page, query.limit);
  }

  async listMine(
    creatorId: string,
    query: MyEventsQueryDto,
  ): Promise<Paginated<Event>> {
    const { items, total } = await this.repo.findByCreator(
      creatorId,
      query.status,
      query.page,
      query.limit,
    );
    return new Paginated(items, total, query.page, query.limit);
  }

  /** Direct links: cancelled and ended events stay visible; drafts are private. */
  async getPublicById(id: string): Promise<Event> {
    return this.visibleOrThrow(await this.repo.findById(id));
  }

  async getPublicBySlug(slug: string): Promise<Event> {
    return this.visibleOrThrow(await this.repo.findBySlug(slug));
  }

  async getMine(creatorId: string, id: string): Promise<Event> {
    return this.getOwned(creatorId, id);
  }

  /** For other modules (purchases, tickets, analytics). Unfiltered by status. */
  async getByIdOrThrow(id: string): Promise<Event> {
    const event = await this.repo.findById(id);
    if (!event) throw new NotFoundException('Event not found');
    return event;
  }

  // ---------- helpers ----------

  private async getOwned(creatorId: string, id: string): Promise<Event> {
    const event = await this.repo.findById(id);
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
