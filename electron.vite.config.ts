import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

const lite = process.env.MODMIND_EDITION === 'lite'
const define = { 'process.env.MODMIND_EDITION': JSON.stringify(lite ? 'lite' : 'full') }

export default defineConfig({
  main: {
    define,
    plugins: [externalizeDepsPlugin({ exclude: ['jfxr'] })]
  },
  preload: {
    plugins: [externalizeDepsPlugin()]
  },
  renderer: {
    define,
    publicDir: resolve('resources/renderer-public'),
    build: {
      minify: true
    },
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@shared': resolve('src/shared')
      }
    },
    plugins: [react()]
  }
})
