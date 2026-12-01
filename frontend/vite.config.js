import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    // En dev, le front tape /api sur le même origin : pas de CORS, pas d'URL
    // d'API à configurer côté client.
    proxy: {
      '/api': {
        target: process.env.VITE_API_TARGET ?? 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
  // Pas de sourcemaps en production : elles publieraient le code source
  // commenté. VITE_SOURCEMAP=true pour déboguer un build.
  build: { outDir: 'dist', sourcemap: process.env.VITE_SOURCEMAP === 'true' },
});
