import { defineConfig } from 'vite'
import { fixtureTokens } from './tools/fixtureTokens.ts'

export default defineConfig({
  server: { fs: { deny: ['.env', '.env.*', '**/.git/**', '**/*.{crt,pem}', '**/.approvals/**', '**/reports/**'] } },
  build: { license: { fileName: 'third-party-licenses.md' } },
  plugins: [{
    name: 'fixture-tokens',
    resolveId(id) {
      if (id === 'virtual:fixture-tokens') return '\0' + id
    },
    async load(id) {
      if (id === '\0virtual:fixture-tokens') return 'export default ' + JSON.stringify(await fixtureTokens())
    },
  }],
})
