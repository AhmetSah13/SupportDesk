/**
 * Validates and normalizes environment variables at startup so the app fails
 * fast on missing or weak configuration instead of at the first request.
 * Local service URLs default to the docker-compose ports; secrets never have defaults.
 */
export interface AppEnv {
  DATABASE_URL: string;
  PORT: number;
  WEB_ORIGIN: string;
  JWT_ACCESS_SECRET: string;
  JWT_ACCESS_TTL_SECONDS: number;
  REFRESH_TOKEN_TTL_DAYS: number;
  COOKIE_SECURE: boolean;
  // Phase 3 integrations
  MONGODB_URI: string;
  REDIS_URL: string;
  SMTP_HOST: string;
  SMTP_PORT: number;
  MAIL_FROM: string;
  /** Empty means real AWS S3 (endpoint resolved by the SDK). */
  S3_ENDPOINT: string;
  S3_REGION: string;
  S3_BUCKET: string;
  /** Optional: when unset, the AWS SDK default credential chain is used. */
  S3_ACCESS_KEY_ID: string | undefined;
  S3_SECRET_ACCESS_KEY: string | undefined;
  SLA_CHECK_INTERVAL_SECONDS: number;
}

const MIN_SECRET_LENGTH = 32;

function required(raw: Record<string, unknown>, key: string): string {
  const value = raw[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

function optional(raw: Record<string, unknown>, key: string): string | undefined {
  const value = raw[key];
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function positiveInt(raw: Record<string, unknown>, key: string, fallback: number): number {
  const value = raw[key];
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Environment variable ${key} must be a positive integer`);
  }
  return parsed;
}

export function validateEnv(raw: Record<string, unknown>): AppEnv {
  const jwtSecret = required(raw, 'JWT_ACCESS_SECRET');
  if (jwtSecret.length < MIN_SECRET_LENGTH) {
    throw new Error(`JWT_ACCESS_SECRET must be at least ${MIN_SECRET_LENGTH} characters`);
  }
  const s3AccessKey = optional(raw, 'S3_ACCESS_KEY_ID');
  const s3SecretKey = optional(raw, 'S3_SECRET_ACCESS_KEY');
  if (!s3AccessKey !== !s3SecretKey) {
    throw new Error('Set both S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY, or neither');
  }

  return {
    DATABASE_URL: required(raw, 'DATABASE_URL'),
    PORT: positiveInt(raw, 'PORT', 4100),
    WEB_ORIGIN: optional(raw, 'WEB_ORIGIN') ?? 'http://localhost:3100',
    JWT_ACCESS_SECRET: jwtSecret,
    JWT_ACCESS_TTL_SECONDS: positiveInt(raw, 'JWT_ACCESS_TTL_SECONDS', 900),
    REFRESH_TOKEN_TTL_DAYS: positiveInt(raw, 'REFRESH_TOKEN_TTL_DAYS', 7),
    COOKIE_SECURE: raw.COOKIE_SECURE === 'true',
    MONGODB_URI: optional(raw, 'MONGODB_URI') ?? 'mongodb://127.0.0.1:57017/supportdesk',
    REDIS_URL: optional(raw, 'REDIS_URL') ?? 'redis://127.0.0.1:56379',
    SMTP_HOST: optional(raw, 'SMTP_HOST') ?? '127.0.0.1',
    SMTP_PORT: positiveInt(raw, 'SMTP_PORT', 51025),
    MAIL_FROM: optional(raw, 'MAIL_FROM') ?? 'SupportDesk <no-reply@supportdesk.local>',
    S3_ENDPOINT: (raw.S3_ENDPOINT as string | undefined) ?? 'http://127.0.0.1:59000',
    S3_REGION: optional(raw, 'S3_REGION') ?? 'us-east-1',
    S3_BUCKET: optional(raw, 'S3_BUCKET') ?? 'supportdesk-attachments',
    S3_ACCESS_KEY_ID: s3AccessKey,
    S3_SECRET_ACCESS_KEY: s3SecretKey,
    SLA_CHECK_INTERVAL_SECONDS: positiveInt(raw, 'SLA_CHECK_INTERVAL_SECONDS', 300),
  };
}
