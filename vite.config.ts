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
    // 生成 hidden sourcemap：不写 sourceMappingURL，发布时从 S3 上传中排除，仅作为 CI artifact 保留用于堆栈还原。
    sourcemap: 'hidden',
    // 与 README「浏览器支持」一致的最低基线：color-mix() 需要 Chromium 111 / Firefox 113 / Safari 16.2+，
    // 这里取 Safari 16.4（原 lookbehind 语法最早支持的 Safari 版本）作为统一基线。
    target: ['safari16.4', 'chrome111', 'firefox113'],
    rollupOptions: {
      output: {
        manualChunks(id) {
          // Vite 的动态预加载助手被主入口与所有懒加载 chunk 共用，固定放在首屏块，
          // 否则它落进 codemirror 块会让 index.html 预加载整个编辑器。
          if (id.includes('preload-helper')) return 'react';
          if (!id.includes('/node_modules/') || id.endsWith('.css')) return undefined;
          // React 被 @uiw/react-codemirror 依赖；显式分块，避免 manualChunks 把
          // React 一并吞进 codemirror 供应商块导致首屏被迫加载整个编辑器。
          if (
            id.includes('/node_modules/react/') ||
            id.includes('/node_modules/react-dom/') ||
            id.includes('/node_modules/scheduler/') ||
            id.includes('/node_modules/@babel/runtime/')
          ) {
            return 'react';
          }
          // 只收编辑器核心与静态依赖；@codemirror/lang-* 语言包仍由
          // language-data 动态 import 按需加载，不能塞进同一个供应商块。
          if (
            id.includes('/node_modules/@codemirror/state/') ||
            id.includes('/node_modules/@codemirror/view/') ||
            id.includes('/node_modules/@codemirror/language/') ||
            id.includes('/node_modules/@codemirror/language-data/') ||
            id.includes('/node_modules/@codemirror/commands/') ||
            id.includes('/node_modules/@codemirror/search/') ||
            id.includes('/node_modules/@codemirror/autocomplete/') ||
            id.includes('/node_modules/@codemirror/lint/') ||
            id.includes('/node_modules/@codemirror/lang-markdown/') ||
            id.includes('/node_modules/@codemirror/theme-one-dark/') ||
            id.includes('/node_modules/@lezer/common/') ||
            id.includes('/node_modules/@lezer/highlight/') ||
            id.includes('/node_modules/@lezer/lr/') ||
            id.includes('/node_modules/@lezer/markdown/') ||
            id.includes('/node_modules/@uiw/react-codemirror/') ||
            id.includes('/node_modules/@uiw/codemirror-extensions-basic-setup/') ||
            id.includes('/node_modules/codemirror-markdown-tables/')
          ) {
            return 'codemirror';
          }
          if (id.includes('/node_modules/katex/')) return 'katex';
          return undefined;
        },
      },
    },
  },
});
