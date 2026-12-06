import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(`../web/${path}`, import.meta.url))
const manifest = JSON.parse(read('public/manifest.webmanifest').toString())

it('opens full screen as an app that says it is a prototype', () => {
  expect(manifest.display).toBe('standalone')
  expect(manifest.name).toContain('Prototype')
  expect(read('index.html').toString()).toContain('rel="manifest"')
})

it.each(manifest.icons as { src: string; sizes: string }[])('has the icon $src at the size it claims', ({ src, sizes }) => {
  const png = read(`public${src}`)
  // A PNG states its width and height right after its signature.
  expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(sizes)
})
