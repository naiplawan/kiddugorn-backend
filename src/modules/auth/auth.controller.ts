import {
  Controller,
  Post,
  Get,
  Body,
  UseGuards,
  Req,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import { z } from 'zod';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators';
import { ZodValidationPipe } from '../../common/pipes';

// Validation schemas
const registerSchema = z.object({
  email: z.string().email('รูปแบบอีเมลไม่ถูกต้อง'),
  password: z.string().min(8, 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร'),
  name: z.string().min(1, 'ต้องระบุชื่อ').max(100).optional(),
});

const loginSchema = z.object({
  email: z.string().email('รูปแบบอีเมลไม่ถูกต้อง'),
  password: z.string().min(1, 'ต้องระบุรหัสผ่าน'),
});

const googleOAuthSchema = z.object({
  code: z.string(),
});

const lineOAuthSchema = z.object({
  code: z.string(),
});

const refreshSchema = z.object({
  refreshToken: z.string(),
});

const logoutSchema = z.object({
  refreshToken: z.string().optional(),
});

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @Throttle({ short: { limit: 5, ttl: 60000 } })
  async register(
    @Body(new ZodValidationPipe(registerSchema))
    body: { email: string; password: string; name?: string },
    @Req() req: Request,
  ) {
    return this.authService.register(
      body.email,
      body.password,
      body.name,
      req.headers['user-agent'],
      req.ip,
    );
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  async login(
    @Body(new ZodValidationPipe(loginSchema))
    body: { email: string; password: string },
    @Req() req: Request,
  ) {
    return this.authService.login(
      body.email,
      body.password,
      req.headers['user-agent'],
      req.ip,
    );
  }

  @Post('google')
  @HttpCode(HttpStatus.OK)
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  async googleOAuth(
    @Body(new ZodValidationPipe(googleOAuthSchema))
    body: { code: string },
    @Req() req: Request,
  ) {
    return this.authService.googleOAuth(
      body.code,
      req.headers['user-agent'],
      req.ip,
    );
  }

  @Post('line')
  @HttpCode(HttpStatus.OK)
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  async lineOAuth(
    @Body(new ZodValidationPipe(lineOAuthSchema))
    body: { code: string },
    @Req() req: Request,
  ) {
    return this.authService.lineOAuth(
      body.code,
      req.headers['user-agent'],
      req.ip,
    );
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Body(new ZodValidationPipe(refreshSchema))
    body: { refreshToken: string },
  ) {
    const tokens = await this.authService.refreshAccessToken(body.refreshToken);

    if (!tokens) {
      return { error: 'Invalid refresh token' };
    }

    return tokens;
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Body(new ZodValidationPipe(logoutSchema))
    body: { refreshToken?: string },
  ) {
    if (body.refreshToken) {
      await this.authService.invalidateSession(body.refreshToken);
    }

    return { success: true };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async getCurrentUser(@CurrentUser('userId') userId: string) {
    return this.authService.getCurrentUser(userId);
  }
}
