import { createHmac, timingSafeEqual } from 'node:crypto';
import { BadGatewayException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const PAYSTACK_API = 'https://api.paystack.co';

export interface InitializeInput {
  email: string;
  amountKobo: number;
  reference: string;
  callbackUrl: string;
  metadata?: Record<string, unknown>;
}

export interface PaystackVerifyData {
  status: string; // 'success' | 'abandoned' | 'failed' | ...
  reference: string;
  amount: number; // kobo
  currency: string;
}

@Injectable()
export class PaystackService {
  private readonly logger = new Logger(PaystackService.name);
  constructor(private readonly config: ConfigService) {}
  private get secret(): string {
    return this.config.getOrThrow<string>('PAYSTACK_SECRET_KEY');
  }

  async initialize(input: InitializeInput) {
    const data = await this.call<{
      authorization_url: string;
      access_code: string;
      reference: string;
    }>('/transaction/initialize', {
      method: 'POST',
      body: JSON.stringify({
        email: input.email,
        amount: input.amountKobo,
        reference: input.reference,
        callback_url: input.callbackUrl,
        metadata: input.metadata,
      }),
    });
    return {
      authorizationUrl: data.authorization_url,
      accessCode: data.access_code,
    };
  }

  verify(reference: string): Promise<PaystackVerifyData> {
    return this.call<PaystackVerifyData>(
      `/transaction/verify/${encodeURIComponent(reference)}`,
      { method: 'GET' },
    );
  }

  /** Paystack signs the RAW request body with HMAC-SHA512 using your secret key. */
  isValidSignature(rawBody: Buffer, signature: string | undefined): boolean {
    if (!signature) return false;
    const expected = createHmac('sha512', this.secret)
      .update(rawBody)
      .digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private async call<T>(path: string, init: RequestInit): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${PAYSTACK_API}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${this.secret}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      this.logger.error(
        `Paystack request to ${path} failed: ${(error as Error).message}`,
      );
      throw new BadGatewayException(
        'Payment provider is unreachable, please try again',
      );
    }
    const body = (await res.json().catch(() => null)) as {
      status?: boolean;
      message?: string;
      data?: T;
    } | null;
    if (!res.ok || !body?.status || !body.data) {
      this.logger.error(
        `Paystack ${path} -> ${res.status}: ${body?.message ?? 'no body'}`,
      );
      throw new BadGatewayException(
        'Payment provider rejected the request, please try again',
      );
    }
    return body.data;
  }
}
