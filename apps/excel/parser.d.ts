declare module 'fast-formula-parser' {
  type Point = { row: number; col: number }
  type CellRef = Point & { sheet: string }
  type RangeRef = { sheet: string; from: Point; to: Point }
  export default class Parser {
    constructor(options: { onCell: (cell: CellRef) => unknown; onRange: (range: RangeRef) => unknown[][] })
    parse(input: string, position: CellRef): unknown
    static DepParser: new (options: object) => { parse(expr: string, position: CellRef): (CellRef | RangeRef)[] }
    static FormulaError: { REF: object; VALUE: object; errorMap: Map<string, object> }
  }
}
