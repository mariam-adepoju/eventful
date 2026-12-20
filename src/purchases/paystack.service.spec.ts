import { createHmac } from 'node:crypto';
import { BadGatewayException } from '@nestjs/common';
import { PaystackService } from './paystack.service.js';

describe('PaystackService', () => {
  const secret = 'sk_test_eventful_secret';
  const config = { getOrThrow: vi.fn().mockReturnValue(secret) };
  const service = new PaystackService(config as never);

  afterEach(() => vi.unstubAllGlobals());

  it('validates webhook signatures against the exact raw body', () => {
    const body = Buffer.from('{"event":"charge.success"}');
    const signature = createHmac('sha512', secret).update(body).digest('hex');

    expect(service.isValidSignature(body, signature)).toBe(true);
    expect(service.isValidSignature(body, undefined)).toBe(false);
    expect(service.isValidSignature(Buffer.from('{}'), signature)).toBe(false);
  });

  it('initializes checkout with the amount, reference, callback and metadata', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: true,
        data: {
          authorization_url: 'https://checkout.paystack.test/token',
          access_code: 'access-code',
          reference: 'purchase-ref',
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      service.initialize({
        email: 'ada@example.com',
        amountKobo: 120_000,
        reference: 'purchase-ref',
        callbackUrl: 'https://api.eventful.test/callback',
        metadata: { purchaseId: 'purchase-id' },
      }),
    ).resolves.toEqual({
      authorizationUrl: 'https://checkout.paystack.test/token',
      accessCode: 'access-code',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.paystack.co/transaction/initialize',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: `Bearer ${secret}` }),
        body: JSON.stringify({
          email: 'ada@example.com',
          amount: 120_000,
          reference: 'purchase-ref',
          callback_url: 'https://api.eventful.test/callback',
          metadata: { purchaseId: 'purchase-id' },
        }),
      }),
    );
  });

  it('encodes references for verification and maps provider failures to 502', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          status: true,
          data: {
            status: 'success',
            reference: 'ref/with spaces',
            amount: 120_000,
            currency: 'NGN',
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ status: false, message: 'Unauthorized' }),
      });
    vi.stubGlobal('fetch', fetchMock);

    await expect(service.verify('ref/with spaces')).resolves.toMatchObject({
      status: 'success',
      amount: 120_000,
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://api.paystack.co/transaction/verify/ref%2Fwith%20spaces',
    );
    await expect(service.verify('bad-reference')).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });
});
