import { Request, Response, NextFunction } from 'express'
import { verifyAccessToken, TokenPayload } from '../lib/auth/session'

// Extend Express Request type
declare global {
  namespace Express {
    interface Request {
      user?: TokenPayload
    }
  }
}

// Optional authentication - works for both anonymous and logged-in users
export function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization

  if (!authHeader?.startsWith('Bearer ')) {
    return next() // Continue without user
  }

  const token = authHeader.slice(7)
  const payload = verifyAccessToken(token)

  if (payload) {
    req.user = payload
  }

  next()
}

// Required authentication - account required
export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization

  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Authentication required',
      code: 'UNAUTHORIZED',
    })
    return
  }

  const token = authHeader.slice(7)
  const payload = verifyAccessToken(token)

  if (!payload) {
    res.status(401).json({
      error: 'Invalid or expired token',
      code: 'INVALID_TOKEN',
    })
    return
  }

  req.user = payload
  next()
}

// Require specific subscription tier
export function requireTier(minTier: string) {
  const tierOrder = ['FREE', 'PRO_PERSONAL', 'PRO_TEAM', 'PRO_BUSINESS']

  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({
        error: 'Authentication required',
        code: 'UNAUTHORIZED',
      })
      return
    }

    const userTierIndex = tierOrder.indexOf(req.user.tier)
    const requiredTierIndex = tierOrder.indexOf(minTier)

    if (userTierIndex < requiredTierIndex) {
      res.status(402).json({
        error: 'Subscription upgrade required',
        code: 'SUBSCRIPTION_UPGRADE_REQUIRED',
        currentTier: req.user.tier,
        requiredTier: minTier,
      })
      return
    }

    next()
  }
}
