import { createHash } from 'node:crypto'
import type { Manifest } from '../packages/shared/model.ts'

export function appHash(builtin: boolean, manifest: Manifest, js: Buffer, css: Buffer) {
  return createHash('sha256')
    .update(JSON.stringify([builtin, manifest, js.length]))
    .update(js)
    .update(css)
    .digest('hex')
}
