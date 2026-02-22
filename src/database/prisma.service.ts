import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService
  implements OnModuleInit, OnModuleDestroy
{
  private prisma: PrismaClient;

  constructor() {
    this.prisma = new PrismaClient({
      log:
        process.env.NODE_ENV === 'development'
          ? ['query', 'error', 'warn']
          : ['error'],
    });
  }

  async onModuleInit() {
    await this.prisma.$connect();
  }

  async onModuleDestroy() {
    await this.prisma.$disconnect();
  }

  // Expose Prisma client methods
  get user() {
    return this.prisma.user;
  }

  get session() {
    return this.prisma.session;
  }

  get oAuthAccount() {
    return this.prisma.oAuthAccount;
  }

  get subscription() {
    return this.prisma.subscription;
  }

  get invoice() {
    return this.prisma.invoice;
  }

  get event() {
    return this.prisma.event;
  }

  get dateOption() {
    return this.prisma.dateOption;
  }

  get vote() {
    return this.prisma.vote;
  }

  get answer() {
    return this.prisma.answer;
  }

  // Expose the raw client for transactions
  get client() {
    return this.prisma;
  }
}
