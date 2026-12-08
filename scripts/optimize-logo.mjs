import sharp from 'sharp'
import { access, mkdir } from 'node:fs/promises'

const source = 'public/images/fuse-cafe-logo.png'
const output = 'public/images/fuse-cafe-logo.webp'

try {
  await access(source)
} catch {
  console.error(`Logo source not found: ${source}`)
  process.exitCode = 1
  process.exit()
}

await mkdir('public/images', { recursive: true })
await sharp(source)
  .rotate()
  .resize({ width: 400, height: 400, fit: 'inside', withoutEnlargement: true })
  .webp({ quality: 92, effort: 6 })
  .toFile(output)
console.log(`Optimized logo written to ${output}`)
