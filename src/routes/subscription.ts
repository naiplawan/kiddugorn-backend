import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { prisma } from '../lib/prisma'
import { requireAuth } from '../middleware/auth'
import { TIER_FEATURES, PRICING, getTierFeatures, formatPrice } from '../config/subscription'

const router = Router()

// All subscription endpoints require authentication
router.use(requireAuth)

// GET /api/subscription - Get subscription details
router.get('/', async (req: Request, res: Response) => {
  try {
    const subscription = await prisma.subscription.findUnique({
      where: { userId: req.user!.userId },
      include: {
        invoices: {
          take: 10,
          orderBy: { createdAt: 'desc' },
        },
      },
    })

    if (!subscription) {
      // Return free tier info
      res.json({
        tier: 'FREE',
        status: 'ACTIVE',
        features: TIER_FEATURES.FREE,
        invoices: [],
      })
      return
    }

    res.json({
      ...subscription,
      features: TIER_FEATURES[subscription.tier as keyof typeof TIER_FEATURES],
    })
  } catch (error) {
    console.error('Get subscription error:', error)
    res.status(500).json({ error: 'เกิดข้อผิดพลาดในระบบ' })
  }
})

// GET /api/subscription/usage - Get usage statistics
router.get('/usage', async (req: Request, res: Response) => {
  try {
    const userId = req.user!.userId

    // Count events
    const eventCount = await prisma.event.count({
      where: {
        userId,
        status: { not: 'LOCKED' },
      },
    })

    // Get max participants across all events
    const eventsWithVotes = await prisma.event.findMany({
      where: { userId },
      select: {
        _count: {
          select: { votes: true },
        },
      },
    })

    const maxParticipants = Math.max(
      ...eventsWithVotes.map((e) => e._count.votes),
      0
    )

    // Get tier limits
    const subscription = await prisma.subscription.findUnique({
      where: { userId },
    })

    const tier = subscription?.tier || 'FREE'
    const features = getTierFeatures(tier as any)

    res.json({
      events: {
        current: eventCount,
        limit: features.maxEvents === -1 ? null : features.maxEvents,
      },
      participants: {
        max: maxParticipants,
        limit: features.maxParticipants,
      },
      tier,
    })
  } catch (error) {
    console.error('Get usage error:', error)
    res.status(500).json({ error: 'เกิดข้อผิดพลาดในระบบ' })
  }
})

// POST /api/subscription/checkout - Create checkout session
const checkoutSchema = z.object({
  tier: z.enum(['PRO_PERSONAL', 'PRO_TEAM', 'PRO_BUSINESS']),
  cycle: z.enum(['MONTHLY', 'YEARLY']),
  successUrl: z.string().url().optional(),
  cancelUrl: z.string().url().optional(),
})

router.post('/checkout', async (req: Request, res: Response) => {
  try {
    const { tier, cycle } = checkoutSchema.parse(req.body)
    const userId = req.user!.userId

    // Check if user already has active subscription
    const existingSub = await prisma.subscription.findUnique({
      where: { userId },
    })

    if (existingSub && existingSub.status === 'ACTIVE' && existingSub.tier !== 'FREE') {
      res.status(400).json({
        error: 'คุณมีการสมัครสมาชิกที่ใช้งานอยู่แล้ว',
        code: 'SUBSCRIPTION_EXISTS',
      })
      return
    }

    const price = PRICING[tier][cycle]
    const baseUrl = process.env.FRONTEND_URL || 'http://localhost:3000'

    // TODO: Integrate with Stripe/Omise
    // For now, return mock checkout URL
    const checkoutUrl = `${baseUrl}/checkout?tier=${tier}&cycle=${cycle}&amount=${price}`

    res.json({
      checkoutUrl,
      amount: price,
      currency: 'THB',
      tier,
      cycle,
    })
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({
        error: error.errors[0]?.message ?? 'Validation error',
        code: 'VALIDATION_ERROR',
      })
      return
    }
    console.error('Checkout error:', error)
    res.status(500).json({ error: 'เกิดข้อผิดพลาดในระบบ' })
  }
})

// POST /api/subscription/activate - Activate subscription (after payment)
const activateSchema = z.object({
  tier: z.enum(['PRO_PERSONAL', 'PRO_TEAM', 'PRO_BUSINESS']),
  cycle: z.enum(['MONTHLY', 'YEARLY']),
  paymentId: z.string().optional(),
})

