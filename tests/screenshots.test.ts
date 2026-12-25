import { describe, expect, it } from 'vitest';
import { AppHttpError } from '../server/errors.ts';
import { captureWebsiteScreenshots } from '../server/screenshots.ts';
import { parseOrThrow, screenshotRequestSchema } from '../server/validation.ts';

describe('Screenshot capture validation & SSRF protection', () => {
  it('requires explicit permissionGranted: true and rejects private/localhost URLs', () => {
    expect(() =>
      parseOrThrow(screenshotRequestSchema, {
        url: 'https://example.com',
        permissionGranted: false,
      }),
    ).toThrow(AppHttpError);

    expect(() =>
      parseOrThrow(screenshotRequestSchema, {
        url: 'http://localhost:3000',
        permissionGranted: true,
      }),
    ).toThrow(AppHttpError);

    expect(() =>
      parseOrThrow(screenshotRequestSchema, {
        url: 'http://127.0.0.1/admin',
        permissionGranted: true,
      }),
    ).toThrow(AppHttpError);

    const valid = parseOrThrow(screenshotRequestSchema, {
      url: 'example.com/profile',
      permissionGranted: true,
      viewports: ['desktop', 'mobile'],
      format: 'png',
    });
    expect(valid.url).toBe('https://example.com/profile');
    expect(valid.viewports).toEqual(['desktop', 'mobile']);
    expect(valid.format).toBe('png');
  });

  it('rejects private IP / metadata targets with HTTP 400 in captureWebsiteScreenshots', async () => {
    await expect(
      captureWebsiteScreenshots({
        url: 'http://169.254.169.254/latest/meta-data',
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'UNSAFE_OR_INVALID_URL',
    });
  });
});
