import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: process.env.DEBTRELAY_BASE || '/herramientas/debtrelay/',
  plugins: [react()],
  build: { target: 'es2022' },
})
