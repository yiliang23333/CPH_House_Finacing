import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig(({ command }) => ({
  plugins: [react(), {
    name: 'development-refresh-csp',
    transformIndexHtml(html) {
      return command === 'serve' ? html.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'") : html
    },
  }],
  base: process.env.GITHUB_ACTIONS ? '/CPH_House_Finacing/' : '/',
  test: { include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'] },
}))
