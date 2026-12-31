import { describe, expect, it } from 'vitest'
import { columnProfile, describeCell, documentActionId, readCell } from './queryCells'

describe('Query cell presentation', () => {
  it('limits array hover previews without changing the cell count or recursing', () => {
    const array = [false, 'test', [2, 3], 4]
    expect(describeCell(array, 3)).toEqual({
      type: 'array', display: '[4 items]', title: '[false, "test", [2 items]…]',
    })
    expect(describeCell(array).title).toBeUndefined()
    expect(describeCell(['x'.repeat(10000)], 20).title!.length).toBeLessThan(520)
  })

  it.each([
    [{ $numberLong: '9223372036854775807' }, '9223372036854775807'],
    [{ $numberDecimal: '100000000000000000000.123400' }, '100000000000000000000.123400'],
    [{ $numberDouble: '-0.0' }, '-0.0'],
    [{ $numberInt: '0' }, '0'],
    [{ $timestamp: { t: 1700000000, i: 21 } }, 'Timestamp(1700000000, 21)'],
    [{ $date: { $numberLong: '0' } }, '1970-01-01T00:00:00.000Z'],
    [{ $date: '2025-05-15T09:00:00.012+05:30' }, '2025-05-15T09:00:00.012+05:30'],
    [{ $date: { $numberLong: '9223372036854775807' } }, '{"$date":{"$numberLong":"9223372036854775807"}}'],
    [null, 'null'], [undefined, 'missing'], [false, 'false'], [0, '0'], ['', '""'],
  ])('displays %j without losing precision or conflating missing and empty values', (value, expected) => {
    expect(describeCell(value).display).toBe(expected)
  })

  it('only reads stored fields, including names which shadow prototype properties', () => {
    const row = JSON.parse('{"__proto__":"a","customer.name":1,"customer":{"name":2}}')
    expect(readCell(row, '__proto__', false)).toBe('a')
    expect(readCell(row, 'constructor', false)).toBeUndefined()
    expect(readCell(row, 'customer.toString', true)).toBeUndefined()
    expect(readCell(row, 'customer.name', false)).toBe(1)
    expect(readCell(row, 'customer.name', true)).toBe(2)
  })

  it('keeps scalar BSON values collapsed and detects mixed fields across the page', () => {
    const docs = [{ a: { $numberDecimal: '12.000' }, b: false }, { a: null, b: { field: 0 } }]
    expect(columnProfile('a', docs, false)).toMatchObject({ type: 'decimal', expandable: false })
    expect(columnProfile('b', docs, false)).toMatchObject({ type: 'mixed', expandable: true })
    expect(describeCell({ $oid: { unexpected: true } }).type).toBe('object')
    expect(describeCell('abc'.repeat(1024)).display).toHaveLength(513)
  })

  it('keeps the existing API representation of unambiguous IDs', () => {
    const hex = '507f1f77bcf86cd799439011'
    expect(documentActionId({ _id: { $oid: hex } })).toBe(hex)
    expect(documentActionId({ _id: 'abc' })).toBe('abc')
    expect(documentActionId({ _id: { $numberLong: '0' } })).toBe('{"$numberLong":"0"}')
  })

  it.each([false, true, 0, 1, null, '', '507f1f77bcf86cd799439011', 'NumberLong("0")',
    '{"x":1}', { $oid: { a: true } }])('rejects missing, malformed and ambiguous IDs %j', id => {
    expect(documentActionId({ _id: id })).toBeNull()
  })
})
