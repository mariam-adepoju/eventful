import { PgDialect } from 'drizzle-orm/pg-core';
import { sql, type SQL } from 'drizzle-orm';
import type { DatabaseService } from '../database/database.service.js';
import { events, purchases } from '../database/schema.js';
import { PurchasesRepository } from './purchases.repository.js';

describe('PurchasesRepository', () => {
  it('only marks a pending purchase paid while its event is published and ongoing', async () => {
    const where = vi.fn().mockReturnValue({
      returning: vi.fn().mockResolvedValue([]),
    });
    const subqueryWhere = vi.fn();
    const tx = {
      select: vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: (condition: SQL) => {
            subqueryWhere(condition);
            return {
              getSQL: () =>
                sql`SELECT ${events.id} FROM ${events} WHERE ${condition}`,
            };
          },
        }),
      }),
      update: vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({ where }),
      }),
    };
    const db = {
      transaction: (callback: (transaction: typeof tx) => Promise<boolean>) =>
        callback(tx),
    };
    const repository = new PurchasesRepository({
      db,
    } as unknown as DatabaseService);

    await expect(
      repository.markPaid('2f12b7a3-4fbd-4af0-9e03-72a1079c32ce'),
    ).resolves.toBe(false);

    const query = new PgDialect().sqlToQuery(
      subqueryWhere.mock.calls[0][0] as SQL,
    );
    expect(query.sql).toContain('"events"."status" =');
    expect(query.sql).toContain('"events"."end_at" >');
    expect(query.params).toContain('PUBLISHED');
    expect(query.params).not.toContain('CANCELLED');
  });

  it('refunds cancelled paid purchases and releases only pending-hold seats', async () => {
    const updates: Array<{
      table: unknown;
      values: Record<string, unknown>;
      condition: SQL;
    }> = [];
    let purchaseUpdate = 0;
    const tx = {
      select: vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: (condition: SQL) => ({
            getSQL: () =>
              sql`SELECT ${events.id} FROM ${events} WHERE ${condition}`,
          }),
        }),
      }),
      update: vi.fn((table: unknown) => ({
        set: (values: Record<string, unknown>) => ({
          where: (condition: SQL) => {
            updates.push({ table, values, condition });
            if (table === purchases) {
              purchaseUpdate++;
              return {
                returning: async () =>
                  purchaseUpdate === 1
                    ? [{ id: 'paid-purchase' }]
                    : [{ eventId: 'cancelled-event', quantity: 2 }],
              };
            }
            return Promise.resolve();
          },
        }),
      })),
    };
    const db = {
      transaction: (
        callback: (transaction: typeof tx) => Promise<unknown>,
      ) => callback(tx),
    };
    const repository = new PurchasesRepository({
      db,
    } as unknown as DatabaseService);

    await expect(repository.settleCancelledEvents()).resolves.toEqual({
      refundRequired: 1,
      failedHolds: 1,
    });

    const purchaseUpdates = updates.filter((update) => update.table === purchases);
    expect(purchaseUpdates.map((update) => update.values.status)).toEqual([
      'REFUND_REQUIRED',
      'FAILED',
    ]);
    const refundCondition = new PgDialect().sqlToQuery(
      purchaseUpdates[0].condition,
    );
    expect(refundCondition.sql).toContain('"purchases"."total_amount" >');
    expect(refundCondition.params).toContain('PAID');
    expect(refundCondition.params).toContain('CANCELLED');
    const holdCondition = new PgDialect().sqlToQuery(
      purchaseUpdates[1].condition,
    );
    expect(holdCondition.params).toContain('PENDING');
    expect(holdCondition.params).toContain('CANCELLED');
    const release = updates.find((update) => update.table === events);
    expect(release).toBeDefined();
    const releaseExpression = new PgDialect().sqlToQuery(
      release?.values.ticketsSold as SQL,
    );
    expect(releaseExpression.sql).toContain('GREATEST');
    expect(releaseExpression.params).toContain(2);
    expect(5 - Number(releaseExpression.params[0])).toBe(3);
  });

  it('locks the user/event pair before rejecting a ticket-limit overflow', async () => {
    const execute = vi.fn().mockResolvedValue(undefined);
    const update = vi.fn();
    const tx = {
      execute,
      select: vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ total: 5 }]),
        }),
      }),
      update,
    };
    const db = {
      transaction: (
        callback: (transaction: typeof tx) => Promise<unknown>,
      ) => callback(tx),
    };
    const repository = new PurchasesRepository({
      db,
    } as unknown as DatabaseService);

    await expect(
      repository.createWithReservation(
        {
          userId: '4dfaa9a7-4ab1-4e77-a5e2-b9ce9bdf3e12',
          eventId: 'f14d9120-9306-4f79-ae48-75c45245ea31',
          quantity: 1,
          unitPrice: 0,
          totalAmount: 0,
          currency: 'NGN',
          reference: 'EVT-TESTREFERENCE',
          expiresAt: new Date(Date.now() + 15 * 60_000),
          status: 'PAID',
        },
        5,
      ),
    ).resolves.toEqual({ rejected: 'LIMIT_EXCEEDED', held: 5 });

    const lockQuery = new PgDialect().sqlToQuery(
      execute.mock.calls[0][0] as SQL,
    );
    expect(lockQuery.sql).toContain('pg_advisory_xact_lock');
    expect(update).not.toHaveBeenCalled();
  });
});
