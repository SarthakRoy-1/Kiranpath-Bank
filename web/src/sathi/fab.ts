// The Sathi button can be dragged. Its position lives in memory only and stays inside the phone column.
const COLUMN = 430 // Matches --app-width in styles.css.
const MARGIN = 16 // Matches --space-4.
const SIZE = 68 // Matches the button width in widget.css.
const SLOP = 6 // Movement under this many px is still a tap.
const WIDE = 960 // Matches the desktop layout in styles.css, where the whole window is the app.

export interface Point { x: number; y: number }
export interface Box { left: number; top: number; right: number; bottom: number }

/** Where the button's top-left corner may go: inside the app and the viewport, with a margin. */
export function fabBox(viewportWidth: number, viewportHeight: number): Box {
  const width = viewportWidth >= WIDE ? viewportWidth : Math.min(viewportWidth, COLUMN)
  const left = (viewportWidth - width) / 2
  return { left: left + MARGIN, top: MARGIN, right: left + width - MARGIN, bottom: viewportHeight - MARGIN }
}

/** Moves a square of `size` px so it lies inside `box`. If the box is too small, the top-left corner wins. */
export function clampToBox(point: Point, size: number, box: Box): Point {
  return {
    x: Math.max(box.left, Math.min(point.x, box.right - size)),
    y: Math.max(box.top, Math.min(point.y, box.bottom - size)),
  }
}

/** Makes the button draggable. A tap, or a keyboard activation, still calls onTap. */
export function makeDraggable(button: HTMLElement, onTap: () => void): void {
  let pos: Point | undefined // Undefined keeps the CSS default corner.
  let press: { id: number; x: number; y: number; left: number; top: number; moved: boolean } | undefined
  let dragged = false

  const place = (point: Point) => {
    pos = clampToBox(point, SIZE, fabBox(innerWidth, innerHeight))
    Object.assign(button.style, { left: `${pos.x}px`, top: `${pos.y}px`, right: 'auto', bottom: 'auto' })
  }

  button.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return
    dragged = false
    const rect = button.getBoundingClientRect()
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, moved: false }
    button.setPointerCapture(event.pointerId)
  })
  button.addEventListener('pointermove', (event) => {
    if (!press || event.pointerId !== press.id) return
    const dx = event.clientX - press.x
    const dy = event.clientY - press.y
    if (!press.moved && Math.hypot(dx, dy) < SLOP) return
    press.moved = true
    place({ x: press.left + dx, y: press.top + dy })
  })
  const release = (event: PointerEvent) => {
    if (!press || event.pointerId !== press.id) return
    dragged = press.moved // The click that follows a real drag must not open Sathi.
    press = undefined
  }
  button.addEventListener('pointerup', release)
  button.addEventListener('pointercancel', release)
  button.addEventListener('click', () => {
    if (dragged) dragged = false
    else onTap()
  })
  addEventListener('resize', () => pos && place(pos))
}
