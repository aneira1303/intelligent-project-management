import { describe, expect, test } from 'vitest';
import { dueLabel, localDay, plural } from './format';
import { toPayload } from '../components/FormDialog';

const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return localDay(d); };

describe('labels', () => {
  test('due dates', () => {
    expect([0, 1, -1, -3].map((n) => dueLabel(inDays(n)))).toEqual(['Due today', 'Due tomorrow', '1 day overdue', '3 days overdue']);
    expect(dueLabel(null)).toBe('No due date');
  });
  test('plurals', () => { expect([plural(1, 'task'), plural(2, 'task'), plural(2, 'reply', 'replies')]).toEqual(['1 task', '2 tasks', '2 replies']); });
});

test('form values become the types the API expects', () => {
  const fields = [{ name: 'a', type: 'number' }, { name: 'b', nullable: true }, { name: 'c' }, { name: 'd', type: 'people' }, { name: 'e', type: 'select', number: true }, { name: 'f', type: 'checkbox' }];
  expect(toPayload(fields, { a: '2.5', b: '', c: '', d: ['1', '2'], e: '7', f: undefined })).toEqual({ a: 2.5, b: null, d: [1, 2], e: 7, f: false });
});
