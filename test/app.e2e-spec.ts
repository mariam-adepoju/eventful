import { INestApplication, VersioningType } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { DatabaseService } from './../src/database/database.service.js';
import { UsersService } from './../src/users/users.service.js';

describe('App (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DatabaseService)
      .useValue({
        db: {
          execute: async () => undefined,
        },
      })
      .overrideProvider(UsersService)
      .useValue({
        createUser: async (data: Record<string, unknown>) => ({
          id: 'f14d9120-9306-4f79-ae48-75c45245ea31',
          name: data.name,
          email: data.email,
          passwordHash: data.passwordHash,
          hashedRefreshToken: null,
          role: 'EVENTEE',
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          updatedAt: new Date('2026-01-01T00:00:00.000Z'),
        }),
        saveRefreshTokenHash: async () => undefined,
        replaceRefreshTokenHash: async () => true,
      })
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({
      type: VersioningType.URI,
      defaultVersion: '1',
    });
    await app.init();
  });

  it('/api/v1/health (GET)', () => {
    return request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200)
      .expect(({ body }) => {
        expect(body.success).toBe(true);
        expect(body.data.status).toBe('ok');
        expect(body.statusCode).toBe(200);
      });
  });

  it('/api/v1/health/ready (GET)', () => {
    return request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .expect(200)
      .expect(({ body }) => {
        expect(body.success).toBe(true);
        expect(body.data.status).toBe('ready');
      });
  });

  it('registers an account and returns an access token', () => {
    return request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Ada Lovelace',
        email: 'ada@example.com',
        password: 'StrongPass123',
        role: 'EVENTEE',
      })
      .expect(201)
      .expect(({ body }) => {
        expect(body.success).toBe(true);
        expect(body.data.accessToken).toEqual(expect.any(String));
        expect(body.data.user.role).toBe('EVENTEE');
      });
  });

  afterEach(async () => {
    await app.close();
  });
});
