import type { zh } from './zh'

export const vi = {
  pdfConvertMenu: 'Chuyển sang Word, Excel hoặc hình ảnh',
  pdfConvertTitle: 'Chuyển sang định dạng khác',
  pdfConvertFormat: 'Định dạng',
  pdfConvertWord: 'Word',
  pdfConvertExcel: 'Excel',
  pdfConvertPicture: 'Hình ảnh',
  pdfConvertText: 'Văn bản',
  pdfConvertPages: 'Trang',
  pdfConvertAllPages: 'Tất cả',
  pdfConvertThisPage: 'Trang này',
  pdfConvertSomePages: 'Chọn',
  pdfConvertNote:
    'Việc chuyển đổi diễn ra trên thiết bị này và không gửi gì ra ngoài. Bản gốc giữ nguyên và một tệp mới được tạo. Các trang phức tạp có thể trông khác.',
  pdfConvertMakeWord: 'Tạo tệp Word',
  pdfConvertMakeExcel: 'Tạo tệp Excel',
  pdfConvertMakePicture: 'Tạo tệp hình ảnh',
  pdfConvertMakeText: 'Tạo tệp văn bản',
  pdfConvertNoText:
    'Các trang này là bản quét không có văn bản. Hãy nhận dạng văn bản trước rồi chuyển đổi.',
  pdfConvertDenied: 'Tài liệu này không cho phép sao chép nội dung nên không thể chuyển đổi.',
  pdfConvertAsPictures:
    'Các trang được đưa vào dưới dạng hình ảnh vì không chuyển được văn bản: {pages}',
  pdfConvertLeftOut: 'Các trang không chuyển đổi được: {pages}',
  pdfConvertNoPassword: 'Tệp mới không có mật khẩu.',
} as const satisfies Record<keyof typeof zh, string>
