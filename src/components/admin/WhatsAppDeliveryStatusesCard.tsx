import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { getAuthHeaders } from '../../lib/authHeaders';
import { toast } from 'sonner';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCheck,
  RefreshCw,
} from 'lucide-react';

export interface MetaMessageStatusRow {
  messageId: string;
  recipientId: string;
  status: 'sent' | 'delivered' | 'read' | 'failed' | string;
  timestampMs: number;
  phoneNumberId?: string;
  errorCode?: number;
  errorTitle?: string;
  errorMessage?: string;
  conversationCategory?: string;
}

type StatusFilter = 'all' | 'failed' | 'read' | 'delivered' | 'sent';

function maskRecipient(recipientId: string): string {
  const digits = String(recipientId || '').replace(/\D/g, '');
  if (!digits) return '—';
  if (digits.length <= 4) return `***${digits}`;
  return `***${digits.slice(-4)}`;
}

function getFailureHint(code?: number, title?: string): string {
  if (code === 131047) return 'Dirisha la saa 24 limefungwa — tumia template au SMS.';
  if (code === 131026) return 'Ujumbe haukuweza kufika kwa namba hii.';
  if (code === 131042) return 'Tatizo la malipo ya akaunti ya WhatsApp Business.';
  if (code === 130429 || code === 80007) return 'Kikomo cha kutuma ujumbe kimefikiwa kwa muda.';
  if (title) return title;
  return 'Hitilafu ya utumaji kutoka Meta.';
}

