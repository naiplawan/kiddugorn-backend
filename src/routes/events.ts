import { Router, type Request } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import {
  sendError,
  ErrorCodes,
  asyncHandler,
  generateOrganizerKey,
} from "../lib/utils";
import { validate, validateParams } from "../middleware/validate";
import { writeRateLimit } from "../middleware/rate-limit";
import { optionalAuth } from "../middleware/auth";
import { TIER_FEATURES, type SubscriptionTier } from "../config/subscription";
import {
  createEventSchema,
  updateEventSchema,
  fixDateSchema,
  lockEventSchema,
} from "../validations/event";

const router = Router();

// Param validation schema
const eventIdSchema = z.object({
  eventId: z.string(),
});

// Helper: Get organizer key from request
function getOrganizerKey(req: Request): string | null {
  const queryKey = req.query.k;
  const headerKey = req.headers["x-organizer-key"] as string | string[] | undefined;

  let queryValue: string | null = null;
  if (typeof queryKey === "string") {
    queryValue = queryKey;
  } else if (Array.isArray(queryKey) && typeof queryKey[0] === "string") {
    queryValue = queryKey[0];
  }

  let headerValue: string | null = null;
  if (typeof headerKey === "string") {
    headerValue = headerKey;
  } else if (Array.isArray(headerKey) && typeof headerKey[0] === "string") {
    headerValue = headerKey[0];
  }

  return queryValue ?? headerValue ?? null;
}

// Helper: Check if event is expired
function isEventExpired(expiresAt: Date): boolean {
  return new Date() > expiresAt;
}

// Helper: Calculate expiry date (90 days from now)
function getExpiryDate(): Date {
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 90);
  return expiresAt;
}

// Helper: Get string from query (handles array case)
function getStringParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

// POST /api/events - Create new event
router.post(
  "/",
  writeRateLimit(),
  optionalAuth,
  validate(createEventSchema),
  asyncHandler(async (req, res) => {
    const { title, description, deadline, creatorName, creatorEmail, location, dateOptions } = req.body;

    // Get user tier (default to FREE for anonymous users)
    const userTier: SubscriptionTier = (req.user?.tier as SubscriptionTier) || 'FREE';
    const features = TIER_FEATURES[userTier];

    // Check date options limit
    if (dateOptions.length > features.maxDateOptions) {
      sendError(res, ErrorCodes.VALIDATION_ERROR, 400, {
        message: `ตัวเลือกวันที่เกินขีดจำกัด (สูงสุด ${features.maxDateOptions} ตัวเลือก)`,
        code: 'DATE_OPTIONS_LIMIT_EXCEEDED',
        limit: features.maxDateOptions
      });
      return;
    }

    // Check event limit for logged-in users
    if (req.user && features.maxEvents !== -1) {
      const eventCount = await prisma.event.count({
        where: { userId: req.user.userId },
      });

      if (eventCount >= features.maxEvents) {
        sendError(res, ErrorCodes.VALIDATION_ERROR, 402, {
          message: `คุณสร้างกิจกรรมครบแล้ว (${features.maxEvents} กิจกรรม) กรุณาอัปเกรดเป็น Pro`,
          code: 'EVENT_LIMIT_EXCEEDED',
          limit: features.maxEvents,
          currentCount: eventCount
        });
        return;
      }
    }

    const event = await prisma.event.create({
      data: {
        title,
        description,
        deadline: deadline ? new Date(deadline) : null,
        creatorName: creatorName || null,
        creatorEmail: creatorEmail || null,
        location: location || null,
        organizerKey: generateOrganizerKey(),
        expiresAt: getExpiryDate(),
        userId: req.user?.userId || null,
        dateOptions: {
          create: dateOptions.map((option: { label: string }, index: number) => ({
            label: option.label,
            order: index,
          })),
        },
      },
      include: {
        dateOptions: {
          orderBy: { order: "asc" },
        },
      },
    });

    // Return event with organizer key (only on creation)
    res.status(201).json({
      ...event,
      organizerKey: event.organizerKey,
    });
  })
);

// GET /api/events/:eventId - Get event with date options
router.get(
  "/:eventId",
  validateParams(eventIdSchema),
  asyncHandler(async (req, res) => {
    const eventId = getStringParam(req.params.eventId);
    if (!eventId) {
      sendError(res, ErrorCodes.VALIDATION_ERROR, 400, { message: "Invalid eventId" });
      return;
    }

    const event = await prisma.event.findUnique({
      where: { id: eventId },
      include: {
        dateOptions: {
          orderBy: { order: "asc" },
        },
        _count: {
          select: { votes: true },
        },
      },
    });

    if (!event) {
      sendError(res, ErrorCodes.EVENT_NOT_FOUND, 404);
      return;
    }

    if (isEventExpired(event.expiresAt)) {
      sendError(res, ErrorCodes.EVENT_EXPIRED, 410);
      return;
    }

    // Check if requester is organizer
    const organizerKey = getOrganizerKey(req);
    const isOrganizer = organizerKey === event.organizerKey;

    // Return event without organizer key (unless organizer)
    const { organizerKey: _, ...eventWithoutKey } = event;
    res.json({
      ...eventWithoutKey,
      isOrganizer,
    });
  })
);

