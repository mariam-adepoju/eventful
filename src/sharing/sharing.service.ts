import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventsService } from '../events/event.service.js';
import { API_PREFIX } from './sharing.constants.js';
import {
  buildShareLinks,
  buildShareText,
  renderSharePage,
} from './sharing.rules.js';

@Injectable()
export class SharingService {
  constructor(
    private readonly events: EventsService,
    private readonly config: ConfigService,
  ) {}

  async getLinks(slug: string, fallbackBase: string) {
    const event = await this.events.getPublicBySlug(slug); // 404 for drafts and unknown slugs
    const url = this.pageUrl(slug, fallbackBase);
    const text = buildShareText(event);
    return {
      url,
      title: event.title,
      text,
      links: buildShareLinks({ url, title: event.title, text }),
    };
  }

  async getPage(slug: string, fallbackBase: string): Promise<string> {
    const event = await this.events.getPublicBySlug(slug);
    const base = this.baseUrl(fallbackBase);
    const pageUrl = this.pageUrl(slug, fallbackBase);
    return renderSharePage({
      event,
      pageUrl,
      apiUrl: `${base}/${API_PREFIX}/events/slug/${encodeURIComponent(slug)}`,
      links: buildShareLinks({
        url: pageUrl,
        title: event.title,
        text: buildShareText(event),
      }),
    });
  }

  /** APP_URL is this API's public address; the request's own host is only a fallback. */
  private baseUrl(fallbackBase: string): string {
    return (this.config.get<string>('APP_URL') || fallbackBase).replace(
      /\/+$/,
      '',
    );
  }
  private pageUrl(slug: string, fallbackBase: string): string {
    return `${this.baseUrl(fallbackBase)}/${API_PREFIX}/share/${encodeURIComponent(slug)}`;
  }
}
