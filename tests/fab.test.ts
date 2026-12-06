import { expect, it } from 'vitest'
import { clampToBox, fabBox } from '../web/src/sathi/fab.ts'

it('keeps the button inside the 430px column on a tablet', () => {
  expect(fabBox(800, 800)).toEqual({ left: 201, top: 16, right: 599, bottom: 784 })
})

it('lets the button go anywhere on a desktop', () => {
  expect(fabBox(1280, 800)).toEqual({ left: 16, top: 16, right: 1264, bottom: 784 })
})

it('keeps the button inside the phone width at 320px', () => {
  expect(fabBox(320, 600)).toEqual({ left: 16, top: 16, right: 304, bottom: 584 })
})

it('moves a point that is off the box back onto it', () => {
  const box = fabBox(1280, 800)
  expect(clampToBox({ x: -50, y: -50 }, 68, box)).toEqual({ x: 16, y: 16 })
  expect(clampToBox({ x: 2000, y: 2000 }, 68, box)).toEqual({ x: 1196, y: 716 })
})

it('leaves a point that is already inside unchanged', () => {
  expect(clampToBox({ x: 500, y: 300 }, 68, fabBox(1280, 800))).toEqual({ x: 500, y: 300 })
})

it('lets the top-left corner win when the box is smaller than the button', () => {
  expect(clampToBox({ x: 500, y: 10 }, 68, { left: 16, top: 16, right: 40, bottom: 40 })).toEqual({ x: 16, y: 16 })
})
