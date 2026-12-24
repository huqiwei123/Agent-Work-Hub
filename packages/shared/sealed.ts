export type Sealed = { version: 1; salt: string; iv: string; ciphertext: string }
export type PasswordKey = { key: CryptoKey; salt: string }

const encode = new TextEncoder()
function base64(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(binary)
}
const bytes = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0))
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))

export async function passwordKey(password: string, salt = base64(random(16))): Promise<PasswordKey> {
  const material = await crypto.subtle.importKey('raw', encode.encode(password), 'PBKDF2', false, ['deriveKey'])
  const key = await crypto.subtle.deriveKey({
    name: 'PBKDF2', salt: bytes(salt), iterations: 600000, hash: 'SHA-256',
  }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  return { key, salt }
}

export async function openJSON(key: CryptoKey, saved: Sealed): Promise<unknown> {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(saved.iv) }, key, bytes(saved.ciphertext))
  return JSON.parse(new TextDecoder().decode(plain))
}

export async function sealJSON({ key, salt }: PasswordKey, value: unknown): Promise<Sealed> {
  const iv = random(12)
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encode.encode(JSON.stringify(value)))
  return { version: 1, salt, iv: base64(iv), ciphertext: base64(new Uint8Array(encrypted)) }
}
