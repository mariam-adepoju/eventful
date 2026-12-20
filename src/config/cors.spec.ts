import { configureCors } from './cors.js';

describe('configureCors', () => {
  it('reflects any origin when the setting is empty', () => {
    const app = { enableCors: vi.fn() };

    configureCors(app, '');

    expect(app.enableCors).toHaveBeenCalledWith(
      expect.objectContaining({ origin: true }),
    );
  });

  it('trims and filters the configured origin list', () => {
    const app = { enableCors: vi.fn() };

    configureCors(app, ' https://app.example.com, ,https://admin.example.com ');

    expect(app.enableCors).toHaveBeenCalledWith(
      expect.objectContaining({
        origin: ['https://app.example.com', 'https://admin.example.com'],
      }),
    );
  });
});
