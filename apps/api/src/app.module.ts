import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { GraphQLModule } from '@nestjs/graphql';
import { MongooseModule } from '@nestjs/mongoose';
import { ThrottlerModule } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AttachmentsModule } from './attachments/attachments.module';
import { AuthModule } from './auth/auth.module';
import { formatGraphqlError } from './common/graphql-errors';
import { AppThrottlerGuard } from './common/throttler.guard';
import { type AppEnv, validateEnv } from './config/env';
import { DEFAULT_REQUESTS_PER_WINDOW, RATE_LIMIT_WINDOW_MS } from './config/rate-limits';
import { DashboardModule } from './dashboard/dashboard.module';
import { HealthController } from './health/health.controller';
import { KbModule } from './kb/kb.module';
import { NotificationsModule } from './notifications/notifications.module';
import { OrganizationsModule } from './organizations/organizations.module';
import { PrismaModule } from './prisma/prisma.module';
import { RealtimeModule } from './realtime/realtime.module';
import { RedisThrottlerStorage } from './redis/redis-throttler.storage';
import { RedisModule } from './redis/redis.module';
import { TicketsModule } from './tickets/tickets.module';

const isProduction = process.env.NODE_ENV === 'production';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    RedisModule,
    // Counters live in Redis so limits hold across restarts and multiple API instances.
    ThrottlerModule.forRootAsync({
      inject: [RedisThrottlerStorage],
      useFactory: (storage: RedisThrottlerStorage) => ({
        throttlers: [{ ttl: RATE_LIMIT_WINDOW_MS, limit: DEFAULT_REQUESTS_PER_WINDOW }],
        storage,
      }),
    }),
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppEnv, true>) => ({ uri: config.get('MONGODB_URI', { infer: true }) }),
    }),
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      // Served at /api/graphql next to the REST API; schema generated in memory (code first).
      path: '/graphql',
      useGlobalPrefix: true,
      autoSchemaFile: true,
      sortSchema: true,
      playground: false,
      introspection: !isProduction,
      includeStacktraceInErrorResponses: false,
      formatError: formatGraphqlError,
      context: ({ req, res }: { req: Request; res: Response }) => ({ req, res }),
    }),
    PrismaModule,
    AuthModule,
    OrganizationsModule,
    TicketsModule,
    DashboardModule,
    RealtimeModule,
    NotificationsModule,
    KbModule,
    AttachmentsModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: AppThrottlerGuard }],
})
export class AppModule {}
