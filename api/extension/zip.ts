import { buildExtensionZipBuffer } from '../../server/extensionZip.ts';

interface ApiRequest {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
  headers: Record<string, string | string[] | undefined>;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
  send: (body: Buffer) => void;
  end: () => void;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  try {
    const storeParam = req.query?.store;
    const storeOnly = storeParam === '1' || storeParam === 'true';

    const envAppUrl = process.env.APP_URL?.trim();
    const protoHeader = req.headers['x-forwarded-proto'];
    const proto = (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader)?.split(',')[0] || 'https';
    const hostHeader = req.headers['x-forwarded-host'] || req.headers.host;
    const host = (Array.isArray(hostHeader) ? hostHeader[0] : hostHeader) || 'localhost:3000';
    const derivedOrigin =
      envAppUrl && /^https?:\/\//i.test(envAppUrl) ? envAppUrl : `${proto}://${host}`;

    const zipBuffer = await buildExtensionZipBuffer(derivedOrigin, storeOnly);
    const filename = storeOnly ? 'pagelens-webstore.zip' : 'pagelens-extension.zip';
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.status(200).send(zipBuffer);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not build Chrome extension ZIP.';
    console.error('[GET /api/extension/zip]', message);
    res.status(500).json({ error: message });
  }
}
