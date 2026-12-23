import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// 产物落在 dist/，由流水线 sync 到 s3://<bucket>/web/ 并失效 CDN。
// CDN 的 viewer-request 白名单只放行 /web/* 与 /users/*/assets/public/*，
// 无扩展名路径才 rewrite 到 /web/index.html —— 所以产物必须挂在 /web/ 下。
export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: '/web/',
  // amazon-cognito-identity-js 仍引用 Node 的 global；浏览器里映射到 globalThis。
  define: { global: 'globalThis' },
  build: {
    outDir: 'dist',
    sourcemap: false,
    // 与 README「浏览器支持」一致的最低基线：color-mix() 需要 Chromium 111 / Firefox 113 / Safari 16.2+，
    // 这里取 Safari 16.4（原 lookbehind 语法最早支持的 Safari 版本）作为统一基线。
    target: ['safari16.4', 'chrome111', 'firefox113'],
  },
});
