import { validateEnv } from './env.validation.js';

describe('validateEnv', () => {
  const databaseUrl = 'postgresql://user:password@localhost:5432/eventful';

  it('coerces the port and applies defaults', () => {
    expect(validateEnv({ PORT: '4300', DATABASE_URL: databaseUrl })).toEqual({
      PORT: 4300,
      APP_NAME: 'Eventful',
      DATABASE_URL: databaseUrl,
    });
  });

  it('rejects invalid ports and non-PostgreSQL database URLs', () => {
    expect(() =>
      validateEnv({ PORT: 'not-a-port', DATABASE_URL: databaseUrl }),
    ).toThrow();
    expect(() =>
      validateEnv({ DATABASE_URL: 'https://localhost/eventful' }),
    ).toThrow();
  });

  it('requires a database URL', () => {
    expect(() => validateEnv({})).toThrow();
  });
});
