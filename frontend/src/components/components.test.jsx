import { useState } from 'react';
import { expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Form } from './FormDialog';
import MentionInput from './MentionInput';

test('a form checks required fields before it sends anything', async () => {
  const send = vi.fn();
  render(<Form fields={[{ name: 'title', label: 'Title', required: true }]} onSubmit={send} submitLabel="Save" />);
  fireEvent.click(screen.getByText('Save'));
  expect(await screen.findByText('Enter title.')).toBeInTheDocument();
  expect(send).not.toHaveBeenCalled();
});

test('a server error appears next to its field', async () => {
  const send = vi.fn().mockRejectedValue({ response: { data: { error: 'Bad', fields: { title: 'Already used' } } } });
  render(<Form fields={[{ name: 'title', label: 'Title' }]} values={{ title: 'A' }} onSubmit={send} submitLabel="Save" />);
  fireEvent.click(screen.getByText('Save'));
  expect(await screen.findByText('Already used')).toBeInTheDocument();
});

test('typing @ suggests people and inserts the full name', async () => {
  function Box() { const [text, setText] = useState(''); return <MentionInput label="Message" people={[{ user_id: 1, full_name: 'Rahul Sharma' }]} value={text} onChange={setText} />; }
  render(<Box />);
  const box = screen.getByLabelText('Message');
  fireEvent.change(box, { target: { value: 'Hi @rah', selectionStart: 7 } });
  fireEvent.mouseDown(await screen.findByText('Rahul Sharma'));
  await waitFor(() => expect(box).toHaveValue('Hi @Rahul Sharma '));
});
