import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Event, Purchase } from '../database/schema.js';
import type { EventsService } from '../events/event.service.js';
import type { UsersService } from '../users/users.service.js';
import { MAX_TICKETS_PER_USER } from './purchases.constants.js';
import { PaystackService } from './paystack.service.js';
import { PurchasesRepository } from './purchases.repository.js';
import { PurchasesService } from './purchases.service.js';

describe('PurchasesService', () => {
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
    startAt: new Date(Date.now() + 24 * 3600_000),
    endAt: new Date(Date.now() + 48 * 3600_000),
    timezone: 'Africa/Lagos',
    price: 0,
    currency: 'NGN',
    capacity: 200,
    ticketsSold: 5,
    status: 'PUBLISHED',
    publishedAt: new Date(),
    cancelledAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const pendingPurchase: Purchase = {
    id: '2f12b7a3-4fbd-4af0-9e03-72a1079c32ce',
    userId: '4dfaa9a7-4ab1-4e77-a5e2-b9ce9bdf3e12',
    eventId: event.id,
    quantity: 1,
    unitPrice: 5000,
    totalAmount: 5000,
    currency: 'NGN',
    status: 'PENDING',
    reference: 'EVT-TESTREFERENCE',
    authorizationUrl: null,
    accessCode: null,
    expiresAt: new Date(Date.now() + 15 * 60_000),
    paidAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const repo = {
    expireStalePending: vi.fn().mockResolvedValue(0),
    createWithReservation: vi.fn(),
    findByReference: vi.fn(),
    markPaid: vi.fn(),
    markPaidLate: vi.fn(),
    findById: vi.fn(),
    markRefundRequired: vi.fn(),
  };
  const events = {
    getByIdOrThrow: vi.fn().mockResolvedValue(event),
  };
  const users = { getProfile: vi.fn() };
  const paystack = { initialize: vi.fn(), verify: vi.fn() };
  const config = { getOrThrow: vi.fn() };

  let service: PurchasesService;

  beforeEach(() => {
    vi.clearAllMocks();
    events.getByIdOrThrow.mockResolvedValue(event);
    service = new PurchasesService(
      repo as unknown as PurchasesRepository,
      events as unknown as EventsService,
      users as unknown as UsersService,
      paystack as unknown as PaystackService,
      config as unknown as ConfigService,
    );
  });

  it('rejects a limit exceeded by the transaction-level reservation check', async () => {
    repo.createWithReservation.mockResolvedValue({
      rejected: 'LIMIT_EXCEEDED',
      held: MAX_TICKETS_PER_USER,
    });

    await expect(
      service.create(pendingPurchase.userId, event.id, { quantity: 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(repo.createWithReservation).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: pendingPurchase.userId,
        eventId: event.id,
        quantity: 1,
      }),
      MAX_TICKETS_PER_USER,
    );
  });

  it('flags a successful payment for refund when neither paid transition succeeds', async () => {
    repo.findByReference.mockResolvedValue(pendingPurchase);
    repo.markPaid.mockResolvedValue(false);
    repo.markPaidLate.mockResolvedValue(false);
    repo.findById.mockResolvedValue(pendingPurchase);
    repo.markRefundRequired.mockResolvedValue(undefined);

    await expect(
      service.settle(
        pendingPurchase.reference,
        pendingPurchase.totalAmount,
        pendingPurchase.currency,
      ),
    ).resolves.toBe('REFUND_REQUIRED');

    expect(repo.markPaid).toHaveBeenCalledWith(pendingPurchase.id);
    expect(repo.markRefundRequired).toHaveBeenCalledWith(pendingPurchase.id);
  });
});
