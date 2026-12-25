// Keys of the "convert" part of the pdf strings: the document as Word, Excel, pictures or text.
// zh holds the key set; every key starts with `pdfConvert`.
export const zh = {
  pdfConvertMenu: '转换为 Word、Excel 或图片',
  pdfConvertTitle: '转换为其他格式',
  pdfConvertFormat: '格式',
  pdfConvertWord: 'Word',
  pdfConvertExcel: 'Excel',
  pdfConvertPicture: '图片',
  pdfConvertText: '文本',
  pdfConvertPages: '页面',
  pdfConvertAllPages: '全部',
  pdfConvertThisPage: '当前页',
  pdfConvertSomePages: '选择',
  pdfConvertNote:
    '在本设备上转换，不会发送到外部。原文件保持不变，另外生成新文件。复杂页面的样式可能有所不同。',
  pdfConvertMakeWord: '生成 Word 文件',
  pdfConvertMakeExcel: '生成 Excel 文件',
  pdfConvertMakePicture: '生成图片文件',
  pdfConvertMakeText: '生成文本文件',
  pdfConvertNoText: '这些页面是扫描件，没有文字。请先识别文字，然后再转换。',
  pdfConvertDenied: '此文档不允许复制内容，因此无法转换为其他格式。',
  pdfConvertAsPictures: '以下页面无法转为文字，已作为图片放入：{pages}',
  pdfConvertLeftOut: '以下页面未能转换：{pages}',
  pdfConvertNoPassword: '新文件没有密码保护。',
} as const
