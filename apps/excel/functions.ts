// The picker and autocomplete are limited to functions the local engine may run.
const groups:Record<string,Record<string,string>> = {
  '数学':{
    SUM:'求和|数值1, [数值2], …',
    SUMIF:'按单个条件求和|条件区域, 条件, [求和区域]',
    SUMIFS:'按多个条件求和|求和区域, 条件区域1, 条件1, …',
    SUMPRODUCT:'将对应项相乘后求和|数组1, [数组2], …',
    PRODUCT:'相乘|数值1, [数值2], …',
    ROUND:'四舍五入|数值, 位数',
    ROUNDUP:'向远离零的方向舍入|数值, 位数',
    ROUNDDOWN:'向零舍入|数值, 位数',
    INT:'向下取整|数值',
    ABS:'绝对值|数值',
    MOD:'余数|被除数, 除数',
    SQRT:'平方根|数值',
    POWER:'幂|底数, 指数',
    CEILING:'向上舍入到指定倍数|数值, 基数',
    FLOOR:'向下舍入到指定倍数|数值, 基数',
    SIGN:'判断数值正负|数值',
    PI:'圆周率|',
    SIN:'正弦|弧度',
    COS:'余弦|弧度',
    TAN:'正切|弧度',
    LOG:'对数|数值, [底数]',
    LN:'自然对数|数值',
    EXP:'自然常数 e 的幂|指数',
  },
  '统计':{
    AVERAGE:'平均值|数值1, [数值2], …',
    AVERAGEIF:'按单个条件求平均值|条件区域, 条件, [平均区域]',
    AVERAGEIFS:'按多个条件求平均值|平均区域, 条件区域1, 条件1, …',
    COUNT:'统计数字个数|值1, [值2], …',
    COUNTA:'统计非空单元格|值1, [值2], …',
    COUNTIF:'按单个条件计数|区域, 条件',
    COUNTIFS:'按多个条件计数|条件区域1, 条件1, …',
    COUNTBLANK:'统计空白单元格|区域',
    MIN:'最小值|数值1, [数值2], …',
    MAX:'最大值|数值1, [数值2], …',
    MEDIAN:'中位数|数值1, [数值2], …',
    LARGE:'第 k 个最大值|数组, k',
    SMALL:'第 k 个最小值|数组, k',
    RANK:'数值在区域中的排名|数值, 区域, [升序]',
    MAXIFS:'按多个条件求最大值|最大值区域, 条件区域1, 条件1, …',
    MINIFS:'按多个条件求最小值|最小值区域, 条件区域1, 条件1, …',
  },
  '逻辑':{
    IF:'根据条件返回不同值|条件, 成立时的值, [不成立时的值]',
    IFS:'返回第一个成立条件对应的值|条件1, 值1, [条件2, 值2], …',
    IFERROR:'发生错误时返回指定值|值, 出错时的值',
    AND:'所有条件都成立|条件1, [条件2], …',
    OR:'任一条件成立|条件1, [条件2], …',
    NOT:'反转逻辑值|条件',
    TRUE:'逻辑真|',
    FALSE:'逻辑假|',
    ISNUMBER:'判断是否为数字|值',
    ISTEXT:'判断是否为文本|值',
    ISBLANK:'判断是否为空白|值',
    ISERROR:'判断是否为错误|值',
    IFNA:'出现 #N/A 时返回指定值|值, 替代值',
    ISNA:'判断是否为 #N/A|值',
    NA:'返回 #N/A|',
  },
  '查找与引用':{
    VLOOKUP:'按首列查找|查找值, 区域, 列号, [近似匹配]',
    HLOOKUP:'按首行查找|查找值, 区域, 行号, [近似匹配]',
    MATCH:'查找相对位置|查找值, 区域, [匹配方式]',
    XLOOKUP:'按对应位置查找|查找值, 查找区域, 返回区域, [未找到时], [匹配模式], [搜索模式]',
    INDEX:'按行列号取值|区域, 行号, [列号]',
    ROW:'引用的行号|[引用]',
    COLUMN:'引用的列号|[引用]',
    ROWS:'区域行数|区域',
    COLUMNS:'区域列数|区域',
  },
  '文本':{
    LEFT:'从左边取字符|文本, [字符数]',
    RIGHT:'从右边取字符|文本, [字符数]',
    MID:'从指定位置取字符|文本, 起始位置, 字符数',
    LEN:'文本长度|文本',
    TRIM:'去除多余空格|文本',
    UPPER:'转为大写|文本',
    LOWER:'转为小写|文本',
    CONCAT:'连接文本|文本1, [文本2], …',
    CONCATENATE:'按顺序连接文本|文本1, [文本2], …',
    TEXT:'按格式转换为文本|值, 格式代码',
    VALUE:'文本转数值|文本',
    TEXTJOIN:'按分隔符连接文本|分隔符, 忽略空白, 文本1, …',
    SUBSTITUTE:'替换指定文本|文本, 原文本, 新文本, [第几次]',
    REPLACE:'按位置替换文本|文本, 起始位置, 字符数, 新文本',
    FIND:'定位文本，区分大小写|查找文本, 目标文本, [起始位置]',
    EXACT:'比较两个文本是否完全相同|文本1, 文本2',
  },
  '日期和时间':{
    DATE:'按年月日生成日期|年, 月, 日',
    YEAR:'年份|日期',
    MONTH:'月份|日期',
    DAY:'日期中的日|日期',
    TODAY:'当前日期|',
    NOW:'当前日期和时间|',
    EDATE:'相隔指定月数的日期|起始日期, 月数',
    EOMONTH:'相隔指定月数的月末|起始日期, 月数',
    DAYS:'计算日期间隔天数|结束日期, 开始日期',
    WEEKDAY:'一周中的第几天|日期, [类型]',
    WEEKNUM:'一年中的第几周|日期, [类型]',
    TIME:'按时分秒生成时间|时, 分, 秒',
    HOUR:'小时|时间',
    MINUTE:'分钟|时间',
    SECOND:'秒|时间',
  },
}
export const categories = Object.keys(groups)
export const catalog = Object.entries(groups).flatMap(([category,items])=>Object.entries(items).map(([name,info])=>{
  const [description,args] = info.split('|')
  return { name,description,category,args }
}))
export type FormulaFunction = typeof catalog[number]
export const functions = new Map(catalog.map(item=>[item.name,item]))

