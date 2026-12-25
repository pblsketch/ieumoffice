import type { zh } from './zh'

export const fr = {
  pdfConvertMenu: 'Convertir en Word, Excel ou images',
  pdfConvertTitle: 'Convertir dans un autre format',
  pdfConvertFormat: 'Format',
  pdfConvertWord: 'Word',
  pdfConvertExcel: 'Excel',
  pdfConvertPicture: 'Image',
  pdfConvertText: 'Texte',
  pdfConvertPages: 'Pages',
  pdfConvertAllPages: 'Toutes',
  pdfConvertThisPage: 'Cette page',
  pdfConvertSomePages: 'Choisir',
  pdfConvertNote:
    'La conversion se fait sur cet appareil, rien n’est envoyé. L’original reste intact et un nouveau fichier est créé. L’aspect des pages complexes peut changer.',
  pdfConvertMakeWord: 'Créer le fichier Word',
  pdfConvertMakeExcel: 'Créer le fichier Excel',
  pdfConvertMakePicture: 'Créer le fichier image',
  pdfConvertMakeText: 'Créer le fichier texte',
  pdfConvertNoText:
    'Ces pages sont numérisées et sans texte. Lancez d’abord la reconnaissance du texte.',
  pdfConvertDenied:
    'Ce document n’autorise pas la copie de son contenu : il ne peut pas être converti.',
  pdfConvertAsPictures: 'Pages insérées comme images, faute de texte récupérable : {pages}',
  pdfConvertLeftOut: 'Pages qui n’ont pas pu être converties : {pages}',
  pdfConvertNoPassword: 'Le nouveau fichier n’est pas protégé par un mot de passe.',
} as const satisfies Record<keyof typeof zh, string>
