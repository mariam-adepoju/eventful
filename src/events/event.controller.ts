import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Logger,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth } from '../common/decorators/auth.decorators.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { ResponseMessage } from '../common/decorators/response.decorators.js';
import type { AuthUser } from '../common/types/auth-user.js';
import { CreateEventDto } from './dto/create-event.dto.js';
import { ListEventsQueryDto } from './dto/list-event-query.dto.js';
import { MyEventsQueryDto } from './dto/my-events-query.dto.js';
import { UpdateEventDto } from './dto/update-event.dto.js';
import { EventsService } from './event.service.js';
import { RemindersService } from '../reminders/reminders.service.js';

@ApiTags('Events')
@Controller('events')
export class EventsController {
  private readonly logger = new Logger(EventsController.name);

  constructor(
    private readonly events: EventsService,
    private readonly reminders: RemindersService,
  ) {}

  @Post()
  @Auth('CREATOR')
  @ApiOperation({ summary: 'Create an event (starts as DRAFT)' })
  @ResponseMessage('Event created')
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateEventDto) {
    const minutes = this.reminders.validateForNewEvent(
      dto.reminders,
      new Date(dto.startAt),
    );
    const event = await this.events.create(user.sub, dto);
    try {
      const reminders = await this.reminders.addForNewEvent(event.id, minutes);
      return { ...event, reminders };
    } catch (error) {
      try {
        await this.events.remove(user.sub, event.id);
      } catch (cleanupError) {
        this.logger.error(
          `Failed to remove event ${event.id} after saving reminders failed`,
          cleanupError instanceof Error ? cleanupError.stack : String(cleanupError),
        );
      }
      throw error;
    }
  }

  @Get()
  @ApiOperation({ summary: 'Browse published upcoming events (public)' })
  @ResponseMessage('Events retrieved')
  list(@Query() query: ListEventsQueryDto) {
    return this.events.listPublic(query);
  }

  @Get('my-events')
  @Auth('CREATOR')
  @ApiOperation({ summary: "List the creator's events (any status)" })
  @ResponseMessage('Your events retrieved')
  listMine(@CurrentUser() user: AuthUser, @Query() query: MyEventsQueryDto) {
    return this.events.listMine(user.sub, query);
  }

  @Get('my-events/:eventId')
  @Auth('CREATOR')
  @ApiOperation({ summary: "Get one of the creator's own events (any status)" })
  @ResponseMessage('Event retrieved')
  getMine(
    @CurrentUser() user: AuthUser,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.events.getMine(user.sub, eventId);
  }

  @Get('slug/:slug')
  @ApiOperation({ summary: 'Get a public event by its shareable slug' })
  @ResponseMessage('Event retrieved')
  getBySlug(@Param('slug') slug: string) {
    return this.events.getPublicBySlug(slug);
  }

  @Get(':eventId')
  @ApiOperation({ summary: 'Get a public event by id' })
  @ResponseMessage('Event retrieved')
  getOne(@Param('eventId', ParseUUIDPipe) eventId: string) {
    return this.events.getPublicById(eventId);
  }

  @Patch(':eventId/publish')
  @Auth('CREATOR')
  @ApiOperation({ summary: 'Publish a draft event' })
  @ResponseMessage('Event published')
  publish(
    @CurrentUser() user: AuthUser,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.events.publish(user.sub, eventId);
  }

  @Patch(':eventId/cancel')
  @Auth('CREATOR')
  @ApiOperation({ summary: 'Cancel an event' })
  @ResponseMessage('Event cancelled')
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.events.cancel(user.sub, eventId);
  }

  @Patch(':eventId')
  @Auth('CREATOR')
  @ApiOperation({ summary: 'Edit an event you own' })
  @ResponseMessage('Event updated')
  update(
    @CurrentUser() user: AuthUser,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: UpdateEventDto,
  ) {
    return this.events.update(user.sub, eventId, dto);
  }

  @Delete(':eventId')
  @Auth('CREATOR')
  @HttpCode(200)
  @ApiOperation({ summary: 'Delete a draft event' })
  @ResponseMessage('Event deleted')
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    await this.events.remove(user.sub, eventId);
    return null;
  }
}
