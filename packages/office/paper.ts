export const paperSizes = {
  A4:[210,297],A3:[297,420],A5:[148,210],B5:[176,250],Letter:[215.9,279.4],Legal:[215.9,355.6],
} as const
export const papers = Object.keys(paperSizes) as (keyof typeof paperSizes)[]
export type Paper = keyof typeof paperSizes
export type PageBox = { paper:Paper; landscape:boolean; top:number; bottom:number; left:number; right:number }

export function pageSize(page:PageBox) {
  const [w,h] = paperSizes[page.paper]
  const width = page.landscape ? h : w
  const height = page.landscape ? w : h
  return {
    width,height,
    bodyWidth:(width-page.left-page.right)*96/25.4,
    bodyHeight:(height-page.top-page.bottom)*96/25.4,
  }
}
