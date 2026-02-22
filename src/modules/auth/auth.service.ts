import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../database/prisma.service';
import { JwtPayload } from '../../common/interfaces/jwt-payload.interface';
import { nanoid } from 'nanoid';
import * as bcrypt from 'bcryptjs';

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

// Type definitions for OAuth responses
interface GoogleTokens {
  access_token: string;
  refresh_token?: string;
}

interface GoogleUserInfo {
  sub: string;
  email: string;
  name?: string;
  picture?: string;
}

interface LineTokens {
  access_token: string;
  refresh_token?: string;
  id_token: string;
}

interface LineUserInfo {
  sub: string;
  email?: string;
  name?: string;
  picture?: string;
}

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private configService: ConfigService,
  ) {}

  async hashPassword(password: string): Promise<string> {
    return bcrypt.hash(password, 12);
  }

  async comparePassword(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }

  async createSession(
    userId: string,
    userAgent?: string,
    ipAddress?: string,
  ): Promise<SessionTokens> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        subscription: {
          select: { tier: true },
        },
      },
    });

    if (!user) {
      throw new Error('User not found');
    }

    // Generate refresh token
    const refreshToken = nanoid(32);
    const refreshTokenExpiry = new Date();
    refreshTokenExpiry.setDate(
      refreshTokenExpiry.getDate() +
        this.configService.get<number>('jwt.refreshTokenExpiryDays', 30),
    );

    // Store refresh token
    await this.prisma.session.create({
      data: {
        userId,
        token: refreshToken,
        userAgent,
        ipAddress,
        expiresAt: refreshTokenExpiry,
      },
    });

    // Generate JWT access token
    const payload: JwtPayload = {
      userId: user.id,
      email: user.email,
      tier: user.subscription?.tier ?? 'FREE',
    };

    const accessToken = this.jwtService.sign(payload, {
      expiresIn: this.configService.get<string>('jwt.accessTokenExpiry', '15m'),
    });

    return {
      accessToken,
      refreshToken,
      expiresIn: 15 * 60, // 15 minutes in seconds
    };
  }

  async refreshAccessToken(refreshToken: string): Promise<SessionTokens | null> {
    const session = await this.prisma.session.findUnique({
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
    });

    if (!session || session.expiresAt < new Date()) {
      return null;
    }

    // Delete old session (token rotation)
    await this.prisma.session.delete({
      where: { id: session.id },
    });

    // Create new session
    return this.createSession(
      session.user.id,
      session.userAgent ?? undefined,
      session.ipAddress ?? undefined,
    );
  }

  async invalidateSession(refreshToken: string): Promise<void> {
    await this.prisma.session.deleteMany({
      where: { token: refreshToken },
    });
  }

  async register(
    email: string,
    password: string,
    name?: string,
    userAgent?: string,
    ipAddress?: string,
  ) {
    // Check if user exists
    const existingUser = await this.prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      throw new UnauthorizedException({
        error: 'อีเมลนี้ถูกใช้งานแล้ว',
        code: 'EMAIL_EXISTS',
      });
    }

    // Create user
    const passwordHash = await this.hashPassword(password);
    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        name,
      },
    });

    // Create free subscription
    await this.prisma.subscription.create({
      data: {
        userId: user.id,
        tier: 'FREE',
        status: 'ACTIVE',
      },
    });

    // Create session
    const tokens = await this.createSession(user.id, userAgent, ipAddress);

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
      },
      ...tokens,
    };
  }

  async login(
    email: string,
    password: string,
    userAgent?: string,
    ipAddress?: string,
  ) {
    // Find user
    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    if (!user || !user.passwordHash) {
      throw new UnauthorizedException({
        error: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
        code: 'INVALID_CREDENTIALS',
      });
    }

    // Verify password
    const isValid = await this.comparePassword(password, user.passwordHash);
    if (!isValid) {
      throw new UnauthorizedException({
        error: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
        code: 'INVALID_CREDENTIALS',
      });
    }

    // Update last login
    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    // Create session
    const tokens = await this.createSession(user.id, userAgent, ipAddress);

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
      },
      ...tokens,
    };
  }

  async googleOAuth(code: string, userAgent?: string, ipAddress?: string) {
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
    });

    if (!tokenResponse.ok) {
      throw new UnauthorizedException({ error: 'Failed to exchange code' });
    }

    const tokens = (await tokenResponse.json()) as GoogleTokens;

    // Get user info
    const userInfoResponse = await fetch(
      'https://www.googleapis.com/oauth2/v3/userinfo',
      {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      },
    );

    const userInfo = (await userInfoResponse.json()) as GoogleUserInfo;

    if (!userInfo.email) {
      throw new UnauthorizedException({
        error: 'Email not provided by Google',
      });
    }

    // Create or update user
    const user = await this.prisma.user.upsert({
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
    });

    // Create or update OAuth account
    await this.prisma.oAuthAccount.upsert({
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
    });

    // Ensure subscription exists
    await this.prisma.subscription.upsert({
      where: { userId: user.id },
      update: {},
      create: {
        userId: user.id,
        tier: 'FREE',
        status: 'ACTIVE',
      },
    });

    // Create session
    const sessionTokens = await this.createSession(
      user.id,
      userAgent,
      ipAddress,
    );

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
      },
      ...sessionTokens,
    };
  }

  async lineOAuth(code: string, userAgent?: string, ipAddress?: string) {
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
    });

    if (!tokenResponse.ok) {
      throw new UnauthorizedException({ error: 'Failed to exchange code' });
    }

    const tokens = (await tokenResponse.json()) as LineTokens;

    // Verify ID token
    const verifyResponse = await fetch(
      'https://api.line.me/oauth2/v2.1/verify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          id_token: tokens.id_token,
          client_id: process.env.LINE_CHANNEL_ID!,
        }),
      },
    );

    const lineUser = (await verifyResponse.json()) as LineUserInfo;

    if (!lineUser.sub) {
      throw new UnauthorizedException({ error: 'Invalid LINE user' });
    }

    // Use email if available, otherwise use LINE ID
    const email = lineUser.email ?? `line_${lineUser.sub}@kiddugorn.temp`;

    // Check if user exists first to handle name fallback
    const existingUser = await this.prisma.user.findUnique({
      where: { email },
    });

    // Create or update user
    const user = await this.prisma.user.upsert({
      where: { email },
      update: {
        name: lineUser.name ?? existingUser?.name,
        avatarUrl: lineUser.picture,
        lastLoginAt: new Date(),
      },
      create: {
        email,
        name: lineUser.name,
        avatarUrl: lineUser.picture,
        lastLoginAt: new Date(),
      },
    });

    // Create or update OAuth account
    await this.prisma.oAuthAccount.upsert({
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
    });

    // Ensure subscription exists
    await this.prisma.subscription.upsert({
      where: { userId: user.id },
      update: {},
      create: {
        userId: user.id,
        tier: 'FREE',
        status: 'ACTIVE',
      },
    });

    // Create session
    const sessionTokens = await this.createSession(
      user.id,
      userAgent,
      ipAddress,
    );

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
      },
      ...sessionTokens,
    };
  }

  async getCurrentUser(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        subscription: true,
      },
    });

    if (!user) {
      throw new UnauthorizedException({ error: 'User not found' });
    }

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
        subscription: user.subscription,
      },
    };
  }
}
