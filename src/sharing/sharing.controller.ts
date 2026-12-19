import { Controller, Get, Header, Param, Req } from '@nestjs/common';
import { ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  ResponseMessage,
  SkipResponseWrap,
} from '../common/decorators/response.decorators.js';
import { SharingService } from './sharing.service.js';

const requestBase = (req: Request) => `${req.protocol}://${req.get('host')}`;

@ApiTags('Sharing')
@Controller('share')
export class SharingController {
  constructor(private readonly sharing: SharingService) {}

  @Get(':slug/links')
  @ApiOperation({
    summary:
      'Share links (X, Facebook, WhatsApp, LinkedIn, Telegram, Reddit, email) for an event',
  })
  @ResponseMessage('Share links generated')
  links(@Param('slug') slug: string, @Req() req: Request) {
    return this.sharing.getLinks(slug, requestBase(req));
  }

  @Get(':slug')
  @SkipResponseWrap()
  @ApiProduces('text/html')
  @ApiOperation({
    summary:
      'Shareable event page with Open Graph / Twitter card tags (paste this link anywhere)',
  })
  @Header('Content-Type', 'text/html; charset=utf-8')
  // Helmet's default CSP would block remote images; this page runs no scripts.
  @Header(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; img-src https: http:; base-uri 'none'; form-action 'none'",
  )
  @Header('Cache-Control', 'public, max-age=60')
  page(@Param('slug') slug: string, @Req() req: Request) {
    return this.sharing.getPage(slug, requestBase(req));
  }
}
