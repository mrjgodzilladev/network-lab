import { defineConfig } from 'vite'
import solid from 'vite-plugin-solid'

export default defineConfig({
  base: './',
  plugins: [
    solid(),
    {
      name: 'network-lab-production-csp',
      apply: 'build',
      transformIndexHtml: html => html.replace("connect-src 'self'", "connect-src 'none'"),
    },
  ],
})
