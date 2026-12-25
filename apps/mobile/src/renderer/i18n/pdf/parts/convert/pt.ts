import type { zh } from './zh'

export const pt = {
  pdfConvertMenu: 'Converter para Word, Excel ou imagens',
  pdfConvertTitle: 'Converter para outro formato',
  pdfConvertFormat: 'Formato',
  pdfConvertWord: 'Word',
  pdfConvertExcel: 'Excel',
  pdfConvertPicture: 'Imagem',
  pdfConvertText: 'Texto',
  pdfConvertPages: 'Páginas',
  pdfConvertAllPages: 'Todas',
  pdfConvertThisPage: 'Esta página',
  pdfConvertSomePages: 'Escolher',
  pdfConvertNote:
    'A conversão é feita neste dispositivo e nada é enviado. O original não muda e um novo arquivo é criado. Páginas complexas podem ficar diferentes.',
  pdfConvertMakeWord: 'Criar arquivo do Word',
  pdfConvertMakeExcel: 'Criar arquivo do Excel',
  pdfConvertMakePicture: 'Criar arquivo de imagem',
  pdfConvertMakeText: 'Criar arquivo de texto',
  pdfConvertNoText:
    'Estas páginas são digitalizações sem texto. Reconheça o texto primeiro e depois converta.',
  pdfConvertDenied:
    'Este documento não permite copiar o conteúdo, por isso não pode ser convertido.',
  pdfConvertAsPictures:
    'Páginas incluídas como imagem porque o texto não pôde ser transferido: {pages}',
  pdfConvertLeftOut: 'Páginas que não puderam ser convertidas: {pages}',
  pdfConvertNoPassword: 'O novo arquivo não tem senha.',
} as const satisfies Record<keyof typeof zh, string>
