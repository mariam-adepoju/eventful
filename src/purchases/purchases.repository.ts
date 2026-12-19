import { Injectable } from '@nestjs/common';
import {
  and,
  count,
  desc,
  eq,
  gt,
  inArray,
  lte,
  sql,
} from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import {
  events,
  purchases,
  tickets,
  type Purchase,
} from '../database/schema.js';

type Db = DatabaseService['db'];
type Transaction = Parameters<Parameters<Db['transaction']>[0]>[0];

/** Thrown inside a transaction to undo everything it did so far. */
class RollbackSignal extends Error {}

export interface NewPurchaseInput {
  userId: string;
  eventId: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  currency: string;
  reference: string;
  expiresAt: Date;
  // PAID for free events (tickets issued immediately), PENDING otherwise. */
  status: 'PENDING' | 'PAID';
}

// this repository is for purchases but also updates event tickets sold
@Injectable()
export class PurchasesRepository {
  constructor(private readonly database: DatabaseService) {}

  private get db() {
    return this.database.db;
  }

  //Atomically takes `quantity` seats. ONE statement checks and updates, so two buyers can never both grab the last seat.
  private async reserveSeats(
    tx: Transaction,
    eventId: string,
    quantity: number,
    expectedPrice?: number,
  ) {
    const rows = await tx
      .update(events)
      .set({ ticketsSold: sql`${events.ticketsSold} + ${quantity}` })
      .where(
        and(
          eq(events.id, eventId),
          eq(events.status, 'PUBLISHED'),
          gt(events.endAt, new Date()),
          sql`${events.ticketsSold} + ${quantity} <= ${events.capacity}`,
          expectedPrice === undefined
            ? undefined
            : eq(events.price, expectedPrice),
        ),
      )
      .returning({ id: events.id });
    return rows.length > 0;
  }

  private async releaseSeats(
    tx: Transaction,
    eventId: string,
    quantity: number,
  ) {
    await tx
      .update(events)
      .set({
        ticketsSold: sql`GREATEST(${events.ticketsSold} - ${quantity}, 0)`,
      })
      .where(eq(events.id, eventId));
  }

  private async insertTickets(tx: Transaction, p: Purchase) {
    await tx.insert(tickets).values(
      Array.from({ length: p.quantity }, () => ({
        purchaseId: p.id,
        eventId: p.eventId,
        userId: p.userId,
      })),
    );
  }

