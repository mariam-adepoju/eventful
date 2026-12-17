import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { ValidationPipe, Logger, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  const port = app.get(ConfigService).getOrThrow<number>('PORT');
  app.use(cookieParser());

  app.use(helmet());
  app.setGlobalPrefix('api');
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
    .setDescription('API documentation for the Eventful application')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('api-docs', app, SwaggerModule.createDocument(app, docs));

  app.enableShutdownHooks(['SIGINT', 'SIGTERM']);
  await app.listen(port);
  Logger.log(
    `API: http://localhost:${port}/api/v1  |  Docs: http://localhost:${port}/api-docs`,
    'Bootstrap',
  );
}
await bootstrap();
