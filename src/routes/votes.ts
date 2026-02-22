import { Router, type Request } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import {
  sendError,
  ErrorCodes,
  asyncHandler,
  generateVoteToken,
} from "../lib/utils";
import { validate, validateParams } from "../middleware/validate";
import { writeRateLimit } from "../middleware/rate-limit";
import { createVoteSchema, updateVoteSchema } from "../validations/vote";

const router = Router();

// Param validation schema
const voteIdSchema = z.object({
  voteId: z.string(),
});

const eventIdVoteSchema = z.object({
  eventId: z.string(),
});

// Helper: Get string from params (handles array case)
function getStringParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

// Helper: Get vote token from request
function getVoteToken(req: Request): string | null {
  const headerKey = req.headers["x-vote-token"];
  const headerValue = Array.isArray(headerKey) ? headerKey[0] : headerKey;
  return headerValue ?? null;
}

// Helper: Check if event is expired
function isEventExpired(expiresAt: Date): boolean {
  return new Date() > expiresAt;
}

// POST /api/events/:eventId/votes - Submit new vote
router.post(
  "/events/:eventId/votes",
  writeRateLimit(),
  validateParams(eventIdVoteSchema),
  validate(createVoteSchema),
  asyncHandler(async (req, res) => {
    const eventId = getStringParam(req.params.eventId);
    if (!eventId) {
      sendError(res, ErrorCodes.VALIDATION_ERROR, 400, { message: "Invalid eventId" });
      return;
    }

    const { name, answers } = req.body;

    const event = await prisma.event.findUnique({
      where: { id: eventId },
      include: {
        dateOptions: true,
        votes: {
          select: { name: true },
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

    if (event.status === "LOCKED") {
      sendError(res, ErrorCodes.EVENT_LOCKED, 403);
      return;
    }

    // Check if name is already taken
    if (event.votes.some((v) => v.name === name)) {
      sendError(res, ErrorCodes.NAME_ALREADY_TAKEN, 409);
      return;
    }

    // Validate all dateOptionIds exist in this event
    const dateOptionIds = new Set(event.dateOptions.map((d) => d.id));
    for (const answer of answers) {
      if (!dateOptionIds.has(answer.dateOptionId)) {
        sendError(res, ErrorCodes.DATE_OPTION_NOT_FOUND, 400, {
          invalidDateOptionId: answer.dateOptionId,
        });
        return;
      }
    }

    // Get next order number
    const maxOrder = await prisma.vote.aggregate({
      where: { eventId },
      _max: { order: true },
    });
    const nextOrder = (maxOrder._max.order ?? -1) + 1;

    const voteToken = generateVoteToken();

    try {
      const vote = await prisma.vote.create({
        data: {
          eventId,
          name,
          voteToken,
          order: nextOrder,
          answers: {
            create: answers.map(
              (a: { dateOptionId: string; value: string }) => ({
                dateOptionId: a.dateOptionId,
                value: a.value as "yes" | "maybe" | "no",
              })
            ),
          },
        },
        include: {
          answers: {
            include: {
              dateOption: {
                select: { id: true, label: true },
              },
            },
          },
        },
      });

      // Return vote with token (only on creation)
      res.status(201).json({
        ...vote,
        voteToken: vote.voteToken,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2002") {
          sendError(res, ErrorCodes.NAME_ALREADY_TAKEN, 409);
          return;
        }
      }
      throw error;
    }
  })
);

// PATCH /api/votes/:voteId - Update vote (requires voteToken)
router.patch(
  "/:voteId",
  writeRateLimit(),
  validateParams(voteIdSchema),
  validate(updateVoteSchema),
  asyncHandler(async (req, res) => {
    const voteId = getStringParam(req.params.voteId);
    if (!voteId) {
      sendError(res, ErrorCodes.VALIDATION_ERROR, 400, { message: "Invalid voteId" });
      return;
    }

    const { name, answers } = req.body;
    const voteToken = getVoteToken(req);

    if (!voteToken) {
      sendError(res, ErrorCodes.MISSING_VOTE_TOKEN, 401);
      return;
    }

    const vote = await prisma.vote.findUnique({
      where: { id: voteId },
      include: {
        event: {
          select: { status: true, expiresAt: true },
        },
      },
    });

    if (!vote) {
      sendError(res, ErrorCodes.VOTE_NOT_FOUND, 404);
      return;
    }

    if (isEventExpired(vote.event.expiresAt)) {
      sendError(res, ErrorCodes.EVENT_EXPIRED, 410);
      return;
    }

    if (vote.event.status === "LOCKED") {
      sendError(res, ErrorCodes.EVENT_LOCKED, 403);
      return;
    }

    if (voteToken !== vote.voteToken) {
      sendError(res, ErrorCodes.INVALID_VOTE_TOKEN, 403);
      return;
    }

    // If name is being changed, check if new name is already taken
    if (name !== undefined && name !== vote.name) {
      const existingVote = await prisma.vote.findFirst({
        where: {
          eventId: vote.eventId,
          name,
          id: { not: voteId },
        },
      });

      if (existingVote) {
        sendError(res, ErrorCodes.NAME_ALREADY_TAKEN, 409);
        return;
      }
    }

    // If answers are being updated, validate dateOptionIds
    if (answers !== undefined) {
      const event = await prisma.event.findUnique({
        where: { id: vote.eventId },
        include: { dateOptions: true },
      });

      if (!event) {
        sendError(res, ErrorCodes.EVENT_NOT_FOUND, 404);
        return;
      }

      const dateOptionIds = new Set(event.dateOptions.map((d) => d.id));
      for (const answer of answers) {
        if (!dateOptionIds.has(answer.dateOptionId)) {
          sendError(res, ErrorCodes.DATE_OPTION_NOT_FOUND, 400, {
            invalidDateOptionId: answer.dateOptionId,
          });
          return;
        }
      }

      // Delete existing answers and create new ones
      await prisma.answer.deleteMany({
        where: { voteId },
      });

      await prisma.answer.createMany({
        data: answers.map(
          (a: { dateOptionId: string; value: string }) => ({
            voteId,
            dateOptionId: a.dateOptionId,
            value: a.value as "YES" | "MAYBE" | "NO",
          })
        ),
      });
    }

    const updatedVote = await prisma.vote.update({
      where: { id: voteId },
      data: {
        ...(name !== undefined && { name }),
        updatedAt: new Date(),
      },
      include: {
        answers: {
          include: {
            dateOption: {
              select: { id: true, label: true },
            },
          },
        },
      },
    });

    res.json(updatedVote);
  })
);

// DELETE /api/votes/:voteId - Delete vote (requires voteToken)
router.delete(
  "/:voteId",
  writeRateLimit(),
  validateParams(voteIdSchema),
  asyncHandler(async (req, res) => {
    const voteId = getStringParam(req.params.voteId);
    if (!voteId) {
      sendError(res, ErrorCodes.VALIDATION_ERROR, 400, { message: "Invalid voteId" });
      return;
    }

    const voteToken = getVoteToken(req);

    if (!voteToken) {
      sendError(res, ErrorCodes.MISSING_VOTE_TOKEN, 401);
      return;
    }

    const vote = await prisma.vote.findUnique({
      where: { id: voteId },
      include: {
        event: {
          select: { status: true, expiresAt: true },
        },
      },
    });

    if (!vote) {
      sendError(res, ErrorCodes.VOTE_NOT_FOUND, 404);
      return;
    }

    if (isEventExpired(vote.event.expiresAt)) {
      sendError(res, ErrorCodes.EVENT_EXPIRED, 410);
      return;
    }

    if (vote.event.status === "LOCKED") {
      sendError(res, ErrorCodes.EVENT_LOCKED, 403);
      return;
    }

    if (voteToken !== vote.voteToken) {
      sendError(res, ErrorCodes.INVALID_VOTE_TOKEN, 403);
      return;
    }

    await prisma.vote.delete({
      where: { id: voteId },
    });

    res.status(204).send();
  })
);

export default router;