export function formulaContext(text:string,caret:number) {
  if (!text.startsWith('=') || caret<=0 || text.length>4097) return
  const prefix = text.slice(0,caret)
  const stack:{name:string;index:number}[] = []
  let quote = ''
  for (let i=1;i<prefix.length;i++) {
    const ch = prefix[i]
    if (quote) {
      if (ch===quote && prefix[i+1]===quote) i++
      else if (ch===quote) quote=''
    } else if (ch==='"' || ch==="'") quote=ch
    else if (ch==='(') {
      const name = /[a-z]+\s*$/i.exec(prefix.slice(0,i))?.[0].trim().toUpperCase() || ''
      stack.push({name,index:0})
    } else if (ch===')') stack.pop()
    else if ((ch===',' || ch===';') && stack.length) stack.at(-1)!.index++
  }
  const fn = stack.findLast(item=>item.name)
  const current = fn && functions.get(fn.name)
  const token = !quote && /(?:^|[=+\-*/^&%(<>,;:]\s*)([a-z]+)$/i.exec(prefix)
  const word = token ? token[1].toUpperCase() : ''
  const suggestions = word && !/^[\d!(]/.test(text.slice(caret)) ? catalog.filter(f=>f.name.startsWith(word)) : []
  return { current,index:fn?.index ?? 0,word,suggestions }
}

export function completeFunction(text:string,start:number,end:number,item:FormulaFunction) {
  if (!text.startsWith('=')) { text='='; start=end=1 }
  const context = formulaContext(text,start)
  if (context?.word && start===end && item.name.startsWith(context.word)) start-=context.word.length
  const prefix = text.slice(0,start)+item.name+'('
  const right = text.slice(end)
  const suffix = right.startsWith('(') ? right.slice(1) : ')'+right
  return { text:prefix+suffix,caret:prefix.length+Number(!item.args && suffix.startsWith(')')) }
}
