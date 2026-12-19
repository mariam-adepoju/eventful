import {
  Body,
  Controller,
  Delete,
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
import { AddEventRemindersDto } from './dto/add-event-reminders.dto.js';
import { MyRemindersQueryDto } from './dto/my-reminders-query.dto.js';
import { ReminderOffsetDto } from './dto/reminder-offset.dto.js';
import { RemindersService } from './reminders.service.js';

@ApiTags('Reminders')
@Controller()
export class RemindersController {
  constructor(private readonly reminders: RemindersService) {}

  // ----- creator: reminders sent to everyone holding a ticket -----

  @Post('events/:eventId/reminders')
  @Auth('CREATOR')
  @ApiOperation({
    summary: 'Add reminders for ticket holders, e.g. 1 week and 1 day before',
  })
  @ResponseMessage('Reminders added')
  add(
    @CurrentUser() user: AuthUser,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: AddEventRemindersDto,
  ) {
    return this.reminders.addForEvent(user.sub, eventId, dto);
  }

  @Get('events/:eventId/reminders')
  @Auth('CREATOR')
  @ApiOperation({ summary: "List an event's reminders" })
  @ResponseMessage('Reminders retrieved')
  list(
    @CurrentUser() user: AuthUser,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.reminders.listForEvent(user.sub, eventId);
  }

  @Delete('events/:eventId/reminders/:reminderId')
  @Auth('CREATOR')
  @HttpCode(200)
  @ApiOperation({ summary: 'Remove one reminder' })
  @ResponseMessage('Reminder removed')
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('reminderId', ParseUUIDPipe) reminderId: string,
  ) {
    await this.reminders.removeForEvent(user.sub, eventId, reminderId);
    return null;
  }

  // ----- anyone logged in: my own reminders -----

  @Post('events/:eventId/my-reminders')
  @Auth()
  @ApiOperation({
    summary:
      'Remind me before an event, any time from 5 minutes to 30 days before',
  })
  @ResponseMessage('Reminder set')
  addMine(
    @CurrentUser() user: AuthUser,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: ReminderOffsetDto,
  ) {
    return this.reminders.addMine(user.sub, eventId, dto);
  }

  // Fixed route 'reminders/me' before any ':id' route
  @Get('reminders/me')
  @Auth()
  @ApiOperation({ summary: 'My reminders' })
  @ResponseMessage('Your reminders retrieved')
  listMine(@CurrentUser() user: AuthUser, @Query() query: MyRemindersQueryDto) {
    return this.reminders.listMine(user.sub, query);
  }

  @Delete('reminders/me/:reminderId')
  @Auth()
  @HttpCode(200)
  @ApiOperation({ summary: 'Remove one of my reminders' })
  @ResponseMessage('Reminder removed')
  async removeMine(
    @CurrentUser() user: AuthUser,
    @Param('reminderId', ParseUUIDPipe) reminderId: string,
  ) {
    await this.reminders.removeMine(user.sub, reminderId);
    return null;
  }
}
