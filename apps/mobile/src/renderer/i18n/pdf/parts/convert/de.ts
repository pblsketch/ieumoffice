import type { zh } from './zh'

export const de = {
  pdfConvertMenu: 'In Word, Excel oder Bilder umwandeln',
  pdfConvertTitle: 'In ein anderes Format umwandeln',
  pdfConvertFormat: 'Format',
  pdfConvertWord: 'Word',
  pdfConvertExcel: 'Excel',
  pdfConvertPicture: 'Bild',
  pdfConvertText: 'Text',
  pdfConvertPages: 'Seiten',
  pdfConvertAllPages: 'Alle',
  pdfConvertThisPage: 'Diese Seite',
  pdfConvertSomePages: 'Auswählen',
  pdfConvertNote:
    'Die Umwandlung geschieht auf diesem Gerät, nichts wird gesendet. Das Original bleibt unverändert, es entsteht eine neue Datei. Komplexe Seiten können anders aussehen.',
  pdfConvertMakeWord: 'Word-Datei erstellen',
  pdfConvertMakeExcel: 'Excel-Datei erstellen',
  pdfConvertMakePicture: 'Bilddatei erstellen',
  pdfConvertMakeText: 'Textdatei erstellen',
  pdfConvertNoText: 'Diese Seiten sind Scans ohne Text. Lassen Sie zuerst den Text erkennen.',
  pdfConvertDenied:
    'Dieses Dokument erlaubt kein Kopieren des Inhalts und kann daher nicht umgewandelt werden.',
  pdfConvertAsPictures: 'Als Bild übernommene Seiten, da der Text nicht übertragbar war: {pages}',
  pdfConvertLeftOut: 'Nicht übernommene Seiten: {pages}',
  pdfConvertNoPassword: 'Die neue Datei hat kein Passwort.',
} as const satisfies Record<keyof typeof zh, string>
