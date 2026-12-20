import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import {
  ValidationPipe,
  Logger,
  RequestMethod,
  VersioningType,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { configureCors } from './config/cors.js';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
  });
  app.set('trust proxy', 1);
  configureCors(app);
  const port = app.get(ConfigService).getOrThrow<number>('PORT');
  app.use(cookieParser());

  app.use(helmet());
  app.setGlobalPrefix('api', {
    exclude: [{ path: 'events/:slug', method: RequestMethod.GET }],
  });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const docs = new DocumentBuilder()
    .setTitle('Eventful API')
    .setDescription(
      'Event discovery, ticket purchases, QR check-in, reminders, analytics, and social sharing. Authenticate with a bearer access token where required.',
    )
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup(
    'api-docs',
    app,
    SwaggerModule.createDocument(app, docs),
    {
      swaggerOptions: {
        displayRequestDuration: true,
        filter: true,
        persistAuthorization: true,
      },
    },
  );

  app.enableShutdownHooks(['SIGINT', 'SIGTERM']);
  await app.listen(port);
  Logger.log(
    `API: http://localhost:${port}/api/v1  |  Docs: http://localhost:${port}/api-docs`,
    'Bootstrap',
  );
}
await bootstrap();
