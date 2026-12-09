import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { AuthResponse, UserDto } from '@supportdesk/shared';
import type { AppEnv } from '../config/env';
import { AUTH_REQUESTS_PER_WINDOW, RATE_LIMIT_WINDOW_MS } from '../config/rate-limits';
import { AuthService, IssuedTokens } from './auth.service';
import { LoginDto, RegisterDto } from './dto/auth.dto';
import { CurrentUser, LocalAuthGuard, Public } from './guards';
import type { AuthUser } from './strategies';

export const REFRESH_COOKIE = 'sd_refresh';
// Scope the cookie to auth endpoints so it is not sent with every API call.
const REFRESH_COOKIE_PATH = '/api/auth';

/**
 * Copy of the short-lived access token for Next.js server rendering only. It is
 * httpOnly (unreadable by page scripts) and SameSite=Strict, and the API never
 * authenticates from cookies (Bearer header only), so it adds no CSRF surface.
 */
export const ACCESS_COOKIE = 'sd_access';
const ACCESS_COOKIE_PATH = '/';

const credentialThrottle = { default: { limit: AUTH_REQUESTS_PER_WINDOW, ttl: RATE_LIMIT_WINDOW_MS } };

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService<AppEnv, true>,
  ) {}

  @Public()
  @Throttle(credentialThrottle)
  @Post('register')
  async register(@Body() dto: RegisterDto, @Res({ passthrough: true }) res: Response): Promise<AuthResponse> {
    return this.respondWithTokens(res, await this.auth.register(dto));
  }

  /** Credentials are verified by the Passport local strategy before this handler runs. */
  @Public()
  @UseGuards(LocalAuthGuard)
  @HttpCode(200)
  @Throttle(credentialThrottle)
  @Post('login')
  async login(
    @Req() req: Request & { user: UserDto },
    @Body() _dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    return this.respondWithTokens(res, await this.auth.issueTokens(req.user));
  }

  /** Rotates the refresh token cookie and returns a new access token. */
  @Public()
  @ApiCookieAuth(REFRESH_COOKIE)
  @HttpCode(200)
  @Post('refresh')
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<AuthResponse> {
    try {
      return this.respondWithTokens(res, await this.auth.refresh(req.cookies?.[REFRESH_COOKIE]));
    } catch (error) {
      this.clearCookie(res);
      throw error;
    }
  }

  @Public()
  @ApiCookieAuth(REFRESH_COOKIE)
  @HttpCode(204)
  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(req.cookies?.[REFRESH_COOKIE]);
    this.clearCookie(res);
  }

  @ApiBearerAuth()
  @Get('me')
  me(@CurrentUser() user: AuthUser): Promise<UserDto> {
    return this.auth.me(user.id);
  }

  private respondWithTokens(res: Response, tokens: IssuedTokens): AuthResponse {
    const secure = this.config.get('COOKIE_SECURE', { infer: true });
    res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
      httpOnly: true,
      secure,
      sameSite: 'strict',
      path: REFRESH_COOKIE_PATH,
      expires: tokens.refreshExpiresAt,
    });
    res.cookie(ACCESS_COOKIE, tokens.accessToken, {
      httpOnly: true,
      secure,
      sameSite: 'strict',
      path: ACCESS_COOKIE_PATH,
      maxAge: this.config.get('JWT_ACCESS_TTL_SECONDS', { infer: true }) * 1000,
    });
    return { accessToken: tokens.accessToken, user: tokens.user };
  }

  private clearCookie(res: Response): void {
    res.clearCookie(REFRESH_COOKIE, { path: REFRESH_COOKIE_PATH });
    res.clearCookie(ACCESS_COOKIE, { path: ACCESS_COOKIE_PATH });
  }
}
