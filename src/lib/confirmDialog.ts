export type ConfirmTone = 'default' | 'danger' | 'warning';

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
}

export interface PendingConfirmRequest extends Required<Pick<ConfirmOptions, 'message' | 'confirmLabel' | 'cancelLabel' | 'tone'>> {
  id: number;
  title: string;
  resolve: (confirmed: boolean) => void;
}

type ConfirmListener = (request: PendingConfirmRequest | null) => void;

const queue: PendingConfirmRequest[] = [];
let activeRequest: PendingConfirmRequest | null = null;
let listener: ConfirmListener | null = null;
let nextId = 1;

function emit() {
  if (listener) {
    listener(activeRequest);
  }
}

export function subscribeConfirmDialog(cb: ConfirmListener): () => void {
  listener = cb;
  cb(activeRequest);
  return () => {
    if (listener === cb) {
      listener = null;
    }
  };
}

export function resolveActiveConfirm(confirmed: boolean) {
  if (!activeRequest) return;
  const current = activeRequest;
  activeRequest = queue.shift() || null;
  emit();
  current.resolve(confirmed);
}

export function showConfirm(input: string | ConfirmOptions): Promise<boolean> {
  const opts: ConfirmOptions = typeof input === 'string' ? { message: input } : input;
  const cleanMessage = String(opts.message || '').trim();
  const isDangerHeuristic = /futa|delete|block|zuia|dharura|112|polisi|kabisa/i.test(
    `${opts.title || ''} ${cleanMessage}`
  );
  const isWarningHeuristic = /ghairi|katisha|funga|ficha|ondoa|cancel|close/i.test(
    `${opts.title || ''} ${cleanMessage}`
  );

  const tone: ConfirmTone =
    opts.tone || (isDangerHeuristic ? 'danger' : isWarningHeuristic ? 'warning' : 'default');

  const defaultTitle =
    tone === 'danger'
      ? 'Thibitisha Kitendo'
      : tone === 'warning'
        ? 'Una Uhakika?'
        : 'Uthibitisho';

  const defaultConfirmLabel =
    tone === 'danger' ? 'Ndiyo, Endelea' : tone === 'warning' ? 'Ndiyo, Thibitisha' : 'Thibitisha';

  return new Promise<boolean>((resolve) => {
    const req: PendingConfirmRequest = {
      id: nextId++,
      title: opts.title || defaultTitle,
      message: cleanMessage,
      confirmLabel: opts.confirmLabel || defaultConfirmLabel,
      cancelLabel: opts.cancelLabel || 'Hapana',
      tone,
      resolve,
    };

    if (!activeRequest) {
      activeRequest = req;
      emit();
    } else {
      queue.push(req);
    }
  });
}
