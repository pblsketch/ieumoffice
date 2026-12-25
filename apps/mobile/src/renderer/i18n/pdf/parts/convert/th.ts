import type { zh } from './zh'

export const th = {
  pdfConvertMenu: 'แปลงเป็น Word, Excel หรือรูปภาพ',
  pdfConvertTitle: 'แปลงเป็นรูปแบบอื่น',
  pdfConvertFormat: 'รูปแบบ',
  pdfConvertWord: 'Word',
  pdfConvertExcel: 'Excel',
  pdfConvertPicture: 'รูปภาพ',
  pdfConvertText: 'ข้อความ',
  pdfConvertPages: 'หน้า',
  pdfConvertAllPages: 'ทั้งหมด',
  pdfConvertThisPage: 'หน้านี้',
  pdfConvertSomePages: 'เลือก',
  pdfConvertNote:
    'แปลงในอุปกรณ์นี้และไม่ส่งออกไปที่ใด ต้นฉบับคงเดิมและจะสร้างไฟล์ใหม่ หน้าที่ซับซ้อนอาจดูต่างไป',
  pdfConvertMakeWord: 'สร้างไฟล์ Word',
  pdfConvertMakeExcel: 'สร้างไฟล์ Excel',
  pdfConvertMakePicture: 'สร้างไฟล์รูปภาพ',
  pdfConvertMakeText: 'สร้างไฟล์ข้อความ',
  pdfConvertNoText: 'หน้าเหล่านี้เป็นภาพสแกนที่ไม่มีข้อความ โปรดจดจำข้อความก่อนแล้วจึงแปลง',
  pdfConvertDenied: 'เอกสารนี้ไม่อนุญาตให้คัดลอกเนื้อหา จึงแปลงเป็นรูปแบบอื่นไม่ได้',
  pdfConvertAsPictures: 'หน้าที่ใส่เป็นรูปภาพเพราะย้ายข้อความไม่ได้: {pages}',
  pdfConvertLeftOut: 'หน้าที่แปลงไม่ได้: {pages}',
  pdfConvertNoPassword: 'ไฟล์ใหม่ไม่มีรหัสผ่าน',
} as const satisfies Record<keyof typeof zh, string>
