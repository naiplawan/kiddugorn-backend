import jwt from 'jsonwebtoken'
import { nanoid } from 'nanoid'
import { prisma } from '../prisma'

const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production'
const ACCESS_TOKEN_EXPIRY = '15m'
const REFRESH_TOKEN_EXPIRY_DAYS = 30

export interface SessionTokens {
  accessToken: string
  refreshToken: string
  expiresIn: number
}

export interface TokenPayload {
  userId: string
  email: string
  tier: string
}

export async function createSession(
  userId: string,
  userAgent?: string,
  ipAddress?: string
): Promise<SessionTokens> {
  // Get user with subscription
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      subscription: {
        select: { tier: true },
      },
    },
  })

  if (!user) {
    throw new Error('User not found')
  }

  // Generate refresh token
  const refreshToken = nanoid(32)
  const refreshTokenExpiry = new Date()
  refreshTokenExpiry.setDate(refreshTokenExpiry.getDate() + REFRESH_TOKEN_EXPIRY_DAYS)

  // Store refresh token
  await prisma.session.create({
    data: {
      userId,
      token: refreshToken,
      userAgent,
      ipAddress,
      expiresAt: refreshTokenExpiry,
    },
  })

  // Generate JWT access token
  const payload: TokenPayload = {
    userId: user.id,
    email: user.email,
    tier: user.subscription?.tier || 'FREE',
  }

  const accessToken = jwt.sign(payload, JWT_SECRET, {
    expiresIn: ACCESS_TOKEN_EXPIRY,
  })

  return {
    accessToken,
    refreshToken,
    expiresIn: 15 * 60, // 15 minutes in seconds
  }
}

export async function refreshAccessToken(refreshToken: string): Promise<SessionTokens | null> {
  // Find session
  const session = await prisma.session.findUnique({
    where: { token: refreshToken },
    include: {
      user: {
        include: {
          subscription: {
            select: { tier: true },
          },
        },
      },
    },
  })

  if (!session || session.expiresAt < new Date()) {
    return null
  }

  // Delete old session (token rotation)
  await prisma.session.delete({
    where: { id: session.id },
  })

  // Create new session
  return createSession(session.user.id, session.userAgent ?? undefined, session.ipAddress ?? undefined)
}

export async function invalidateSession(refreshToken: string): Promise<void> {
  await prisma.session.deleteMany({
    where: { token: refreshToken },
  })
}

export function verifyAccessToken(token: string): TokenPayload | null {
  try {
    return jwt.verify(token, JWT_SECRET) as TokenPayload
  } catch {
    return null
  }
}

export function hashPassword(password: string): Promise<string> {
  const bcrypt = require('bcryptjs')
  return bcrypt.hash(password, 12)
}

export function comparePassword(password: string, hash: string): Promise<boolean> {
  const bcrypt = require('bcryptjs')
  return bcrypt.compare(password, hash)
}
