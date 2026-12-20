import { strToU8, zipSync } from 'fflate'

export function ledgerSample(date) {
  const ns = 'http://schemas.openxmlformats.org/'
  const office = ns + 'officeDocument/2006/relationships'
  const sheet = ns + 'spreadsheetml/2006/main'
  const rels = items => strToU8('<Relationships xmlns="' + ns + 'package/2006/relationships">' +
    items.map(([kind, path], n) => '<Relationship Id="rId' + (n+1) + '" Type="' + office + '/' + kind + '" Target="' + path + '"/>').join('') + '</Relationships>')
  const page = rows => strToU8('<worksheet xmlns="' + sheet + '"><sheetData>' + rows.map((row,i) =>
    '<row r="' + (i+1) + '">' + row.map((value, j) => {
      const at = String.fromCharCode(65 + j) + (i+1)
      return typeof value === 'number' ? '<c r="' + at + '"><v>' + value + '</v></c>'
        : '<c r="' + at + '" t="inlineStr"><is><t>' + value + '</t></is></c>'
    }).join('') + '</row>').join('') + '</sheetData></worksheet>')
  const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.'
  return zipSync({
    '[Content_Types].xml': strToU8('<Types xmlns="' + ns + 'package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="' + mime + 'sheet.main+xml"/>' +
      [1,2].map(n => '<Override PartName="/xl/worksheets/sheet' + n + '.xml" ContentType="' + mime + 'worksheet+xml"/>').join('') + '</Types>'),
    '_rels/.rels': rels([['officeDocument','xl/workbook.xml']]),
    'xl/workbook.xml': strToU8('<workbook xmlns="' + sheet + '" xmlns:r="' + office + '"><sheets>' +
      '<sheet name="汇总" sheetId="1" r:id="rId1"/><sheet name="交易明细" sheetId="2" r:id="rId2"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': rels([['worksheet','worksheets/sheet1.xml'],['worksheet','worksheets/sheet2.xml']]),
    'xl/worksheets/sheet1.xml': page([['说明','合计'],['交易',3]]),
    'xl/worksheets/sheet2.xml': page([['账单样本'],['交易时间','收/支','金额(元)','交易对方','交易状态'],
      [date,'支出',9.98,'文具店','支付成功'],[date,'支出',52,'早餐店','交易关闭'],[date,'收入',15.3,'报销','已到账']]),
  })
}
