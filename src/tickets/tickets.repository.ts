import { Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { events, tickets, users, type Ticket } from '../database/schema.js';

/** The only place that reads/changes the `tickets` table after they are issued. */
@Injectable()
export class TicketsRepository {
  constructor(private readonly database: DatabaseService) {}

  private get db() {
    return this.database.db;
  }

  async findWithHolder(id: string) {
    const [row] = await this.db
      .select({ ticket: tickets, holder: { id: users.id, name: users.name } })
      .from(tickets)
      .innerJoin(users, eq(users.id, tickets.userId))
      .where(eq(tickets.id, id))
      .limit(1);
    return row;
  }

  async findWithEvent(id: string) {
    const [row] = await this.db
      .select({
        ticket: tickets,
        event: {
          id: events.id,
          title: events.title,
          slug: events.slug,
          venue: events.venue,
          address: events.address,
          startAt: events.startAt,
          endAt: events.endAt,
          status: events.status,
        },
      })
      .from(tickets)
      .innerJoin(events, eq(events.id, tickets.eventId))
      .where(eq(tickets.id, id))
      .limit(1);
    return row;
  }

  async findByUser(userId: string, page: number, limit: number) {
    const where = eq(tickets.userId, userId);
    const [items, [totalRow]] = await Promise.all([
      this.db
        .select({
          ticket: tickets,
          event: {
            id: events.id,
            title: events.title,
            slug: events.slug,
            venue: events.venue,
            startAt: events.startAt,
            endAt: events.endAt,
            status: events.status,
          },
        })
        .from(tickets)
        .innerJoin(events, eq(events.id, tickets.eventId))
        .where(where)
        .orderBy(asc(events.startAt), desc(tickets.createdAt), asc(tickets.id))
        .limit(limit)
        .offset((page - 1) * limit),
      this.db.select({ total: count() }).from(tickets).where(where),
    ]);
    return { items, total: totalRow?.total ?? 0 };
  }

  /**
   * Marks a ticket as used. ONE conditional statement, so scanning the same QR on two phones
   * at the same moment lets exactly one of them through. Undefined = already used.
   */
  async checkIn(id: string): Promise<Ticket | undefined> {
    const [row] = await this.db
      .update(tickets)
      .set({ checkedInAt: new Date() })
      .where(and(eq(tickets.id, id), isNull(tickets.checkedInAt)))
      .returning();
    return row;
  }

  /** Everyone holding a ticket for an event (the creator's attendee list). */
  async findAttendees(
    eventId: string,
    checkedIn: boolean | undefined,
    page: number,
    limit: number,
  ) {
    const where = and(
      eq(tickets.eventId, eventId),
      checkedIn === undefined
        ? undefined
        : checkedIn
          ? isNotNull(tickets.checkedInAt)
          : isNull(tickets.checkedInAt),
    );
    const [items, [totalRow]] = await Promise.all([
      this.db
        .select({
          ticketId: tickets.id,
          checkedInAt: tickets.checkedInAt,
          issuedAt: tickets.createdAt,
          holder: { id: users.id, name: users.name, email: users.email },
        })
        .from(tickets)
        .innerJoin(users, eq(users.id, tickets.userId))
        .where(where)
        .orderBy(asc(users.name), asc(tickets.id))
        .limit(limit)
        .offset((page - 1) * limit),
      this.db.select({ total: count() }).from(tickets).where(where),
    ]);
    return { items, total: totalRow?.total ?? 0 };
  }
}
