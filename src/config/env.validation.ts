import { z } from 'zod';

const secret = (name: string) =>
  z.string().refine((v) => Buffer.byteLength(v, 'utf8') >= 32, {
    message: `${name} must be at least 32 bytes`,
  });
const duration = (name: string) =>
  z
    .string()
    .regex(/^\d+[smhd]$/, { message: `${name} must look like 15m, 1h or 7d` });

const envSchema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    NODE_ENV: z
      .enum(['development', 'production', 'test'])
      .default('development'),
    APP_NAME: z.string().trim().min(1).default('Eventful'),
    APP_URL: z.string().url(),
    CORS_ORIGINS: z.string().optional(),
    REDIS_URL: z
      .url()
      .refine((value) => /^rediss?:\/\//i.test(value), {
        message: 'REDIS_URL must use the redis:// or rediss:// protocol',
      })
      .optional(),
    DATABASE_URL: z.url().refine((v) => /^postgres(?:ql)?:\/\//i.test(v), {
      message: 'DATABASE_URL must be a PostgreSQL connection URL',
    }),
    PAYSTACK_SECRET_KEY: z
      .string()
      .startsWith(
        'sk_',
        'must be a Paystack secret key (sk_test_… or sk_live_…)',
      ),
    QR_SIGNING_SECRET: z
      .string()
      .min(32, 'QR_SIGNING_SECRET must be at least 32 characters'),
    JWT_ACCESS_SECRET: secret('JWT_ACCESS_SECRET'),
    JWT_ACCESS_EXPIRES_IN: duration('JWT_ACCESS_EXPIRES_IN'),
    JWT_REFRESH_SECRET: secret('JWT_REFRESH_SECRET'),
    JWT_REFRESH_EXPIRES_IN: duration('JWT_REFRESH_EXPIRES_IN'),
  })
  .refine((env) => env.JWT_ACCESS_SECRET !== env.JWT_REFRESH_SECRET, {
    message: 'JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different',
    path: ['JWT_REFRESH_SECRET'],
  });

export const validateEnv = (env: Record<string, unknown>) =>
  envSchema.parse(env);
