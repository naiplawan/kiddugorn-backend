import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { prisma } from '../lib/prisma'
import { createSession, hashPassword, comparePassword, refreshAccessToken } from '../lib/auth/session'
import { requireAuth } from '../middleware/auth'

const router = Router()

// Type definitions for OAuth responses
interface GoogleTokens {
  access_token: string
  refresh_token?: string
}

interface GoogleUserInfo {
  sub: string
  email: string
  name?: string
  picture?: string
}

interface LineTokens {
  access_token: string
  refresh_token?: string
  id_token: string
}

interface LineUserInfo {
  sub: string
  email?: string
  name?: string
  picture?: string
}

// Validation schemas
const registerSchema = z.object({
  email: z.string().email('รูปแบบอีเมลไม่ถูกต้อง'),
  password: z.string().min(8, 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร'),
  name: z.string().min(1, 'ต้องระบุชื่อ').max(100).optional(),
})

const loginSchema = z.object({
  email: z.string().email('รูปแบบอีเมลไม่ถูกต้อง'),
  password: z.string().min(1, 'ต้องระบุรหัสผ่าน'),
})

const googleOAuthSchema = z.object({
  code: z.string(),
})

const lineOAuthSchema = z.object({
  code: z.string(),
})

// POST /api/auth/register - Email registration
router.post('/register', async (req: Request, res: Response) => {
  try {
    const { email, password, name } = registerSchema.parse(req.body)

    // Check if user exists
    const existingUser = await prisma.user.findUnique({
      where: { email },
    })

    if (existingUser) {
      res.status(400).json({
        error: 'อีเมลนี้ถูกใช้งานแล้ว',
        code: 'EMAIL_EXISTS',
      })
      return
    }

    // Create user
    const passwordHash = await hashPassword(password)
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        name,
      },
    })

    // Create free subscription
    await prisma.subscription.create({
      data: {
        userId: user.id,
        tier: 'FREE',
        status: 'ACTIVE',
      },
    })

    // Create session
    const tokens = await createSession(user.id, req.headers['user-agent'], req.ip)

    res.status(201).json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
      },
      ...tokens,
    })
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({
        error: error.errors[0]?.message ?? 'Validation error',
        code: 'VALIDATION_ERROR',
      })
      return
    }
    console.error('Register error:', error)
    res.status(500).json({ error: 'เกิดข้อผิดพลาดในระบบ' })
  }
})

// POST /api/auth/login - Email login
router.post('/login', async (req: Request, res: Response) => {
  try {
    const { email, password } = loginSchema.parse(req.body)

    // Find user
    const user = await prisma.user.findUnique({
      where: { email },
    })

    if (!user || !user.passwordHash) {
      res.status(401).json({
        error: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
        code: 'INVALID_CREDENTIALS',
      })
      return
    }

    // Verify password
    const isValid = await comparePassword(password, user.passwordHash)
    if (!isValid) {
      res.status(401).json({
        error: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
        code: 'INVALID_CREDENTIALS',
      })
      return
    }

    // Update last login
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    })

    // Create session
    const tokens = await createSession(user.id, req.headers['user-agent'], req.ip)

    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
      },
      ...tokens,
    })
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({
        error: error.errors[0]?.message ?? 'Validation error',
        code: 'VALIDATION_ERROR',
      })
      return
    }
    console.error('Login error:', error)
    res.status(500).json({ error: 'เกิดข้อผิดพลาดในระบบ' })
  }
})

// POST /api/auth/google - Google OAuth
router.post('/google', async (req: Request, res: Response) => {
  try {
    const { code } = googleOAuthSchema.parse(req.body)

    // Exchange code for tokens
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID!,
        client_secret: process.env.GOOGLE_CLIENT_SECRET!,
        redirect_uri: process.env.GOOGLE_REDIRECT_URI!,
        grant_type: 'authorization_code',
      }),
    })

    if (!tokenResponse.ok) {
      res.status(400).json({ error: 'Failed to exchange code' })
      return
    }

    const tokens = (await tokenResponse.json()) as GoogleTokens

    // Get user info
    const userInfoResponse = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    })

    const userInfo = (await userInfoResponse.json()) as GoogleUserInfo

    if (!userInfo.email) {
      res.status(400).json({ error: 'Email not provided by Google' })
      return
    }

    // Create or update user
    const user = await prisma.user.upsert({
      where: { email: userInfo.email },
      update: {
        name: userInfo.name,
        avatarUrl: userInfo.picture,
        lastLoginAt: new Date(),
      },
      create: {
        email: userInfo.email,
        name: userInfo.name,
        avatarUrl: userInfo.picture,
        lastLoginAt: new Date(),
      },
    })

    // Create or update OAuth account
    await prisma.oAuthAccount.upsert({
      where: {
        provider_providerId: {
          provider: 'google',
          providerId: userInfo.sub,
        },
      },
      update: {
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token ?? null,
      },
      create: {
        userId: user.id,
        provider: 'google',
        providerId: userInfo.sub,
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token ?? null,
      },
    })

    // Ensure subscription exists
    await prisma.subscription.upsert({
      where: { userId: user.id },
      update: {},
      create: {
        userId: user.id,
        tier: 'FREE',
        status: 'ACTIVE',
      },
    })

    // Create session
    const sessionTokens = await createSession(user.id, req.headers['user-agent'], req.ip)

    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
      },
      ...sessionTokens,
    })
  } catch (error) {
    console.error('Google OAuth error:', error)
    res.status(500).json({ error: 'เกิดข้อผิดพลาดในระบบ' })
  }
})

