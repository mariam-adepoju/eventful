import { EmailSendError, EmailService } from './email.service.js';

describe('EmailService', () => {
  const config = { get: vi.fn() };
  const service = new EmailService(config as never);
  const email = {
    to: 'ada@example.com',
    subject: 'Your event is tomorrow',
    html: '<p>See you soon</p>',
    text: 'See you soon',
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('skips delivery when no provider key is configured', async () => {
    config.get.mockReturnValue(undefined);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(service.send(email)).resolves.toBe('SKIPPED');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(service.isLive).toBe(false);
  });

  it('sends the message through Resend with the configured sender', async () => {
    config.get.mockImplementation((key: string) =>
      key === 'RESEND_API_KEY' ? 'resend-test-key' : 'Eventful <mail@test.dev>',
    );
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);

    await expect(service.send(email)).resolves.toBe('SENT');
    expect(service.isLive).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.resend.com/emails',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer resend-test-key',
        }),
        body: JSON.stringify({
          from: 'Eventful <mail@test.dev>',
          to: ['ada@example.com'],
          subject: email.subject,
          html: email.html,
          text: email.text,
        }),
      }),
    );
  });

  it('marks provider throttling and server errors retryable, but other client errors permanent', async () => {
    config.get.mockImplementation((key: string) =>
      key === 'RESEND_API_KEY' ? 'resend-test-key' : undefined,
    );
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        json: async () => ({ message: 'Too many requests' }),
      }),
    );
    await expect(service.send(email)).rejects.toMatchObject({
      retryable: true,
    } satisfies Partial<EmailSendError>);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({ message: 'Invalid recipient' }),
      }),
    );
    await expect(service.send(email)).rejects.toMatchObject({
      retryable: false,
    } satisfies Partial<EmailSendError>);
  });
});
