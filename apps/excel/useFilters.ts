import { computed, ref, type Ref } from 'vue'
import { address, used, type Sheet } from './grid'

type Filter = { needle?:string; allowed?:Set<string> }
export function useFilters(tab:Ref<Sheet>, display:(key:string)=>string) {
  const column = ref<number>()
  const rules = ref<Record<number,Filter>>({})
  const active = computed(()=>Object.keys(rules.value).map(Number))
  const filtering = computed(()=>active.value.length>0)
  const choosing = ref(false)
  const hiddenRows = computed(()=>new Set(tab.value.hiddenRows))
  const hiddenCols = computed(()=>new Set(tab.value.hiddenCols))
  const allCols = computed(()=>Array.from({length:tab.value.cols},(_,i)=>i+1).filter(i=>!hiddenCols.value.has(i)))
  const valueAt = (row:number,col:number) => display(address({row,col}))
  function set(col:number,rule:Filter) {
    if (rule.allowed || rule.needle?.trim()) rules.value[col]=rule
    else delete rules.value[col]
  }
  const filter = computed({
    get:()=>column.value ? rules.value[column.value]?.needle ?? '' : '',
    set:(needle:string)=>{
      const n = column.value
      if (n) set(n,{...rules.value[n],needle:needle || undefined})
    },
  })
  function resetFilters() {
    column.value = undefined
    rules.value = {}
    choosing.value = false
  }
  function toggleValues(values?:string[]) {
    const n = column.value
    if (n) set(n,{...rules.value[n],allowed:values ? new Set(values) : undefined})
    choosing.value = false
  }
  function accepts(row:number,skip?:number) {
    for (const col of active.value) {
      if (col===skip) continue
      const {needle,allowed} = rules.value[col]
      const value = valueAt(row,col)
      if (allowed && !allowed.has(value)) return false
      if (needle && !value.toLowerCase().includes(needle.trim().toLowerCase())) return false
    }
    return true
  }
  const values = computed(()=>{
    const entries = new Map<string,number>()
    const col = column.value
    if (!col || !choosing.value) return []
    const last = used(tab.value).row
    for (let row=2;row<=last;row++) {
      if (hiddenRows.value.has(row) || !accepts(row,col)) continue
      const text = valueAt(row,col)
      entries.set(text,(entries.get(text) ?? 0)+1)
    }
    const collator = new Intl.Collator('zh-CN',{numeric:true})
    return [...entries].sort(([a],[b])=>!a || !b ? Number(!a)-Number(!b) : collator.compare(a,b))
  })
  const allRows = computed(() => {
    const list = Array.from({length:tab.value.rows},(_,i)=>i+1).filter(i=>!hiddenRows.value.has(i))
    if (!filtering.value) return list
    const last = used(tab.value).row
    const included = new Set(list.filter(row=>row===1 || row<=last && accepts(row)))
    // A partial vertical merge cannot be rendered without its anchor.
    for (const m of tab.value.merges) {
      if (m.top === m.bottom) continue
      for (let row=m.top; row<=m.bottom; row++) if (included.has(row)) {
        for (let i=m.top; i<=m.bottom; i++) included.add(i)
        break
      }
    }
    return list.filter(row=>included.has(row))
  })
  return { column,filter,rules,active,filtering,choosing,values,allRows,allCols,hiddenRows,hiddenCols,toggleValues,resetFilters }
}
