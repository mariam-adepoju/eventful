import { describe, expect, it } from 'vitest';
import type { Event } from '../database/schema.js';
import {
  buildShareLinks,
  buildShareText,
  eventStatusLabel,
  formatPrice,
  renderSharePage,
  safeImageUrl,
  truncate,
} from './sharing.rules.js';

const future = (hours: number) => new Date(Date.now() + hours * 60 * 60_000);

const makeEvent = (overrides: Partial<Event> = {}): Event => ({
  id: 'e1',
  creatorId: 'c1',
  title: 'Jazz Night',
  slug: 'jazz-night-abc123',
  description: 'Live jazz & more',
  category: 'CONCERT',
  venue: 'Eko Hotel',
  address: 'Victoria Island',
  onlineUrl: null,
  imageUrl: null,
  startAt: future(48),
  endAt: future(52),
  timezone: 'Africa/Lagos',
  price: 500_000,
  currency: 'NGN',
  capacity: 10,
  ticketsSold: 0,
  status: 'PUBLISHED',
  publishedAt: null,
  cancelledAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
});

const links = buildShareLinks({
  url: 'https://eventful.example/api/v1/share/jazz-night',
  title: 'Jazz Night',
  text: 'Jazz Night event',
});

describe('sharing formatting', () => {
  it('formats kobo as naira and zero as free', () => {
    expect(formatPrice(500_000, 'NGN')).toBe('₦5,000');
    expect(formatPrice(150_050, 'NGN')).toBe('₦1,500.50');
    expect(formatPrice(0, 'NGN')).toBe('Free');
  });

  it('collapses whitespace and truncates long descriptions', () => {
    expect(truncate('a  b\n\nc', 50)).toBe('a b c');
    expect(truncate('x'.repeat(300), 200)).toHaveLength(200);
  });

  it('only accepts HTTP(S) image URLs', () => {
    expect(safeImageUrl('https://cdn.test/a.png')).toBe(
      'https://cdn.test/a.png',
    );
    expect(safeImageUrl('javascript:alert(1)')).toBeNull();
    expect(safeImageUrl('data:text/html,<script>')).toBeNull();
    expect(safeImageUrl('not a url')).toBeNull();
    expect(safeImageUrl(null)).toBeNull();
  });

  it('labels cancelled and ended events', () => {
    expect(
      eventStatusLabel({ status: 'CANCELLED', endAt: future(5) }),
    ).toContain('cancelled');
    expect(
      eventStatusLabel({ status: 'PUBLISHED', endAt: future(-1) }),
    ).toContain('ended');
    expect(
      eventStatusLabel({ status: 'PUBLISHED', endAt: future(5) }),
    ).toBeNull();
  });

  it('builds share text with the event title, place, and price', () => {
    const text = buildShareText(makeEvent());
    expect(text).toContain('Jazz Night');
    expect(text).toContain('Eko Hotel');
    expect(text).toContain('₦5,000');
  });
});

describe('buildShareLinks', () => {
  it('creates encoded links for supported platforms', () => {
    const result = buildShareLinks({
      url: 'https://x.test/a?b=1&c=2',
      title: 'A & B',
      text: 'Go! #fun',
    });

    expect(result.x).toBe(
      'https://x.com/intent/tweet?text=Go!%20%23fun&url=https%3A%2F%2Fx.test%2Fa%3Fb%3D1%26c%3D2',
    );
    expect(result.facebook).toBe(
      'https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fx.test%2Fa%3Fb%3D1%26c%3D2',
    );
    expect(decodeURIComponent(result.whatsapp.split('text=')[1]!)).toBe(
      'Go! #fun https://x.test/a?b=1&c=2',
    );
    expect(result.linkedin).toContain(
      'share-offsite/?url=https%3A%2F%2Fx.test',
    );
    expect(result.telegram).toContain('t.me/share/url?url=');
    expect(result.reddit).toContain('title=A%20%26%20B');
    expect(result.email.startsWith('mailto:?subject=A%20%26%20B&body=')).toBe(
      true,
    );
  });
});

describe('renderSharePage', () => {
  const render = (event: Event) =>
    renderSharePage({
      event,
      pageUrl: 'https://eventful.example/api/v1/share/jazz-night',
      apiUrl: 'https://eventful.example/api/v1/events/slug/jazz-night',
      links,
    });

  it('includes Open Graph and Twitter metadata', () => {
    const html = render(makeEvent({ imageUrl: 'https://cdn.test/a.png' }));
    expect(html).toContain('<meta property="og:title" content="Jazz Night">');
    expect(html).toContain(
      '<meta property="og:image" content="https://cdn.test/a.png">',
    );
    expect(html).toContain(
      '<meta name="twitter:card" content="summary_large_image">',
    );
  });

  it('uses the summary card when there is no image', () => {
    const html = render(makeEvent());
    expect(html).toContain('content="summary"');
    expect(html).not.toContain('og:image');
  });

  it('escapes creator-provided content', () => {
    const html = render(
      makeEvent({
        title: '<script>alert(1)</script>',
        description: '"><img src=x onerror=alert(2)>',
        venue: '<b>venue</b>',
      }),
    );
    expect(html).not.toContain('<script>alert(1)');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<b>venue</b>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('omits unsafe image URLs', () => {
    expect(
      render(makeEvent({ imageUrl: 'javascript:alert(1)' })),
    ).not.toContain('javascript:');
  });

  it('shows a banner for cancelled events', () => {
    expect(render(makeEvent({ status: 'CANCELLED' }))).toContain(
      'This event has been cancelled',
    );
  });
});
