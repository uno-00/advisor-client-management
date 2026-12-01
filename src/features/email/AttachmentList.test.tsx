import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { Providers } from '@/app/providers';
import { api } from '@/services';
import type { ClientDocument } from '@/types/domain';
import { AttachmentList } from './AttachmentList';

const renderList = (props: Parameters<typeof AttachmentList>[0]) =>
  render(
    <Providers>
      <MemoryRouter>
        <AttachmentList {...props} />
      </MemoryRouter>
    </Providers>,
  );

afterEach(() => vi.restoreAllMocks());

describe('Attachments in a conversation', () => {
  it('opens files from the mailbox and saves allowed ones to the client, with a guessed category', async () => {
    vi.spyOn(api.email, 'attachmentUrl').mockImplementation((id, i) => `/api/v1/email/replies/${id}/attachments/${i}`);
    const save = vi.spyOn(api.email, 'saveAttachment').mockResolvedValue({ id: 'd1', name: 'resibo.pdf' } as ClientDocument);
    renderList({ names: ['resibo.pdf', 'page.html'], replyId: '7', clientId: '3' });

    expect(screen.getByRole('link', { name: 'resibo.pdf' })).toHaveAttribute('href', '/api/v1/email/replies/7/attachments/0');
    expect(screen.getByRole('link', { name: 'page.html' })).toHaveAttribute('href', '/api/v1/email/replies/7/attachments/1');
    // Only PDF, JPG, PNG and DOCX can be kept as documents.
    expect(screen.queryByRole('button', { name: /save page\.html/i })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /save resibo\.pdf/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Category')).toHaveValue('financial');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(save).toHaveBeenCalledWith('7', 0, 'financial');
    expect(await screen.findByText('Saved to documents')).toBeInTheDocument();
  });

  it('shows names only when the file cannot be opened here (demo mode, or not from a client)', () => {
    renderList({ names: ['valid id.png'], replyId: '7' });
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('valid id.png')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
