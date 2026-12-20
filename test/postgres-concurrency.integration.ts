import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { Test, TestingModule } from '@nestjs/testing';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { inArray } from 'drizzle-orm';
import { Pool } from 'pg';
import * as schema from '../src/database/schema.js';
import { DatabaseService } from '../src/database/database.service.js';
import {
  events,
  eventReminders,
  purchases,
  tickets,
  userReminders,
  users,
} from '../src/database/schema.js';
import { PurchasesRepository } from '../src/purchases/purchases.repository.js';
import {
  ReminderLimitError,
  RemindersRepository,
} from '../src/reminders/reminders.repository.js';

function getTestDatabaseUrl(): string {
  const connectionString = process.env.TEST_DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      'Set TEST_DATABASE_URL to a dedicated PostgreSQL database before running the integration suite.',
    );
  }

  const url = new URL(connectionString);
  const databaseName = decodeURIComponent(url.pathname.slice(1));
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !/(?:^|[_-])test(?:$|[_-])/i.test(databaseName)
  ) {
    throw new Error(
      'TEST_DATABASE_URL must use PostgreSQL and a database name containing a separate "test" segment (for example, eventful_test).',
    );
  }

  return connectionString;
}

describe('PostgreSQL concurrency integration', () => {
  let pool: Pool | undefined;
  let database: NodePgDatabase<typeof schema>;
  let moduleRef: TestingModule | undefined;
  let reminders: RemindersRepository;
  let purchasesRepository: PurchasesRepository;
  const createdEventIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    pool = new Pool({ connectionString: getTestDatabaseUrl(), max: 4 });
    database = drizzle({ client: pool, schema });
    await migrate(database, {
      migrationsFolder: resolve(process.cwd(), 'drizzle'),
    });

    moduleRef = await Test.createTestingModule({
      providers: [
        RemindersRepository,
        PurchasesRepository,
        { provide: DatabaseService, useValue: { db: database } },
      ],
    }).compile();
    reminders = moduleRef.get(RemindersRepository);
    purchasesRepository = moduleRef.get(PurchasesRepository);
  });

  afterEach(async () => {
    if (createdEventIds.length > 0) {
      await database
        .delete(tickets)
        .where(inArray(tickets.eventId, createdEventIds));
      await database
        .delete(purchases)
        .where(inArray(purchases.eventId, createdEventIds));
      await database.delete(events).where(inArray(events.id, createdEventIds));
      createdEventIds.length = 0;
    }

    if (createdUserIds.length > 0) {
      await database.delete(users).where(inArray(users.id, createdUserIds));
      createdUserIds.length = 0;
    }
  });

  afterAll(async () => {
    await moduleRef?.close();
    await pool?.end();
  });

  it('enforces the creator reminder limit across concurrent inserts', async () => {
    const { eventId } = await createFixture();
    await database.insert(eventReminders).values(
      [300, 600, 900, 1200].map((offsetMinutes) => ({
        eventId,
        offsetMinutes,
      })),
    );

    const results = await Promise.allSettled([
      reminders.insertEventReminders(eventId, [1800], 5),
      reminders.insertEventReminders(eventId, [2400], 5),
    ]);

    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected?.status).toBe('rejected');
    if (rejected?.status === 'rejected') {
      expect(rejected.reason).toBeInstanceOf(ReminderLimitError);
    }
    expect(await reminders.countEventReminders(eventId)).toBe(5);
  });

  it('enforces the eventee reminder limit across concurrent inserts', async () => {
    const { eventId, eventeeIds } = await createFixture();
    const userId = eventeeIds[0];
    if (!userId) throw new Error('Expected an eventee fixture');

    await database.insert(userReminders).values(
      [300, 600, 900, 1200].map((offsetMinutes) => ({
        userId,
        eventId,
        offsetMinutes,
      })),
    );

    const results = await Promise.allSettled([
      reminders.insertUserReminder(userId, eventId, 1800, 5),
      reminders.insertUserReminder(userId, eventId, 2400, 5),
    ]);

    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected?.status).toBe('rejected');
    if (rejected?.status === 'rejected') {
      expect(rejected.reason).toBeInstanceOf(ReminderLimitError);
    }
    expect(await reminders.countUserReminders(userId, eventId)).toBe(5);
  });

  it('does not oversell the last seat to concurrent buyers', async () => {
    const { eventId, eventeeIds } = await createFixture(1, 2);
    const [firstUserId, secondUserId] = eventeeIds;
    if (!firstUserId || !secondUserId) {
      throw new Error('Expected two eventee fixtures');
    }

    const outcomes = await Promise.all([
      purchasesRepository.createWithReservation(
        purchaseInput(firstUserId, eventId),
        5,
      ),
      purchasesRepository.createWithReservation(
        purchaseInput(secondUserId, eventId),
        5,
      ),
    ]);

    expect(outcomes.filter((outcome) => 'purchase' in outcome)).toHaveLength(1);
    expect(
      outcomes.filter(
        (outcome) =>
          'rejected' in outcome && outcome.rejected === 'UNAVAILABLE',
      ),
    ).toHaveLength(1);

    const [event] = await database
      .select({ ticketsSold: events.ticketsSold })
      .from(events)
      .where(inArray(events.id, [eventId]));
    expect(event?.ticketsSold).toBe(1);
  });

  async function createFixture(capacity = 100, eventeeCount = 1) {
    const creatorId = await createUser('CREATOR');
    const eventeeIds = await Promise.all(
      Array.from({ length: eventeeCount }, () => createUser('EVENTEE')),
    );
    const eventId = randomUUID();
    const startsAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
    await database.insert(events).values({
      id: eventId,
      creatorId,
      title: 'Concurrency integration event',
      slug: `integration-${randomUUID()}`,
      description: 'Disposable event for PostgreSQL integration coverage.',
      category: 'MEETUP',
      venue: 'Test venue',
      startAt: startsAt,
      endAt: new Date(startsAt.getTime() + 60 * 60 * 1000),
      capacity,
      status: 'PUBLISHED',
    });
    createdEventIds.push(eventId);
    return { eventId, eventeeIds };
  }

  async function createUser(role: 'CREATOR' | 'EVENTEE'): Promise<string> {
    const [user] = await database
      .insert(users)
      .values({
        name: 'Integration test user',
        email: `${randomUUID()}@integration.test`,
        passwordHash: 'not-used-by-this-suite',
        role,
      })
      .returning({ id: users.id });
    if (!user) throw new Error('Could not create an integration test user');
    createdUserIds.push(user.id);
    return user.id;
  }

  function purchaseInput(userId: string, eventId: string) {
    return {
      userId,
      eventId,
      quantity: 1,
      unitPrice: 0,
      totalAmount: 0,
      currency: 'NGN',
      reference: `EVT-${randomUUID()}`,
      expiresAt: new Date(Date.now() + 15 * 60_000),
      status: 'PENDING' as const,
    };
  }
});
