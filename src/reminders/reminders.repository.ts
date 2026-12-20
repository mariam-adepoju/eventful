import { Injectable } from '@nestjs/common';
import { and, count, desc, eq, gt, or, sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import {
  eventReminders,
  events,
  reminderDeliveries,
  tickets,
  userReminders,
  users,
} from '../database/schema.js';
import {
  MAX_SEND_ATTEMPTS,
  RETRY_AFTER_MINUTES,
  STALE_CLAIM_MINUTES,
} from './reminders.constants.js';

/** Raised when an atomic reminder insert would exceed its configured limit. */
export class ReminderLimitError extends Error {}

/** One email we owe somebody. */
export interface DueReminder {
  eventId: string;
  userId: string;
  offsetMinutes: number;
  source: 'CREATOR' | 'SELF';
  email: string;
  name: string;
  title: string;
  slug: string;
  venue: string | null;
  startAt: Date;
}

export interface RetryableReminder extends DueReminder {
  deliveryId: string;
}

/**
 * Reminder settings + the delivery log.
 * Reads `events`, `tickets` and `users` (read-only) to work out who is due an email.
 */
@Injectable()
export class RemindersRepository {
  constructor(private readonly database: DatabaseService) {}

  private get db() {
    return this.database.db;
  }

  // ---------- creator reminders ----------

  async findEvent(eventId: string) {
    const [row] = await this.db
      .select({
        id: events.id,
        creatorId: events.creatorId,
        status: events.status,
        startAt: events.startAt,
      })
      .from(events)
      .where(eq(events.id, eventId))
      .limit(1);
    return row;
  }

  async countEventReminders(eventId: string): Promise<number> {
    const [row] = await this.db
      .select({ n: count() })
      .from(eventReminders)
      .where(eq(eventReminders.eventId, eventId));
    return row?.n ?? 0;
  }

  /**
   * Inserts offsets, silently skipping existing ones. The per-event lock keeps
   * concurrent inserts from exceeding the limit.
   */
  async insertEventReminders(
    eventId: string,
    offsets: number[],
    max = Number.POSITIVE_INFINITY,
  ) {
    if (offsets.length > 0) {
      await this.db.transaction(async (tx) => {
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`event-reminders:${eventId}`}, 0))`,
        );
        const existing = await tx
          .select({ offsetMinutes: eventReminders.offsetMinutes })
          .from(eventReminders)
          .where(eq(eventReminders.eventId, eventId));
        const have = new Set(existing.map((row) => row.offsetMinutes));
        const fresh = new Set(offsets.filter((offset) => !have.has(offset)));
        if (have.size + fresh.size > max) throw new ReminderLimitError();
        await tx
          .insert(eventReminders)
          .values(offsets.map((offsetMinutes) => ({ eventId, offsetMinutes })))
          .onConflictDoNothing();
      });
    }
    return this.listEventReminders(eventId);
  }

  listEventReminders(eventId: string) {
    return this.db
      .select()
      .from(eventReminders)
      .where(eq(eventReminders.eventId, eventId))
      .orderBy(desc(eventReminders.offsetMinutes));
  }

  async deleteEventReminder(eventId: string, id: string): Promise<boolean> {
    const rows = await this.db
      .delete(eventReminders)
      .where(
        and(eq(eventReminders.id, id), eq(eventReminders.eventId, eventId)),
      )
      .returning({ id: eventReminders.id });
    return rows.length > 0;
  }

  // ---------- user reminders ----------

  async countUserReminders(userId: string, eventId: string): Promise<number> {
    const [row] = await this.db
      .select({ n: count() })
      .from(userReminders)
      .where(
        and(
          eq(userReminders.userId, userId),
          eq(userReminders.eventId, eventId),
        ),
      );
    return row?.n ?? 0;
  }

  /** Undefined = this exact reminder already exists. The count and insert are atomic. */
  async insertUserReminder(
    userId: string,
    eventId: string,
    offsetMinutes: number,
    max = Number.POSITIVE_INFINITY,
  ) {
    return this.db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`user-reminders:${userId}:${eventId}`}, 0))`,
      );
      const [row] = await tx
        .select({ n: count() })
        .from(userReminders)
        .where(
          and(
            eq(userReminders.userId, userId),
            eq(userReminders.eventId, eventId),
          ),
        );
      if ((row?.n ?? 0) >= max) throw new ReminderLimitError();
      const [created] = await tx
        .insert(userReminders)
        .values({ userId, eventId, offsetMinutes })
        .onConflictDoNothing()
        .returning();
      return created;
    });
  }

  async findUserReminders(userId: string, page: number, limit: number) {
    const where = eq(userReminders.userId, userId);
    const [items, [totalRow]] = await Promise.all([
      this.db
        .select({
          id: userReminders.id,
          offsetMinutes: userReminders.offsetMinutes,
          createdAt: userReminders.createdAt,
          event: {
            id: events.id,
            title: events.title,
            slug: events.slug,
            startAt: events.startAt,
            status: events.status,
          },
        })
        .from(userReminders)
        .innerJoin(events, eq(events.id, userReminders.eventId))
        .where(where)
        .orderBy(
          events.startAt,
          desc(userReminders.offsetMinutes),
          userReminders.id,
        )
        .limit(limit)
        .offset((page - 1) * limit),
      this.db.select({ n: count() }).from(userReminders).where(where),
    ]);
    return { items, total: totalRow?.n ?? 0 };
  }

  async deleteUserReminder(userId: string, id: string): Promise<boolean> {
    const rows = await this.db
      .delete(userReminders)
      .where(and(eq(userReminders.id, id), eq(userReminders.userId, userId)))
      .returning({ id: userReminders.id });
    return rows.length > 0;
  }

  // ---------- who is due an email? ----------

  /**
   * Reminders whose moment has arrived (start - offset <= now), for events that are still
   * PUBLISHED and have not started, that we have not emailed yet.
   * Creator reminders go to people who held a ticket BEFORE the reminder moment, so someone
   * who buys a ticket an hour before the event is not told "1 week to go".
   */
  async findDue(now: Date, limit: number): Promise<DueReminder[]> {
    const nowTs = sql`${now.toISOString()}::timestamptz`;
    const fields = {
      eventId: events.id,
      userId: users.id,
      offsetMinutes: sql<number>`${eventReminders.offsetMinutes}`.mapWith(
        Number,
      ),
      email: users.email,
      name: users.name,
      title: events.title,
      slug: events.slug,
      venue: events.venue,
      startAt: events.startAt,
    };

    const creatorRemindAt = sql`${events.startAt} - (${eventReminders.offsetMinutes} * interval '1 minute')`;
    const fromCreator = await this.db
      .select(fields)
      .from(eventReminders)
      .innerJoin(events, eq(events.id, eventReminders.eventId))
      .innerJoin(
        tickets,
        and(
          eq(tickets.eventId, events.id),
          sql`${tickets.createdAt} <= ${creatorRemindAt}`,
        ),
      )
      .innerJoin(users, eq(users.id, tickets.userId))
      .where(
        and(
          eq(events.status, 'PUBLISHED'),
          sql`${events.startAt} > ${nowTs}`,
          sql`${creatorRemindAt} <= ${nowTs}`,
          sql`not exists (select 1 from ${reminderDeliveries} where ${reminderDeliveries.eventId} = ${events.id} and ${reminderDeliveries.userId} = ${users.id} and ${reminderDeliveries.offsetMinutes} = ${eventReminders.offsetMinutes})`,
        ),
      )
      .groupBy(events.id, users.id, eventReminders.offsetMinutes)
      .limit(limit);

    const selfRemindAt = sql`${events.startAt} - (${userReminders.offsetMinutes} * interval '1 minute')`;
    const fromSelf = await this.db
      .select({
        ...fields,
        offsetMinutes: sql<number>`${userReminders.offsetMinutes}`.mapWith(
          Number,
        ),
      })
      .from(userReminders)
      .innerJoin(events, eq(events.id, userReminders.eventId))
      .innerJoin(users, eq(users.id, userReminders.userId))
      .where(
        and(
          eq(events.status, 'PUBLISHED'),
          sql`${events.startAt} > ${nowTs}`,
          sql`${selfRemindAt} <= ${nowTs}`,
          sql`not exists (select 1 from ${reminderDeliveries} where ${reminderDeliveries.eventId} = ${events.id} and ${reminderDeliveries.userId} = ${users.id} and ${reminderDeliveries.offsetMinutes} = ${userReminders.offsetMinutes})`,
        ),
      )
      .limit(limit);

    return [
      ...fromCreator.map((r) => ({ ...r, source: 'CREATOR' as const })),
      ...fromSelf.map((r) => ({ ...r, source: 'SELF' as const })),
    ].slice(0, limit);
  }

  // ---------- delivery log ----------

  /**
   * Becomes the owner of sending this email. Returns the delivery id, or undefined if another
   * run (or the other kind of reminder with the same time) already took it.
   */
  async claim(r: DueReminder): Promise<string | undefined> {
    const [row] = await this.db
      .insert(reminderDeliveries)
      .values({
        eventId: r.eventId,
        userId: r.userId,
        offsetMinutes: r.offsetMinutes,
        source: r.source,
        status: 'PENDING',
        attempts: 1,
      })
      .onConflictDoNothing()
      .returning({ id: reminderDeliveries.id });
    return row?.id;
  }

  async markSent(id: string): Promise<void> {
    await this.db
      .update(reminderDeliveries)
      .set({ status: 'SENT', sentAt: new Date(), error: null })
      .where(eq(reminderDeliveries.id, id));
  }

  async markSkipped(id: string): Promise<void> {
    await this.db
      .update(reminderDeliveries)
      .set({
        status: 'SKIPPED',
        error: 'No email provider configured (RESEND_API_KEY is not set)',
      })
      .where(eq(reminderDeliveries.id, id));
  }

  /** `retryable = false` burns the remaining attempts (e.g. a rejected address). */
  async markFailed(
    id: string,
    error: string,
    retryable: boolean,
  ): Promise<void> {
    await this.db
      .update(reminderDeliveries)
      .set({
        status: 'FAILED',
        error: error.slice(0, 500),
        ...(retryable ? {} : { attempts: MAX_SEND_ATTEMPTS }),
      })
      .where(eq(reminderDeliveries.id, id));
  }

  /** Failed sends that are worth another try: not too many attempts, waited a few minutes, event still ahead. */
  async findRetryable(now: Date, limit: number): Promise<RetryableReminder[]> {
    const nowTs = sql`${now.toISOString()}::timestamptz`;
    const rows = await this.db
      .select({
        deliveryId: reminderDeliveries.id,
        eventId: events.id,
        userId: users.id,
        offsetMinutes: reminderDeliveries.offsetMinutes,
        source: reminderDeliveries.source,
        email: users.email,
        name: users.name,
        title: events.title,
        slug: events.slug,
        venue: events.venue,
        startAt: events.startAt,
      })
      .from(reminderDeliveries)
      .innerJoin(events, eq(events.id, reminderDeliveries.eventId))
      .innerJoin(users, eq(users.id, reminderDeliveries.userId))
      .where(
        and(
          or(
            and(
              eq(reminderDeliveries.status, 'FAILED'),
              sql`${reminderDeliveries.attempts} < ${MAX_SEND_ATTEMPTS}`,
              sql`${reminderDeliveries.updatedAt} <= ${nowTs} - (${RETRY_AFTER_MINUTES} * interval '1 minute')`,
            ),
            and(
              eq(reminderDeliveries.status, 'PENDING'),
              sql`${reminderDeliveries.updatedAt} <= ${nowTs} - (${STALE_CLAIM_MINUTES} * interval '1 minute')`,
            ),
          ),
          eq(events.status, 'PUBLISHED'),
          gt(events.startAt, now),
        ),
      )
      .limit(limit);
    return rows.map((r) => ({ ...r, source: r.source as 'CREATOR' | 'SELF' }));
  }

  /** Reclaims an abandoned send or retries a failed one. False if another run got there first. */
  async claimRetry(id: string, now = new Date()): Promise<boolean> {
    const nowTs = sql`${now.toISOString()}::timestamptz`;
    const rows = await this.db
      .update(reminderDeliveries)
      .set({
        status: 'PENDING',
        attempts: sql`${reminderDeliveries.attempts} + 1`,
        updatedAt: now,
      })
      .where(
        and(
          eq(reminderDeliveries.id, id),
          sql`${reminderDeliveries.attempts} < ${MAX_SEND_ATTEMPTS}`,
          or(
            and(
              eq(reminderDeliveries.status, 'FAILED'),
              sql`${reminderDeliveries.updatedAt} <= ${nowTs} - (${RETRY_AFTER_MINUTES} * interval '1 minute')`,
            ),
            and(
              eq(reminderDeliveries.status, 'PENDING'),
              sql`${reminderDeliveries.updatedAt} <= ${nowTs} - (${STALE_CLAIM_MINUTES} * interval '1 minute')`,
            ),
          ),
        ),
      )
      .returning({ id: reminderDeliveries.id });
    if (rows.length > 0) return true;

    await this.db
      .update(reminderDeliveries)
      .set({
        status: 'FAILED',
        error: 'Reminder delivery claim expired after the final attempt',
        updatedAt: now,
      })
      .where(
        and(
          eq(reminderDeliveries.id, id),
          eq(reminderDeliveries.status, 'PENDING'),
          sql`${reminderDeliveries.attempts} >= ${MAX_SEND_ATTEMPTS}`,
          sql`${reminderDeliveries.updatedAt} <= ${nowTs} - (${STALE_CLAIM_MINUTES} * interval '1 minute')`,
        ),
      );
    return false;
  }
}
