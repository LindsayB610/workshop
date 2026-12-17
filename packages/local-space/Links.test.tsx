import { it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { Links } from './Links';
it('opens sources only on demand and keeps unsupported labels visible', () => {
  const open=vi.fn();
  const {getByRole, getByText,container}=render(<Links open={open} links={[
    {label:'Read report',url:'https://example.org/a'},
    {label:'Conversation',url:'codex://threads/00000000-0000-0000-0000-000000000000'}
  ]}/>);
  expect(open).not.toHaveBeenCalled();
  expect(container.querySelector('a')).toBeNull();
  getByText(/Conversation .*unavailable/);
  fireEvent.click(getByRole('button'));
  expect(open).toHaveBeenCalledWith('https://example.org/a');
});
