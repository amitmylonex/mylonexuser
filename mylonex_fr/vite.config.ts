import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env }
  if (command === 'build') {
    for (const name of ['VITE_API_URL', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY']) {
      if (!env[name]) throw new Error(`Missing build setting: ${name}`)
    }
    for (const name of ['VITE_API_URL', 'VITE_SUPABASE_URL', 'VITE_ADMIN_URL']) {
      const value = env[name]
      if (!value || (name === 'VITE_API_URL' && value === '/')) continue
      const url = new URL(value)
      if (url.protocol !== 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.username || url.password) {
        throw new Error(`Build setting ${name} must use HTTPS; VITE_API_URL also accepts / for same-origin routing`)
      }
    }
  }
  return {
  plugins: [react()],
  server: { host: 'localhost', port: 5173, strictPort: true },
  }
})
