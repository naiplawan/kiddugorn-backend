import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { SubscriptionService } from './subscription.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators';
import { ZodValidationPipe } from '../../common/pipes';

// Validation schemas
const checkoutSchema = z.object({
  tier: z.enum(['PRO_PERSONAL', 'PRO_TEAM', 'PRO_BUSINESS']),
  cycle: z.enum(['MONTHLY', 'YEARLY']),
  successUrl: z.string().url().optional(),
  cancelUrl: z.string().url().optional(),
});

const activateSchema = z.object({
  tier: z.enum(['PRO_PERSONAL', 'PRO_TEAM', 'PRO_BUSINESS']),
  cycle: z.enum(['MONTHLY', 'YEARLY']),
  paymentId: z.string().optional(),
});

const cancelSchema = z.object({
  immediately: z.boolean().optional().default(false),
});

@Controller('subscription')
@UseGuards(JwtAuthGuard)
export class SubscriptionController {
  constructor(private readonly subscriptionService: SubscriptionService) {}

  @Get()
  async getSubscription(@CurrentUser('userId') userId: string) {
    return this.subscriptionService.getSubscription(userId);
  }

  @Get('usage')
  async getUsage(@CurrentUser('userId') userId: string) {
    return this.subscriptionService.getUsage(userId);
  }

  @Post('checkout')
  async checkout(
    @Body(new ZodValidationPipe(checkoutSchema))
    body: {
      tier: 'PRO_PERSONAL' | 'PRO_TEAM' | 'PRO_BUSINESS';
      cycle: 'MONTHLY' | 'YEARLY';
    },
    @CurrentUser('userId') userId: string,
  ) {
    return this.subscriptionService.checkout(userId, body.tier, body.cycle);
  }

  @Post('activate')
  async activate(
    @Body(new ZodValidationPipe(activateSchema))
    body: {
      tier: 'PRO_PERSONAL' | 'PRO_TEAM' | 'PRO_BUSINESS';
      cycle: 'MONTHLY' | 'YEARLY';
      paymentId?: string;
    },
    @CurrentUser('userId') userId: string,
  ) {
    return this.subscriptionService.activate(
      userId,
      body.tier,
      body.cycle,
      body.paymentId,
    );
  }

  @Post('cancel')
  async cancel(
    @Body(new ZodValidationPipe(cancelSchema))
    body: { immediately?: boolean },
    @CurrentUser('userId') userId: string,
  ) {
    return this.subscriptionService.cancel(userId, body.immediately);
  }

  @Post('reactivate')
  async reactivate(@CurrentUser('userId') userId: string) {
    return this.subscriptionService.reactivate(userId);
  }

  @Get('invoices')
  async getInvoices(@CurrentUser('userId') userId: string) {
    return this.subscriptionService.getInvoices(userId);
  }
}
