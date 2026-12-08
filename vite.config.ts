import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const environment = (globalThis as typeof globalThis & { process?: { env?: Record<string, string | undefined> } }).process?.env
const basePath = environment?.VITE_BASE_PATH || './'

export default defineConfig({
  plugins: [react()],
  base: basePath,
})
