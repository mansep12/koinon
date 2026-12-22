import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** The page title and description come from the root brand.json, like every other use of the name. */
function brandInHtml(): Plugin {
  const brand = JSON.parse(readFileSync(new URL('../brand.json', import.meta.url), 'utf8')) as {
    name: string;
    tagline: { es: string };
  };
  const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return {
    name: 'brand-in-html',
    transformIndexHtml: (html) =>
      html.replaceAll('%BRAND_NAME%', escape(brand.name)).replaceAll('%BRAND_TAGLINE%', escape(brand.tagline.es)),
  };
}

export default defineConfig({
  plugins: [react(), brandInHtml()],
  resolve: {
    // One copy of the Stellar SDK for the app and for smart-account-kit.
    dedupe: ['@stellar/stellar-sdk'],
  },
  server: { port: 5173, strictPort: true },
  preview: { port: 5173, strictPort: true },
  build: { target: 'es2022', sourcemap: true },
  test: { include: ['test/**/*.test.ts'], setupFiles: ['test/setup.ts'] },
});
