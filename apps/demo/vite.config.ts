import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  resolve: {
    // Deduplicate React to ensure only one instance is used
    dedupe: ['react', 'react-dom'],
    // Resolve workspace packages from their TypeScript source so Vite
    // compiles them directly — this avoids stale pre-bundled cache entries
    // that persist even after rebuilding the packages' dist/ directories.
    // Use array form so specific /styles subpaths match before package entry aliases
    alias: [
      { find: '@setemiojo/playground-core/styles', replacement: path.resolve(__dirname, '../../packages/core/src/styles/playground.css') },
      { find: '@setemiojo/playground-react/styles', replacement: path.resolve(__dirname, '../../packages/react/src/styles/playground.css') },
      { find: '@setemiojo/playground-core', replacement: path.resolve(__dirname, '../../packages/core/src/index.ts') },
      { find: '@setemiojo/playground-react', replacement: path.resolve(__dirname, '../../packages/react/src/index.ts') },
      { find: '@setemiojo/playground-templates', replacement: path.resolve(__dirname, '../../packages/templates/src/index.ts') },
    ],
  },
  optimizeDeps: {
    // Workspace packages are now resolved from source via alias above;
    // only pre-bundle their heavy third-party deps for faster startup.
    exclude: [
      '@setemiojo/playground-core',
      '@setemiojo/playground-react',
      '@setemiojo/playground-templates',
      'monaco-editor',
    ],
  },
  build: {
    // Ensure proper chunking to avoid duplicate React (do not match packages/react)
    rollupOptions: {
      output: {
        codeSplitting: {
          groups: [
            { test: /[\\/]node_modules[\\/](react|react-dom)[\\/]/, name: 'react' },
          ],
        },
      },
    },
  },
})
