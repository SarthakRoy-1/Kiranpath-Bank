// Devanagari digits start at offset 0x66 in their 128-character block.
const digit = (c: string) => String((c.charCodeAt(0) & 0x7f) - 0x66)

/** "२०,०००" as "20,000": Hindi digits turned into plain ones. */
export const asciiDigits = (text: string) => text.replace(/[०-९]/g, digit)
