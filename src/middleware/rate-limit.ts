import type { Request, Response, NextFunction } from "express";
import { sendError, ErrorCodes } from "../lib/utils";

interface RateLimitStore {
  [key: string]: {
    count: number;
    resetTime: number;
  };
}

// In-memory rate limit store (for production, use Redis)
const store: RateLimitStore = {};

// Cleanup expired entries every minute
setInterval(() => {
  const now = Date.now();
  for (const key of Object.keys(store)) {
    const entry = store[key];
    if (entry && entry.resetTime < now) {
      delete store[key];
    }
  }
}, 60000);

// Rate limit options
interface RateLimitOptions {
  windowMs?: number;
  maxRequests?: number;
  keyGenerator?: (req: Request) => string;
}

export function rateLimit(options: RateLimitOptions = {}) {
  const {
    windowMs = parseInt(process.env.RATE_LIMIT_WINDOW_MS ?? "60000", 10),
    maxRequests = parseInt(process.env.RATE_LIMIT_MAX_REQUESTS ?? "100", 10),
    keyGenerator = (req: Request) =>
      req.ip ?? req.socket.remoteAddress ?? "unknown",
  } = options;

  return (req: Request, res: Response, next: NextFunction): void => {
    const key = keyGenerator(req);
    const now = Date.now();

    // Initialize or reset if expired
    const entry = store[key];
    if (!entry || entry.resetTime < now) {
      store[key] = {
        count: 0,
        resetTime: now + windowMs,
      };
    }

    const currentEntry = store[key];
    if (!currentEntry) {
      // This should never happen, but TypeScript strictness requires it
      next();
      return;
    }

    currentEntry.count++;

    // Set rate limit headers
    res.setHeader("X-RateLimit-Limit", maxRequests);
    res.setHeader("X-RateLimit-Remaining", Math.max(0, maxRequests - currentEntry.count));
    res.setHeader("X-RateLimit-Reset", currentEntry.resetTime);

    if (currentEntry.count > maxRequests) {
      res.setHeader("Retry-After", Math.ceil((currentEntry.resetTime - now) / 1000));
      sendError(res, ErrorCodes.RATE_LIMIT_EXCEEDED, 429);
      return;
    }

    next();
  };
}

// Stricter rate limit for write operations
export function writeRateLimit() {
  return rateLimit({
    windowMs: 60000, // 1 minute
    maxRequests: 20, // 20 requests per minute
  });
}
