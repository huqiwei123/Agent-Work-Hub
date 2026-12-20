import type { Login } from '../../packages/shared/browser'

export type Account = Login & { id: string; title: string; note: string; favorite: boolean; changed: number }
type Sealed = { version: 1; salt: string; iv: string; ciphertext: string }
export type Vault = { key: CryptoKey; salt: string; accounts: Account[] }

const encode = new TextEncoder()
function base64(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(binary)
}
const bytes = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0))
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))

export function readVault(value: unknown): Sealed | undefined {
  if (Array.isArray(value) && !value.length) return
  const saved = value as Sealed
  if (saved?.version !== 1 || typeof saved.salt !== 'string' || typeof saved.iv !== 'string' ||
      typeof saved.ciphertext !== 'string' || !saved.ciphertext)
    throw Error('密码箱格式异常，已保留原始数据')
  return saved
}

export async function unlock(master: string, saved?: Sealed): Promise<Vault> {
  if (!saved && master.length < 12) throw Error('主密码至少需要 12 个字符')
  const salt = saved?.salt ?? base64(random(16))
  try {
    const material = await crypto.subtle.importKey('raw', encode.encode(master), 'PBKDF2', false, ['deriveKey'])
    const key = await crypto.subtle.deriveKey({
      name: 'PBKDF2', salt: bytes(salt), iterations: 600000, hash: 'SHA-256',
    }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    if (!saved) return { key, salt, accounts: [] }
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(saved.iv) }, key, bytes(saved.ciphertext))
    const accounts = JSON.parse(new TextDecoder().decode(plain))
    if (!Array.isArray(accounts)) throw Error()
    return { key, salt, accounts }
  } catch {
    throw Error(saved ? '主密码不正确或密码箱数据已损坏' : '无法创建加密密码箱')
  }
}

export async function seal(vault: Vault): Promise<Sealed> {
  const iv = random(12)
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, vault.key,
    encode.encode(JSON.stringify(vault.accounts)))
  return { version: 1, salt: vault.salt, iv: base64(iv), ciphertext: base64(new Uint8Array(encrypted)) }
}

export function generatePassword() {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@'
  return Array.from(random(24), n => alphabet[n & 63]).join('')
}
