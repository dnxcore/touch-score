import { defineConfig, type Plugin } from 'vite';

// The built page may only load its own files and read from the two Testnet services.
const policy = [
  "default-src 'self'",
  "connect-src https://horizon-testnet.stellar.org https://soroban-testnet.stellar.org",
  "img-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

// Added at build time only: the dev server needs inline scripts for reloading.
const contentSecurityPolicy: Plugin = {
  name: 'content-security-policy',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' },
  ],
};

// Relative base so the built page also works from a project sub-path (GitHub Pages).
export default defineConfig({
  base: './',
  plugins: [contentSecurityPolicy],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
