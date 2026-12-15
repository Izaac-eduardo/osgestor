import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const apiTarget = process.env.OSGESTOR_API_TARGET || 'http://localhost:3000'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    cors: {
      origin: ['http://localhost:5173', 'http://192.168.53.100:5173'],
      credentials: true,
    },
    proxy: {
      '/auth': apiTarget,
      '/health': apiTarget,
      '/admin': apiTarget,
      '/auditoria': apiTarget,
      '/obras': apiTarget,
      '/funcionarios': apiTarget,
      '/ordens-servico': apiTarget,
      '/prefixos-frota': apiTarget,
      '/frotas': apiTarget,
      '/lotacoes': apiTarget,
      '/relatorios': {
        target: apiTarget,
        bypass(request) {
          if (request.headers.accept?.includes('text/html')) return '/index.html'
        },
      },
      '/dashboard': apiTarget,
      '/importacoes-os': apiTarget,
      '/abastecimento': apiTarget,
      '/contabilidade': apiTarget,
      '/manutencao-financeira': apiTarget,
    },
  },
})
