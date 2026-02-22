import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  GoneException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { ErrorCodes } from '../../common/constants';
import { nanoid } from 'nanoid';

@Injectable()
export class VotesService {
  constructor(private prisma: PrismaService) {}

  // Helper: Generate vote token
  generateVoteToken(): string {
    return nanoid(12);
  }

  // Helper: Check if event is expired
  isEventExpired(expiresAt: Date): boolean {
    return new Date() > expiresAt;
  }

  async create(
    eventId: string,
    data: {
      name: string;
      answers: { dateOptionId: string; value: string }[];
    },
  ) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      include: {
        dateOptions: true,
        votes: {
          select: { name: true },
        },
      },
    });

    if (!event) {
      throw new NotFoundException({
        code: ErrorCodes.EVENT_NOT_FOUND,
        message: 'ไม่พบกิจกรรมที่ค้นหา',
      });
    }

    if (this.isEventExpired(event.expiresAt)) {
      throw new GoneException({
        code: ErrorCodes.EVENT_EXPIRED,
        message: 'กิจกรรมนี้หมดอายุแล้ว',
      });
    }

    if (event.status === 'LOCKED') {
      throw new ForbiddenException({
        code: ErrorCodes.EVENT_LOCKED,
        message: 'กิจกรรมนี้ถูกล็อคแล้ว ไม่สามารถแก้ไขได้',
      });
    }

    // Check if name is already taken
    if (event.votes.some((v) => v.name === data.name)) {
      throw new ConflictException({
        code: ErrorCodes.NAME_ALREADY_TAKEN,
        message: 'ชื่อนี้ถูกใช้งานแล้วในกิจกรรมนี้',
      });
    }

    // Validate all dateOptionIds exist in this event
    const dateOptionIds = new Set(event.dateOptions.map((d) => d.id));
    for (const answer of data.answers) {
      if (!dateOptionIds.has(answer.dateOptionId)) {
        throw new NotFoundException({
          code: ErrorCodes.DATE_OPTION_NOT_FOUND,
          message: 'ไม่พบตัวเลือกวันที่ที่ค้นหา',
          details: {
            invalidDateOptionId: answer.dateOptionId,
          },
        });
      }
    }

    // Get next order number
    const maxOrder = await this.prisma.vote.aggregate({
      where: { eventId },
      _max: { order: true },
    });
    const nextOrder = (maxOrder._max.order ?? -1) + 1;

    const voteToken = this.generateVoteToken();

    try {
      const vote = await this.prisma.vote.create({
        data: {
          eventId,
          name: data.name,
          voteToken,
          order: nextOrder,
          answers: {
            create: data.answers.map((a) => ({
              dateOptionId: a.dateOptionId,
              value: a.value as 'yes' | 'maybe' | 'no',
            })),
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
      return {
        ...vote,
        voteToken: vote.voteToken,
      };
    } catch (error: any) {
      if (error.code === 'P2002') {
        throw new ConflictException({
          code: ErrorCodes.NAME_ALREADY_TAKEN,
          message: 'ชื่อนี้ถูกใช้งานแล้วในกิจกรรมนี้',
        });
      }
      throw error;
    }
  }

  async update(
    voteId: string,
    data: {
      name?: string;
      answers?: { dateOptionId: string; value: string }[];
    },
    voteToken: string,
  ) {
    const vote = await this.prisma.vote.findUnique({
      where: { id: voteId },
      include: {
        event: {
          select: { status: true, expiresAt: true },
        },
      },
    });

    if (!vote) {
      throw new NotFoundException({
        code: ErrorCodes.VOTE_NOT_FOUND,
        message: 'ไม่พบการโหวตที่ค้นหา',
      });
    }

    if (this.isEventExpired(vote.event.expiresAt)) {
      throw new GoneException({
        code: ErrorCodes.EVENT_EXPIRED,
        message: 'กิจกรรมนี้หมดอายุแล้ว',
      });
    }

    if (vote.event.status === 'LOCKED') {
      throw new ForbiddenException({
        code: ErrorCodes.EVENT_LOCKED,
        message: 'กิจกรรมนี้ถูกล็อคแล้ว ไม่สามารถแก้ไขได้',
      });
    }

    if (voteToken !== vote.voteToken) {
      throw new ForbiddenException({
        code: ErrorCodes.INVALID_VOTE_TOKEN,
        message: 'รหัสโหวตไม่ถูกต้อง',
      });
    }

    // If name is being changed, check if new name is already taken
    if (data.name !== undefined && data.name !== vote.name) {
      const existingVote = await this.prisma.vote.findFirst({
        where: {
          eventId: vote.eventId,
          name: data.name,
          id: { not: voteId },
        },
      });

      if (existingVote) {
        throw new ConflictException({
          code: ErrorCodes.NAME_ALREADY_TAKEN,
          message: 'ชื่อนี้ถูกใช้งานแล้วในกิจกรรมนี้',
        });
      }
    }

    // If answers are being updated, validate dateOptionIds
    if (data.answers !== undefined) {
      const event = await this.prisma.event.findUnique({
        where: { id: vote.eventId },
        include: { dateOptions: true },
      });

      if (!event) {
        throw new NotFoundException({
          code: ErrorCodes.EVENT_NOT_FOUND,
          message: 'ไม่พบกิจกรรมที่ค้นหา',
        });
      }

      const dateOptionIds = new Set(event.dateOptions.map((d) => d.id));
      for (const answer of data.answers) {
        if (!dateOptionIds.has(answer.dateOptionId)) {
          throw new NotFoundException({
            code: ErrorCodes.DATE_OPTION_NOT_FOUND,
            message: 'ไม่พบตัวเลือกวันที่ที่ค้นหา',
            details: {
              invalidDateOptionId: answer.dateOptionId,
            },
          });
        }
      }

      // Delete existing answers and create new ones
      await this.prisma.answer.deleteMany({
        where: { voteId },
      });

      await this.prisma.answer.createMany({
        data: data.answers.map((a) => ({
          voteId,
          dateOptionId: a.dateOptionId,
          value: a.value as 'yes' | 'maybe' | 'no',
        })),
      });
    }

    const updatedVote = await this.prisma.vote.update({
      where: { id: voteId },
      data: {
        ...(data.name !== undefined && { name: data.name }),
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

    return updatedVote;
  }

  async delete(voteId: string, voteToken: string) {
    const vote = await this.prisma.vote.findUnique({
      where: { id: voteId },
      include: {
        event: {
          select: { status: true, expiresAt: true },
        },
      },
    });

    if (!vote) {
      throw new NotFoundException({
        code: ErrorCodes.VOTE_NOT_FOUND,
        message: 'ไม่พบการโหวตที่ค้นหา',
      });
    }

    if (this.isEventExpired(vote.event.expiresAt)) {
      throw new GoneException({
        code: ErrorCodes.EVENT_EXPIRED,
        message: 'กิจกรรมนี้หมดอายุแล้ว',
      });
    }

    if (vote.event.status === 'LOCKED') {
      throw new ForbiddenException({
        code: ErrorCodes.EVENT_LOCKED,
        message: 'กิจกรรมนี้ถูกล็อคแล้ว ไม่สามารถแก้ไขได้',
      });
    }

    if (voteToken !== vote.voteToken) {
      throw new ForbiddenException({
        code: ErrorCodes.INVALID_VOTE_TOKEN,
        message: 'รหัสโหวตไม่ถูกต้อง',
      });
    }

    await this.prisma.vote.delete({
      where: { id: voteId },
    });

    return;
  }
}
