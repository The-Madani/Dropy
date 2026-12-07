import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
} from 'react';
import {
  ArrowUpRight,
  ArrowDownLeft,
  ArrowRight,
  Plus,
  Send,
  Download,
  Laptop,
  Smartphone,
  Tablet,
  Monitor,
  Link2,
  QrCode,
  ScanLine,
  Copy,
  Check,
  X,
  RefreshCw,
  ShieldCheck,
  Wifi,
  WifiOff,
  Clock3,
  Settings2,
  CircleHelp,
  Menu,
  File,
  FileImage,
  FileVideo,
  FileText,
  FolderOpen,
  MessageSquare,
  Loader2,
  ChevronDown,
  ExternalLink,
  Trash2,
} from 'lucide-react';
import QRCode from 'qrcode';
import { engine, formatBytes, type Transfer, type Settings } from './services/engine';
import { isDesktop, type HistoryEntry } from './services/storage';
import { Dialog } from './components/Dialog';
import { MessageText } from './components/MessageText';
import type { Device } from '../../../packages/protocol/src/index';
import { invitationUrl, parsePairingTarget, shareInvitationUrl } from './services/connection';
import { openWebLink } from './services/links';
import fontLicenses from '../../../assets/brand/FONT_LICENSES.txt?raw';

type View = 'transfers' | 'devices' | 'history' | 'settings';
type Modal = 'pair' | 'send' | 'text' | 'scan' | 'help' | 'clear' | 'licenses' | null;
function DeviceIcon({ kind, size = 22 }: { kind?: Device['kind']; size?: number }) {
  const Icon =
    kind === 'phone'
      ? Smartphone
      : kind === 'tablet'
        ? Tablet
        : kind === 'desktop'
          ? Monitor
          : Laptop;
  return <Icon size={size} strokeWidth={1.6} />;
}
function FileIcon({ name, size = 22 }: { name: string; size?: number }) {
  const Icon = /\.(png|jpe?g|gif|webp|svg|heic)$/i.test(name)
    ? FileImage
    : /\.(mov|mp4|webm)$/i.test(name)
      ? FileVideo
      : /\.(pdf|txt|md|docx?)$/i.test(name)
        ? FileText
        : File;
  return <Icon size={size} strokeWidth={1.5} />;
}
function App() {
  const state = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  const fa = state.settings.language === 'fa';
  const t = useCallback((en: string, فارسی: string) => (fa ? فارسی : en), [fa]);
  const [view, setView] = useState<View>('transfers');
  const [modal, setModal] = useState<Modal>(null);
  const [menu, setMenu] = useState(false);
  const [selectedPeer, setSelectedPeer] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [joinCode, setJoinCode] = useState('');
  const [joinHost, setJoinHost] = useState(state.settings.server);
  const [pairError, setPairError] = useState('');
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState('');
  const [dragging, setDragging] = useState(false);
  const [text, setText] = useState('');
  const [draft, setDraft] = useState<Settings>(state.settings);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [clock, setClock] = useState(Date.now());
  const [cameraError, setCameraError] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const connected = useMemo(
    () => state.peers.filter((p) => p.state === 'connected'),
    [state.peers],
  );
  const active = state.transfers.filter(
    (f) => !['completed', 'cancelled', 'failed'].includes(f.status),
  );
  const unread = state.texts.filter((m) => m.direction === 'receive' && m.status === 'received');
  const isOnline = state.status === 'online';
  const canTransfer = state.transport.available;
  const transportProblem = state.transport.available
    ? ''
    : state.transport.reason === 'insecure-context'
      ? t(
          'File transfer needs a secure application context. Use the installed app or trusted HTTPS.',
          'انتقال فایل به محیط امن نیاز دارد. از اپ نصب‌شده یا آدرس HTTPS مورد اعتماد استفاده کنید.',
        )
      : t(
          'This system’s WebView does not support file transfer yet. A native transport is required.',
          'موتور نمایش این سیستم فعلاً از انتقال فایل پشتیبانی نمی‌کند. لایهٔ انتقال بومی باید تکمیل شود.',
        );
  const pageTitle = {
    transfers: t('Transfer files', 'انتقال فایل'),
    devices: t('Your devices', 'دستگاه‌های شما'),
    history: t('Transfer history', 'تاریخچهٔ انتقال'),
    settings: t('Settings', 'تنظیمات'),
  };
  let invitationOrigin = state.settings.server || location.origin;
  try {
    const here = new URL(invitationOrigin);
    if (
      ['localhost', '127.0.0.1', 'tauri.localhost'].includes(here.hostname) &&
      state.networkUrls[0]
    ) {
      const network = new URL(state.networkUrls[0]);
      if (import.meta.env.DEV && !isDesktop()) {
        network.port = location.port;
      }
      invitationOrigin = network.origin;
    }
  } catch {
    /* The setup prompt handles a missing desktop server. */
  }
  let inviteUrl = '';
  let shareUrl = '';
  if (state.invite && (!isDesktop() || state.networkUrls.length)) {
    try {
      inviteUrl = invitationUrl(
        invitationOrigin,
        state.invite.token,
        isDesktop(),
        state.coordinatorFingerprint,
      );
      shareUrl = shareInvitationUrl(
        invitationOrigin,
        state.invite.token,
        isDesktop(),
        state.coordinatorFingerprint,
      );
    } catch {
      /* No reachable local interface is available yet. */
    }
  }
  useEffect(() => {
    engine.start();
  }, []);
  useEffect(() => {
    if (!isDesktop()) {
      return;
    }
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    let lastInvitation = '';
    const receive = (urls: string[]) => {
      const url = urls.find((value) => value.startsWith('dropy://pair?'));
      if (!url || cancelled || url === lastInvitation) {
        return;
      }
      try {
        const target = parsePairingTarget(url);
        lastInvitation = url;
        setJoinHost(target.origin ?? '');
        setJoinCode(url);
        setPairError('');
        setModal('pair');
      } catch (error) {
        engine.reportError(error);
      }
    };
    void import('@tauri-apps/plugin-deep-link')
      .then(async ({ getCurrent, onOpenUrl }) => {
        unlisten = await onOpenUrl(receive);
        if (cancelled) {
          unlisten();
          return;
        }
        receive((await getCurrent()) ?? []);
      })
      .catch(engine.reportError);
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);
  useEffect(() => {
    document.documentElement.lang = fa ? 'fa' : 'en';
    document.documentElement.dir = fa ? 'rtl' : 'ltr';
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      document.documentElement.dataset.theme =
        state.settings.theme === 'system'
          ? media.matches
            ? 'dark'
            : 'light'
          : state.settings.theme;
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [state.settings.language, state.settings.theme, fa]);
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (inviteUrl) {
      QRCode.toDataURL(inviteUrl, {
        width: 400,
        margin: 1,
        errorCorrectionLevel: 'M',
        color: { dark: '#121212', light: '#ffffff' },
      })
        .then(setQr)
        .catch(engine.reportError);
    } else {
      setQr('');
    }
  }, [inviteUrl]);
  useEffect(() => {
    if (!connected.some((p) => p.device.id === selectedPeer)) {
      setSelectedPeer(connected[0]?.device.id ?? '');
    }
  }, [connected, selectedPeer]);
  useEffect(() => {
    if (view === 'settings') {
      setDraft(state.settings);
    }
  }, [view, state.settings]);
  useEffect(() => {
    if (modal !== 'scan') {
      return;
    }
    let cancelled = false;
    let controls: { stop(): void } | undefined;
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        t(
          'Camera access needs HTTPS. Open a secure Dropy address, or enter the pairing code instead.',
          'دسترسی به دوربین به HTTPS نیاز دارد. آدرس امن را باز کنید یا کد اتصال را وارد کنید.',
        ),
      );
      return;
    }
    import('@zxing/browser')
      .then(async ({ BrowserQRCodeReader }) => {
        const reader = new BrowserQRCodeReader();
        controls = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: 'environment' } }, audio: false },
          video.current!,
          (result, _error, control) => {
            if (result && !cancelled) {
              control.stop();
              if (engine.join(result.getText())) {
                setModal(null);
              } else {
                setCameraError(
                  t('This QR is not a valid Dropy invitation.', 'این QR دعوت معتبر Dropy نیست.'),
                );
              }
            }
          },
        );
        if (cancelled) {
          controls.stop();
        }
      })
      .catch((error) => {
        if (!cancelled) {
          const denied = ['NotAllowedError', 'PermissionDeniedError'].includes(
            (error as Error).name,
          );
          setCameraError(
            denied
              ? t(
                  'Camera permission was denied. Allow Camera in the app permissions, then try again. You can also connect with an address and code.',
                  'مجوز دوربین داده نشد. در مجوزهای برنامه دسترسی دوربین را فعال کنید و دوباره امتحان کنید؛ اتصال با آدرس و کد هم در دسترس است.',
                )
              : t(
                  'The camera could not start. Close any other app using it, or connect with an address and code.',
                  'دوربین باز نشد. برنامه‌های دیگری که از آن استفاده می‌کنند ببندید یا با آدرس و کد متصل شوید.',
                ),
          );
        }
      });
    return () => {
      cancelled = true;
      controls?.stop();
    };
  }, [modal, t]);
  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied(''), 2000);
    } catch {
      engine.reportError(
        t(
          'Clipboard access needs HTTPS. You can select and copy the pairing code manually.',
          'برای کپی خودکار HTTPS لازم است. می‌توانید کد را انتخاب و کپی کنید.',
        ),
      );
    }
  }
  function pick(selected: File[]) {
    if (!selected.length || !canTransfer) {
      return;
    }
    setFiles((previous) => [...previous, ...selected].slice(0, 100));
    setModal('send');
  }
  function drop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    pick(Array.from(e.dataTransfer.files));
  }
  function navigate(next: View) {
    setView(next);
    setMenu(false);
  }
  function openPair() {
    setJoinHost(state.settings.server);
    setJoinCode('');
    setPairError('');
    setModal('pair');
  }
  const peerSelect = (
    <label className="field">
      {t('Send to', 'ارسال به')}
      <span className="select-wrap">
        <select
          value={selectedPeer}
          onChange={(e) => setSelectedPeer(e.target.value)}
          aria-label={t('Recipient device', 'دستگاه گیرنده')}
        >
          {!connected.length && (
            <option value="">{t('Connect a device first', 'ابتدا یک دستگاه متصل کنید')}</option>
          )}
          {connected.map((p) => (
            <option value={p.device.id} key={p.device.id}>
              {p.device.name}
            </option>
          ))}
        </select>
        <ChevronDown size={15} />
      </span>
    </label>
  );
  const deviceRows = (
    <>
      {state.peers.map((peer) => (
        <div className="device-row" key={peer.device.id}>
          <span className="device-glyph">
            <DeviceIcon kind={peer.device.kind} />
          </span>
          <div className="grow">
            <strong>{peer.device.name}</strong>
            <span>
              {peer.state === 'connected'
                ? t('Connected · encrypted', 'متصل · رمزنگاری‌شده')
                : peer.state === 'connecting'
                  ? t('Connecting…', 'در حال اتصال…')
                  : peer.state === 'reconnecting'
                    ? t('Reconnecting…', 'اتصال مجدد…')
                    : t('Connection interrupted', 'ارتباط قطع شده')}
              {peer.verification && (
                <span
                  className="verification"
                  title={t(
                    'Compare this code on both devices',
                    'این کد را در دو دستگاه مقایسه کنید',
                  )}
                >
                  {peer.verification}
                </span>
              )}
            </span>
          </div>
          <button
            className="icon-button"
            aria-label={`${t('Disconnect', 'قطع اتصال')} ${peer.device.name}`}
            title={t('Disconnect', 'قطع اتصال')}
            onClick={() => engine.disconnect(peer.device.id)}
          >
            <Link2 size={17} />
          </button>
        </div>
      ))}
      {state.devices
        .filter((d) => !state.peers.some((p) => p.device.id === d.id))
        .map((device) => (
          <div className="device-row" key={device.id}>
            <span className="device-glyph">
              <DeviceIcon kind={device.kind} />
            </span>
            <div className="grow">
              <strong>{device.name}</strong>
              <span>{t('Available on this local server', 'در دسترس روی سرور محلی')}</span>
            </div>
            <button
              className="button small secondary"
              disabled={!canTransfer}
              onClick={() => engine.request(device.id)}
            >
              {t('Connect', 'اتصال')}
              <Plus size={14} />
            </button>
          </div>
        ))}
      {state.nearby
        .filter(
          (device) =>
            !state.peers.some((peer) => peer.device.id === device.id) &&
            !state.devices.some((other) => other.id === device.id),
        )
        .map((device) => (
          <div className="device-row" key={`${device.origin}/${device.id}`}>
            <span className="device-glyph">
              <DeviceIcon kind={device.kind} />
            </span>
            <div className="grow">
              <strong>{device.name}</strong>
              <span>{t('Nearby on your network', 'در دسترس در شبکهٔ شما')}</span>
            </div>
            <button
              className="button small secondary"
              disabled={!canTransfer}
              onClick={() => engine.requestNearby(device)}
            >
              {t('Connect', 'اتصال')}
              <Plus size={14} />
            </button>
          </div>
        ))}
      {!state.peers.length && !state.devices.length && !state.nearby.length && (
        <div className="empty-devices">
          <span className="device-pair">
            <Laptop size={34} strokeWidth={1.3} />
            <Smartphone size={23} strokeWidth={1.3} />
          </span>
          <div>
            <strong>{t('Good things come in pairs.', 'با یک دستگاه دیگر شروع کنید.')}</strong>
            <p>
              {t(
                'Open Dropy on your other device, then pair to get started.',
                'Dropy را روی دستگاه دیگر باز کنید و اتصال را شروع کنید.',
              )}
            </p>
          </div>
        </div>
      )}
    </>
  );
  const pairingPanel = (
    <>
      <div className="panel-heading">
        <h2>{t('A connection away', 'فقط یک اتصال فاصله')} </h2>
        <QrCode size={18} className="muted" />
      </div>
      <p className="panel-description">
        {canTransfer
          ? t(
              'Scan this QR in Dropy on the other device. It includes this device’s address.',
              'این QR را داخل Dropy دستگاه دیگر اسکن کنید؛ آدرس دستگاه هم در آن هست.',
            )
          : t('Pairing is disabled on this system.', 'اتصال در این سیستم غیرفعال است.')}
      </p>
      <div className="qr-wrap">
        {qr && state.invite && state.invite.expires > clock ? (
          <img
            src={qr}
            alt={t('Scan to pair with this device', 'برای اتصال به این دستگاه اسکن کنید')}
            width="172"
            height="172"
          />
        ) : (
          <div className="qr-wait">
            <QrCode size={44} strokeWidth={1} />
            <span>
              {!canTransfer
                ? t('Transfer unavailable', 'انتقال در دسترس نیست')
                : isOnline
                  ? t('Creating invitation…', 'ساخت دعوت…')
                  : t('Waiting for server', 'منتظر سرور')}
            </span>
          </div>
        )}
      </div>
      <div className="pairing-code">
        <span>{t('Or use this code', 'یا از این کد استفاده کنید')}</span>
        <button
          disabled={!state.invite}
          onClick={() => state.invite && copy(state.invite.code, 'code')}
          aria-label={t('Copy pairing code', 'کپی کد اتصال')}
        >
          <span dir="ltr">{state.invite?.code.replace(/(.{4})(.{4})/, '$1 $2') ?? '—'}</span>
          {copied === 'code' ? <Check size={16} /> : <Copy size={16} />}
        </button>
      </div>
      <div className="invitation-footer">
        <span>
          {!canTransfer
            ? t(
                'A compatible transfer engine is required.',
                'ابتدا باید انتقال در این سیستم فعال شود.',
              )
            : state.invite
              ? t(
                  `Refreshes in ${Math.max(0, Math.ceil((state.invite.expires - clock) / 1000))}s`,
                  `تازه‌سازی تا ${Math.max(0, Math.ceil((state.invite.expires - clock) / 1000))} ثانیه`,
                )
              : t('An invitation expires in 2 minutes', 'دعوت پس از ۲ دقیقه منقضی می‌شود')}
        </span>
        <button
          className="icon-button"
          onClick={engine.refreshInvite}
          disabled={!isOnline || !canTransfer}
          aria-label={t('Refresh invitation', 'تازه‌سازی دعوت')}
        >
          <RefreshCw size={14} />
        </button>
      </div>
      {isDesktop() && state.networkUrls[0] && (
        <label className="field pairing-address">
          {t('Pairing address', 'آدرس اتصال')}
          <input readOnly dir="ltr" value={state.networkUrls[0]} />
          <small>
            {t(
              'For manual pairing, enter this address and the code on the other device.',
              'برای اتصال دستی، این آدرس و کد را در دستگاه دیگر وارد کنید.',
            )}
          </small>
        </label>
      )}
      <button
        className="button secondary full"
        disabled={!isOnline || !canTransfer}
        onClick={openPair}
      >
        <Link2 size={15} />
        {t('Enter a pairing code', 'ورود کد اتصال')}
      </button>
      <p className="pairing-assurance">
        <ShieldCheck size={13} />
        {t('Connections need your approval.', 'هر اتصال با تأیید شما انجام می‌شود.')}
      </p>
    </>
  );
  function historyRows(entries: HistoryEntry[]) {
    return entries.map((entry) => (
      <div className="history-row" key={entry.id}>
        <span className="history-direction">
          {entry.direction === 'send' ? <ArrowUpRight size={18} /> : <ArrowDownLeft size={18} />}
        </span>
        <div className="file-identity">
          <strong title={entry.name}>{entry.name}</strong>
          <span>
            {entry.direction === 'send' ? t('To', 'به') : t('From', 'از')} {entry.peer}
          </span>
        </div>
        <span className="history-size">{formatBytes(entry.size)}</span>
        <span className={`history-status ${entry.status}`}>
          {entry.status === 'completed' ? <Check size={13} /> : <X size={13} />}
          {entry.status === 'completed'
            ? t('Completed', 'انجام شد')
            : entry.status === 'cancelled'
              ? t('Cancelled', 'لغو شد')
              : t('Failed', 'ناموفق')}
        </span>
        <time dateTime={new Date(entry.date).toISOString()}>
          {new Intl.DateTimeFormat(fa ? 'fa' : 'en', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          }).format(entry.date)}
        </time>
      </div>
    ));
  }
  return (
    <div className="app-shell">
      <input
        ref={input}
        type="file"
        multiple
        className="visually-hidden"
        aria-label="Choose files to send"
        onChange={(e) => {
          pick(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
      <aside className={`sidebar ${menu ? 'open' : ''}`}>
        <a
          className="wordmark"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            navigate('transfers');
          }}
          aria-label="Dropy home"
        >
          <span className="brand-symbol" aria-hidden="true" />
          <span dir="ltr">
            Dropy<span className="wordmark-period">.</span>
          </span>
        </a>
        <div className="workspace-label">{t('A little closer.', 'کمی نزدیک‌تر.')}</div>
        <nav aria-label={t('Main navigation', 'منوی اصلی')}>
          <button
            className={view === 'transfers' ? 'nav-item active' : 'nav-item'}
            onClick={() => navigate('transfers')}
          >
            <ArrowUpRight size={18} />
            {t('Transfers', 'انتقال‌ها')}
            {active.length > 0 && <span className="nav-count">{active.length}</span>}
          </button>
          <button
            className={view === 'devices' ? 'nav-item active' : 'nav-item'}
            onClick={() => navigate('devices')}
          >
            <Laptop size={18} />
            {t('Devices', 'دستگاه‌ها')}
          </button>
          <button
            className={view === 'history' ? 'nav-item active' : 'nav-item'}
            onClick={() => navigate('history')}
          >
            <Clock3 size={18} />
            {t('History', 'تاریخچه')}
          </button>
        </nav>
        <div className="sidebar-bottom">
          <button
            className={view === 'settings' ? 'nav-item active' : 'nav-item'}
            onClick={() => navigate('settings')}
          >
            <Settings2 size={18} />
            {t('Settings', 'تنظیمات')}
          </button>
          <button className="nav-item" onClick={() => setModal('help')}>
            <CircleHelp size={18} />
            {t('Connection guide', 'راهنمای اتصال')}
          </button>
          <div className="this-device">
            <span className="self-icon">
              <DeviceIcon kind={state.self?.kind} size={20} />
            </span>
            <div>
              <strong>{state.settings.name}</strong>
              <span>
                {t('This device', 'این دستگاه')}
                {isDesktop() ? ' · App' : ' · Dev preview'}
              </span>
            </div>
            <span className={`connection-dot ${isOnline ? 'online' : ''}`} title={state.status} />
          </div>
          <div className="sidebar-version">
            <span>
              Dropy <span className="muted">0.1.0</span>
            </span>
            <a href="https://github.com/The-Madani/Dropy" target="_blank" rel="noreferrer">
              {t('Open source', 'متن‌باز')}
              <ArrowUpRight size={12} />
            </a>
          </div>
        </div>
      </aside>
      {menu && (
        <button
          className="nav-backdrop"
          aria-label={t('Close navigation', 'بستن منو')}
          onClick={() => setMenu(false)}
        />
      )}
      <main className="main-content">
        <div className="mobile-header">
          <span className="wordmark">
            <span className="brand-symbol" aria-hidden="true" />
            <span dir="ltr">
              Dropy<span className="wordmark-period">.</span>
            </span>
          </span>
          <button
            className="icon-button"
            onClick={() => setMenu(!menu)}
            aria-label={t('Open navigation', 'بازکردن منو')}
            aria-expanded={menu}
          >
            <Menu size={22} />
          </button>
        </div>
        <header className="page-header">
          <div>
            <h1>{pageTitle[view]}</h1>
            <p>
              {view === 'transfers'
                ? t(
                    'From this device to your next. Nothing in between.',
                    'از این دستگاه به دستگاه بعدی شما؛ مستقیم.',
                  )
                : view === 'devices'
                  ? t(
                      'Make a direct connection. You decide who gets in.',
                      'مستقیم متصل شوید؛ انتخاب دستگاه با شماست.',
                    )
                  : view === 'history'
                    ? t(
                        'Your recent handoffs, kept on this device only.',
                        'انتقال‌های اخیر، فقط روی همین دستگاه نگهداری می‌شوند.',
                      )
                    : t('Make Dropy feel like your own.', 'Dropy را مطابق سلیقهٔ خود تنظیم کنید.')}
            </p>
          </div>
          <button
            className={`server-status ${isOnline && canTransfer ? 'ready' : ''}`}
            onClick={() => (!canTransfer ? setModal('help') : !isOnline && engine.retry())}
            title={t('Local connection service', 'سرویس اتصال محلی')}
          >
            {isOnline ? (
              <Wifi size={15} />
            ) : state.status === 'connecting' ? (
              <Loader2 size={15} className="spin" />
            ) : (
              <WifiOff size={15} />
            )}
            <span>
              {!canTransfer
                ? t('Transfer unavailable', 'انتقال در دسترس نیست')
                : isOnline
                  ? t('Ready to connect', 'آمادهٔ اتصال')
                  : state.status === 'connecting'
                    ? t('Connecting…', 'در حال اتصال…')
                    : t('Connection unavailable · Retry', 'اتصال در دسترس نیست · تلاش مجدد')}
            </span>
          </button>
        </header>
        {!canTransfer && (
          <div className="notice error" role="alert" id="transport-compatibility">
            <span>{transportProblem}</span>
          </div>
        )}
        {(state.error || state.notice) && (
          <div
            className={`notice ${state.error ? 'error' : ''}`}
            role={state.error ? 'alert' : 'status'}
          >
            <span>{state.error ?? state.notice}</span>
            <button
              className="icon-button"
              aria-label="Dismiss notification"
              onClick={engine.clearMessage}
            >
              <X size={16} />
            </button>
          </div>
        )}
        {state.requests.map((request) => (
          <section className="request-banner" key={request.requestId} aria-live="polite">
            <DeviceIcon kind={request.device.kind} />
            <div className="grow">
              <strong>
                {request.device.name} {t('wants to connect', 'درخواست اتصال دارد')}
              </strong>
              <p>
                {t(
                  'Accept only if you recognize this device.',
                  'فقط اگر این دستگاه را می‌شناسید تأیید کنید.',
                )}
              </p>
            </div>
            <button
              className="button secondary"
              onClick={() => engine.answer(request.requestId, false)}
            >
              {t('Decline', 'رد')}
            </button>
            <button
              className="button primary"
              onClick={() => engine.answer(request.requestId, true)}
            >
              {t('Accept', 'تأیید')}
            </button>
          </section>
        ))}
        {unread.map((message) => (
          <section className="request-banner text-request" key={message.id}>
            <MessageSquare size={22} />
            <div className="grow">
              <strong>
                {t('Text from', 'پیام از')} {message.peerName}
              </strong>
              <p>{t('Accept to view this message.', 'برای مشاهدهٔ پیام تأیید کنید.')}</p>
            </div>
            <button className="button secondary" onClick={() => engine.acceptText(message.id)}>
              {t('View message', 'مشاهدهٔ پیام')}
            </button>
          </section>
        ))}
        {view === 'transfers' && (
          <>
            <div className="transfer-layout">
              <div className="transfer-primary">
                <section
                  className={`send-area ${dragging ? 'dragging' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDragging(false);
                    }
                  }}
                  onDrop={drop}
                >
                  <div className="send-illustration" aria-hidden="true">
                    <div className="paper-sheet back">
                      <FileText size={24} strokeWidth={1.2} />
                    </div>
                    <div className="paper-sheet front">
                      <ArrowUpRight size={30} strokeWidth={1.3} />
                    </div>
                  </div>
                  <h2>
                    {dragging
                      ? t('Drop them here.', 'فایل‌ها را اینجا رها کنید.')
                      : t('Send something over.', 'چیزی بفرستید.')}
                  </h2>
                  <p>
                    {t(
                      'Drop your files here. We’ll keep it direct.',
                      'فایل‌ها را اینجا رها کنید؛ مستقیم منتقل می‌شوند.',
                    )}
                  </p>
                  <div className="send-actions">
                    <button
                      className="button primary"
                      disabled={!canTransfer}
                      aria-describedby={!canTransfer ? 'transport-compatibility' : undefined}
                      onClick={() => input.current?.click()}
                    >
                      <Plus size={18} />
                      {t('Send files', 'ارسال فایل')}
                    </button>
                    <button className="button secondary" disabled={!canTransfer} onClick={openPair}>
                      <Download size={16} />
                      {t('Receive files', 'دریافت فایل')}
                    </button>
                  </div>
                  <button
                    className="text-button send-text"
                    disabled={!canTransfer}
                    onClick={() => setModal('text')}
                  >
                    <Link2 size={14} />
                    {t('Or send a text or link', 'یا ارسال متن و لینک')}
                  </button>
                </section>
                <section className="panel devices-panel">
                  <div className="panel-heading">
                    <h2>
                      {t('Devices', 'دستگاه‌ها')}
                      {connected.length > 0 && (
                        <span className="count-label">
                          {connected.length} {t('connected', 'متصل')}
                        </span>
                      )}
                    </h2>
                    <button className="text-button" disabled={!canTransfer} onClick={openPair}>
                      <Plus size={14} />
                      {t('Add device', 'افزودن دستگاه')}
                    </button>
                  </div>
                  {deviceRows}
                </section>
              </div>
              <aside className="panel pairing-panel">{pairingPanel}</aside>
            </div>
            <section className="active-section">
              <div className="section-heading">
                <h2>
                  {t('In transit', 'در حال انتقال')}
                  {active.length > 0 && <span className="count-label">{active.length}</span>}
                </h2>
                <span>
                  {active.length
                    ? t('Keep both devices open', 'هر دو دستگاه را باز نگه دارید')
                    : t('All clear', 'انتقال فعالی نیست')}
                </span>
              </div>
              {!state.transfers.length ? (
                <div className="empty-transfer">
                  <span className="transit-icon">
                    <ArrowUpRight size={17} />
                    <ArrowDownLeft size={17} />
                  </span>
                  <div>
                    <strong>{t('Nothing on the move. Yet.', 'هنوز انتقالی شروع نشده است.')}</strong>
                    <span>
                      {t(
                        'Your transfers will appear here, in real time.',
                        'وضعیت انتقال‌های شما اینجا نمایش داده می‌شود.',
                      )}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="transfers-list">
                  {state.transfers.map((transfer) => (
                    <TransferRow key={transfer.id} transfer={transfer} fa={fa} />
                  ))}
                </div>
              )}
            </section>
            <section className="history-section">
              <div className="section-heading">
                <h2>{t('Recent history', 'تاریخچهٔ اخیر')}</h2>
                <button className="text-button" onClick={() => navigate('history')}>
                  {t('View all', 'مشاهدهٔ همه')}
                  <ArrowRight size={14} />
                </button>
              </div>
              {state.history.length ? (
                <div className="history-list">{historyRows(state.history.slice(0, 3))}</div>
              ) : (
                <div className="history-empty">
                  <Clock3 size={17} />
                  <span>
                    {t(
                      'A clean slate. Your completed and cancelled transfers will live here.',
                      'تاریخچه خالی است. انتقال‌های انجام‌شده و لغوشده اینجا ثبت می‌شوند.',
                    )}
                  </span>
                </div>
              )}
            </section>
          </>
        )}
        {view === 'devices' && (
          <div className="transfer-layout">
            <section className="panel devices-panel">
              <div className="panel-heading">
                <h2>{t('Nearby & connected', 'دستگاه‌های در دسترس و متصل')}</h2>
                <button className="text-button" onClick={() => setModal('scan')}>
                  <ScanLine size={16} />
                  {t('Scan QR', 'اسکن QR')}
                </button>
              </div>
              {deviceRows}
              {isDesktop() && state.settings.networkDiscovery && !state.discoveryAvailable && (
                <p className="info-note">
                  {t(
                    'Automatic discovery is unavailable. Use an address and pairing code to connect.',
                    'کشف خودکار در دسترس نیست. با آدرس و کد اتصال متصل شوید.',
                  )}
                </p>
              )}
              <div className="info-note">
                <ShieldCheck size={16} />
                <p>
                  {t(
                    'Compare the 6-digit security code on both devices. Enable network discovery in Settings to find other apps automatically. Address and code pairing is always available.',
                    'کد امنیتی شش‌رقمی را در دو دستگاه مقایسه کنید. با فعال‌کردن کشف شبکه در تنظیمات، اپ‌های دیگر خودکار پیدا می‌شوند. اتصال با آدرس و کد هم در دسترس است.',
                  )}
                </p>
              </div>
            </section>
            <aside className="panel pairing-panel">{pairingPanel}</aside>
          </div>
        )}
        {view === 'history' && (
          <section className="panel full-history">
            <div className="history-toolbar">
              <div className="segments">
                {['all', 'send', 'receive'].map((f) => (
                  <button
                    key={f}
                    className={filter === f ? 'selected' : ''}
                    onClick={() => setFilter(f)}
                  >
                    {f === 'all'
                      ? t('All transfers', 'همه')
                      : f === 'send'
                        ? t('Sent', 'ارسالی')
                        : t('Received', 'دریافتی')}
                  </button>
                ))}
              </div>
              <button
                className="text-button"
                disabled={!state.history.length}
                onClick={() => setModal('clear')}
              >
                <Trash2 size={14} />
                {t('Clear history', 'پاک‌کردن تاریخچه')}
              </button>
            </div>
            <label className="field search-field">
              {t('Find a transfer', 'جست‌وجوی انتقال')}
              <input
                placeholder={t('Search by file or device name', 'نام فایل یا دستگاه')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            {historyRows(
              state.history.filter(
                (e) =>
                  (filter === 'all' || e.direction === filter) &&
                  `${e.name} ${e.peer}`.toLowerCase().includes(search.toLowerCase()),
              ),
            )}
            {!state.history.length && (
              <div className="large-empty">
                <Clock3 size={32} strokeWidth={1.2} />
                <h2>{t('Your story starts with a file.', 'تاریخچه با یک فایل شروع می‌شود.')}</h2>
                <p>
                  {t(
                    'No transfers yet. Send something to your other device.',
                    'هنوز انتقالی ثبت نشده است. فایلی به دستگاه دیگر بفرستید.',
                  )}
                </p>
                <button
                  className="button primary"
                  onClick={() => {
                    navigate('transfers');
                    input.current?.click();
                  }}
                >
                  {t('Send files', 'ارسال فایل')}
                  <ArrowUpRight size={16} />
                </button>
              </div>
            )}
          </section>
        )}
        {view === 'settings' && (
          <form
            className="settings-form"
            onSubmit={(e) => {
              e.preventDefault();
              engine.updateSettings(draft);
            }}
          >
            <SettingsSection
              title={t('This device', 'این دستگاه')}
              description={t(
                'A familiar name helps you find the right screen.',
                'نام مشخص به شناسایی دستگاه کمک می‌کند.',
              )}
            >
              <label className="field">
                {t('Device name', 'نام دستگاه')}
                <input
                  value={draft.name}
                  maxLength={48}
                  required
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </label>
              {isDesktop() && (
                <label className="switch-row">
                  <div>
                    <strong>{t('Find devices on this network', 'کشف دستگاه در این شبکه')}</strong>
                    <span>
                      {t(
                        'Share this device’s name over the local network. Connections still need approval.',
                        'نام این دستگاه در شبکهٔ محلی اعلام می‌شود. اتصال همچنان نیاز به تأیید دارد.',
                      )}
                    </span>
                  </div>
                  <input
                    role="switch"
                    type="checkbox"
                    checked={draft.networkDiscovery}
                    onChange={(e) => setDraft({ ...draft, networkDiscovery: e.target.checked })}
                  />
                </label>
              )}
              <label className="switch-row">
                <div>
                  <strong>{t('Visible to nearby devices', 'نمایش به دستگاه‌های محلی')}</strong>
                  <span>
                    {t(
                      'On this local Dropy server. Connections still need approval.',
                      'روی سرور محلی Dropy؛ اتصال همچنان نیاز به تأیید دارد.',
                    )}
                  </span>
                </div>
                <input
                  role="switch"
                  type="checkbox"
                  checked={draft.discoverable}
                  onChange={(e) => setDraft({ ...draft, discoverable: e.target.checked })}
                />
              </label>
            </SettingsSection>
            <SettingsSection
              title={t('Appearance & language', 'ظاهر و زبان')}
              description={t(
                'Quiet by design. Comfortable on your screen.',
                'ظاهر ساده، متناسب با صفحهٔ شما.',
              )}
            >
              <label className="field">
                {t('Appearance', 'حالت نمایش')}
                <select
                  value={draft.theme}
                  onChange={(e) =>
                    setDraft({ ...draft, theme: e.target.value as Settings['theme'] })
                  }
                >
                  <option value="system">{t('System', 'سیستم')}</option>
                  <option value="light">{t('Light', 'روشن')}</option>
                  <option value="dark">{t('Dark', 'تاریک')}</option>
                </select>
              </label>
              <label className="field">
                {t('Language', 'زبان')}
                <select
                  value={draft.language}
                  onChange={(e) =>
                    setDraft({ ...draft, language: e.target.value as Settings['language'] })
                  }
                >
                  <option value="en">English</option>
                  <option value="fa">فارسی</option>
                </select>
              </label>
            </SettingsSection>
            <SettingsSection
              title={t('Local connection', 'اتصال محلی')}
              description={t(
                'One device hosts the connection. Files travel directly between your devices.',
                'یکی از دستگاه‌ها میزبان اتصال است؛ فایل‌ها مستقیم بین دستگاه‌های شما منتقل می‌شوند.',
              )}
            >
              <label className="field">
                {t('Other device address (optional)', 'آدرس دستگاه دیگر (اختیاری)')}
                <input
                  type="url"
                  dir="ltr"
                  placeholder="http://192.168.1.20:8787"
                  value={draft.server}
                  onChange={(e) => setDraft({ ...draft, server: e.target.value })}
                />
                <small>
                  {isDesktop()
                    ? t(
                        'Leave empty to host inside this app. To join, enter the address from the other app’s Connection guide, then its pairing code. No internet is needed.',
                        'برای میزبانی داخل همین اپ خالی بگذارید. برای اتصال، آدرس راهنمای اتصال اپ دیگر و سپس کد آن را وارد کنید. اینترنت لازم نیست.',
                      )
                    : t(
                        'Development preview: leave empty to use the local development service.',
                        'پیش‌نمایش توسعه: برای استفاده از سرویس محلی توسعه خالی بگذارید.',
                      )}
                </small>
              </label>
            </SettingsSection>
            <div className="settings-save">
              <button className="button primary" type="submit">
                {t('Save changes', 'ذخیرهٔ تغییرات')}
                <Check size={16} />
              </button>
              <span>
                {JSON.stringify(draft) === JSON.stringify(state.settings)
                  ? t('All changes saved on this device', 'تغییرات روی این دستگاه ذخیره شده‌اند')
                  : t('You have unsaved changes', 'تغییرات ذخیره‌نشده دارید')}
              </span>
            </div>
          </form>
        )}
        {state.texts.some((m) => m.direction === 'send' || m.status === 'delivered') &&
          view === 'transfers' && (
            <section className="messages-section">
              <div className="section-heading">
                <h2>{t('Texts & links', 'متن و لینک')}</h2>
                <button className="text-button" onClick={() => setModal('text')}>
                  <Plus size={14} />
                  {t('New message', 'پیام جدید')}
                </button>
              </div>
              {state.texts
                .filter((m) => m.direction === 'send' || m.status === 'delivered')
                .map((message) => (
                  <div className="message" key={message.id}>
                    <span className="message-source">
                      {message.direction === 'send' ? t('To', 'به') : t('From', 'از')}{' '}
                      {message.peerName}
                    </span>
                    <MessageText text={message.text} />
                    {message.status === 'pending' && (
                      <span className="message-source">
                        {t(
                          'Waiting for the recipient to view this message',
                          'منتظر تأیید و مشاهدهٔ گیرنده',
                        )}
                      </span>
                    )}
                    <button className="text-button" onClick={() => copy(message.text, message.id)}>
                      {copied === message.id ? <Check size={14} /> : <Copy size={14} />}
                      {t('Copy', 'کپی')}
                    </button>
                  </div>
                ))}
            </section>
          )}
        <footer className="page-footer">
          <span>
            <ShieldCheck size={14} />
            {t('Direct. Encrypted. Yours.', 'مستقیم. رمزنگاری‌شده. متعلق به شما.')}
          </span>
          <span>
            {t('No account. No cloud file storage.', 'بدون حساب کاربری؛ بدون ذخیرهٔ ابری فایل.')}
          </span>
        </footer>
      </main>
      {modal === 'pair' && (
        <Dialog title={t('Connect a device', 'اتصال دستگاه')} onClose={() => setModal(null)}>
          <p className="dialog-description">
            {t(
              isDesktop()
                ? 'Scan a QR, paste an invitation link, or enter the other device’s address and code below.'
                : 'Open Dropy on both devices on the same network. Enter the code shown on the other device.',
              isDesktop()
                ? 'QR را اسکن کنید، لینک دعوت را بچسبانید، یا آدرس و کد دستگاه دیگر را اینجا وارد کنید.'
                : 'Dropy را روی هر دو دستگاه در یک شبکه باز کنید و کد دستگاه دیگر را وارد کنید.',
            )}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (isDesktop() && !joinCode.includes('://') && !joinHost.trim()) {
                setPairError(
                  t(
                    'Enter the other device’s address too. A short code alone cannot find another app on the network.',
                    'آدرس دستگاه دیگر را هم وارد کنید. کد کوتاه به‌تنهایی نمی‌تواند برنامهٔ دیگر را در شبکه پیدا کند.',
                  ),
                );
                return;
              }
              if (engine.join(joinCode, joinHost)) {
                setModal(null);
              } else {
                setPairError(
                  t(
                    'Check the address and invitation, then try again.',
                    'آدرس و کد یا لینک دعوت را بررسی و دوباره امتحان کنید.',
                  ),
                );
              }
            }}
          >
            {isDesktop() && !joinCode.includes('://') && (
              <label className="field">
                {t('Other device address', 'آدرس دستگاه دیگر')}
                <input
                  type="url"
                  dir="ltr"
                  placeholder="http://192.168.1.20:41234"
                  value={joinHost}
                  onChange={(e) => {
                    setJoinHost(e.target.value);
                    setPairError('');
                  }}
                  aria-describedby="pair-address-help"
                />
                <small id="pair-address-help">
                  {t(
                    'Shown next to the QR on the other device. Both devices must be on the same network.',
                    'کنار QR دستگاه دیگر نمایش داده می‌شود. هر دو دستگاه باید به یک شبکه وصل باشند.',
                  )}
                </small>
              </label>
            )}
            <label className="field">
              {t('Pairing code or invitation link', 'کد اتصال یا لینک دعوت')}
              <input
                autoFocus
                dir="ltr"
                placeholder="1234 5678"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                maxLength={512}
                required
              />
            </label>
            {pairError && (
              <p className="pair-error" role="alert">
                {pairError}
              </p>
            )}
            <div className="dialog-actions">
              <button type="button" className="button secondary" onClick={() => setModal('scan')}>
                <ScanLine size={16} />
                {t('Scan QR', 'اسکن QR')}
              </button>
              <button className="button primary" disabled={!canTransfer || !joinCode.trim()}>
                {t('Connect', 'اتصال')}
                <ArrowRight size={16} />
              </button>
            </div>
          </form>
          <div className="share-invitation">
            <span>{t('Invite your other device instead', 'یا دستگاه دیگر را دعوت کنید')}</span>
            {qr && <img src={qr} width="150" height="150" alt="Pairing invitation QR" />}
            <strong dir="ltr">{state.invite?.code}</strong>
            <button
              className="text-button"
              disabled={!shareUrl}
              onClick={() => copy(shareUrl, 'link')}
            >
              {copied === 'link' ? <Check size={14} /> : <Copy size={14} />}
              {t('Copy invitation link', 'کپی لینک دعوت')}
            </button>
            {shareUrl && (
              <a
                className="invitation-link"
                href={shareUrl}
                target="_blank"
                rel="noreferrer"
                dir="ltr"
                onClick={(event) => {
                  if (isDesktop()) {
                    event.preventDefault();
                    void openWebLink(shareUrl).catch(engine.reportError);
                  }
                }}
              >
                {shareUrl}
              </a>
            )}
            <small>
              {t(
                'Open this invitation on the other device with Dropy installed, or paste it into its pairing form.',
                'این دعوت را در دستگاه دیگر که Dropy روی آن نصب است باز کنید، یا در فرم اتصال آن بچسبانید.',
              )}
            </small>
          </div>
        </Dialog>
      )}
      {modal === 'send' && (
        <Dialog title={t('Ready for a handoff?', 'آمادهٔ ارسال؟')} onClose={() => setModal(null)}>
          {peerSelect}
          {!connected.length && (
            <p className="info-note">
              {t(
                'Connect a device before sending. Your selected files stay here while you pair.',
                'پیش از ارسال، دستگاه را متصل کنید. فایل‌های انتخاب‌شده تا آن زمان باقی می‌مانند.',
              )}
            </p>
          )}
          <div className="selected-files">
            {files.map((file, i) => (
              <div className="selected-file" key={`${file.name}-${i}`}>
                <FileIcon name={file.name} />
                <div className="grow">
                  <strong>{file.name}</strong>
                  <span>{formatBytes(file.size)}</span>
                </div>
                <button
                  className="icon-button"
                  aria-label={`Remove ${file.name}`}
                  onClick={() => setFiles(files.filter((_, index) => index !== i))}
                >
                  <X size={16} />
                </button>
              </div>
            ))}
          </div>
          <div className="selection-summary">
            <button className="text-button" onClick={() => input.current?.click()}>
              <Plus size={14} />
              {t('Add files', 'افزودن فایل')}
            </button>
            <span>
              {files.length} {t('files', 'فایل')} ·{' '}
              {formatBytes(files.reduce((n, f) => n + f.size, 0))}
            </span>
          </div>
          <div className="dialog-actions">
            <button
              className="button secondary"
              onClick={() => {
                setModal('pair');
              }}
            >
              {t('Connect a device', 'اتصال دستگاه')}
            </button>
            <button
              className="button primary"
              disabled={!selectedPeer || !files.length}
              onClick={() => {
                if (!engine.sendFiles(selectedPeer, files)) {
                  return;
                }
                setFiles([]);
                setModal(null);
                navigate('transfers');
              }}
            >
              <Send size={16} />
              {t('Send files', 'ارسال فایل')}
            </button>
          </div>
        </Dialog>
      )}
      {modal === 'text' && (
        <Dialog title={t('Send a text or link', 'ارسال متن و لینک')} onClose={() => setModal(null)}>
          {peerSelect}
          <label className="field">
            {t('Your message', 'پیام شما')}
            <textarea
              autoFocus
              value={text}
              dir="auto"
              rows={5}
              maxLength={16000}
              placeholder={t('A thought, a link, a little something…', 'یک پیام یا لینک بنویسید…')}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <p className="dialog-description">
            {t(
              'The recipient chooses when to view your message. Links never open automatically.',
              'گیرنده پیام را تأیید می‌کند. لینک‌ها خودکار باز نمی‌شوند.',
            )}
          </p>
          <div className="dialog-actions">
            <button className="button secondary" onClick={() => setModal('pair')}>
              {t('Connect a device', 'اتصال دستگاه')}
            </button>
            <button
              className="button primary"
              disabled={!selectedPeer || !text.trim()}
              onClick={() => {
                if (!engine.sendText(selectedPeer, text)) {
                  return;
                }
                setText('');
                setModal(null);
              }}
            >
              <Send size={16} />
              {t('Send message', 'ارسال پیام')}
            </button>
          </div>
        </Dialog>
      )}
      {modal === 'scan' && (
        <Dialog title={t('Scan a Dropy QR code', 'اسکن کد QR')} onClose={() => setModal(null)}>
          {cameraError ? (
            <div role="alert" className="camera-error">
              <ScanLine size={32} />
              <p>{cameraError}</p>
              <button className="button secondary" onClick={() => setModal('pair')}>
                {t('Enter a code instead', 'ورود کد اتصال')}
              </button>
            </div>
          ) : (
            <>
              <video ref={video} className="camera-video" autoPlay muted playsInline />
              <p className="dialog-description">
                {t(
                  'Point your camera at the QR code on your other device.',
                  'دوربین را روبه‌روی QR دستگاه دیگر بگیرید.',
                )}
              </p>
            </>
          )}
        </Dialog>
      )}
      {modal === 'help' && (
        <Dialog
          title={t('A quick connection guide', 'راهنمای اتصال')}
          onClose={() => setModal(null)}
          wide
        >
          <div className="help-content">
            <h3>{t('On the same network', 'در یک شبکه')}</h3>
            <p>
              {isDesktop()
                ? t(
                    'Open Dropy on both devices on the same router or hotspot. In Add device, enter one of the addresses below and this device’s pairing code, or scan its QR. You can also enable Find devices on this network in Settings. Internet is not required.',
                    'Dropy را روی دو دستگاه متصل به یک مودم یا هات‌اسپات باز کنید. در «افزودن دستگاه» یکی از آدرس‌های زیر و کد این دستگاه را وارد کنید یا QR آن را اسکن کنید. کشف دستگاه‌های شبکه را هم می‌توانید در تنظیمات فعال کنید. اینترنت لازم نیست.',
                  )
                : t(
                    'Run the Dropy server on one computer. Open its address on both devices, then use a pairing code or QR. Nearby discovery lists only devices on that local server; it does not scan your Wi-Fi.',
                    'سرور Dropy را روی یک کامپیوتر اجرا کنید. آدرس آن را در هر دو دستگاه باز و با کد یا QR متصل شوید. فهرست دستگاه‌ها مخصوص همان سرور محلی است و شبکهٔ Wi-Fi را اسکن نمی‌کند.',
                  )}
            </p>
            <h3>{t('Verify the other device', 'دستگاه مقابل را بررسی کنید')}</h3>
            <p>
              {isDesktop()
                ? t(
                    'Connection setup and file contents use TLS encryption. A QR invitation pins the host’s certificate. When entering an address manually or using discovery, compare the six-digit security code on both devices before sending sensitive files. Only accept requests you recognize.',
                    'هماهنگی اتصال و محتوای فایل با TLS رمزنگاری می‌شوند. دعوت QR گواهی میزبان را هم بررسی می‌کند. در اتصال دستی یا کشف شبکه، پیش از ارسال فایل حساس کد امنیتی شش‌رقمی دو دستگاه را مقایسه کنید و فقط درخواست‌های آشنا را بپذیرید.',
                  )
                : t(
                    'HTTPS is required for the camera and some storage features. Localhost works on the computer running the server, but a phone needs that computer’s LAN address or a trusted HTTPS hostname.',
                    'دوربین و برخی قابلیت‌های ذخیره‌سازی به HTTPS نیاز دارند. localhost فقط روی دستگاه میزبان کار می‌کند. گوشی به آدرس شبکه یا دامنهٔ امن میزبان نیاز دارد.',
                  )}
            </p>
            {state.networkUrls.map((url) => (
              <div className="address-line" key={url}>
                <code>{url}</code>
                <button
                  className="icon-button"
                  aria-label="Copy address"
                  onClick={() => copy(url, url)}
                >
                  {copied === url ? <Check size={15} /> : <Copy size={15} />}
                </button>
              </div>
            ))}
            <h3>{t('Files stay between your devices', 'فایل‌ها بین دستگاه‌های شما می‌مانند')}</h3>
            <p>
              {t(
                'No file upload endpoint, public STUN or TURN relay is used. Every file needs approval. Compare the security code on both connected devices. A shared network may block direct traffic through guest Wi-Fi isolation or a firewall.',
                'فایل به سرور آپلود نمی‌شود و رلهٔ TURN یا STUN عمومی استفاده نمی‌شود. هر فایل نیاز به تأیید دارد. کد امنیتی را در هر دو دستگاه مقایسه کنید. فایروال یا جداسازی Wi-Fi مهمان می‌تواند اتصال مستقیم را مسدود کند.',
              )}
            </p>
            <h3>{t('Keep both apps open', 'هر دو برنامه را باز نگه دارید')}</h3>
            <p>
              {t(
                'Temporary connection drops can resume in the same session. Closing or reloading the app ends resumability. Native files are verified in private temporary storage before the save picker opens. Desktop saves preserve an existing destination if copying fails; an Android document provider can leave a partial output. Browser memory fallback is limited to 128 MiB in total; save and dismiss received files to free it.',
                'پس از قطع موقت می‌توان در همان نشست ادامه داد؛ بستن یا بارگذاری مجدد برنامه این امکان را پایان می‌دهد. فایل بومی پیش از انتخاب مقصد در فضای موقت خصوصی بررسی می‌شود. خطای کپی دسکتاپ فایل قبلی را سالم نگه می‌دارد؛ خطای ارائه‌دهندهٔ سند اندروید ممکن است خروجی ناقص باقی بگذارد. سقف حافظهٔ جایگزین مرورگر در مجموع ۱۲۸ مگابایت است؛ پس از ذخیره، ردیف فایل را حذف کنید تا آزاد شود.',
              )}
            </p>
            <a
              className="text-button"
              href="https://github.com/The-Madani/Dropy"
              target="_blank"
              rel="noreferrer"
            >
              GitHub · GPL-3.0
              <ExternalLink size={14} />
            </a>
            <button className="text-button" onClick={() => setModal('licenses')}>
              {t('Bundled font licenses', 'مجوز فونت‌های همراه برنامه')}
            </button>
          </div>
        </Dialog>
      )}
      {modal === 'clear' && (
        <Dialog
          title={t('Clear transfer history?', 'تاریخچه پاک شود؟')}
          onClose={() => setModal(null)}
        >
          <p className="dialog-description">
            {t(
              'This removes transfer records from this device. It does not delete your saved files.',
              'سوابق از همین دستگاه پاک می‌شوند؛ فایل‌های ذخیره‌شده حذف نمی‌شوند.',
            )}
          </p>
          <div className="dialog-actions">
            <button className="button secondary" onClick={() => setModal(null)}>
              {t('Keep history', 'نگه‌داشتن تاریخچه')}
            </button>
            <button
              className="button danger"
              onClick={() => {
                engine.clearHistory().catch(engine.reportError);
                setModal(null);
              }}
            >
              {t('Clear history', 'پاک‌کردن تاریخچه')}
            </button>
          </div>
        </Dialog>
      )}
      {modal === 'licenses' && (
        <Dialog
          title={t('Bundled font licenses', 'مجوز فونت‌های همراه برنامه')}
          onClose={() => setModal(null)}
          wide
        >
          <div className="license-copy" dir="ltr" lang="en">
            {fontLicenses}
          </div>
        </Dialog>
      )}
      {files.length > 0 && modal !== 'send' && (
        <button className="pending-selection button primary" onClick={() => setModal('send')}>
          <FolderOpen size={17} />
          {files.length} {t('files ready to send', 'فایل آمادهٔ ارسال')}
          <ArrowUpRight size={16} />
        </button>
      )}
    </div>
  );
}

function TransferRow({ transfer: f, fa }: { transfer: Transfer; fa: boolean }) {
  const t = (en: string, فارسی: string) => (fa ? فارسی : en);
  const done = ['completed', 'cancelled', 'failed'].includes(f.status);
  const percent = f.size
    ? Math.floor((f.bytes / f.size) * 100)
    : f.status === 'completed'
      ? 100
      : 0;
  const labels: Record<string, string> = {
    offered: t('Wants to send you a file', 'درخواست ارسال فایل'),
    waiting: t('Waiting for approval', 'منتظر تأیید'),
    receiving: t('Receiving', 'دریافت'),
    sending: t('Sending', 'ارسال'),
    paused: t('Paused · connection interrupted', 'متوقف · ارتباط قطع شده'),
    verifying: t('Verifying & finalizing', 'بررسی صحت و ذخیره'),
    completed:
      f.direction === 'receive' && f.url
        ? t('Received · save your file', 'دریافت شد · فایل را ذخیره کنید')
        : t('Completed', 'انجام شد'),
    cancelled: t('Cancelled', 'لغو شد'),
    failed: t('Failed', 'ناموفق'),
  };
  return (
    <article className={`transfer-row ${f.status}`}>
      <span className="file-glyph">
        <FileIcon name={f.name} />
      </span>
      <div className="transfer-details">
        <div className="transfer-top">
          <strong title={f.name}>{f.name}</strong>
          <span>{formatBytes(f.size)}</span>
        </div>
        <div className="transfer-meta">
          <span>
            {f.direction === 'send' ? t('To', 'به') : t('From', 'از')} {f.peerName}
          </span>
          <span>{labels[f.status]}</span>
        </div>
        {!done && f.status !== 'offered' && (
          <>
            <progress max={f.size || 1} value={f.bytes} aria-label={`${f.name} progress`} />
            <div className="transfer-stats">
              <span>
                {formatBytes(f.bytes)} {t('of', 'از')} {formatBytes(f.size)} · {percent}%
              </span>
              <span>{f.speed ? `${formatBytes(f.speed)}/s` : '—'}</span>
            </div>
          </>
        )}
        {f.error && <span className="transfer-error">{f.error}</span>}
      </div>
      <div className="transfer-actions">
        {f.status === 'offered' && (
          <>
            <button className="button small primary" onClick={() => engine.acceptFile(f.id)}>
              {t('Accept', 'تأیید')}
            </button>
            <button
              className="icon-button"
              aria-label={`Decline ${f.name}`}
              onClick={() => engine.cancel(f.id, 'File declined.')}
            >
              <X size={17} />
            </button>
          </>
        )}
        {f.status === 'paused' && (
          <button
            className="icon-button"
            onClick={() => engine.reconnectPeer(f.peerId)}
            aria-label={`Resume ${f.name}`}
          >
            <RefreshCw size={17} />
          </button>
        )}
        {!done && f.status !== 'offered' && (
          <button
            className="icon-button"
            aria-label={`Cancel ${f.name}`}
            onClick={() => engine.cancel(f.id)}
          >
            <X size={17} />
          </button>
        )}
        {f.url && (
          <a className="button small secondary" href={f.url} download={f.name}>
            <Download size={14} />
            {t('Save file', 'ذخیرهٔ فایل')}
          </a>
        )}
        {done && (
          <button
            className="icon-button"
            aria-label={`Dismiss ${f.name}`}
            onClick={() => engine.dismissTransfer(f.id).catch(engine.reportError)}
          >
            <X size={16} />
          </button>
        )}
      </div>
    </article>
  );
}
function SettingsSection({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="settings-section">
      <div>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      <div className="settings-panel">{children}</div>
    </section>
  );
}
export default App;
