import { SharingService } from './sharing.service.js';

describe('SharingService', () => {
  const events = { getPublicBySlug: vi.fn() };
  const config = { get: vi.fn() };
  const service = new SharingService(events as never, config as never);
  const event = {
    title: 'Community Concert',
    slug: 'community-concert',
    description: 'An evening of music.',
    startAt: new Date('2027-01-01T18:00:00Z'),
    endAt: new Date('2027-01-01T20:00:00Z'),
    timezone: 'Africa/Lagos',
    price: 0,
    currency: 'NGN',
    venue: 'Main Hall',
    address: null,
    onlineUrl: null,
    imageUrl: null,
    status: 'PUBLISHED' as const,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    events.getPublicBySlug.mockResolvedValue(event);
  });

  it('uses APP_URL to produce canonical share links', async () => {
    config.get.mockReturnValue('https://api.eventful.test/');

    const result = await service.getLinks(event.slug, 'http://internal-host');

    expect(result.url).toBe(
      'https://api.eventful.test/api/v1/share/community-concert',
    );
    expect(result.links.whatsapp).toContain(encodeURIComponent(result.url));
  });

  it('falls back to the request origin and renders a share page', async () => {
    config.get.mockReturnValue(undefined);

    const html = await service.getPage(
      'concert / Lagos',
      'https://public.test/',
    );

    expect(html).toContain('og:title');
    expect(html).toContain('Community Concert');
    expect(html).toContain(
      'https://public.test/api/v1/share/concert%20%2F%20Lagos',
    );
    expect(html).toContain('api/v1/events/slug/concert%20%2F%20Lagos');
  });
});
