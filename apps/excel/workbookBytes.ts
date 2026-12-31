import { strFromU8, zipSync } from 'fflate'
import { archive } from '../../packages/office/archive.ts'

const comments=/^xl\/(?:comments\d+|comments\/comment\d+)\.xml$/
const relations=/^xl\/worksheets\/_rels\/[^/]+\.rels$/

// ExcelJS resolves notes by its own relative part names and reads rich runs.
// Other writers also use package-absolute targets and plain text runs. Adapt
// those parts only in memory, keeping the original file and workspace source ID.
export function workbookBytes(bytes:Uint8Array) {
  const parts=archive(bytes,'xl/workbook.xml',name=>comments.test(name) || relations.test(name))
  const replacements=new Map<string,string>()
  const aliases=new Map<string,string>()
  for (const [name,content] of Object.entries(parts)) {
    const xml=strFromU8(content)
    let next=xml
    if (comments.test(name)) {
      next=xml.replace(/<text>\s*(<t(?:\s[^>]*)?>[^<]*<\/t>)\s*<\/text>/g,'<text><r>$1</r></text>')
    } else {
      next=xml.replace(/<Relationship\b[^>]*>/g,tag=>{
        if (/TargetMode\s*=\s*["']External["']/i.test(tag)) return tag
        return tag.replace(/(\bTarget\s*=\s*["'])(?:\/xl\/|\.\.\/)((?:comments\/comment|comments)(\d+)\.xml|drawings\/(?:commentsDrawing|vmlDrawing)(\d+)\.vml)(["'])/,
          (_,prefix:string,original:string,note:string,drawing:string,quote:string)=>{
            const relative=note ? 'comments'+note+'.xml' : 'drawings/vmlDrawing'+drawing+'.vml'
            if (relative!==original) aliases.set('xl/'+original,'xl/'+relative)
            return prefix+'../'+relative+quote
          })
      })
    }
    if (xml!==next) replacements.set(name,next)
  }
  if (!replacements.size && !aliases.size) return bytes
  const files=archive(bytes,'xl/workbook.xml',()=>true)
  const encoder=new TextEncoder()
  for (const [path,content] of replacements) files[path]=encoder.encode(content)
  for (const [original,dest] of aliases) {
    if (!files[original] || files[dest]) throw Error('工作表批注的引用无效或重复。')
    files[dest]=files[original]
    delete files[original]
  }
  return zipSync(files,{level:0})
}
