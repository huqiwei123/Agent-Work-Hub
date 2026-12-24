import { openJSON, passwordKey, sealJSON, type PasswordKey, type Sealed } from '../../packages/shared/sealed.ts'
import type { Login } from '../../packages/shared/browser'

export type Account = Login & { id: string; title: string; note: string; favorite: boolean; changed: number }
export type Vault = PasswordKey & { accounts: Account[] }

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
  try {
    const keys = await passwordKey(master, saved?.salt)
    const accounts = saved ? await openJSON(keys.key, saved) : []
    if (!Array.isArray(accounts)) throw Error()
    return { ...keys, accounts }
  } catch {
    throw Error(saved ? '主密码不正确或密码箱数据已损坏' : '无法创建加密密码箱')
  }
}

export function seal(vault: Vault) {
  return sealJSON(vault, vault.accounts)
}

export function generatePassword() {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@'
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), n => alphabet[n & 63]).join('')
}