  /** Reserve seats + create the purchase (+ tickets if already PAID), all or nothing. */
  async createWithReservation(
    input: NewPurchaseInput,
    maxPerUser: number,
  ): Promise<
    | { purchase: Purchase }
    | { rejected: 'LIMIT_EXCEEDED'; held: number }
    | { rejected: 'UNAVAILABLE' }
  > {
    return this.db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${input.userId}::text || ${input.eventId}::text, 0))`,
      );
      const held = await this.countActive(
        tx,
        input.userId,
        input.eventId,
      );
      if (held + input.quantity > maxPerUser) {
        return { rejected: 'LIMIT_EXCEEDED', held };
      }

      if (
        !(await this.reserveSeats(
          tx,
          input.eventId,
          input.quantity,
          input.unitPrice,
        ))
      ) {
        return { rejected: 'UNAVAILABLE' };
      }
      const [purchase] = await tx
        .insert(purchases)
        .values({
          ...input,
          paidAt: input.status === 'PAID' ? new Date() : null,
        })
        .returning();
      if (input.status === 'PAID') await this.insertTickets(tx, purchase!);
      return { purchase: purchase! };
    });
  }

  async setCheckout(
    id: string,
    authorizationUrl: string,
    accessCode: string,
  ): Promise<void> {
    await this.db
      .update(purchases)
      .set({ authorizationUrl, accessCode })
      .where(eq(purchases.id, id));
  }

  /**
   * PENDING -> PAID and issue tickets. False if it was not PENDING or if sales
   * have closed, so the caller can flag the payment for a refund.
   */
  async markPaid(id: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [p] = await tx
        .update(purchases)
        .set({ status: 'PAID', paidAt: new Date() })
        .where(
          and(
            eq(purchases.id, id),
            eq(purchases.status, 'PENDING'),
            inArray(
              purchases.eventId,
              tx
                .select({ id: events.id })
                .from(events)
                .where(
                  and(
                    eq(events.status, 'PUBLISHED'),
                    gt(events.endAt, new Date()),
                  ),
                ),
            ),
          ),
        )
        .returning();
      if (!p) return false;
      await this.insertTickets(tx, p);
      return true;
    });
  }

  /**
   * After cancellation, mark paid purchases requiring refunds and close unpaid holds.
   * Free purchases stay PAID. Repeated runs make no further changes.
   */
  async settleCancelledEvents(): Promise<{
    refundRequired: number;
    failedHolds: number;
  }> {
    return this.db.transaction(async (tx) => {
      const cancelled = tx
        .select({ id: events.id })
        .from(events)
        .where(eq(events.status, 'CANCELLED'));

      const refunds = await tx
        .update(purchases)
        .set({ status: 'REFUND_REQUIRED' })
        .where(
          and(
            eq(purchases.status, 'PAID'),
            gt(purchases.totalAmount, 0),
            inArray(purchases.eventId, cancelled),
          ),
        )
        .returning({ id: purchases.id });

      const holds = await tx
        .update(purchases)
        .set({ status: 'FAILED' })
        .where(
          and(
            eq(purchases.status, 'PENDING'),
            inArray(purchases.eventId, cancelled),
          ),
        )
        .returning({
          eventId: purchases.eventId,
          quantity: purchases.quantity,
        });

      const perEvent = new Map<string, number>();
      for (const hold of holds) {
        perEvent.set(
          hold.eventId,
          (perEvent.get(hold.eventId) ?? 0) + hold.quantity,
        );
      }
      for (const [eventId, quantity] of perEvent) {
        await this.releaseSeats(tx, eventId, quantity);
      }

      return { refundRequired: refunds.length, failedHolds: holds.length };
    });
  }

  // Payment arrived AFTER the hold expired (or the buyer cancelled). Try to take seats again;
  async markPaidLate(id: string): Promise<boolean> {
    try {
      return await this.db.transaction(async (tx) => {
        const [p] = await tx
          .update(purchases)
          .set({ status: 'PAID', paidAt: new Date() })
          .where(
            and(
              eq(purchases.id, id),
              inArray(purchases.status, ['EXPIRED', 'FAILED']),
            ),
          )
          .returning();
        if (!p) return false;
        if (!(await this.reserveSeats(tx, p.eventId, p.quantity)))
          throw new RollbackSignal();
        await this.insertTickets(tx, p);
        return true;
      });
    } catch (e) {
      if (e instanceof RollbackSignal) return false;
      throw e;
    }
  }

  // Money received but we cannot issue tickets: flag for a manual refund. Frees held seats.
  async markRefundRequired(id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [held] = await tx
        .update(purchases)
        .set({ status: 'REFUND_REQUIRED' })
        .where(and(eq(purchases.id, id), eq(purchases.status, 'PENDING')))
        .returning();
      if (held) {
        await this.releaseSeats(tx, held.eventId, held.quantity);
        return;
      }
      await tx
        .update(purchases)
        .set({ status: 'REFUND_REQUIRED' })
        .where(
          and(
            eq(purchases.id, id),
            inArray(purchases.status, ['EXPIRED', 'FAILED']),
          ),
        );
    });
  }

  // Buyer cancelled (or Paystack init failed): PENDING -> FAILED and free the seats.
  async failPending(id: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [p] = await tx
        .update(purchases)
        .set({ status: 'FAILED' })
        .where(and(eq(purchases.id, id), eq(purchases.status, 'PENDING')))
        .returning();
      if (!p) return false;
      await this.releaseSeats(tx, p.eventId, p.quantity);
      return true;
    });
  }

  // Holds that ran out of time -> EXPIRED, seats returned. Optionally for one event only. */
  async expireStalePending(eventId?: string): Promise<number> {
    return this.db.transaction(async (tx) => {
      const rows = await tx
        .update(purchases)
        .set({ status: 'EXPIRED' })
        .where(
          and(
            eq(purchases.status, 'PENDING'),
            lte(purchases.expiresAt, new Date()),
            eventId ? eq(purchases.eventId, eventId) : undefined,
          ),
        )
        .returning({
          eventId: purchases.eventId,
          quantity: purchases.quantity,
        });

      const perEvent = new Map<string, number>();
      for (const r of rows)
        perEvent.set(r.eventId, (perEvent.get(r.eventId) ?? 0) + r.quantity);
      for (const [id, qty] of perEvent) await this.releaseSeats(tx, id, qty);
      return rows.length;
    });
  }

  // ---------- reads ----------

  async findById(id: string): Promise<Purchase | undefined> {
    const [row] = await this.db
      .select()
      .from(purchases)
      .where(eq(purchases.id, id))
      .limit(1);
    return row;
  }

  async findByReference(reference: string): Promise<Purchase | undefined> {
    const [row] = await this.db
      .select()
      .from(purchases)
      .where(eq(purchases.reference, reference))
      .limit(1);
    return row;
  }

  // Tickets this user holds (PENDING + PAID) for an event, for the per-person limit.
  countActiveTickets(userId: string, eventId: string): Promise<number> {
    return this.countActive(this.db, userId, eventId);
  }

  private async countActive(
    executor: Db | Transaction,
    userId: string,
    eventId: string,
  ): Promise<number> {
    const [row] = await executor
      .select({
        total: sql<number>`COALESCE(SUM(${purchases.quantity}), 0)::int`,
      })
      .from(purchases)
      .where(
        and(
          eq(purchases.userId, userId),
          eq(purchases.eventId, eventId),
          inArray(purchases.status, ['PENDING', 'PAID']),
        ),
      );
    return row?.total ?? 0;
  }

  async findByUser(userId: string, page: number, limit: number) {
    const where = eq(purchases.userId, userId);
    const [items, [totalRow]] = await Promise.all([
      this.db
        .select({
          purchase: purchases,
          event: {
            id: events.id,
            title: events.title,
            slug: events.slug,
            startAt: events.startAt,
          },
        })
        .from(purchases)
        .innerJoin(events, eq(events.id, purchases.eventId))
        .where(where)
        .orderBy(desc(purchases.createdAt), desc(purchases.id))
        .limit(limit)
        .offset((page - 1) * limit),
      this.db.select({ total: count() }).from(purchases).where(where),
    ]);
    return { items, total: totalRow?.total ?? 0 };
  }
}
