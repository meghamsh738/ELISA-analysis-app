import { describe, expect, it } from 'vitest'
import { parseTableText } from './tableText'

describe('sample table source preservation', () => {
  it('keeps ID whitespace, leading zeroes, blank cells and metadata text', () => {
    const table = parseTableText(
      'Animal ID\tGroup\tNote\tBatch\n 007 \t Control \t\t batch A \n008\tTreatment\t tail  \t',
      { hasHeader: true },
    )
    expect(table.headers).toEqual(['Animal ID', 'Group', 'Note', 'Batch'])
    expect(table.rows).toEqual([
      [' 007 ', ' Control ', '', ' batch A '],
      ['008', 'Treatment', ' tail  ', ''],
    ])
    expect(table.maxColumns).toBe(4)
    expect(table.warnings).toEqual([])
  })
})
