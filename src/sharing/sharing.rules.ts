import { escapeHtml } from '../common/utils/html.js';
import type { Event } from '../database/schema.js';
import { PREVIEW_DESCRIPTION_LENGTH, SITE_NAME } from './sharing.constants.js';

export function formatWhen(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-NG', {
      dateStyle: 'full',
      timeStyle: 'short',
      timeZone,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

/** Price is stored in kobo. */
export function formatPrice(kobo: number, currency: string): string {
  if (kobo === 0) return 'Free';
  const amount = kobo / 100;
  const text = amount.toLocaleString('en-NG', {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  });
  return currency === 'NGN' ? `₦${text}` : `${text} ${currency}`;
}

export function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

/** Only real http(s) URLs may become og:image. */
export function safeImageUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

export function eventStatusLabel(
  event: Pick<Event, 'status' | 'endAt'>,
  now = new Date(),
): string | null {
  if (event.status === 'CANCELLED') return 'This event has been cancelled';
  if (event.endAt.getTime() <= now.getTime()) return 'This event has ended';
  return null;
}

export function buildShareText(event: Event): string {
  const where = event.venue ?? (event.onlineUrl ? 'Online' : '');
  const parts = [
    event.title,
    formatWhen(event.startAt, event.timezone),
    where,
    formatPrice(event.price, event.currency),
  ];
  return parts.filter(Boolean).join(' | ');
}

export interface ShareLinks {
  x: string;
  facebook: string;
  whatsapp: string;
  linkedin: string;
  telegram: string;
  reddit: string;
  email: string;
}

/** Each network has a "share intent" URL that opens its compose box, pre-filled. */
export function buildShareLinks(input: {
  url: string;
  title: string;
  text: string;
}): ShareLinks {
  const url = encodeURIComponent(input.url);
  const text = encodeURIComponent(input.text);
  const title = encodeURIComponent(input.title);
  return {
    x: `https://x.com/intent/tweet?text=${text}&url=${url}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${url}`,
    whatsapp: `https://wa.me/?text=${encodeURIComponent(`${input.text} ${input.url}`)}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${url}`,
    telegram: `https://t.me/share/url?url=${url}&text=${text}`,
    reddit: `https://www.reddit.com/submit?url=${url}&title=${title}`,
    email: `mailto:?subject=${title}&body=${encodeURIComponent(`${input.text}\n\n${input.url}`)}`,
  };
}

const NETWORK_LABELS: Record<keyof ShareLinks, string> = {
  x: 'X',
  facebook: 'Facebook',
  whatsapp: 'WhatsApp',
  linkedin: 'LinkedIn',
  telegram: 'Telegram',
  reddit: 'Reddit',
  email: 'Email',
};

/** Standalone HTML page. Its <meta> tags make the preview card. Everything a creator wrote is escaped; no JavaScript. */
export function renderSharePage(input: {
  event: Event;
  pageUrl: string;
  apiUrl: string;
  links: ShareLinks;
  now?: Date;
}): string {
  const { event, pageUrl, apiUrl, links } = input;
  const e = escapeHtml;
  const image = safeImageUrl(event.imageUrl);
  const description = truncate(
    `${formatWhen(event.startAt, event.timezone)}. ${event.description}`,
    PREVIEW_DESCRIPTION_LENGTH,
  );
  const banner = eventStatusLabel(event, input.now);
  const where = event.venue
    ? `${event.venue}${event.address ? `, ${event.address}` : ''}`
    : event.onlineUrl
      ? 'Online event'
      : '';

  const meta = [
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${e(SITE_NAME)}">`,
    `<meta property="og:title" content="${e(event.title)}">`,
    `<meta property="og:description" content="${e(description)}">`,
    `<meta property="og:url" content="${e(pageUrl)}">`,
    image ? `<meta property="og:image" content="${e(image)}">` : '',
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">`,
    `<meta name="twitter:title" content="${e(event.title)}">`,
    `<meta name="twitter:description" content="${e(description)}">`,
    image ? `<meta name="twitter:image" content="${e(image)}">` : '',
  ].filter(Boolean);

  const shareButtons = (Object.keys(NETWORK_LABELS) as (keyof ShareLinks)[])
    .map(
      (k) =>
        `<a href="${e(links[k])}" target="_blank" rel="noopener noreferrer">${NETWORK_LABELS[k]}</a>`,
    )
    .join('\n      ');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(event.title)} | ${e(SITE_NAME)}</title>
<meta name="description" content="${e(description)}">
<link rel="canonical" href="${e(pageUrl)}">
${meta.join('\n')}
<style>
  body{font-family:system-ui,sans-serif;max-width:640px;margin:2rem auto;padding:0 1rem;color:#1a1a1a;line-height:1.5}
  img{max-width:100%;border-radius:8px}
  .banner{background:#fde8e8;color:#9b1c1c;padding:.6rem 1rem;border-radius:6px;font-weight:600}
  .facts{color:#444}
  .share a{display:inline-block;margin:.25rem .25rem 0 0;padding:.4rem .8rem;border:1px solid #ccc;border-radius:999px;text-decoration:none;color:#1a1a1a}
  .desc{white-space:pre-wrap}
</style>
</head>
<body>
  <p><strong>${e(SITE_NAME)}</strong></p>
  ${image ? `<img src="${e(image)}" alt="">` : ''}
  <h1>${e(event.title)}</h1>
  ${banner ? `<p class="banner">${e(banner)}</p>` : ''}
  <p class="facts">${e(formatWhen(event.startAt, event.timezone))}${where ? `<br>${e(where)}` : ''}<br>${e(formatPrice(event.price, event.currency))}</p>
  <p class="desc">${e(event.description)}</p>
  <h2>Share this event</h2>
  <p class="share">
      ${shareButtons}
  </p>
  <p><small><a href="${e(apiUrl)}">Event data (JSON)</a></small></p>
</body>
</html>`;
}
