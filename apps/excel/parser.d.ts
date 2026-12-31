declare module 'fast-formula-parser' {
  type Point = { row: number; col: number }
  type CellRef = Point & { sheet: string }
  type RangeRef = { sheet: string; from: Point; to: Point }
  export type Scalar = string | number | boolean | null | Error
  export type Argument = { value:Scalar|Scalar[][]; isArray?:boolean; isCellRef?:boolean; isRangeRef?:boolean }
  export default class Parser {
    constructor(options: {
      onCell:(cell:CellRef)=>unknown
      onRange:(range:RangeRef)=>unknown[][]
      functions?:Record<string,(...args:Argument[])=>Scalar>
    })
    parse(input: string, position: CellRef): unknown
    static DepParser: new (options: object) => { parse(expr: string, position: CellRef): (CellRef | RangeRef)[] }
    static FormulaError: { REF:Error; VALUE:Error; NUM:Error; DIV0:Error; NA:Error; errorMap:Map<string,Error> }
  }
}
