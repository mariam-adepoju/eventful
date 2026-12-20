import type { NestExpressApplication } from '@nestjs/platform-express';

export function configureCors(
  app: Pick<NestExpressApplication, 'enableCors'>,
  configuredOrigins = process.env.CORS_ORIGINS ?? '',
): void {
  const origins = configuredOrigins
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({
    origin: origins.length ? origins : true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 600,
  });
}
