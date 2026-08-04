import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  // Served from a GitHub Pages project subpath in production; '/' locally.
  // Override with BASE_PATH when deploying somewhere else (Netlify, Cloudflare
  // Pages and friends all serve from the root, so BASE_PATH=/ works there).
  base: process.env.BASE_PATH ?? '/',
  plugins: [react()],
})
