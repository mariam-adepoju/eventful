import { validateEnv } from './env.validation.js';

describe('validateEnv', () => {
  const validEnv = {
    NODE_ENV: 'production',
    APP_NAME: 'eventful',
    APP_URL: 'https://eventful.example.com',
    DATABASE_URL: 'postgresql://user:password@localhost:5432/eventful',
    PAYSTACK_SECRET_KEY: 'sk_test_dummy_key_for_tests',
    QR_SIGNING_SECRET: 'x'.repeat(40),
    JWT_ACCESS_SECRET: 'a-test-access-secret-that-is-at-least-32-characters',
    JWT_ACCESS_EXPIRES_IN: '15m',
    JWT_REFRESH_SECRET: 'a-test-refresh-secret-that-is-at-least-32-characters',
    JWT_REFRESH_EXPIRES_IN: '7d',
  };

  it('coerces the port and applies defaults', () => {
    expect(validateEnv({ ...validEnv, PORT: '4300' })).toEqual({
      ...validEnv,
      PORT: 4300,
    });

    expect(validateEnv(validEnv)).toEqual({
      ...validEnv,
      PORT: 3000,
    });
  });

  it('rejects invalid ports and non-PostgreSQL database URLs', () => {
    expect(() => validateEnv({ ...validEnv, PORT: 'not-a-port' })).toThrow();
    expect(() =>
      validateEnv({ ...validEnv, DATABASE_URL: 'https://localhost/eventful' }),
    ).toThrow();
  });

  it('requires the database and JWT configuration', () => {
    expect(() => validateEnv({})).toThrow();
    expect(() => {
      const { JWT_ACCESS_SECRET: _access, ...withoutAccessSecret } = validEnv;
      validateEnv(withoutAccessSecret);
    }).toThrow();
  });

  it('requires the access JWT secret to be at least 32 bytes', () => {
    expect(() =>
      validateEnv({ ...validEnv, JWT_ACCESS_SECRET: 'a'.repeat(31) }),
    ).toThrow();
    expect(() =>
      validateEnv({ ...validEnv, JWT_ACCESS_SECRET: '😀'.repeat(8) }),
    ).not.toThrow();
  });

  it('requires the access-token expiration to use a supported duration unit', () => {
    expect(() =>
      validateEnv({ ...validEnv, JWT_ACCESS_EXPIRES_IN: '15' }),
    ).toThrow();
  });

  it('accepts an optional Redis URL and rejects invalid values', () => {
    expect(
      validateEnv({ ...validEnv, REDIS_URL: 'redis://localhost:6379' }),
    ).toMatchObject({ REDIS_URL: 'redis://localhost:6379' });
    expect(() =>
      validateEnv({ ...validEnv, REDIS_URL: 'localhost:6379' }),
    ).toThrow();
    expect(validateEnv(validEnv)).not.toHaveProperty('REDIS_URL');
  });

  it('accepts an optional comma-separated CORS origin setting', () => {
    expect(
      validateEnv({
        ...validEnv,
        CORS_ORIGINS: 'https://app.example.com,https://admin.example.com',
      }),
    ).toMatchObject({
      CORS_ORIGINS: 'https://app.example.com,https://admin.example.com',
    });
    expect(validateEnv(validEnv)).not.toHaveProperty('CORS_ORIGINS');
  });
});
