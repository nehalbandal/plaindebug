import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function learnPagesDevPlugin(): Plugin {
  return {
    name: 'learn-pages-dev-routes',
    configureServer(server) {
      server.middlewares.use((request, _response, next) => {
        const url = request.url;
        if (url) {
          const queryIndex = url.indexOf('?');
          const pathname = queryIndex < 0 ? url : url.slice(0, queryIndex);
          if (/^\/learn\/(contract-diffs|payload-redaction|schema-inspection)\/?$/.test(pathname)) {
            const query = queryIndex < 0 ? '' : url.slice(queryIndex);
            request.url = `${pathname.replace(/\/?$/, '/')}index.html${query}`;
          }
        }
        next();
      });
    },
  };
}

export default defineConfig({
  appType: 'mpa',
  plugins: [react(), learnPagesDevPlugin()],
  server: {
    proxy: {
      '/mcp-inspector': {
        target: 'http://127.0.0.1:5174',
        changeOrigin: true,
        ws: true,
      },
      '/schema-diff': {
        target: 'http://127.0.0.1:5175',
        changeOrigin: true,
        ws: true,
      },
      '/redact': {
        target: 'http://127.0.0.1:5176',
        changeOrigin: true,
        ws: true,
      },
    },
  },
});
