import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_NAME: z.string().trim().min(1).default('Eventful'),
  DATABASE_URL: z
    .string()
    .url()
    .refine((value) => /^postgres(?:ql)?:\/\//i.test(value), {
      message: 'DATABASE_URL must be a PostgreSQL connection URL',
    }),
});

export const validateEnv = (env: Record<string, unknown>) =>
  envSchema.parse(env);
