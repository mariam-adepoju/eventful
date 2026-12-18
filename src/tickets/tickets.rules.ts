import { ConflictException } from '@nestjs/common';
import type { Event } from '../database/schema.js';
import { CHECK_IN_OPENS_HOURS_BEFORE } from './tickets.constants.js';

/** Pure rule: may people be scanned in for this event right now? */
export function assertCheckInWindow(event: Event, now = new Date()): void {
  if (event.status === 'CANCELLED')
    throw new ConflictException('This event has been cancelled');
  if (event.status !== 'PUBLISHED')
    throw new ConflictException('This event is not published');
  const opensAt = new Date(
    event.startAt.getTime() - CHECK_IN_OPENS_HOURS_BEFORE * 3600_000,
  );
  if (now < opensAt) {
    throw new ConflictException(
      `Check-in opens at ${opensAt.toISOString()} (${CHECK_IN_OPENS_HOURS_BEFORE}h before the event)`,
    );
  }
  if (now >= event.endAt)
    throw new ConflictException('This event has ended, check-in is closed');
}
