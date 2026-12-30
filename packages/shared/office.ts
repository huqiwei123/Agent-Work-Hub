export type OfficeApp = 'word' | 'excel'
export const officeFormats = {
  word: /\.docx$/i,
  excel: /\.(xlsx|csv|tsv)$/i,
}

export function documentApp(name: string) {
  if (officeFormats.word.test(name)) return 'word'
  if (officeFormats.excel.test(name)) return 'excel'
  if (/\.pdf$/i.test(name)) return 'pdf'
}

export function checkSize(bytes: number) {
  if (!bytes || bytes > 32 * 1024 ** 2) throw Error('文件为空或超过 32 MiB')
}
