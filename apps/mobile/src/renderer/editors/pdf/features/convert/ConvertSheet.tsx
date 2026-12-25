// "Change to another format": the kind of file, the pages, and the work while it goes on.
import './convert.css'
import { useState } from 'react'
import { parsePageRange } from '@genoffice/pdf-ops/page-range'
import { Sheet } from '../../../../components/Sheet'
import { IconImage, IconTable } from '../../../../components/MobileIcons'
import { Button, ChoiceGroup, iconPx, LinearProgress, StickyActions } from '../../../../ds'
import type { Params } from '@genoffice/i18n'
import type { MobileStringKey } from '../../../../i18n/strings'
import type { ConvertFailure } from '../../../../tools/convert'
import { ProblemNote } from '../../../../tools/flow/ProblemNote'
import { TextField } from '../../../../tools/options/fields'
import { convertFailureKey, type ConvertChoice } from './convertRun'
import { IconToText, IconToWord } from './icons'

const MAKE_KEYS: Record<ConvertChoice, MobileStringKey> = {
  docx: 'pdfConvertMakeWord',
  xlsx: 'pdfConvertMakeExcel',
  png: 'pdfConvertMakePicture',
  txt: 'pdfConvertMakeText',
}

export interface ConvertSheetProps {
  readonly pageCount: number
  /** The page on the screen, or the two beside each other, as typed under [Choose]: "3", "2-3". */
  readonly currentPages: string
  /** Null while nothing is being made. */
  readonly work: { readonly done: number; readonly total: number } | null
  readonly failure: Exclude<ConvertFailure, 'stopped'> | null
  readonly t: (key: MobileStringKey, params?: Params) => string
  /** `pages` undefined: all of them. */
  readonly onStart: (format: ConvertChoice, pages: string | undefined) => void
  readonly onChanged: () => void
  readonly onRecognize: () => void
  readonly onStop: () => void
  readonly onClose: () => void
}

export function ConvertSheet({
  pageCount,
  currentPages,
  work,
  failure,
  t,
  onStart,
  onChanged,
  onRecognize,
  onStop,
  onClose,
}: ConvertSheetProps) {
  const [format, setFormat] = useState<ConvertChoice>('docx')
  const [which, setWhich] = useState<'all' | 'this' | 'range'>('all')
  const [range, setRange] = useState('')
  const [badRange, setBadRange] = useState(false)
  const icon = iconPx('l')
  const changed = () => {
    setBadRange(false)
    onChanged()
  }
  const start = () => {
    if (which === 'range' && !parsePageRange(range, pageCount).ok) {
      setBadRange(true)
      return
    }
    onStart(format, { all: undefined, this: currentPages, range }[which])
  }
  // the last page is read, but a Word file takes a moment more
  const counted = work !== null && work.total > 0 && work.done < work.total
  const working = counted
    ? t('pdfToolsWorkingProgress', { done: work.done, total: work.total })
    : t('pdfToolsRunning')

  return (
    <Sheet
      open
      title={t('pdfConvertTitle')}
      closeLabel={t('pdfToolsClose')}
      onClose={onClose}
      initialDetent="auto"
      testId="pdf-convert-sheet"
    >
      {work !== null ? (
        <div className="m-pdf-convert" data-testid="pdf-convert-working">
          <p className="m-pdf-convert-working" aria-live="polite">
            {working}
          </p>
          <LinearProgress label={working} {...(counted ? { value: work.done / work.total } : {})} />
          <Button wide onClick={onStop} data-testid="pdf-convert-stop">
            {t('pdfToolsStop')}
          </Button>
        </div>
      ) : (
        <>
          <div className="m-pdf-convert">
            <h3>{t('pdfConvertFormat')}</h3>
            <ChoiceGroup<ConvertChoice>
              label={t('pdfConvertFormat')}
              tiles="quarters"
              value={format}
              onChange={(next) => {
                setFormat(next)
                changed()
              }}
              options={[
                { value: 'docx', label: t('pdfConvertWord'), icon: <IconToWord size={icon} /> },
                { value: 'xlsx', label: t('pdfConvertExcel'), icon: <IconTable size={icon} /> },
                { value: 'png', label: t('pdfConvertPicture'), icon: <IconImage size={icon} /> },
                { value: 'txt', label: t('pdfConvertText'), icon: <IconToText size={icon} /> },
              ]}
              testId="pdf-convert-format"
            />
            <h3>{t('pdfConvertPages')}</h3>
            <ChoiceGroup<'all' | 'this' | 'range'>
              label={t('pdfConvertPages')}
              tiles="thirds"
              value={which}
              onChange={(next) => {
                setWhich(next)
                changed()
              }}
              options={[
                { value: 'all', label: t('pdfConvertAllPages') },
                { value: 'this', label: t('pdfConvertThisPage') },
                { value: 'range', label: t('pdfConvertSomePages') },
              ]}
              testId="pdf-convert-pages"
            />
            {which === 'range' && (
              <TextField
                label={t('pdfToolsOptRange')}
                value={range}
                placeholder="1-3, 5"
                error={badRange ? 'range' : null}
                onChange={(next) => {
                  setRange(next)
                  changed()
                }}
              />
            )}
            <p className="m-pdf-convert-note">{t('pdfConvertNote')}</p>
            {failure && (
              <ProblemNote role="alert" testId="pdf-convert-problem">
                {t(convertFailureKey(failure))}
              </ProblemNote>
            )}
          </div>
          <StickyActions>
            {failure === 'no-text' ? (
              <Button
                variant="primary"
                wide
                onClick={onRecognize}
                data-testid="pdf-convert-recognize"
              >
                {t('pdfOcrStart')}
              </Button>
            ) : (
              <Button variant="primary" wide onClick={start} data-testid="pdf-convert-start">
                {t(MAKE_KEYS[format])}
              </Button>
            )}
          </StickyActions>
        </>
      )}
    </Sheet>
  )
}
