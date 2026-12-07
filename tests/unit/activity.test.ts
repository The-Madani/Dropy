import { describe, expect, it } from 'vitest';
import { filterActivity, transferActivity } from '../../apps/web/src/services/activity';
import type { TextMessage, Transfer } from '../../apps/web/src/services/engine';
import type { HistoryEntry } from '../../apps/web/src/services/storage';

const file = (id: string, extra: Partial<Transfer> = {}): Transfer => ({
  id,
  peerId: 'phone',
  peerName: 'My phone',
  name: 'گزارش.pdf',
  direction: 'receive',
  size: 100,
  status: 'completed',
  bytes: 100,
  speed: 0,
  started: 100,
  ...extra,
});
const record = (id: string, extra: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id,
  peer: 'My phone',
  name: 'گزارش.pdf',
  direction: 'receive',
  size: 100,
  status: 'completed',
  kind: 'file',
  date: 200,
  ...extra,
});
const message: TextMessage = {
  id: 'message',
  peerId: 'phone',
  peerName: 'My phone',
  text: 'https://example.org',
  direction: 'send',
  status: 'delivered',
  date: 300,
};

describe('one transfer activity list', () => {
  it('shows a completed file once and preserves its live save action', () => {
    const live = file('download', { url: 'blob:download' });
    const items = transferActivity({ transfers: [live], texts: [], history: [record(live.id)] });
    expect(items).toEqual([
      { kind: 'file', id: live.id, date: 100, transfer: live, historical: false },
    ]);
  });

  it('keeps approvals in their attention area and active work ahead of newer history', () => {
    const items = transferActivity({
      transfers: [file('offer', { status: 'offered' }), file('active', { status: 'paused' })],
      texts: [{ ...message, id: 'unread', direction: 'receive', status: 'received' }],
      history: [record('previous', { date: 500 })],
    });
    expect(items.map(({ id }) => id)).toEqual(['active', 'previous']);
  });

  it('restores a dismissed live file from history without inventing a download URL', () => {
    const items = transferActivity({ transfers: [], texts: [], history: [record('previous')] });
    expect(items[0]).toMatchObject({
      historical: true,
      transfer: { id: 'previous', status: 'completed', direction: 'receive' },
    });
    if (items[0].kind === 'file') {
      expect(items[0].transfer.url).toBeUndefined();
    }
  });

  it('deduplicates text too and filters the same list by direction, kind and search', () => {
    const items = transferActivity({
      transfers: [file('sent', { direction: 'send' })],
      texts: [message],
      history: [record(message.id, { kind: 'text' }), record('received')],
    });
    expect(items).toHaveLength(3);
    expect(filterActivity(items, 'send', '').map(({ id }) => id)).toEqual(['message', 'sent']);
    expect(filterActivity(items, 'receive', 'گزارش').map(({ id }) => id)).toEqual(['received']);
    expect(filterActivity(items, 'text', 'EXAMPLE').map(({ id }) => id)).toEqual(['message']);
    expect(filterActivity(items, 'all', 'not present')).toEqual([]);
  });
});
