import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Paginated } from '../common/dto/paginated.js';
import { isUniqueViolation } from '../common/utils/db-errors.js';
import type { Purchase } from '../database/schema.js';
import { EventsService } from '../events/event.service.js';
import { UsersService } from '../users/users.service.js';
import { CreatePurchaseDto } from './dto/create-purchase.dto.js';
import { MyPurchasesQueryDto } from './dto/my-purchases-query.dto.js';
import { PaystackService } from './paystack.service.js';
import {
  HOLD_MINUTES,
  MAX_TICKETS_PER_USER,
} from './purchases.constants.js';
import { PurchasesRepository } from './purchases.repository.js';
import {
  assertOpenForSales,
  assertWithinPersonalLimit,
  makeReference,
  reservationError,
  toPublicPurchase,
} from './purchases.rules.js';

export type SettleResult =
  'PAID' | 'ALREADY_PAID' | 'REFUND_REQUIRED' | 'UNKNOWN_REFERENCE';

@Injectable()
export class PurchasesService {
  private readonly logger = new Logger(PurchasesService.name);

  constructor(
    private readonly repo: PurchasesRepository,
    private readonly events: EventsService,
    private readonly users: UsersService,
    private readonly paystack: PaystackService,
    private readonly config: ConfigService,
  ) {}

  /** Buy (or claim, if free) tickets. Seats are held atomically; paid events return a Paystack link. */
  async create(userId: string, eventId: string, dto: CreatePurchaseDto) {
    const quantity = dto.quantity ?? 1;

    // Abandoned checkouts must not block seats: free them before we check capacity.
    await this.repo.expireStalePending(eventId);

    const event = await this.events.getByIdOrThrow(eventId);
    assertOpenForSales(event);

    const isFree = event.price === 0;
    const reference = makeReference();
    let result: Awaited<
      ReturnType<PurchasesRepository['createWithReservation']>
    >;
    try {
      result = await this.repo.createWithReservation(
        {
          userId,
          eventId,
          quantity,
          unitPrice: event.price,
          totalAmount: event.price * quantity,
          currency: event.currency,
          reference,
          expiresAt: new Date(Date.now() + HOLD_MINUTES * 60_000),
          status: isFree ? 'PAID' : 'PENDING',
        },
        MAX_TICKETS_PER_USER,
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'You already have an unpaid checkout for this event. Pay for it or cancel it first',
        );
      }
      throw error;
    }
    if ('rejected' in result) {
      if (result.rejected === 'LIMIT_EXCEEDED') {
        assertWithinPersonalLimit(result.held, quantity);
      }
      throw reservationError(
        await this.events.getByIdOrThrow(eventId),
        quantity,
        event.price,
      );
    }
    const purchase = result.purchase;
    if (isFree) return { purchase: toPublicPurchase(purchase), checkout: null };

