import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const outFile = path.resolve('api', 'index.mjs');
fs.mkdirSync(path.dirname(outFile), { recursive: true });

await build({
  entryPoints: ['server/vercelEntry.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  packages: 'external',
  outfile: outFile,
  logLevel: 'info',
});

console.log(`Built Vercel serverless entrypoint: ${outFile}`);
