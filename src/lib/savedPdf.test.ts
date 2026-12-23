import { expect, it } from 'vitest'
import { parseSavedPdf, pdfSignature, savedPdfFile, signatureHash } from './savedPdf'

const page = { id: '1', kind: 'image' as const, original_path: 'o1', processed_path: 'a1' }
const other = { id: '2', kind: 'pdf' as const, original_path: 'o2', processed_path: null }

it('reads back what the file name says', () => {
  const info = { createdAt: 1766470000000, hash: signatureHash('x'), order: 'manual' as const, name: '2026-01-05_Ana_Dr-Mora.pdf' }
  const path = `u/c/generado/${savedPdfFile(info)}`
  expect(parseSavedPdf(path)).toEqual({ ...info, path })
  expect(parseSavedPdf('u/c/generado/.emptyFolderPlaceholder')).toBeNull()
})

it('changes the signature when documents are added, moved or adjusted', () => {
  const variants = [[page], [page, other], [other, page], [{ ...page, processed_path: 'a2' }]]
  const hashes = variants.map((v) => signatureHash(pdfSignature(v)))
  expect(new Set(hashes).size).toBe(4)
  expect(hashes.every((h) => /^[0-9a-f]{14}$/.test(h))).toBe(true)
  expect(signatureHash(pdfSignature([{ ...page }]))).toBe(hashes[0])
})