// GET /api/events/:eventId/votes - Get all votes (paginated)
router.get(
  "/:eventId/votes",
  validateParams(eventIdSchema),
  asyncHandler(async (req, res) => {
    const eventId = getStringParam(req.params.eventId);
    if (!eventId) {
      sendError(res, ErrorCodes.VALIDATION_ERROR, 400, { message: "Invalid eventId" });
      return;
    }

    const page = parseInt(getStringParam(req.query.page as string | undefined) ?? "1", 10);
    const limit = parseInt(getStringParam(req.query.limit as string | undefined) ?? "50", 10);
    const skip = (page - 1) * limit;

    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, status: true, expiresAt: true },
    });

    if (!event) {
      sendError(res, ErrorCodes.EVENT_NOT_FOUND, 404);
      return;
    }

    if (isEventExpired(event.expiresAt)) {
      sendError(res, ErrorCodes.EVENT_EXPIRED, 410);
      return;
    }

    const [votes, total] = await Promise.all([
      prisma.vote.findMany({
        where: { eventId },
        include: {
          answers: {
            include: {
              dateOption: {
                select: { id: true, label: true },
              },
            },
          },
        },
        orderBy: { order: "asc" },
        skip,
        take: limit,
      }),
      prisma.vote.count({ where: { eventId } }),
    ]);

    res.json({
      votes,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  })
);

// PATCH /api/events/:eventId - Update event (requires organizerKey or userId ownership)
router.patch(
  "/:eventId",
  writeRateLimit(),
  optionalAuth,
  validateParams(eventIdSchema),
  validate(updateEventSchema),
  asyncHandler(async (req, res) => {
    const eventId = getStringParam(req.params.eventId);
    if (!eventId) {
      sendError(res, ErrorCodes.VALIDATION_ERROR, 400, { message: "Invalid eventId" });
      return;
    }

    const organizerKey = getOrganizerKey(req);
    const userId = req.user?.userId;

    if (!organizerKey && !userId) {
      sendError(res, ErrorCodes.MISSING_ORGANIZER_KEY, 401);
      return;
    }

    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, organizerKey: true, userId: true, status: true, expiresAt: true },
    });

    if (!event) {
      sendError(res, ErrorCodes.EVENT_NOT_FOUND, 404);
      return;
    }

    if (isEventExpired(event.expiresAt)) {
      sendError(res, ErrorCodes.EVENT_EXPIRED, 410);
      return;
    }

    if (event.status === "LOCKED") {
      sendError(res, ErrorCodes.EVENT_LOCKED, 403);
      return;
    }

    const isOrganizerByKey = organizerKey && organizerKey === event.organizerKey;
    const isOwnerByUser = userId && event.userId === userId;

    if (!isOrganizerByKey && !isOwnerByUser) {
      sendError(res, ErrorCodes.INVALID_ORGANIZER_KEY, 403);
      return;
    }

    const { title, description, deadline, location } = req.body;

    const updatedEvent = await prisma.event.update({
      where: { id: eventId },
      data: {
        ...(title !== undefined && { title }),
        ...(description !== undefined && { description }),
        ...(deadline !== undefined && { deadline: deadline ? new Date(deadline) : null }),
        ...(location !== undefined && { location }),
      },
      include: {
        dateOptions: {
          orderBy: { order: "asc" },
        },
      },
    });

    const { organizerKey: _, ...eventWithoutKey } = updatedEvent;
    res.json(eventWithoutKey);
  })
);

