import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth } from '../common/decorators/auth.decorators.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { ResponseMessage } from '../common/decorators/response.decorators.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import type { AuthUser } from '../common/types/auth-user.js';
import { AnalyticsService } from './analytics.service.js';
import { PaymentsQueryDto } from './dto/payments-query.dto.js';

@ApiTags('Analytics')
@Controller('analytics')
@Auth('CREATOR')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('overview')
  @ApiOperation({
    summary:
      'All-time totals across all my events: tickets, buyers, scans, revenue',
  })
  @ResponseMessage('Overview retrieved')
  overview(@CurrentUser() user: AuthUser) {
    return this.analytics.overview(user.sub);
  }

  // Fixed route BEFORE 'events/:eventId'
  @Get('events')
  @ApiOperation({
    summary: 'Per-event breakdown (tickets, buyers, scans, revenue)',
  })
  @ResponseMessage('Event breakdown retrieved')
  breakdown(@CurrentUser() user: AuthUser, @Query() query: PaginationQueryDto) {
    return this.analytics.eventsBreakdown(user.sub, query);
  }

  @Get('events/:eventId')
  @ApiOperation({ summary: 'Detailed analytics for one of my events' })
  @ResponseMessage('Event analytics retrieved')
  eventDetail(
    @CurrentUser() user: AuthUser,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.analytics.eventDetail(user.sub, eventId);
  }

  @Get('payments')
  @ApiOperation({
    summary: 'Payment records for my events (filter by event and/or status)',
  })
  @ResponseMessage('Payments retrieved')
  payments(@CurrentUser() user: AuthUser, @Query() query: PaymentsQueryDto) {
    return this.analytics.payments(user.sub, query);
  }
}
