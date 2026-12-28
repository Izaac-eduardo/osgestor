import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const root = new URL('../../../', import.meta.url)
const read = (relative: string) => readFile(new URL(relative, root), 'utf8')

test('branding da DEMO não expõe identidade real nem mojibake nas áreas de acesso', async () => {
  const sources = await Promise.all([
    read('index.html'),
    read('src/components/Sidebar.tsx'),
    read('src/pages/LoginPage.tsx'),
    read('src/pages/ChangePasswordPage.tsx'),
  ])
  const content = sources.join('\n')
  assert.match(content, /OSGestor DEMO/)
  assert.doesNotMatch(content, /Itaipu|Ordens de ServiÃ§o|ÃƒO|Ã‡|Ã£o|â€”/)
})
