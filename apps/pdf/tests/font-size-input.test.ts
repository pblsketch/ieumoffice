/** The font size field of the Insert text dialog: it can be cleared and retyped. */
import { act, createElement, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { FontSizeInput } from '../src/renderer/FontSizeInput'

let host: HTMLDivElement
let root: Root
let size: number

function Harness() {
  const [value, setValue] = useState(70)
  size = value
  return createElement(FontSizeInput, { min: 6, max: 72, value, onChange: setValue })
}

const input = () => host.querySelector('input')!

/** Set the field's text the way the browser does after a key press. */
function type(text: string) {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    setter.call(input(), text)
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function blur() {
  act(() => {
    input().dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
  })
}

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root.render(createElement(Harness)))
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('FontSizeInput', () => {
  it('stays empty when cleared, then takes a new size', () => {
    type('7')
    type('')
    expect(input().value).toBe('')
    type('2')
    expect(input().value).toBe('2')
    type('20')
    expect(input().value).toBe('20')
    expect(size).toBe(20)
  })

  it('restores the current size when left empty', () => {
    type('')
    blur()
    expect(input().value).toBe('70')
    expect(size).toBe(70)
  })

  it('restores the starting size after backspacing through a valid digit', () => {
    act(() => input().focus())
    type('7')
    expect(size).toBe(7)
    type('')
    expect(input().value).toBe('')
    act(() => input().blur())
    expect(input().value).toBe('70')
    expect(size).toBe(70)
  })

  it('restores the size from the most recent focus after a previous edit', () => {
    act(() => input().focus())
    type('65')
    act(() => input().blur())
    act(() => input().focus())
    type('6')
    type('')
    act(() => input().blur())
    expect(input().value).toBe('65')
    expect(size).toBe(65)
  })

  it.each([
    ['2', 6],
    ['0', 6],
    ['100', 72],
  ])('clamps %s to %i only when the field is left', (text, expected) => {
    type(text)
    expect(input().value).toBe(text)
    expect(size).toBe(70)
    blur()
    expect(input().value).toBe(String(expected))
    expect(size).toBe(expected)
  })
})
