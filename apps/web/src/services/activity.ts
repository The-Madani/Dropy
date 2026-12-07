import type { EngineState, TextMessage, Transfer } from './engine';
import type { HistoryEntry } from './storage';

export type ActivityFilter = 'all' | 'send' | 'receive' | 'text';
export type ActivityItem =
  | { kind: 'file'; id: string; date: number; transfer: Transfer; historical: boolean }
  | { kind: 'text'; id: string; date: number; message: TextMessage }
  | { kind: 'past-text'; id: string; date: number; record: HistoryEntry };

export function isTransferActive(transfer: Transfer) {
  return !['completed', 'cancelled', 'failed'].includes(transfer.status);
}

/** A live item replaces its history record, so each handoff has exactly one row. */
export function transferActivity(state: Pick<EngineState, 'transfers' | 'texts' | 'history'>) {
  const liveIds = new Set([...state.transfers, ...state.texts].map(({ id }) => id));
  const items: ActivityItem[] = state.transfers
    .filter(({ status }) => status !== 'offered')
    .map((transfer) => ({
      kind: 'file',
      id: transfer.id,
      date: transfer.started,
      transfer,
      historical: false,
    }));
  for (const message of state.texts) {
    if (message.direction === 'send' || message.status === 'delivered') {
      items.push({ kind: 'text', id: message.id, date: message.date, message });
    }
  }
  for (const record of state.history) {
    if (liveIds.has(record.id)) {
      continue;
    }
    if (record.kind === 'text') {
      items.push({ kind: 'past-text', id: record.id, date: record.date, record });
    } else {
      items.push({
        kind: 'file',
        id: record.id,
        date: record.date,
        historical: true,
        transfer: {
          id: record.id,
          peerId: '',
          peerName: record.peer,
          name: record.name,
          size: record.size,
          direction: record.direction,
          status: record.status,
          bytes: record.status === 'completed' ? record.size : 0,
          speed: 0,
          started: record.date,
        },
      });
    }
  }
  return items.sort((a, b) => {
    const activeA = a.kind === 'file' && isTransferActive(a.transfer);
    const activeB = b.kind === 'file' && isTransferActive(b.transfer);
    return Number(activeB) - Number(activeA) || b.date - a.date;
  });
}

export function filterActivity(items: ActivityItem[], filter: ActivityFilter, search: string) {
  const query = search.trim().toLocaleLowerCase();
  return items.filter((item) => {
    const direction =
      item.kind === 'file'
        ? item.transfer.direction
        : item.kind === 'text'
          ? item.message.direction
          : item.record.direction;
    const content =
      item.kind === 'file'
        ? `${item.transfer.name} ${item.transfer.peerName}`
        : item.kind === 'text'
          ? `${item.message.text} ${item.message.peerName}`
          : `${item.record.name} ${item.record.peer}`;
    return (
      (filter === 'all' || (filter === 'text' ? item.kind !== 'file' : direction === filter)) &&
      content.toLocaleLowerCase().includes(query)
    );
  });
}
