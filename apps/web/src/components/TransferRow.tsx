import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Download,
  File,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { engine, formatBytes, type Transfer } from '../services/engine';
import { isTransferActive } from '../services/activity';

export function TransferRow({
  transfer: file,
  fa,
  historical = false,
  onAccept,
}: {
  transfer: Transfer;
  fa: boolean;
  historical?: boolean;
  onAccept?: () => void;
}) {
  const t = (en: string, فارسی: string) => (fa ? فارسی : en);
  const done = !isTransferActive(file);
  const percent = file.size ? Math.floor((file.bytes / file.size) * 100) : done ? 100 : 0;
  const labels: Record<Transfer['status'], string> = {
    offered: t('Wants to send you a file', 'درخواست ارسال فایل'),
    waiting: t('Waiting for approval', 'منتظر تأیید گیرنده'),
    receiving: t('Receiving', 'در حال دریافت'),
    sending: t('Sending', 'در حال ارسال'),
    paused: t('Paused · connection interrupted', 'متوقف · ارتباط قطع شده'),
    verifying: t('Verifying & saving', 'بررسی صحت و ذخیره'),
    completed:
      file.direction === 'send'
        ? t('Sent', 'ارسال شد')
        : file.url
          ? t('Received · ready to save', 'دریافت شد · آمادهٔ ذخیره')
          : file.saved
            ? t('Received & saved', 'دریافت و ذخیره شد')
            : t('Received', 'دریافت شد'),
    cancelled: t('Cancelled', 'لغو شد'),
    failed: t('Failed', 'ناموفق'),
  };
  const Direction = file.direction === 'send' ? ArrowUpRight : ArrowDownLeft;
  return (
    <article className={`transfer-row ${file.status}`} data-transfer-id={file.id}>
      <span className="file-glyph" aria-hidden="true">
        <File size={22} strokeWidth={1.5} />
      </span>
      <div className="transfer-details">
        <div className="transfer-top">
          <strong dir="auto" title={file.name}>
            {file.name}
          </strong>
          <span dir="ltr">{formatBytes(file.size)}</span>
        </div>
        <div className="transfer-meta">
          <span className="transfer-peer">
            <Direction size={13} aria-hidden="true" />
            {file.direction === 'send' ? t('To', 'به') : t('From', 'از')} <bdi>{file.peerName}</bdi>
          </span>
          <span className={`transfer-status ${file.status}`}>
            {file.status === 'completed' && <Check size={13} aria-hidden="true" />}
            {labels[file.status]}
          </span>
          {done && (
            <time dateTime={new Date(file.started).toISOString()}>
              {new Intl.DateTimeFormat(fa ? 'fa' : 'en', {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              }).format(file.started)}
            </time>
          )}
        </div>
        {!done && !['offered', 'waiting'].includes(file.status) && (
          <>
            <progress
              max={file.size || 1}
              value={file.bytes}
              aria-label={`${file.name} progress`}
            />
            <div className="transfer-stats">
              <span>
                {formatBytes(file.bytes)} {t('of', 'از')} {formatBytes(file.size)} · {percent}%
              </span>
              <span>{file.speed ? `${formatBytes(file.speed)}/s` : '—'}</span>
            </div>
          </>
        )}
        {file.error && <span className="transfer-error">{file.error}</span>}
      </div>
      <div className="transfer-actions">
        {file.status === 'offered' && (
          <>
            <button
              className="button small secondary"
              aria-label={`${t('Decline', 'رد')} ${file.name}`}
              onClick={() => engine.cancel(file.id, 'File declined.')}
            >
              {t('Decline', 'رد')}
            </button>
            <button
              className="button small primary"
              onClick={() => {
                void engine.acceptFile(file.id);
                onAccept?.();
              }}
            >
              <Download size={15} />
              {t('Accept', 'دریافت')}
            </button>
          </>
        )}
        {file.status === 'paused' && (
          <button
            className="button small secondary"
            onClick={() => engine.reconnectPeer(file.peerId)}
            aria-label={`${t('Resume', 'ادامهٔ')} ${file.name}`}
          >
            <RefreshCw size={15} />
            {t('Resume', 'ادامه')}
          </button>
        )}
        {!done && file.status !== 'offered' && (
          <button
            className="icon-button"
            aria-label={`${t('Cancel', 'لغو')} ${file.name}`}
            title={t('Cancel transfer', 'لغو انتقال')}
            onClick={() => engine.cancel(file.id)}
          >
            <X size={17} />
          </button>
        )}
        {file.url && (
          <a className="button small secondary" href={file.url} download={file.name}>
            <Download size={15} />
            {t('Save file', 'ذخیرهٔ فایل')}
          </a>
        )}
        {done && !historical && file.url && (
          <button
            className="icon-button"
            aria-label={`${t('Discard temporary copy of', 'حذف نسخهٔ موقت')} ${file.name}`}
            title={t(
              'Discard the temporary copy; keep the history record',
              'حذف نسخهٔ موقت و نگه‌داشتن سابقهٔ انتقال',
            )}
            onClick={() => engine.dismissTransfer(file.id).catch(engine.reportError)}
          >
            <Trash2 size={16} />
          </button>
        )}
      </div>
    </article>
  );
}
