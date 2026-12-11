import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const localServer = {
  host: '127.0.0.1',
  port: 3002,
  strictPort: true,
  proxy: { '/api': { target: 'http://127.0.0.1:3000', ws: true } },
};

export default defineConfig({
  plugins: [react()],
  server: localServer,
  preview: localServer,
});
