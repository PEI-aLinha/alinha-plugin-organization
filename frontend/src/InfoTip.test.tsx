import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { InfoTip } from './InfoTip'

const renderTip = () => render(<div className="relative"><InfoTip label="Sobre o NIF">São 9 dígitos.</InfoTip></div>)
const button = () => screen.getByRole('button', { name: 'Sobre o NIF' })

describe('InfoTip', () => {
  it('opens on hover and on focus, and closes on blur even after a touch hover', () => {
    renderTip()
    expect(button()).toHaveAttribute('aria-expanded', 'false')

    fireEvent.mouseEnter(button().parentElement!)
    fireEvent.focus(button())
    expect(button()).toHaveAttribute('aria-expanded', 'true')

    fireEvent.blur(button())
    expect(button()).toHaveAttribute('aria-expanded', 'false')
  })

  it('closes on a second tap while it is open, and on Escape', () => {
    renderTip()
    fireEvent.mouseEnter(button().parentElement!)
    fireEvent.click(button())
    expect(button()).toHaveAttribute('aria-expanded', 'false')

    fireEvent.click(button())
    expect(button()).toHaveAttribute('aria-expanded', 'true')
    fireEvent.keyDown(button(), { key: 'Escape' })
    expect(button()).toHaveAttribute('aria-expanded', 'false')
  })
})
