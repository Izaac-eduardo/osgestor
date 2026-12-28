import { lstatSync, readdirSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'

const allowedExtensions = new Set([
  '.css',
  '.html',
  '.ico',
  '.jpeg',
  '.jpg',
  '.js',
  '.mjs',
  '.png',
  '.svg',
  '.ttf',
  '.webp',
  '.woff',
  '.woff2',
])

function collectUnsafeFiles(root, current = root) {
  const unsafe = []
  for (const entry of readdirSync(current)) {
    const path = join(current, entry)
    const info = lstatSync(path)
    const relativePath = relative(root, path)

    if (info.isSymbolicLink()) {
      unsafe.push(relativePath)
    } else if (info.isDirectory()) {
      unsafe.push(...collectUnsafeFiles(root, path))
    } else if (
      !info.isFile() ||
      /^\.env(?:\.|$)/i.test(entry) ||
      !allowedExtensions.has(extname(entry).toLowerCase())
    ) {
      unsafe.push(relativePath)
    }
  }
  return unsafe
}

const input = process.argv[2]
if (!input) {
  console.error('Uso: node scripts/verify-demo-artifacts.mjs <pasta>')
  process.exitCode = 2
} else {
  const root = resolve(input)
  try {
    const unsafe = collectUnsafeFiles(root)
    if (unsafe.length) {
      console.error(`Artefatos não permitidos no build DEMO:\n${unsafe.map(path => `- ${path}`).join('\n')}`)
      process.exitCode = 1
    } else {
      console.log(`Verificação de artefatos DEMO aprovada: ${root}`)
    }
  } catch (error) {
    console.error(`Não foi possível verificar os artefatos DEMO em ${root}.`, error)
    process.exitCode = 1
  }
}
