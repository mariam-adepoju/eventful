import { randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Event, Purchase } from '../database/schema.js';
import { MAX_TICKETS_PER_USER } from './purchases.constants.js';

/** Paystack references may only contain letters, digits, - . = */
export const makeReference = (): string =>
  `EVT-${randomBytes(10).toString('hex').toUpperCase()}`;

export function assertOpenForSales(event: Event, now = new Date()): void {
  if (event.status === 'CANCELLED')
    throw new ConflictException('This event has been cancelled');
  if (event.status !== 'PUBLISHED')
    throw new ConflictException('This event is not open for sales');
  if (event.endAt.getTime() <= now.getTime())
    throw new ConflictException('This event has already ended');
}

export function assertWithinPersonalLimit(
  alreadyHeld: number,
  quantity: number,
): void {
  if (alreadyHeld + quantity > MAX_TICKETS_PER_USER) {
    throw new BadRequestException(
      `You can hold at most ${MAX_TICKETS_PER_USER} tickets for one event (you already have ${alreadyHeld})`,
    );
  }
}

/** Explains why a reservation failed, using a fresh copy of the event. */
export function reservationError(
  fresh: Event,
  quantity: number,
  expectedPrice: number,
): Error {
  try {
    assertOpenForSales(fresh);
  } catch (e) {
    return e as Error;
  }
  if (fresh.price !== expectedPrice) {
    return new ConflictException(
      'The ticket price just changed. Please try again',
    );
  }
  const left = Math.max(0, fresh.capacity - fresh.ticketsSold);
  return new ConflictException(
    left === 0
      ? 'Sold out'
      : `Only ${left} ticket${left === 1 ? '' : 's'} left (you asked for ${quantity})`,
  );
}

/** Fields safe to send to the client (no Paystack access code etc.). */
export const toPublicPurchase = (p: Purchase) => ({
  id: p.id,
  eventId: p.eventId,
  quantity: p.quantity,
  unitPrice: p.unitPrice,
  totalAmount: p.totalAmount,
  currency: p.currency,
  status: p.status,
  reference: p.reference,
  expiresAt: p.expiresAt,
  paidAt: p.paidAt,
  createdAt: p.createdAt,
});