function formatTime(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  try {
    return new Date(ms).toLocaleString('sw-TZ', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(ms).toLocaleString();
  }
}

export const WhatsAppDeliveryStatusesCard: React.FC = () => {
  const [statuses, setStatuses] = useState<MetaMessageStatusRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<StatusFilter>('all');

  const fetchStatuses = useCallback(async () => {
    setLoading(true);
    try {
      const headers = await getAuthHeaders({}, false);
      const res = await fetch('/api/meta/message-statuses?limit=100', { headers });
      if (!res.ok) {
        throw new Error('Imeshindwa kupakia hali za ujumbe');
      }
      const data = await res.json();
      setStatuses(Array.isArray(data?.statuses) ? data.statuses : []);
    } catch (err: any) {
      toast.error(err?.message || 'Imeshindwa kupakia hali za ujumbe wa WhatsApp');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStatuses();
  }, [fetchStatuses]);

  const counts = useMemo(() => {
    const out = { all: statuses.length, sent: 0, delivered: 0, read: 0, failed: 0 };
    for (const row of statuses) {
      const s = String(row.status || '').toLowerCase();
      if (s === 'sent') out.sent++;
      else if (s === 'delivered') out.delivered++;
      else if (s === 'read') out.read++;
      else if (s === 'failed') out.failed++;
    }
    return out;
  }, [statuses]);

  const filtered = useMemo(() => {
    if (filter === 'all') return statuses;
    return statuses.filter((row) => String(row.status || '').toLowerCase() === filter);
  }, [statuses, filter]);

  const renderStatusBadge = (status: string) => {
    const s = String(status || '').toLowerCase();
    if (s === 'read') {
      return (
        <Badge className="bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-300/40 font-bold text-[10px]">
          <CheckCheck className="w-3 h-3 mr-1" />
          Imesomwa
        </Badge>
      );
    }
    if (s === 'delivered') {
      return (
        <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-300/40 font-bold text-[10px]">
          <CheckCheck className="w-3 h-3 mr-1" />
          Imefika
        </Badge>
      );
    }
    if (s === 'failed') {
      return (
        <Badge className="bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-300/40 font-bold text-[10px]">
          <AlertTriangle className="w-3 h-3 mr-1" />
          Imefeli
        </Badge>
      );
    }
    return (
      <Badge className="bg-neutral-500/15 text-neutral-700 dark:text-neutral-300 border border-neutral-300/40 font-bold text-[10px]">
        <Check className="w-3 h-3 mr-1" />
        Imetumwa
      </Badge>
    );
  };

  const filterButtons: Array<{ key: StatusFilter; label: string; count: number; accent?: string }> = [
    { key: 'all', label: 'Zote', count: counts.all },
    { key: 'failed', label: 'Imefeli', count: counts.failed, accent: counts.failed > 0 ? 'text-rose-600 dark:text-rose-400' : undefined },
    { key: 'read', label: 'Imesomwa', count: counts.read },
    { key: 'delivered', label: 'Imefika', count: counts.delivered },
    { key: 'sent', label: 'Imetumwa', count: counts.sent },
  ];

  return (
    <Card className="border-neutral-200/80 dark:border-neutral-800 shadow-sm">
      <CardHeader className="pb-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <CardTitle className="text-base font-black flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-600" />
              Hali ya Ufikishaji wa Ujumbe (WhatsApp)
            </CardTitle>
            <CardDescription className="text-xs mt-1">
              Fuatilia kama ujumbe umetumwa, umefika, umesomwa, au umeshindikana pamoja na sababu zake.
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={fetchStatuses}
            disabled={loading}
            className="h-8 rounded-xl text-xs font-bold self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Sasisha
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5 pt-3">
          {filterButtons.map((btn) => {
            const active = filter === btn.key;
            return (
              <button
                key={btn.key}
                type="button"
                onClick={() => setFilter(btn.key)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-colors ${
                  active
                    ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-900 dark:border-white'
                    : 'bg-neutral-50 text-neutral-700 border-neutral-200 hover:bg-neutral-100 dark:bg-neutral-900 dark:text-neutral-300 dark:border-neutral-800 dark:hover:bg-neutral-800'
                }`}
              >
                <span className={!active && btn.accent ? btn.accent : undefined}>{btn.label}</span>
                <span className={`ml-1.5 ${active ? 'opacity-80' : 'text-neutral-400'}`}>{btn.count}</span>
              </button>
            );
          })}
        </div>
      </CardHeader>

      <CardContent>
        {loading && statuses.length === 0 ? (
          <div className="py-8 text-center text-xs text-neutral-500">Inapakia hali za ujumbe...</div>
        ) : filtered.length === 0 ? (
          <div className="py-8 text-center text-xs text-neutral-500">
            Hakuna rekodi za hali ya ujumbe kwa kichujio hiki bado.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-80 overflow-y-auto rounded-xl border border-neutral-200/70 dark:border-neutral-800">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-neutral-50 dark:bg-neutral-900/80 sticky top-0 z-10 text-[10px] uppercase tracking-wider text-neutral-500">
                <tr>
                  <th className="py-2.5 px-3 font-bold">Mpokeaji</th>
                  <th className="py-2.5 px-3 font-bold">Hali</th>
                  <th className="py-2.5 px-3 font-bold">Maelezo / Sababu</th>
                  <th className="py-2.5 px-3 font-bold text-right">Muda</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200/60 dark:divide-neutral-800/70">
                {filtered.slice(0, 60).map((row) => (
                  <tr key={row.messageId} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-900/40">
                    <td className="py-2.5 px-3 font-mono font-bold text-neutral-700 dark:text-neutral-200 whitespace-nowrap">
                      {maskRecipient(row.recipientId)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">{renderStatusBadge(row.status)}</td>
                    <td className="py-2.5 px-3 text-neutral-600 dark:text-neutral-300">
                      {String(row.status).toLowerCase() === 'failed' ? (
                        <div>
                          <span className="font-semibold text-rose-600 dark:text-rose-400">
                            {row.errorCode ? `#${row.errorCode}: ` : ''}
                            {getFailureHint(row.errorCode, row.errorTitle)}
                          </span>
                          {row.errorMessage ? (
                            <p className="text-[11px] text-neutral-500 mt-0.5 line-clamp-2">{row.errorMessage}</p>
                          ) : null}
                        </div>
                      ) : row.conversationCategory ? (
                        <span className="text-[11px] text-neutral-500 capitalize">{row.conversationCategory}</span>
                      ) : (
                        <span className="text-[11px] text-neutral-400">Imerekodiwa</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right text-[11px] text-neutral-500 whitespace-nowrap">
                      {formatTime(row.timestampMs)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
};