router.post('/activate', async (req: Request, res: Response) => {
  try {
    const { tier, cycle } = activateSchema.parse(req.body)
    const userId = req.user!.userId

    const now = new Date()
    const periodEnd = new Date()
    if (cycle === 'MONTHLY') {
      periodEnd.setMonth(periodEnd.getMonth() + 1)
    } else {
      periodEnd.setFullYear(periodEnd.getFullYear() + 1)
    }

    const subscription = await prisma.subscription.upsert({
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
    })

    // Create invoice record
    const amount = PRICING[tier][cycle]
    await prisma.invoice.create({
      data: {
        subscriptionId: subscription.id,
        amount,
        currency: 'THB',
        status: 'PAID',
        paidAt: now,
      },
    })

    res.json({
      success: true,
      subscription: {
        ...subscription,
        features: TIER_FEATURES[tier],
      },
    })
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({
        error: error.errors[0]?.message ?? 'Validation error',
        code: 'VALIDATION_ERROR',
      })
      return
    }
    console.error('Activate error:', error)
    res.status(500).json({ error: 'เกิดข้อผิดพลาดในระบบ' })
  }
})

// POST /api/subscription/cancel - Cancel subscription
router.post('/cancel', async (req: Request, res: Response) => {
  try {
    const userId = req.user!.userId
    const { immediately } = req.body

    const subscription = await prisma.subscription.findUnique({
      where: { userId },
    })

    if (!subscription || subscription.tier === 'FREE') {
      res.status(404).json({ error: 'ไม่พบการสมัครสมาชิก' })
      return
    }

    if (immediately) {
      // Cancel immediately
      const updated = await prisma.subscription.update({
        where: { userId },
        data: {
          status: 'CANCELLED',
          tier: 'FREE',
          cancelledAt: new Date(),
          currentPeriodEnd: new Date(),
        },
      })

      res.json({
        success: true,
        subscription: updated,
        message: 'ยกเลิกการสมัครสมาชิกเรียบร้อยแล้ว',
      })
    } else {
      // Cancel at period end
      const updated = await prisma.subscription.update({
        where: { userId },
        data: {
          cancelAtPeriodEnd: true,
          cancelledAt: new Date(),
        },
      })

      res.json({
        success: true,
        subscription: updated,
        message: `การสมัครสมาชิกจะสิ้นสุดในวันที่ ${subscription.currentPeriodEnd?.toLocaleDateString('th-TH')}`,
      })
    }
  } catch (error) {
    console.error('Cancel error:', error)
    res.status(500).json({ error: 'เกิดข้อผิดพลาดในระบบ' })
  }
})

// POST /api/subscription/reactivate - Reactivate cancelled subscription
router.post('/reactivate', async (req: Request, res: Response) => {
  try {
    const userId = req.user!.userId

    const subscription = await prisma.subscription.findUnique({
      where: { userId },
    })

    if (!subscription || !subscription.cancelAtPeriodEnd) {
      res.status(400).json({ error: 'ไม่สามารถเปิดใช้งานซ้ำได้' })
      return
    }

    const updated = await prisma.subscription.update({
      where: { userId },
      data: {
        cancelAtPeriodEnd: false,
        cancelledAt: null,
      },
    })

    res.json({
      success: true,
      subscription: updated,
      message: 'เปิดใช้งานการสมัครสมาชิกซ้ำเรียบร้อยแล้ว',
    })
  } catch (error) {
    console.error('Reactivate error:', error)
    res.status(500).json({ error: 'เกิดข้อผิดพลาดในระบบ' })
  }
})

// GET /api/subscription/invoices - Get invoice history
router.get('/invoices', async (req: Request, res: Response) => {
  try {
    const subscription = await prisma.subscription.findUnique({
      where: { userId: req.user!.userId },
      include: {
        invoices: {
          orderBy: { createdAt: 'desc' },
          take: 50,
        },
      },
    })

    if (!subscription) {
      res.json({ invoices: [] })
      return
    }

    res.json({
      invoices: subscription.invoices.map((invoice) => ({
        id: invoice.id,
        amount: invoice.amount,
        amountDisplay: formatPrice(invoice.amount),
        currency: invoice.currency,
        status: invoice.status,
        paidAt: invoice.paidAt,
        createdAt: invoice.createdAt,
      })),
    })
  } catch (error) {
    console.error('Get invoices error:', error)
    res.status(500).json({ error: 'เกิดข้อผิดพลาดในระบบ' })
  }
})

export default router