// POST /api/auth/line - LINE Login
router.post('/line', async (req: Request, res: Response) => {
  try {
    const { code } = lineOAuthSchema.parse(req.body)

    // Exchange code for tokens
    const tokenResponse = await fetch('https://api.line.me/oauth2/v2.1/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: process.env.LINE_REDIRECT_URI!,
        client_id: process.env.LINE_CHANNEL_ID!,
        client_secret: process.env.LINE_CHANNEL_SECRET!,
      }),
    })

    if (!tokenResponse.ok) {
      res.status(400).json({ error: 'Failed to exchange code' })
      return
    }

    const tokens = (await tokenResponse.json()) as LineTokens

    // Verify ID token
    const verifyResponse = await fetch('https://api.line.me/oauth2/v2.1/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        id_token: tokens.id_token,
        client_id: process.env.LINE_CHANNEL_ID!,
      }),
    })

    const lineUser = (await verifyResponse.json()) as LineUserInfo

    if (!lineUser.sub) {
      res.status(400).json({ error: 'Invalid LINE user' })
      return
    }

    // Use email if available, otherwise use LINE ID
    const email = lineUser.email || `line_${lineUser.sub}@kiddugorn.temp`

    // Check if user exists first to handle name fallback
    const existingUser = await prisma.user.findUnique({
      where: { email },
    })

    // Create or update user
    const user = await prisma.user.upsert({
      where: { email },
      update: {
        name: lineUser.name || existingUser?.name,
        avatarUrl: lineUser.picture,
        lastLoginAt: new Date(),
      },
      create: {
        email,
        name: lineUser.name,
        avatarUrl: lineUser.picture,
        lastLoginAt: new Date(),
      },
    })

    // Create or update OAuth account
    await prisma.oAuthAccount.upsert({
      where: {
        provider_providerId: {
          provider: 'line',
          providerId: lineUser.sub,
        },
      },
      update: {
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token ?? null,
      },
      create: {
        userId: user.id,
        provider: 'line',
        providerId: lineUser.sub,
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token ?? null,
      },
    })

    // Ensure subscription exists
    await prisma.subscription.upsert({
      where: { userId: user.id },
      update: {},
      create: {
        userId: user.id,
        tier: 'FREE',
        status: 'ACTIVE',
      },
    })

    // Create session
    const sessionTokens = await createSession(user.id, req.headers['user-agent'], req.ip)

    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
      },
      ...sessionTokens,
    })
  } catch (error) {
    console.error('LINE OAuth error:', error)
    res.status(500).json({ error: 'เกิดข้อผิดพลาดในระบบ' })
  }
})

// POST /api/auth/refresh - Refresh access token
router.post('/refresh', async (req: Request, res: Response) => {
  try {
    const { refreshToken } = req.body

    if (!refreshToken) {
      res.status(400).json({ error: 'Refresh token required' })
      return
    }

    const tokens = await refreshAccessToken(refreshToken)

    if (!tokens) {
      res.status(401).json({ error: 'Invalid refresh token' })
      return
    }

    res.json(tokens)
  } catch (error) {
    console.error('Refresh error:', error)
    res.status(500).json({ error: 'เกิดข้อผิดพลาดในระบบ' })
  }
})

// POST /api/auth/logout - Logout
router.post('/logout', async (req: Request, res: Response) => {
  try {
    const { refreshToken } = req.body

    if (refreshToken) {
      await prisma.session.deleteMany({
        where: { token: refreshToken },
      })
    }

    res.json({ success: true })
  } catch (error) {
    console.error('Logout error:', error)
    res.status(500).json({ error: 'เกิดข้อผิดพลาดในระบบ' })
  }
})

// GET /api/auth/me - Get current user
router.get('/me', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      include: {
        subscription: true,
      },
    })

    if (!user) {
      res.status(404).json({ error: 'User not found' })
      return
    }

    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
        subscription: user.subscription,
      },
    })
  } catch (error) {
    console.error('Get user error:', error)
    res.status(500).json({ error: 'เกิดข้อผิดพลาดในระบบ' })
  }
})

export default router
