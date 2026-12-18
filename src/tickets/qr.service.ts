import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { toDataURL } from 'qrcode';

/**
 * QR code = `<ticketId>.<signature>`.
 * The signature is an HMAC of the ticket id made with a server-only secret, so nobody can
 * invent a valid code for a ticket they do not own, even if they guess a ticket id.
 */
@Injectable()
export class QrService {
  constructor(private readonly config: ConfigService) {}

  private sign(ticketId: string): string {
    return createHmac(
      'sha256',
      this.config.getOrThrow<string>('QR_SIGNING_SECRET'),
    )
      .update(ticketId)
      .digest('base64url');
  }

  /** The text stored inside the QR image. */
  createCode(ticketId: string): string {
    return `${ticketId}.${this.sign(ticketId)}`;
  }

  /** Returns the ticket id if the signature is genuine, otherwise null. */
  verifyCode(code: string): string | null {
    const dot = code.indexOf('.');
    if (dot <= 0) return null;
    const ticketId = code.slice(0, dot);
    const given = Buffer.from(code.slice(dot + 1));
    const expected = Buffer.from(this.sign(ticketId));
    if (given.length !== expected.length || !timingSafeEqual(given, expected))
      return null;
    return ticketId;
  }

  /** A PNG as a data URL, ready for <img src="...">. */
  toImage(code: string): Promise<string> {
    return toDataURL(code, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 320,
    });
  }
}