// DELETE /api/events/:eventId - Delete event (requires organizerKey or userId ownership)
router.delete(
  "/:eventId",
  writeRateLimit(),
  optionalAuth,
  validateParams(eventIdSchema),
  asyncHandler(async (req, res) => {
    const eventId = getStringParam(req.params.eventId);
    if (!eventId) {
      sendError(res, ErrorCodes.VALIDATION_ERROR, 400, { message: "Invalid eventId" });
      return;
    }

    const organizerKey = getOrganizerKey(req);
    const userId = req.user?.userId;

    // Must provide either organizerKey or be logged in
    if (!organizerKey && !userId) {
      sendError(res, ErrorCodes.MISSING_ORGANIZER_KEY, 401);
      return;
    }

    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, organizerKey: true, userId: true },
    });

    if (!event) {
      sendError(res, ErrorCodes.EVENT_NOT_FOUND, 404);
      return;
    }

    // Check authorization: organizerKey match OR userId ownership
    const isOrganizerByKey = organizerKey && organizerKey === event.organizerKey;
    const isOwnerByUser = userId && event.userId === userId;

    if (!isOrganizerByKey && !isOwnerByUser) {
      sendError(res, ErrorCodes.INVALID_ORGANIZER_KEY, 403);
      return;
    }

    await prisma.event.delete({
      where: { id: eventId },
    });

    res.status(204).send();
  })
);

// PATCH /api/events/:eventId/fix - Fix final date (requires organizerKey or userId ownership)
router.patch(
  "/:eventId/fix",
  writeRateLimit(),
  optionalAuth,
  validateParams(eventIdSchema),
  validate(fixDateSchema),
  asyncHandler(async (req, res) => {
    const eventId = getStringParam(req.params.eventId);
    if (!eventId) {
      sendError(res, ErrorCodes.VALIDATION_ERROR, 400, { message: "Invalid eventId" });
      return;
    }

    const { fixedDateIds } = req.body;
    const organizerKey = getOrganizerKey(req);
    const userId = req.user?.userId;

    if (!organizerKey && !userId) {
      sendError(res, ErrorCodes.MISSING_ORGANIZER_KEY, 401);
      return;
    }

    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, organizerKey: true, userId: true, expiresAt: true },
    });

    if (!event) {
      sendError(res, ErrorCodes.EVENT_NOT_FOUND, 404);
      return;
    }

    if (isEventExpired(event.expiresAt)) {
      sendError(res, ErrorCodes.EVENT_EXPIRED, 410);
      return;
    }

    const isOrganizerByKey = organizerKey && organizerKey === event.organizerKey;
    const isOwnerByUser = userId && event.userId === userId;

    if (!isOrganizerByKey && !isOwnerByUser) {
      sendError(res, ErrorCodes.INVALID_ORGANIZER_KEY, 403);
      return;
    }

    // Verify all fixedDateIds exist
    const dateOptions = await prisma.dateOption.findMany({
      where: { eventId, id: { in: fixedDateIds } },
    });

    if (dateOptions.length !== fixedDateIds.length) {
      sendError(res, ErrorCodes.DATE_OPTION_NOT_FOUND, 400);
      return;
    }

    const updatedEvent = await prisma.event.update({
      where: { id: eventId },
      data: { fixedDateIds },
      include: {
        dateOptions: {
          orderBy: { order: "asc" },
        },
      },
    });

    const { organizerKey: _, ...eventWithoutKey } = updatedEvent;
    res.json(eventWithoutKey);
  })
);

// PATCH /api/events/:eventId/lock - Lock/unlock event (requires organizerKey or userId ownership)
router.patch(
  "/:eventId/lock",
  writeRateLimit(),
  optionalAuth,
  validateParams(eventIdSchema),
  validate(lockEventSchema),
  asyncHandler(async (req, res) => {
    const eventId = getStringParam(req.params.eventId);
    if (!eventId) {
      sendError(res, ErrorCodes.VALIDATION_ERROR, 400, { message: "Invalid eventId" });
      return;
    }

    const { locked } = req.body;
    const organizerKey = getOrganizerKey(req);
    const userId = req.user?.userId;

    if (!organizerKey && !userId) {
      sendError(res, ErrorCodes.MISSING_ORGANIZER_KEY, 401);
      return;
    }

    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, organizerKey: true, userId: true, expiresAt: true },
    });

    if (!event) {
      sendError(res, ErrorCodes.EVENT_NOT_FOUND, 404);
      return;
    }

    if (isEventExpired(event.expiresAt)) {
      sendError(res, ErrorCodes.EVENT_EXPIRED, 410);
      return;
    }

    const isOrganizerByKey = organizerKey && organizerKey === event.organizerKey;
    const isOwnerByUser = userId && event.userId === userId;

    if (!isOrganizerByKey && !isOwnerByUser) {
      sendError(res, ErrorCodes.INVALID_ORGANIZER_KEY, 403);
      return;
    }

    const updatedEvent = await prisma.event.update({
      where: { id: eventId },
      data: { status: locked ? "LOCKED" : "OPEN" },
      include: {
        dateOptions: {
          orderBy: { order: "asc" },
        },
      },
    });

    const { organizerKey: _, ...eventWithoutKey } = updatedEvent;
    res.json(eventWithoutKey);
  })
);

export default router;
