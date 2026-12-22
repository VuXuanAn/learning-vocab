import test from 'node:test'
import assert from 'node:assert/strict'
import { combinedTime, subjectFor, dayKey, duration, monthDays, splitTime } from '../src/lib/study-time.ts'

test('only the latest counter per source contributes to a daily subject total', () => {
  const row = {day:'2026-12-22',subject:'Reading'}
  assert.deepEqual(combinedTime([
    {...row,source:'desktop',ms:40000},
    {...row,source:'desktop',ms:30000},
    {...row,source:'phone',ms:20000},
  ]), [{...row,ms:60000}])
})

test('learning pages have subjects and non-learning pages do not count', () => {
  for (const [path, name] of Object.entries({
    '/review':'Từ vựng', '/vocab/images/1':'Từ vựng', '/speaking/lessons/1':'Shadowing',
    '/reading/articles/1':'Reading', '/writing/1':'Writing', '/grammar':'Grammar',
    '/calendar':undefined, '/settings':undefined,
  })) assert.equal(subjectFor(path), name)
})

test('split at local midnight, preserving milliseconds across year boundaries', () => {
  const midnight = new Date(2027,0,1).getTime()
  assert.deepEqual(splitTime(midnight-1700,midnight+3300), [
    { day:'2026-12-31', ms:1700 }, { day:'2027-01-01', ms:3300 },
  ])
})

test('round only after totaling elapsed time', () => {
  assert.deepEqual([0,1,40000,60000,60001,3599999,3661000].map(duration), ['0p','1p','1p','1p','2p','1h','1h 2p'])
})

test('calendar uses complete Sunday to Saturday weeks including leap days', () => {
  const days = monthDays(new Date(2026,11,22))
  assert.equal(dayKey(days[0]),'2026-11-29')
  assert.equal(dayKey(days.at(-1)),'2027-01-02')
  assert.ok(monthDays(new Date(2024,1,1)).map(dayKey).includes('2024-02-29'))
  assert.equal(monthDays(new Date(2026,7,1)).length,42)
})
