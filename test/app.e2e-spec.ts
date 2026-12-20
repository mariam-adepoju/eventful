import {
  INestApplication,
  RequestMethod,
  ValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { DatabaseService } from './../src/database/database.service.js';
import { UsersService } from './../src/users/users.service.js';
import { EventsRepository } from './../src/events/events.repository.js';
import { PurchasesRepository } from './../src/purchases/purchases.repository.js';
import { MAX_TICKETS_PER_USER } from './../src/purchases/purchases.constants.js';
import { configureCors } from './../src/config/cors.js';

const eventId = 'c41ef56f-6109-4ab9-8428-24671ca1a301';
const purchaseId = 'e983aa35-f865-4e49-988c-2ca622c61020';
const event = {
  id: eventId,
  creatorId: '4dfaa9a7-4ab1-4e77-a5e2-b9ce9bdf3e12',
  title: 'Free Community Meetup',
  slug: 'free-community-meetup-a1b2c3',
  description: 'A free community meetup.',
  category: 'MEETUP',
  venue: 'Community Hall',
  address: 'Lagos',
  onlineUrl: null,
  imageUrl: null,
  startAt: new Date(Date.now() + 24 * 3600_000),
  endAt: new Date(Date.now() + 48 * 3600_000),
  timezone: 'Africa/Lagos',
  price: 0,
  currency: 'NGN',
  capacity: 100,
  ticketsSold: 0,
  status: 'PUBLISHED' as const,
  publishedAt: new Date(),
  cancelledAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};
const purchasesRepository = {
  expireStalePending: vi.fn(),
  createWithReservation: vi.fn(),
};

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
          hashedRefreshTokens: [],
          role: 'EVENTEE',
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          updatedAt: new Date('2026-01-01T00:00:00.000Z'),
        }),
        saveRefreshTokenHash: async () => undefined,
        replaceRefreshTokenHash: async () => true,
      })
      .overrideProvider(EventsRepository)
      .useValue({
        findPublic: async () => ({ items: [], total: 0 }),
        findById: async (id: string) => (id === eventId ? event : undefined),
        findBySlug: async (slug: string) =>
          slug === event.slug ? event : undefined,
      })
      .overrideProvider(PurchasesRepository)
      .useValue(purchasesRepository)
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    configureCors(
      app,
      'https://web.eventful.test, https://admin.eventful.test',
    );
    app.enableVersioning({
      type: VersioningType.URI,
      defaultVersion: '1',
    });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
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

  it('allows configured browser origins and handles CORS preflight requests', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/events')
      .set('Origin', 'https://web.eventful.test')
      .expect(200)
      .expect('Access-Control-Allow-Origin', 'https://web.eventful.test');

    await request(app.getHttpServer())
      .options('/api/v1/events')
      .set('Origin', 'https://admin.eventful.test')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type')
      .expect(204)
      .expect('Access-Control-Allow-Origin', 'https://admin.eventful.test')
      .expect('Access-Control-Allow-Methods', /POST/)
      .expect('Access-Control-Allow-Headers', /authorization/i);

    const disallowed = await request(app.getHttpServer())
      .get('/api/v1/events')
      .set('Origin', 'https://unlisted.eventful.test')
      .expect(200);
    expect(disallowed.headers['access-control-allow-origin']).toBeUndefined();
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

  it('lists public events', () => {
    return request(app.getHttpServer())
      .get('/api/v1/events')
      .expect(200)
      .expect(({ body }) => {
        expect(body.success).toBe(true);
        expect(body.data).toEqual([]);
        expect(body.meta.total).toBe(0);
      });
  });

  it('returns social share links for a public event', () => {
    return request(app.getHttpServer())
      .get(`/api/v1/share/${event.slug}/links`)
      .expect(200)
      .expect(({ body }) => {
        expect(body.data.url).toContain(`/api/v1/share/${event.slug}`);
        expect(body.data.links).toMatchObject({
          whatsapp: expect.stringContaining('wa.me'),
          x: expect.stringContaining('x.com/intent/tweet'),
          facebook: expect.stringContaining('facebook.com/sharer'),
          linkedin: expect.stringContaining('linkedin.com/sharing'),
          email: expect.stringContaining('mailto:'),
        });
      });
  });

  it('serves the event routes under /api/v1 (my-events is protected, unknown id is 404)', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/events/my-events')
      .expect(401);
    const res = await request(app.getHttpServer())
      .get('/api/v1/events/00000000-0000-4000-8000-000000000000')
      .expect(404);
    expect(res.body.message).toBe('Event not found');
  });

  it('serves an Open Graph event page', () => {
    return request(app.getHttpServer())
      .get(`/api/v1/share/${event.slug}`)
      .expect(200)
      .expect('Content-Type', /text\/html/)
      .expect(({ text }) => {
        expect(text).toContain('property="og:title"');
        expect(text).toContain('Free Community Meetup');
      });
  });

  it('registers the ticket routes', () => {
    return request(app.getHttpServer()).get('/api/v1/tickets/me').expect(401);
  });

  it('creates a free ticket purchase through the authenticated HTTP route', async () => {
    purchasesRepository.expireStalePending.mockResolvedValue(0);
    purchasesRepository.createWithReservation.mockResolvedValue({
      purchase: {
        id: purchaseId,
        userId: 'f14d9120-9306-4f79-ae48-75c45245ea31',
        eventId,
        quantity: 2,
        unitPrice: 0,
        totalAmount: 0,
        currency: 'NGN',
        status: 'PAID',
        reference: 'EVT-TESTREFERENCE',
        authorizationUrl: null,
        accessCode: null,
        expiresAt: new Date(Date.now() + 15 * 60_000),
        paidAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });

    const registration = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Ada Lovelace',
        email: 'purchase@example.com',
        password: 'StrongPass123',
        role: 'EVENTEE',
      })
      .expect(201);
    const accessToken = registration.body.data.accessToken as string;

    await request(app.getHttpServer())
      .post(`/api/v1/events/${eventId}/purchases`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ quantity: 2 })
      .expect(201)
      .expect(({ body }) => {
        expect(body.success).toBe(true);
        expect(body.data.purchase.id).toBe(purchaseId);
        expect(body.data.purchase.status).toBe('PAID');
        expect(body.data.checkout).toBeNull();
      });

    expect(purchasesRepository.createWithReservation).toHaveBeenCalledWith(
      expect.objectContaining({ eventId, quantity: 2 }),
      MAX_TICKETS_PER_USER,
    );
  });

  afterEach(async () => {
    await app.close();
  });
});
