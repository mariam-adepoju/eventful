import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

// Thrown when sending fails. `retryable` = worth trying again later. */
export class EmailSendError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

//Sends email through Resend. If RESEND_API_KEY is not set, emails are only LOGGED.

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  constructor(private readonly config: ConfigService) {}

  get isLive(): boolean {
    return !!this.config.get<string>('RESEND_API_KEY');
  }

  async send(email: OutgoingEmail): Promise<'SENT' | 'SKIPPED'> {
    const apiKey = this.config.get<string>('RESEND_API_KEY');
    if (!apiKey) {
      this.logger.log(
        `[email not sent: no RESEND_API_KEY] to=${email.to} subject="${email.subject}"`,
      );
      return 'SKIPPED';
    }

    let res: Response;
    try {
      res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from:
            this.config.get<string>('EMAIL_FROM') ??
            'Eventful <onboarding@resend.dev>',
          to: [email.to],
          subject: email.subject,
          html: email.html,
          text: email.text,
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw new EmailSendError(
        `Resend unreachable: ${(error as Error).message}`,
        true,
      );
    }
    if (res.ok) return 'SENT';

    const body = (await res.json().catch(() => null)) as {
      name?: string;
      message?: string;
    } | null;
    const detail =
      `Resend ${res.status} ${body?.name ?? ''}: ${body?.message ?? 'no details'}`.trim();
    // 4xx (except 429) means the request itself is wrong (bad address, unverified domain): retrying won't help.
    throw new EmailSendError(detail, res.status === 429 || res.status >= 500);
  }
}
