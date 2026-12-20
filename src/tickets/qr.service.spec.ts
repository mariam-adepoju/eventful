import { QrService } from './qr.service.js';

describe('QrService', () => {
  const config = { getOrThrow: vi.fn().mockReturnValue('test-signing-secret') };
  const service = new QrService(config as never);

  it('creates a verifiable QR code and renders it as a data URL', async () => {
    const code = service.createCode('ticket-id');
    expect(service.verifyCode(code)).toBe('ticket-id');
    await expect(service.toImage(code)).resolves.toMatch(
      /^data:image\/png;base64,/,
    );
  });

  it('rejects malformed and tampered codes', () => {
    const valid = service.createCode('ticket-id');
    const [, signature] = valid.split('.');

    expect(service.verifyCode('')).toBeNull();
    expect(service.verifyCode('no-signature')).toBeNull();
    expect(service.verifyCode(`other-ticket.${signature}`)).toBeNull();
    expect(
      service.verifyCode(`ticket-id.${'A'.repeat(signature!.length)}`),
    ).toBeNull();
  });
});
