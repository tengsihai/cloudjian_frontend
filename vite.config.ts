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
  },
});
