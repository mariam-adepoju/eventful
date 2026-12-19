import { Injectable } from '@nestjs/common';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  lte,
  or,
  type SQL,
} from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import {
  events,
  type Event,
  type EventStatus,
  type NewEvent,
} from '../database/schema.js';
import { escapeLike } from '../common/utils/sql.js';

export interface PublicEventFilters {
  search?: string;
  category?: string;
  location?: string;
  from?: Date;
  to?: Date;
}

@Injectable()
export class EventsRepository {
  constructor(private readonly database: DatabaseService) {}

  private get db() {
    return this.database.db;
  }

  async insert(values: NewEvent): Promise<Event> {
    const [event] = await this.db.insert(events).values(values).returning();
    return event;
  }

  async findById(id: string): Promise<Event | undefined> {
    const [event] = await this.db
      .select()
      .from(events)
      .where(eq(events.id, id))
      .limit(1);
    return event;
  }

  async findBySlug(slug: string): Promise<Event | undefined> {
    const [event] = await this.db
      .select()
      .from(events)
      .where(eq(events.slug, slug))
      .limit(1);
    return event;
  }

  /** Applies inventory-related edit guards in the same statement as the update. */
  async update(
    id: string,
    values: Partial<NewEvent>,
    guards: { requireNoSales?: boolean } = {},
  ): Promise<Event | undefined> {
    const [event] = await this.db
      .update(events)
      .set(values)
      .where(
        and(
          eq(events.id, id),
          inArray(events.status, ['DRAFT', 'PUBLISHED']),
          guards.requireNoSales ? eq(events.ticketsSold, 0) : undefined,
          values.capacity !== undefined
            ? lte(events.ticketsSold, values.capacity)
            : undefined,
        ),
      )
      .returning();
    return event;
  }

  /** Atomic: only succeeds if the event is currently in one of `from`. */
  async transition(
    id: string,
    from: EventStatus[],
    to: EventStatus,
  ): Promise<Event | undefined> {
    const now = new Date();
    const [event] = await this.db
      .update(events)
      .set({
        status: to,
        ...(to === 'PUBLISHED' ? { publishedAt: now } : {}),
        ...(to === 'CANCELLED' ? { cancelledAt: now } : {}),
      })
      .where(and(eq(events.id, id), inArray(events.status, from)))
      .returning();
    return event;
  }

  async deleteDraft(id: string): Promise<boolean> {
    const rows = await this.db
      .delete(events)
      .where(and(eq(events.id, id), eq(events.status, 'DRAFT')))
      .returning({ id: events.id });
    return rows.length > 0;
  }

  async findPublic(filters: PublicEventFilters, page: number, limit: number) {
    const conditions: SQL[] = [
      eq(events.status, 'PUBLISHED'),
      gt(events.endAt, new Date()),
    ];

    if (filters.search) {
      const p = `%${escapeLike(filters.search)}%`;
      conditions.push(
        or(ilike(events.title, p), ilike(events.description, p))!,
      );
    }
    if (filters.category)
      conditions.push(eq(events.category, filters.category));
    if (filters.location) {
      const p = `%${escapeLike(filters.location)}%`;
      conditions.push(or(ilike(events.venue, p), ilike(events.address, p))!);
    }
    if (filters.from) conditions.push(gte(events.startAt, filters.from));
    if (filters.to) conditions.push(lte(events.startAt, filters.to));

    const where = and(...conditions);
    const [items, [totalRow]] = await Promise.all([
      this.db
        .select()
        .from(events)
        .where(where)
        .orderBy(asc(events.startAt), asc(events.id))
        .limit(limit)
        .offset((page - 1) * limit),
      this.db.select({ total: count() }).from(events).where(where),
    ]);
    return { items, total: totalRow?.total ?? 0 };
  }

  async findByCreator(
    creatorId: string,
    status: EventStatus | undefined,
    page: number,
    limit: number,
  ) {
    const where = and(
      eq(events.creatorId, creatorId),
      status ? eq(events.status, status) : undefined,
    );
    const [items, [totalRow]] = await Promise.all([
      this.db
        .select()
        .from(events)
        .where(where)
        .orderBy(desc(events.createdAt), asc(events.id))
        .limit(limit)
        .offset((page - 1) * limit),
      this.db.select({ total: count() }).from(events).where(where),
    ]);
    return { items, total: totalRow?.total ?? 0 };
  }
}