    try {
      const email = (await this.users.getProfile(userId)).email;
      const checkout = await this.paystack.initialize({
        email,
        amountKobo: purchase.totalAmount,
        reference,
        callbackUrl: `${this.config.getOrThrow<string>('APP_URL')}/api/v1/payments/callback`,
        metadata: { purchaseId: purchase.id, eventId },
      });
      await this.repo.setCheckout(
        purchase.id,
        checkout.authorizationUrl,
        checkout.accessCode,
      );
      return {
        purchase: toPublicPurchase(purchase),
        checkout: {
          authorizationUrl: checkout.authorizationUrl,
          reference,
          expiresAt: purchase.expiresAt,
        },
      };
    } catch (error) {
      await this.repo.failPending(purchase.id); // give the seats back
      throw error;
    }
  }

  async cancelPending(userId: string, purchaseId: string) {
    const purchase = await this.getOwned(userId, purchaseId);
    if (purchase.status !== 'PENDING')
      throw new ConflictException('Only unpaid checkouts can be cancelled');
    if (!(await this.repo.failPending(purchaseId))) {
      throw new ConflictException('Only unpaid checkouts can be cancelled');
    }
    return toPublicPurchase((await this.repo.findById(purchaseId))!);
  }

  async getMine(userId: string, purchaseId: string) {
    return toPublicPurchase(await this.getOwned(userId, purchaseId));
  }

  async listMine(userId: string, query: MyPurchasesQueryDto) {
    const { items, total } = await this.repo.findByUser(
      userId,
      query.page,
      query.limit,
    );
    return new Paginated(
      items.map((r) => ({ ...toPublicPurchase(r.purchase), event: r.event })),
      total,
      query.page,
      query.limit,
    );
  }

  // ---------- Paystack results ----------

  /** Called by the signed webhook. Safe to receive the same event many times. */
  async handleWebhook(payload: {
    event?: string;
    data?: { reference?: string; amount?: number; currency?: string };
  }) {
    if (payload.event !== 'charge.success' || !payload.data?.reference) return;
    const { reference, amount, currency } = payload.data;
    await this.settle(reference, amount ?? -1, currency ?? '');
  }

  /**
   * Asks Paystack what happened to a payment, then settles it.
   * Works without a public webhook URL (local development) and after the buyer is redirected back.
   * Pass `userId` to restrict to the buyer's own purchase.
   */
  async verifyAndSettle(reference: string, userId?: string) {
    const purchase = await this.repo.findByReference(reference);
    if (!purchase || (userId && purchase.userId !== userId))
      throw new NotFoundException('Payment not found');

    if (
      purchase.status === 'PENDING' ||
      purchase.status === 'EXPIRED' ||
      purchase.status === 'FAILED'
    ) {
      const result = await this.paystack.verify(reference);
      if (result.status === 'success')
        await this.settle(reference, result.amount, result.currency);
    }
    return toPublicPurchase((await this.repo.findById(purchase.id))!);
  }

  /**
   * Turns a successful payment into tickets. Idempotent: each step is a conditional update,
   * so a repeated webhook or a verify call racing the webhook changes nothing the second time.
   */
  async settle(
    reference: string,
    paidAmount: number,
    currency: string,
  ): Promise<SettleResult> {
    const purchase = await this.repo.findByReference(reference);
    if (!purchase) {
      this.logger.warn(`Payment for unknown reference ${reference}`);
      return 'UNKNOWN_REFERENCE';
    }
    if (purchase.status === 'PAID') return 'ALREADY_PAID';

    if (paidAmount !== purchase.totalAmount || currency !== purchase.currency) {
      this.logger.error(
        `Amount mismatch on ${reference}: paid ${paidAmount} ${currency}, expected ${purchase.totalAmount} ${purchase.currency}`,
      );
      await this.repo.markRefundRequired(purchase.id);
      return 'REFUND_REQUIRED';
    }

    if (await this.repo.markPaid(purchase.id)) return 'PAID'; // normal path
    if (await this.repo.markPaidLate(purchase.id)) return 'PAID'; // hold had expired, seats still free

    if ((await this.repo.findById(purchase.id))?.status === 'PAID')
      return 'ALREADY_PAID'; // raced
    this.logger.error(
      `Paid but no seats left for ${reference}: refund required`,
    );
    await this.repo.markRefundRequired(purchase.id);
    return 'REFUND_REQUIRED';
  }

  /** For the scheduled cleanup job (added with reminders). */
  expireStale(): Promise<number> {
    return this.repo.expireStalePending();
  }

  /** For the scheduled cleanup job: paid purchases of cancelled events need refunds. */
  settleCancelledEvents() {
    return this.repo.settleCancelledEvents();
  }

  private async getOwned(
    userId: string,
    purchaseId: string,
  ): Promise<Purchase> {
    const purchase = await this.repo.findById(purchaseId);
    if (!purchase) throw new NotFoundException('Purchase not found');
    if (purchase.userId !== userId)
      throw new ForbiddenException('This is not your purchase');
    return purchase;
  }
}
