export const namedSizes:Record<string,number> = {
  初号:42,小初:36,一号:26,小一:24,二号:22,小二:18,三号:16,小三:15,
  四号:14,小四:12,五号:10.5,小五:9,六号:7.5,小六:6.5,七号:5.5,八号:5,
}
export const pointSizes = [8,9,10,10.5,11,12,14,15,16,18,20,22,24,26,28,32,36,42,48,56,72]
export function nextSize(current:number,delta:number,byPoint=false) {
  if (byPoint) return Math.max(1,Math.min(200,current+delta))
  return delta>0 ? pointSizes.find(n=>n>current) ?? Math.min(200,current+10)
    : pointSizes.findLast(n=>n<current) ?? Math.max(1,current-1)
}
export function parseSize(input:string) {
  const text = input.trim().replace(/(?:pt|磅)$/i,'').trim()
  const n = Object.hasOwn(namedSizes,text) ? namedSizes[text] : Number(text)
  return Number.isFinite(n) && n>=1 && n<=200 ? Math.round(n*2)/2 : undefined
}
export function pointsFor(value:string|undefined,fallback:number) {
  const n = parseFloat(value ?? '')
  if (!Number.isFinite(n)) return fallback
  return value?.endsWith('px') ? Math.round(n*1.5)/2 : n
}
