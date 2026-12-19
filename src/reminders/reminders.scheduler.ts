import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { RemindersService } from './reminders.service.js';

/** Runs every minute. The `running` flag stops a slow run from overlapping the next one. */
@Injectable()
export class RemindersScheduler {
  private readonly logger = new Logger(RemindersScheduler.name);
  private running = false;

  constructor(private readonly reminders: RemindersService) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const { sent, failed, skipped } = await this.reminders.processDue();
      if (sent || failed || skipped)
        this.logger.log(
          `Reminders: ${sent} sent, ${failed} failed, ${skipped} skipped (no email provider)`,
        );
    } catch (error) {
      this.logger.error(`Reminder run failed: ${(error as Error).message}`);
    } finally {
      this.running = false;
    }
  }
}
