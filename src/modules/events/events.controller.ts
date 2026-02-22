import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { EventsService } from './events.service';
import { OptionalAuthGuard } from '../../common/guards/optional-auth.guard';
import { CurrentUser, OrganizerKey } from '../../common/decorators';
import { JwtPayload } from '../../common/interfaces/jwt-payload.interface';
import { ZodValidationPipe, ZodParamsValidationPipe } from '../../common/pipes';
import {
  createEventSchema,
  updateEventSchema,
  fixDateSchema,
  lockEventSchema,
} from '../../common/validations';

// Param validation schema
const eventIdSchema = z.object({
  eventId: z.string(),
});

// Query validation for pagination
const paginationSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(50),
});

@Controller('events')
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Post()
  @UseGuards(OptionalAuthGuard)
  @Throttle({ short: { limit: 20, ttl: 60000 } })
  async create(
    @Body(new ZodValidationPipe(createEventSchema))
    body: {
      title: string;
      description?: string;
      deadline?: string | null;
      creatorName?: string;
      creatorEmail?: string | null;
      location?: string;
      dateOptions: { label: string }[];
    },
    @CurrentUser() user?: JwtPayload,
  ) {
    return this.eventsService.create(body, user);
  }

  @Get(':eventId')
  async findOne(
    @Param(new ZodParamsValidationPipe(eventIdSchema))
    params: { eventId: string },
    @OrganizerKey() organizerKey: string | null,
  ) {
    return this.eventsService.findOne(params.eventId, organizerKey);
  }

  @Get(':eventId/votes')
  async getVotes(
    @Param(new ZodParamsValidationPipe(eventIdSchema))
    params: { eventId: string },
    @Query(new ZodParamsValidationPipe(paginationSchema))
    query: { page: number; limit: number },
  ) {
    return this.eventsService.getVotes(params.eventId, query.page, query.limit);
  }

  @Patch(':eventId')
  @UseGuards(OptionalAuthGuard)
  @Throttle({ short: { limit: 20, ttl: 60000 } })
  async update(
    @Param(new ZodParamsValidationPipe(eventIdSchema))
    params: { eventId: string },
    @Body(new ZodValidationPipe(updateEventSchema))
    body: {
      title?: string;
      description?: string;
      deadline?: string | null;
      location?: string;
    },
    @OrganizerKey() organizerKey: string | null,
    @CurrentUser('userId') userId?: string,
  ) {
    return this.eventsService.update(params.eventId, body, organizerKey, userId);
  }

  @Delete(':eventId')
  @UseGuards(OptionalAuthGuard)
  @Throttle({ short: { limit: 20, ttl: 60000 } })
  async delete(
    @Param(new ZodParamsValidationPipe(eventIdSchema))
    params: { eventId: string },
    @OrganizerKey() organizerKey: string | null,
    @CurrentUser('userId') userId?: string,
  ) {
    await this.eventsService.delete(params.eventId, organizerKey, userId);
    return;
  }

  @Patch(':eventId/fix')
  @UseGuards(OptionalAuthGuard)
  @Throttle({ short: { limit: 20, ttl: 60000 } })
  async fixDate(
    @Param(new ZodParamsValidationPipe(eventIdSchema))
    params: { eventId: string },
    @Body(new ZodValidationPipe(fixDateSchema))
    body: { fixedDateIds: string[] },
    @OrganizerKey() organizerKey: string | null,
    @CurrentUser('userId') userId?: string,
  ) {
    return this.eventsService.fixDate(
      params.eventId,
      body.fixedDateIds,
      organizerKey,
      userId,
    );
  }

  @Patch(':eventId/lock')
  @UseGuards(OptionalAuthGuard)
  @Throttle({ short: { limit: 20, ttl: 60000 } })
  async lock(
    @Param(new ZodParamsValidationPipe(eventIdSchema))
    params: { eventId: string },
    @Body(new ZodValidationPipe(lockEventSchema))
    body: { locked: boolean },
    @OrganizerKey() organizerKey: string | null,
    @CurrentUser('userId') userId?: string,
  ) {
    return this.eventsService.lock(
      params.eventId,
      body.locked,
      organizerKey,
      userId,
    );
  }
}
