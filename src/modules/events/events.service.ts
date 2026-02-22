import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  GoneException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { ErrorCodes } from '../../common/constants';
import { TIER_FEATURES, SubscriptionTier } from '../../config/subscription.config';
import { nanoid } from 'nanoid';

@Injectable()
export class EventsService {
  constructor(private prisma: PrismaService) {}

  // Helper: Generate organizer key
  generateOrganizerKey(): string {
    return nanoid(16);
  }

  // Helper: Check if event is expired
  isEventExpired(expiresAt: Date): boolean {
    return new Date() > expiresAt;
  }

  // Helper: Calculate expiry date (90 days from now)
  getExpiryDate(): Date {
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 90);
    return expiresAt;
  }

  async create(
    data: {
      title: string;
      description?: string;
      deadline?: string | null;
      creatorName?: string;
      creatorEmail?: string | null;
      location?: string;
      dateOptions: { label: string }[];
    },
    user?: { userId: string; tier: string },
  ) {
    // Get user tier (default to FREE for anonymous users)
    const userTier: SubscriptionTier = (user?.tier as SubscriptionTier) ?? 'FREE';
    const features = TIER_FEATURES[userTier];

    // Check date options limit
    if (data.dateOptions.length > features.maxDateOptions) {
      throw new BadRequestException({
        code: ErrorCodes.VALIDATION_ERROR,
        message: `ตัวเลือกวันที่เกินขีดจำกัด (สูงสุด ${features.maxDateOptions} ตัวเลือก)`,
        details: {
          code: 'DATE_OPTIONS_LIMIT_EXCEEDED',
          limit: features.maxDateOptions,
        },
      });
    }

    // Check event limit for logged-in users
    if (user && features.maxEvents !== -1) {
      const eventCount = await this.prisma.event.count({
        where: { userId: user.userId },
      });

      if (eventCount >= features.maxEvents) {
        throw new BadRequestException({
          code: ErrorCodes.VALIDATION_ERROR,
          message: `คุณสร้างกิจกรรมครบแล้ว (${features.maxEvents} กิจกรรม) กรุณาอัปเกรดเป็น Pro`,
          details: {
            code: 'EVENT_LIMIT_EXCEEDED',
            limit: features.maxEvents,
            currentCount: eventCount,
          },
        });
      }
    }

    const event = await this.prisma.event.create({
      data: {
        title: data.title,
        description: data.description,
        deadline: data.deadline ? new Date(data.deadline) : null,
        creatorName: data.creatorName ?? null,
        creatorEmail: data.creatorEmail ?? null,
        location: data.location ?? null,
        organizerKey: this.generateOrganizerKey(),
        expiresAt: this.getExpiryDate(),
        userId: user?.userId ?? null,
        dateOptions: {
          create: data.dateOptions.map((option, index) => ({
            label: option.label,
            order: index,
          })),
        },
      },
      include: {
        dateOptions: {
          orderBy: { order: 'asc' },
        },
      },
    });

    // Return event with organizer key (only on creation)
    return {
      ...event,
      organizerKey: event.organizerKey,
    };
  }

  async findOne(eventId: string, organizerKey?: string | null) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      include: {
        dateOptions: {
          orderBy: { order: 'asc' },
        },
        _count: {
          select: { votes: true },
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

    // Check if requester is organizer
    const isOrganizer = organizerKey === event.organizerKey;

    // Return event without organizer key (unless organizer)
    const { organizerKey: _, ...eventWithoutKey } = event;
    return {
      ...eventWithoutKey,
      isOrganizer,
    };
  }

  async getVotes(eventId: string, page: number = 1, limit: number = 50) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, status: true, expiresAt: true },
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

    const skip = (page - 1) * limit;

    const [votes, total] = await Promise.all([
      this.prisma.vote.findMany({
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
        orderBy: { order: 'asc' },
        skip,
        take: limit,
      }),
      this.prisma.vote.count({ where: { eventId } }),
    ]);

    return {
      votes,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async update(
    eventId: string,
    data: {
      title?: string;
      description?: string;
      deadline?: string | null;
      location?: string;
    },
    organizerKey?: string | null,
    userId?: string,
  ) {
    if (!organizerKey && !userId) {
      throw new ForbiddenException({
        code: ErrorCodes.MISSING_ORGANIZER_KEY,
        message:
          'ต้องระบุรหัสผู้จัด (organizerKey) ใน query parameter หรือ header',
      });
    }

    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        organizerKey: true,
        userId: true,
        status: true,
        expiresAt: true,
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

    const isOrganizerByKey = organizerKey && organizerKey === event.organizerKey;
    const isOwnerByUser = userId && event.userId === userId;

    if (!isOrganizerByKey && !isOwnerByUser) {
      throw new ForbiddenException({
        code: ErrorCodes.INVALID_ORGANIZER_KEY,
        message: 'รหัสผู้จัดไม่ถูกต้อง',
      });
    }

    const updatedEvent = await this.prisma.event.update({
      where: { id: eventId },
      data: {
        ...(data.title !== undefined && { title: data.title }),
        ...(data.description !== undefined && { description: data.description }),
        ...(data.deadline !== undefined && {
          deadline: data.deadline ? new Date(data.deadline) : null,
        }),
        ...(data.location !== undefined && { location: data.location }),
      },
      include: {
        dateOptions: {
          orderBy: { order: 'asc' },
        },
      },
    });

    const { organizerKey: _, ...eventWithoutKey } = updatedEvent;
    return eventWithoutKey;
  }

  async delete(eventId: string, organizerKey?: string | null, userId?: string) {
    if (!organizerKey && !userId) {
      throw new ForbiddenException({
        code: ErrorCodes.MISSING_ORGANIZER_KEY,
        message:
          'ต้องระบุรหัสผู้จัด (organizerKey) ใน query parameter หรือ header',
      });
    }

    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, organizerKey: true, userId: true },
    });

    if (!event) {
      throw new NotFoundException({
        code: ErrorCodes.EVENT_NOT_FOUND,
        message: 'ไม่พบกิจกรรมที่ค้นหา',
      });
    }

    const isOrganizerByKey = organizerKey && organizerKey === event.organizerKey;
    const isOwnerByUser = userId && event.userId === userId;

    if (!isOrganizerByKey && !isOwnerByUser) {
      throw new ForbiddenException({
        code: ErrorCodes.INVALID_ORGANIZER_KEY,
        message: 'รหัสผู้จัดไม่ถูกต้อง',
      });
    }

    await this.prisma.event.delete({
      where: { id: eventId },
    });

    return;
  }

  async fixDate(
    eventId: string,
    fixedDateIds: string[],
    organizerKey?: string | null,
    userId?: string,
  ) {
    if (!organizerKey && !userId) {
      throw new ForbiddenException({
        code: ErrorCodes.MISSING_ORGANIZER_KEY,
        message:
          'ต้องระบุรหัสผู้จัด (organizerKey) ใน query parameter หรือ header',
      });
    }

    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, organizerKey: true, userId: true, expiresAt: true },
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

    const isOrganizerByKey = organizerKey && organizerKey === event.organizerKey;
    const isOwnerByUser = userId && event.userId === userId;

    if (!isOrganizerByKey && !isOwnerByUser) {
      throw new ForbiddenException({
        code: ErrorCodes.INVALID_ORGANIZER_KEY,
        message: 'รหัสผู้จัดไม่ถูกต้อง',
      });
    }

    // Verify all fixedDateIds exist
    const dateOptions = await this.prisma.dateOption.findMany({
      where: { eventId, id: { in: fixedDateIds } },
    });

    if (dateOptions.length !== fixedDateIds.length) {
      throw new NotFoundException({
        code: ErrorCodes.DATE_OPTION_NOT_FOUND,
        message: 'ไม่พบตัวเลือกวันที่ที่ค้นหา',
      });
    }

    const updatedEvent = await this.prisma.event.update({
      where: { id: eventId },
      data: { fixedDateIds },
      include: {
        dateOptions: {
          orderBy: { order: 'asc' },
        },
      },
    });

    const { organizerKey: _, ...eventWithoutKey } = updatedEvent;
    return eventWithoutKey;
  }

  async lock(
    eventId: string,
    locked: boolean,
    organizerKey?: string | null,
    userId?: string,
  ) {
    if (!organizerKey && !userId) {
      throw new ForbiddenException({
        code: ErrorCodes.MISSING_ORGANIZER_KEY,
        message:
          'ต้องระบุรหัสผู้จัด (organizerKey) ใน query parameter หรือ header',
      });
    }

    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, organizerKey: true, userId: true, expiresAt: true },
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

    const isOrganizerByKey = organizerKey && organizerKey === event.organizerKey;
    const isOwnerByUser = userId && event.userId === userId;

    if (!isOrganizerByKey && !isOwnerByUser) {
      throw new ForbiddenException({
        code: ErrorCodes.INVALID_ORGANIZER_KEY,
        message: 'รหัสผู้จัดไม่ถูกต้อง',
      });
    }

    const updatedEvent = await this.prisma.event.update({
      where: { id: eventId },
      data: { status: locked ? 'LOCKED' : 'OPEN' },
      include: {
        dateOptions: {
          orderBy: { order: 'asc' },
        },
      },
    });

    const { organizerKey: _, ...eventWithoutKey } = updatedEvent;
    return eventWithoutKey;
  }
}
