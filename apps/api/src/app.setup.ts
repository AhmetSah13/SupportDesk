import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { PrismaExceptionFilter } from './common/prisma-exception.filter';
import type { AppEnv } from './config/env';

/**
 * HTTP pipeline shared by main.ts and the Supertest integration tests, so the
 * tests exercise the same prefix, validation, cookies and security headers as
 * the running API.
 */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get<ConfigService<AppEnv, true>>(ConfigService);

  app.setGlobalPrefix('api');
  // The web app proxies /api through Next.js on the same host; trusting only a
  // loopback hop lets rate limiting see the real client IP from X-Forwarded-For
  // without letting remote clients spoof it. Revisit for real deployments.
  app.set('trust proxy', 'loopback');
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({ origin: config.get('WEB_ORIGIN', { infer: true }), credentials: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new PrismaExceptionFilter());
}
