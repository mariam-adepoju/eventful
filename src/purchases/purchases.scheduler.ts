import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PurchasesService } from './purchases.service.js';

/** Every minute: give back seats held by checkouts nobody paid for in time. */
@Injectable()
export class PurchasesScheduler {
  private readonly logger = new Logger(PurchasesScheduler.name);
  private running = false;

  constructor(private readonly purchases: PurchasesService) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async releaseExpiredHolds(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const released = await this.purchases.expireStale();
      if (released > 0)
        this.logger.log(`Released ${released} expired seat hold(s)`);
      const { refundRequired, failedHolds } =
        await this.purchases.settleCancelledEvents();
      if (refundRequired || failedHolds) {
        this.logger.log(
          `Cancelled events: ${refundRequired} purchase(s) need a refund, ${failedHolds} unpaid hold(s) closed`,
        );
      }
    } catch (error) {
      this.logger.error(`Hold cleanup failed: ${(error as Error).message}`);
    } finally {
      this.running = false;
    }
  }
}
