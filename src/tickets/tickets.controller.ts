import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth } from '../common/decorators/auth.decorators.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { ResponseMessage } from '../common/decorators/response.decorators.js';
import type { AuthUser } from '../common/types/auth-user.js';
import { AttendeesQueryDto } from './dto/attendees-query.dto.js';
import { CheckInDto } from './dto/check-in.dto.js';
import { MyTicketsQueryDto } from './dto/my-tickets-query.dto.js';
import { TicketsService } from './tickets.service.js';

@ApiTags('Tickets')
@Controller()
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  // Fixed route BEFORE ':ticketId'
  @Get('tickets/me')
  @Auth('EVENTEE')
  @ApiOperation({ summary: 'My tickets (the events I can attend)' })
  @ResponseMessage('Your tickets retrieved')
  listMine(@CurrentUser() user: AuthUser, @Query() query: MyTicketsQueryDto) {
    return this.tickets.listMyTickets(user.sub, query);
  }

  @Get('tickets/:ticketId')
  @Auth('EVENTEE')
  @ApiOperation({ summary: 'One of my tickets, with its QR code image' })
  @ResponseMessage('Ticket retrieved')
  getOne(
    @CurrentUser() user: AuthUser,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
  ) {
    return this.tickets.getMine(user.sub, ticketId);
  }

  @Post('events/:eventId/check-in')
  @Auth('CREATOR')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Scan a ticket QR code at the door (opens 3h before start, closes at end)',
  })
  @ResponseMessage('Ticket verified, attendee checked in')
  checkIn(
    @CurrentUser() user: AuthUser,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: CheckInDto,
  ) {
    return this.tickets.checkIn(user.sub, eventId, dto);
  }

  @Get('events/:eventId/attendees')
  @Auth('CREATOR')
  @ApiOperation({
    summary: 'Who holds a ticket for my event, and who has checked in',
  })
  @ResponseMessage('Attendees retrieved')
  attendees(
    @CurrentUser() user: AuthUser,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query() query: AttendeesQueryDto,
  ) {
    return this.tickets.listAttendees(user.sub, eventId, query);
  }
}
