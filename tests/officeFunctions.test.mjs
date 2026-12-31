import test from 'node:test'
import assert from 'node:assert/strict'
import { calculator } from '../apps/excel/formulas.ts'
import { functions } from '../apps/excel/functions.ts'
import { sheet } from '../apps/excel/grid.ts'

const examples = {
  SUM:['A1:A3',6],
  SUMIF:['A1:A3,">1"',5],
  SUMIFS:['A1:A3,A1:A3,">1"',5],
  SUMPRODUCT:['A1:A3,A1:A3',14],
  AVERAGE:['A1:A3',2],
  AVERAGEIF:['A1:A3,">1"',2.5],
  AVERAGEIFS:['A1:A3,A1:A3,">1"',2.5],
  COUNT:['A1:A3',3],
  COUNTA:['A1:A3',3],
  COUNTIF:['A1:A3,">1"',2],
  COUNTIFS:['A1:A3,">1"',2],
  COUNTBLANK:['A1:A4',1],
  MIN:['A1:A3',1],
  MAX:['A1:A3',3],
  MEDIAN:['A1:A3',2],
  LARGE:['A1:A3,1',3],
  SMALL:['A1:A3,1',1],
  PRODUCT:['A1:A3',6],
  ROUND:['10.27,1',10.3],
  ROUNDDOWN:['10.27,1',10.2],
  ROUNDUP:['10.27,1',10.3],
  INT:['-1.2',-2],
  ABS:['-1',1],
  MOD:['10,3',1],
  SQRT:['4',2],
  POWER:['2,3',8],
  CEILING:['3.8,2',4],
  FLOOR:['3.8,2',2],
  SIGN:['-5',-1],
  PI:['',3.14159265358979],
  SIN:['0',0],
  COS:['0',1],
  TAN:['0',0],
  LOG:['10',1],
  LN:['1',0],
  EXP:['1',2.71828182845905],
  IF:['A1=1,1,0',1],
  IFS:['A1=0,0,A1=1,2',2],
  IFERROR:['1/0,3',3],
  AND:['TRUE,TRUE',true],
  OR:['FALSE,TRUE',true],
  NOT:['FALSE',true],
  TRUE:['',true],
  FALSE:['',false],
  ISNUMBER:['A1',true],
  ISTEXT:['"Hi"',true],
  ISBLANK:['A5',true],
  ISERROR:['1/0',true],
  VLOOKUP:['2,A1:B3,2,FALSE',20],
  HLOOKUP:['1,A1:B3,2,FALSE',2],
  MATCH:['2,A1:A3,0',2],
  INDEX:['A1:B3,2,2',20],
  ROW:['A2',2],
  COLUMN:['B1',2],
  ROWS:['A1:B3',3],
  COLUMNS:['A1:B3',2],
  LEFT:['"abc",2',"ab"],
  RIGHT:['"abc",2',"bc"],
  MID:['"abc",2,1',"b"],
  LEN:['"abc"',3],
  TRIM:['" hi "',"hi"],
  UPPER:['"ab"',"AB"],
  LOWER:['"AB"',"ab"],
  CONCAT:['"abc","def"',"abcdef"],
  CONCATENATE:['"abc","def"',"abcdef"],
  TEXT:['1.23,"0.0"',"1.2"],
  VALUE:['"123"',123],
  DATE:['2024,1,15',45306],
  YEAR:['45306',2024],
  MONTH:['45306',1],
  DAY:['45306',15],
  TODAY:['',"today"],
  NOW:['',"now"],
  RANK:['2,A1:A3,0',2],
  MAXIFS:['A1:A3,A1:A3,">1"',3],
  MINIFS:['A1:A3,A1:A3,">1"',2],
  IFNA:['NA(),3',3],
  ISNA:['NA()',true],
  NA:['',"#N/A"],
  XLOOKUP:['2,A1:A3,B1:B3',20],
  TEXTJOIN:['"-",TRUE,A1:A3',"1-2-3"],
  SUBSTITUTE:['"lemon","mon","g"',"leg"],
  REPLACE:['"ab",1,1,"z"',"zb"],
  FIND:['"a","ba"',2],
  EXACT:['"A","a"',false],
  EDATE:['45306,1',45337],
  EOMONTH:['45306,1',45351],
  DAYS:['10,5',5],
  WEEKDAY:['45306,2',1],
  WEEKNUM:['45306,2',3],
  TIME:['12,30,0',0.520833333333333],
  HOUR:['0.5',12],
  MINUTE:['0.5',0],
  SECOND:['0.5',0],
}

