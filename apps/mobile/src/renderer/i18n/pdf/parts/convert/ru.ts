import type { zh } from './zh'

export const ru = {
  pdfConvertMenu: 'Преобразовать в Word, Excel или изображения',
  pdfConvertTitle: 'Преобразовать в другой формат',
  pdfConvertFormat: 'Формат',
  pdfConvertWord: 'Word',
  pdfConvertExcel: 'Excel',
  pdfConvertPicture: 'Изображение',
  pdfConvertText: 'Текст',
  pdfConvertPages: 'Страницы',
  pdfConvertAllPages: 'Все',
  pdfConvertThisPage: 'Эта страница',
  pdfConvertSomePages: 'Выбрать',
  pdfConvertNote:
    'Преобразование выполняется на этом устройстве, ничего не отправляется. Оригинал не меняется, создаётся новый файл. Сложные страницы могут выглядеть иначе.',
  pdfConvertMakeWord: 'Создать файл Word',
  pdfConvertMakeExcel: 'Создать файл Excel',
  pdfConvertMakePicture: 'Создать файл изображения',
  pdfConvertMakeText: 'Создать текстовый файл',
  pdfConvertNoText: 'Это отсканированные страницы без текста. Сначала распознайте текст.',
  pdfConvertDenied:
    'Копирование содержимого этого документа запрещено, поэтому преобразовать его нельзя.',
  pdfConvertAsPictures:
    'Страницы, вставленные как изображения, так как текст перенести не удалось: {pages}',
  pdfConvertLeftOut: 'Страницы, которые не удалось преобразовать: {pages}',
  pdfConvertNoPassword: 'Новый файл не защищён паролем.',
} as const satisfies Record<keyof typeof zh, string>
