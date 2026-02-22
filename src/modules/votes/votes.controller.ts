import {
  Controller,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { VotesService } from './votes.service';
import { VoteToken } from '../../common/decorators';
import { ZodValidationPipe, ZodParamsValidationPipe } from '../../common/pipes';
import { createVoteSchema, updateVoteSchema } from '../../common/validations';

// Param validation schemas
const eventIdSchema = z.object({
  eventId: z.string(),
});

const voteIdSchema = z.object({
  voteId: z.string(),
});

@Controller('votes')
export class VotesController {
  constructor(private readonly votesService: VotesService) {}

  @Post('events/:eventId/votes')
  @Throttle({ short: { limit: 20, ttl: 60000 } })
  async create(
    @Param(new ZodParamsValidationPipe(eventIdSchema))
    params: { eventId: string },
    @Body(new ZodValidationPipe(createVoteSchema))
    body: {
      name: string;
      answers: { dateOptionId: string; value: string }[];
    },
  ) {
    return this.votesService.create(params.eventId, body);
  }

  @Patch(':voteId')
  @Throttle({ short: { limit: 20, ttl: 60000 } })
  async update(
    @Param(new ZodParamsValidationPipe(voteIdSchema))
    params: { voteId: string },
    @Body(new ZodValidationPipe(updateVoteSchema))
    body: {
      name?: string;
      answers?: { dateOptionId: string; value: string }[];
    },
    @VoteToken() voteToken: string | null,
  ) {
    if (!voteToken) {
      return {
        error: 'ต้องระบุรหัสโหวต (voteToken) ใน header',
        code: 'MISSING_VOTE_TOKEN',
      };
    }

    return this.votesService.update(params.voteId, body, voteToken);
  }

  @Delete(':voteId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ short: { limit: 20, ttl: 60000 } })
  async delete(
    @Param(new ZodParamsValidationPipe(voteIdSchema))
    params: { voteId: string },
    @VoteToken() voteToken: string | null,
  ) {
    if (!voteToken) {
      return {
        error: 'ต้องระบุรหัสโหวต (voteToken) ใน header',
        code: 'MISSING_VOTE_TOKEN',
      };
    }

    await this.votesService.delete(params.voteId, voteToken);
    return;
  }
}
