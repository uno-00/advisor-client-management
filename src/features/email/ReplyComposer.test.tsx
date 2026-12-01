import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { Providers } from '@/app/providers';
import { api } from '@/services';
import { EmailsPanel } from '@/features/clients/components/EmailsPanel';
import type { ClientDetail } from '@/types/clients';
import type { ConversationThread } from '@/types/modules';
import { ReplyComposer } from './ReplyComposer';

const wrap = (ui: React.ReactNode) => render(<Providers><MemoryRouter>{ui}</MemoryRouter></Providers>);

afterEach(() => vi.restoreAllMocks());

describe('Reply composer', () => {
  it('asks for text, confirms, then sends the answer in the thread', async () => {
    const spy = vi.spyOn(api.email, 'answerReply').mockResolvedValue({ id: '9', status: 'sent' });
    const user = userEvent.setup();
    const done = vi.fn();
    wrap(<ReplyComposer replyId="5" to="Rosa Lim <rosa@example.com>" subject="Re: Your premium" onDone={done} />);

    expect(screen.getByText(/Re: Your premium/)).toBeInTheDocument(); // no "Re: Re:"
    await user.click(screen.getByRole('button', { name: /send reply/i }));
    expect(await screen.findByText('Write your reply first.')).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/your reply/i), 'Sige po, next week.');
    await user.click(screen.getByRole('button', { name: /send reply/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /send reply/i }));
    await vi.waitFor(() => expect(spy).toHaveBeenCalledWith('5', { body: 'Sige po, next week.', mode: 'send', scheduledFor: undefined }));
    await vi.waitFor(() => expect(done).toHaveBeenCalled());
  });

  it('saves as a draft without sending', async () => {
    const spy = vi.spyOn(api.email, 'answerReply').mockResolvedValue({ id: '9', status: 'pending_approval' });
    const user = userEvent.setup();
    wrap(<ReplyComposer replyId="5" to="Rosa" subject="Hello" />);
    await user.type(screen.getByLabelText(/your reply/i), 'Draft text');
    await user.click(screen.getByRole('button', { name: /save as draft/i }));
    await vi.waitFor(() => expect(spy).toHaveBeenCalledWith('5', { body: 'Draft text', mode: 'draft', scheduledFor: undefined }));
  });
});

describe('Client emails tab', () => {
  it('shows the conversation like a chat, with a Reply button for the client’s latest reply', async () => {
    const thread: ConversationThread = {
      key: 't1', subject: 'Your premium', lastAt: '2026-12-01T07:00:00Z', unread: 1, replyToId: '5',
      items: [
        { id: 'out-1', direction: 'out', subject: 'Your premium', body: 'Hi Rosa, your premium is due.', at: '2026-12-01T01:00:00Z', status: 'sent', emailId: '1' },
        { id: 'in-5', direction: 'in', subject: 'Re: Your premium', body: 'Magbabayad po ako bukas.', at: '2026-12-01T07:00:00Z', read: false, replyId: '5', fromName: 'Rosa Lim' },
      ],
    };
    vi.spyOn(api.email, 'conversations').mockResolvedValue([thread]);
    const markRead = vi.spyOn(api.email, 'markConversationsRead').mockResolvedValue();
    const client = { id: 'c1', fullName: 'Rosa Lim', firstName: 'Rosa', email: 'rosa@example.com' } as ClientDetail;
    wrap(<EmailsPanel client={client} />);

    expect(await screen.findByText('Hi Rosa, your premium is due.')).toBeInTheDocument();
    expect(screen.getByText('Magbabayad po ako bukas.')).toBeInTheDocument();
    expect(screen.getByText('1 new')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^reply$/i })).toBeInTheDocument();
    await vi.waitFor(() => expect(markRead).toHaveBeenCalledWith('c1'), { timeout: 4000 });
  });
});
