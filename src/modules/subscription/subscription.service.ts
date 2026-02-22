import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import {
  TIER_FEATURES,
  PRICING,
  SubscriptionTier,
  BillingCycle,
  getTierFeatures,
  formatPrice,
} from '../../config/subscription.config';

@Injectable()
export class SubscriptionService {
  constructor(private prisma: PrismaService) {}

  async getSubscription(userId: string) {
    const subscription = await this.prisma.subscription.findUnique({
      where: { userId },
      include: {
        invoices: {
          take: 10,
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!subscription) {
      // Return free tier info
      return {
        tier: 'FREE',
        status: 'ACTIVE',
        features: TIER_FEATURES.FREE,
        invoices: [],
      };
    }

    return {
      ...subscription,
      features: TIER_FEATURES[subscription.tier as SubscriptionTier],
    };
  }

  async getUsage(userId: string) {
    // Count events
    const eventCount = await this.prisma.event.count({
      where: {
        userId,
        status: { not: 'LOCKED' },
      },
    });

    // Get max participants across all events
    const eventsWithVotes = await this.prisma.event.findMany({
      where: { userId },
      select: {
        _count: {
          select: { votes: true },
        },
      },
    });

    const maxParticipants = Math.max(
      ...eventsWithVotes.map((e) => e._count.votes),
      0,
    );

    // Get tier limits
    const subscription = await this.prisma.subscription.findUnique({
      where: { userId },
    });

    const tier = (subscription?.tier ?? 'FREE') as SubscriptionTier;
    const features = getTierFeatures(tier);

    return {
      events: {
        current: eventCount,
        limit: features.maxEvents === -1 ? null : features.maxEvents,
      },
      participants: {
        max: maxParticipants,
        limit: features.maxParticipants,
      },
      tier,
    };
  }

  async checkout(
    userId: string,
    tier: 'PRO_PERSONAL' | 'PRO_TEAM' | 'PRO_BUSINESS',
    cycle: BillingCycle,
  ) {
    // Check if user already has active subscription
    const existingSub = await this.prisma.subscription.findUnique({
      where: { userId },
    });

    if (
      existingSub &&
      existingSub.status === 'ACTIVE' &&
      existingSub.tier !== 'FREE'
    ) {
      throw new BadRequestException({
        error: 'คุณมีการสมัครสมาชิกที่ใช้งานอยู่แล้ว',
        code: 'SUBSCRIPTION_EXISTS',
      });
    }

    const price = PRICING[tier][cycle];
    const baseUrl = process.env.FRONTEND_URL ?? 'http://localhost:3000';

    // TODO: Integrate with Stripe/Omise
    // For now, return mock checkout URL
    const checkoutUrl = `${baseUrl}/checkout?tier=${tier}&cycle=${cycle}&amount=${price}`;

    return {
      checkoutUrl,
      amount: price,
      currency: 'THB',
      tier,
      cycle,
    };
  }

  async activate(
    userId: string,
    tier: 'PRO_PERSONAL' | 'PRO_TEAM' | 'PRO_BUSINESS',
    cycle: BillingCycle,
    _paymentId?: string,
  ) {
    const now = new Date();
    const periodEnd = new Date();
    if (cycle === 'MONTHLY') {
      periodEnd.setMonth(periodEnd.getMonth() + 1);
    } else {
      periodEnd.setFullYear(periodEnd.getFullYear() + 1);
    }

    const subscription = await this.prisma.subscription.upsert({
      where: { userId },
      update: {
        tier,
        status: 'ACTIVE',
        billingCycle: cycle,
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: false,
        cancelledAt: null,
      },
      create: {
        userId,
        tier,
        status: 'ACTIVE',
        billingCycle: cycle,
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
      },
    });

    // Create invoice record
    const amount = PRICING[tier][cycle];
    await this.prisma.invoice.create({
      data: {
        subscriptionId: subscription.id,
        amount,
        currency: 'THB',
        status: 'PAID',
        paidAt: now,
      },
    });

    return {
      success: true,
      subscription: {
        ...subscription,
        features: TIER_FEATURES[tier],
      },
    };
  }

  async cancel(userId: string, immediately: boolean = false) {
    const subscription = await this.prisma.subscription.findUnique({
      where: { userId },
    });

    if (!subscription || subscription.tier === 'FREE') {
      throw new NotFoundException({ error: 'ไม่พบการสมัครสมาชิก' });
    }

    if (immediately) {
      // Cancel immediately
      const updated = await this.prisma.subscription.update({
        where: { userId },
        data: {
          status: 'CANCELLED',
          tier: 'FREE',
          cancelledAt: new Date(),
          currentPeriodEnd: new Date(),
        },
      });

      return {
        success: true,
        subscription: updated,
        message: 'ยกเลิกการสมัครสมาชิกเรียบร้อยแล้ว',
      };
    } else {
      // Cancel at period end
      const updated = await this.prisma.subscription.update({
        where: { userId },
        data: {
          cancelAtPeriodEnd: true,
          cancelledAt: new Date(),
        },
      });

      return {
        success: true,
        subscription: updated,
        message: `การสมัครสมาชิกจะสิ้นสุดในวันที่ ${subscription.currentPeriodEnd?.toLocaleDateString('th-TH')}`,
      };
    }
  }

  async reactivate(userId: string) {
    const subscription = await this.prisma.subscription.findUnique({
      where: { userId },
    });

    if (!subscription || !subscription.cancelAtPeriodEnd) {
      throw new BadRequestException({ error: 'ไม่สามารถเปิดใช้งานซ้ำได้' });
    }

    const updated = await this.prisma.subscription.update({
      where: { userId },
      data: {
        cancelAtPeriodEnd: false,
        cancelledAt: null,
      },
    });

    return {
      success: true,
      subscription: updated,
      message: 'เปิดใช้งานการสมัครสมาชิกซ้ำเรียบร้อยแล้ว',
    };
  }

  async getInvoices(userId: string) {
    const subscription = await this.prisma.subscription.findUnique({
      where: { userId },
      include: {
        invoices: {
          orderBy: { createdAt: 'desc' },
          take: 50,
        },
      },
    });

    if (!subscription) {
      return { invoices: [] };
    }

    return {
      invoices: subscription.invoices.map((invoice) => ({
        id: invoice.id,
        amount: invoice.amount,
        amountDisplay: formatPrice(invoice.amount),
        currency: invoice.currency,
        status: invoice.status,
        paidAt: invoice.paidAt,
        createdAt: invoice.createdAt,
      })),
    };
  }
}