test('函数选择器中的每一项都可由工作簿实际计算',()=>{
  const s=sheet('Sheet1')
  for (let i=1;i<=3;i++) {
    s.cells['A'+i]={raw:String(i)}
    s.cells['B'+i]={raw:String(i*10)}
  }
  assert.deepEqual([...functions.keys()].sort(),Object.keys(examples).sort())
  const cases=Object.entries(examples)
  cases.forEach(([name,[args]],i)=>{s.cells['C'+(i+1)]={raw:'='+name+'('+args+')'}})
  const calc=calculator({sheets:[s],active:0})
  cases.forEach(([name,[,expected]],i)=>{
    const value=calc.value('C'+(i+1))
    if (name==='TODAY' || name==='NOW') {
      assert.ok(typeof value==='number' && Math.abs(value-Date.now()/86400000-25569)<2,name)
    } else assert.equal(value,expected,name)
  })
})

test('条件、匹配、错误传播和嵌套调用，以及 Excel 扩展函数前缀',()=>{
  const s=sheet('Sheet1')
  for(const [i,raw] of ['A-01','A-02','A-03','B-01','*','A-02'].entries()) {
    s.cells['A'+(i+1)]={raw}
    s.cells['B'+(i+1)]={raw:String((i+1)*10)}
  }
  const cases = [
    ['SUMIFS(B1:B6,A1:A6,"a-0?",B1:B6,">15")',110],
    ['COUNTIFS(A1:A6,"<>B*",B1:B6,"<=40")',3],
    ['COUNTIF(A1:A6,"~*")',1],
    ['SUMIFS(A1:A3,B1:B2,"<>")','#VALUE!'],
    ['AVERAGEIFS(B1:B6,A1:A6,"x*")','#DIV/0!'],
    ['MINIFS(B1:B6,A1:A6,"b*")',40],
    ['MEDIAN(B1:B6)',35],
    ['SMALL(B1:B6,0)','#NUM!'],
    ['MIN(1/0)','#DIV/0!'],
    ['IFERROR(MATCH("abc",A1:A6,0),"未找到")','未找到'],
    ['MATCH("A*",A1:A6,0)',1],
    ['_xlfn.XLOOKUP("A-02",A1:A6,B1:B6,"",0,-1)',60],
    ['XLOOKUP(34,B1:B6,A1:A6,"",-1)','A-03'],
    ['SUBSTITUTE("A-B-A","A","C",2)','A-B-C'],
    ['TEXTJOIN("、",TRUE,A1,A8,A4)','A-01、B-01'],
    ['VALUE("1,250.00")',1250],
    ['VALUE("12.5%")',0.125],
    ['"#REF!"','#REF!'],
    ['"literal #REF!"','literal #REF!'],
    ['WEBSERVICE("x")','#NAME?'],
    ['if(tRuE,"true","false")','true'],
    ['IF(fAlSe,1,2)',2],
    ['IFERROR("#N/A",0)','#N/A'],
  ]
  cases.forEach(([expr],i)=>{s.cells['C'+(i+1)]={raw:'='+expr}})
  const calc = calculator({sheets:[s],active:0})
  cases.forEach(([expr,expected],i)=>assert.equal(calc.value('C'+(i+1)),expected,expr))
})

test('跨单元格引用和错误处理可区分文本与同名的计算错误',()=>{
  const s=sheet('表格')
  s.cells={A1:{raw:'="#N/A"'},A2:{raw:'=NA()'},B1:{raw:'=IFERROR(A1,0)'},B2:{raw:'=IFERROR(A2,0)'}}
  const calc=calculator({sheets:[s],active:0})
  assert.equal(calc.value('B1'),'#N/A')
  assert.equal(calc.value('B2'),0)
})
