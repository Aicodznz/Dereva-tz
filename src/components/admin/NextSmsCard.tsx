import React, { useCallback, useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { getAuthHeaders } from '../../lib/authHeaders';
import {
  CheckCircle2,
  MessageSquareText,
  RefreshCw,
  Send,
  ShieldAlert,
  Wallet,
} from 'lucide-react';

interface SmsLogItem {
  id: string;
  senderId?: string;
  recipientCount?: number;
  recipientsMasked?: string[];
  segments?: number;
  preview?: string;
  status?: string;
  error?: string | null;
  createdAt?: string;
}

interface NextSmsStatusData {
  configured: boolean;
  authMode: 'bearer' | 'basic' | 'unconfigured';
  baseUrl: string;
  senderId: string;
  recentLogs: SmsLogItem[];
}

export const NextSmsCard: React.FC = () => {
  const [statusData, setStatusData] = useState<NextSmsStatusData | null>(null);
  const [loading, setLoading] = useState(true);
  const [checkingBalance, setCheckingBalance] = useState(false);
  const [smsBalance, setSmsBalance] = useState<number | string | null>(null);
  const [sending, setSending] = useState(false);
  const [recipient, setRecipient] = useState('');
  const [senderOverride, setSenderOverride] = useState('');
  const [messageText, setMessageText] = useState(
    'Habari, hii ni SMS ya majaribio kutoka mfumo wa Papo Hapo.'
  );

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/sms/nextsms/status', {
        headers: await getAuthHeaders({}, false),
      });
      if (!res.ok) throw new Error('Imeshindwa kusoma hali ya NextSMS');
      const data = await res.json();
      setStatusData({
        configured: Boolean(data.configured),
        authMode: data.authMode || 'unconfigured',
        baseUrl: data.baseUrl || 'https://messaging-service.co.tz',
        senderId: data.senderId || 'PAPOHAPO',
        recentLogs: Array.isArray(data.recentLogs) ? data.recentLogs : [],
      });
      setSenderOverride((prev) => prev || data.senderId || 'PAPOHAPO');
    } catch (err: any) {
      toast.error(err?.message || 'Imeshindwa kuwasiliana na seva');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const handleCheckBalance = async () => {
    setCheckingBalance(true);
    try {
      const res = await fetch('/api/sms/nextsms/balance', {
        headers: await getAuthHeaders({}, false),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Imeshindwa kusoma salio la SMS');
      }
      setSmsBalance(data.smsBalance ?? data.rawBalance ?? 0);
      toast.success(`Salio la NextSMS: ${data.smsBalance ?? data.rawBalance ?? 0} SMS`);
    } catch (err: any) {
      toast.error(err?.message || 'Hitilafu wakati wa kusoma salio');
    } finally {
      setCheckingBalance(false);
    }
  };

  const handleSendSms = async () => {
    if (!recipient.trim()) {
      toast.warning('Weka namba ya simu (mf. 0687225353).');
      return;
    }
    if (!messageText.trim()) {
      toast.warning('Andika ujumbe wa kutuma.');
      return;
    }

    setSending(true);
    try {
      const res = await fetch('/api/sms/nextsms/send', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }, true),
        body: JSON.stringify({
          to: recipient.trim(),
          text: messageText.trim(),
          from: senderOverride.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'NextSMS imeshindwa kutuma SMS');
      }
      toast.success(`SMS imetumwa kwa namba ${data.recipientCount || 1}!`);
      await loadStatus();
    } catch (err: any) {
      toast.error(err?.message || 'Imeshindwa kutuma SMS');
    } finally {
      setSending(false);
    }
  };

  const charCount = messageText.length;
  const segments = charCount <= 160 ? 1 : Math.ceil(charCount / 153);
  const configured = Boolean(statusData?.configured);

  return (
    <Card className="w-full min-w-0 rounded-3xl border border-neutral-200/80 dark:border-neutral-800 shadow-lg bg-white dark:bg-neutral-950 overflow-hidden">
      <CardHeader className="p-4 sm:p-6 pb-4 border-b border-neutral-100 dark:border-neutral-800">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2.5 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 shrink-0">
              <MessageSquareText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <CardTitle className="text-sm font-black uppercase tracking-wider text-neutral-900 dark:text-neutral-100 flex items-center gap-2 flex-wrap">
                <span>Kituo cha SMS: NextSMS Tanzania ({statusData?.senderId || 'PAPOHAPO'})</span>
                {loading ? (
                  <Badge className="bg-neutral-100 text-neutral-600 border-none text-[10px]">
                    Inakagua...
                  </Badge>
                ) : configured ? (
                  <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-none text-[10px] font-black uppercase">
                    <CheckCircle2 className="w-3 h-3 mr-1" />
                    IMEUNGANISHWA ({statusData?.authMode === 'bearer' ? 'TOKEN' : 'BASIC'})
                  </Badge>
                ) : (
                  <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-400 border-none text-[10px] font-black uppercase">
                    <ShieldAlert className="w-3 h-3 mr-1" />
                    BADO SECRETS ZA SEVA
                  </Badge>
                )}
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">
                Tuma OTP, risiti za PapoPay, na arifa za safari/oda kwa mitandao yote Tanzania kupitia NextSMS.
              </CardDescription>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCheckBalance}
              disabled={checkingBalance || !configured}
              className="h-9 text-xs font-bold rounded-xl whitespace-nowrap"
            >
              <Wallet className={`w-3.5 h-3.5 mr-1.5 ${checkingBalance ? 'animate-pulse' : ''}`} />
              {smsBalance !== null ? `Salio: ${smsBalance} SMS` : 'Kagua Salio'}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={loadStatus}
              disabled={loading}
              className="h-9 text-xs font-bold rounded-xl whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
              Sasisha
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-4 sm:p-5 space-y-5 min-w-0">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
          <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-900/70 border border-neutral-200/60 dark:border-neutral-800 space-y-3 min-w-0">
            <div className="text-xs font-black uppercase tracking-wide text-neutral-800 dark:text-neutral-200">
              Tuma SMS ya Majaribio / Haraka
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="sm:col-span-2 min-w-0">
                <Input
                  type="tel"
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                  placeholder="Namba (mf. 0687225353 au 0712...,0754...)"
                  className="h-9 rounded-xl text-xs bg-white dark:bg-neutral-950"
                />
              </div>
              <Input
                type="text"
                maxLength={11}
                value={senderOverride}
                onChange={(e) => setSenderOverride(e.target.value)}
                placeholder="Sender ID"
                className="h-9 rounded-xl text-xs font-mono uppercase bg-white dark:bg-neutral-950"
              />
            </div>
            <Textarea
              rows={3}
              maxLength={918}
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              placeholder="Andika ujumbe wa SMS..."
              className="rounded-xl text-xs bg-white dark:bg-neutral-950 resize-none"
            />
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-neutral-500 tabular-nums">
                Herufi {charCount}/918 • SMS {segments} kwa kila namba
              </span>
              <Button
                type="button"
                onClick={handleSendSms}
                disabled={sending || !configured}
                className="h-9 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5 mr-1.5" />
                {sending ? 'Inatuma...' : 'Tuma SMS Sasa'}
              </Button>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-900/70 border border-neutral-200/60 dark:border-neutral-800 space-y-2.5 min-w-0">
            <div className="text-xs font-black uppercase tracking-wide text-neutral-800 dark:text-neutral-200">
              Vigezo vya Seva (Server Secrets)
            </div>
            <p className="text-[11px] text-neutral-600 dark:text-neutral-400 leading-relaxed">
              Funguo za NextSMS zinahifadhiwa kwenye seva pekee (<b>Settings → Secrets</b> au Render Environment) — hazionyeshwi wala hazihifadhiwi kwenye kivinjari.
            </p>
            <ol className="text-[11px] text-neutral-600 dark:text-neutral-400 space-y-1.5 list-decimal pl-4">
              <li>
                <code className="font-mono font-bold text-neutral-800 dark:text-neutral-200">NEXTSMS_API_TOKEN</code> (Bearer Token kutoka kitufe cha <b>API</b> kwenye NextSMS)
              </li>
              <li>
                Au tumia <code className="font-mono font-bold text-neutral-800 dark:text-neutral-200">NEXTSMS_USERNAME</code> na <code className="font-mono font-bold text-neutral-800 dark:text-neutral-200">NEXTSMS_PASSWORD</code>
              </li>
              <li>
                <code className="font-mono font-bold text-neutral-800 dark:text-neutral-200">NEXTSMS_SENDER_ID</code> = <code className="font-mono">PAPOHAPO</code> (ikisubiri idhini ya waendeshaji/TCRA)
              </li>
            </ol>
            <div className="text-[11px] text-neutral-500 pt-1">
              Gateway: <code className="font-mono">{statusData?.baseUrl || 'https://messaging-service.co.tz'}</code>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-[11px] font-black uppercase tracking-wider text-neutral-500">
            Historia ya SMS za Hivi Karibuni ({statusData?.recentLogs?.length || 0})
          </div>
          {!statusData?.recentLogs?.length ? (
            <div className="text-xs text-neutral-500 border border-dashed border-neutral-200 dark:border-neutral-800 rounded-xl p-4 text-center">
              Bado hakuna SMS iliyotumwa kupitia NextSMS.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-neutral-100 dark:border-neutral-800">
              <table className="w-full min-w-[540px] text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-neutral-50 dark:bg-neutral-900/60 border-b border-neutral-200/60 dark:border-neutral-800 text-[10px] font-black uppercase text-neutral-500">
                    <th className="py-2.5 px-3">Sender</th>
                    <th className="py-2.5 px-3">Wapokeaji</th>
                    <th className="py-2.5 px-3">Ujumbe</th>
                    <th className="py-2.5 px-3">Hali</th>
                    <th className="py-2.5 px-3">Muda</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/70">
                  {statusData.recentLogs.map((log) => {
                    const failed = /FAILED|ERROR|REJECTED/i.test(String(log.status || ''));
                    return (
                      <tr key={log.id}>
                        <td className="py-2 px-3 font-mono font-bold text-neutral-800 dark:text-neutral-200">
                          {log.senderId || 'PAPOHAPO'}
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px] text-neutral-600 dark:text-neutral-400 tabular-nums">
                          {log.recipientCount || 0} ({(log.recipientsMasked || []).join(', ')})
                        </td>
                        <td className="py-2 px-3 max-w-[260px] truncate text-neutral-700 dark:text-neutral-300">
                          {log.preview || '-'}
                        </td>
                        <td className="py-2 px-3">
                          <Badge
                            className={`border-none text-[10px] font-black uppercase ${
                              failed
                                ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                                : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {log.status || 'SENT'}
                          </Badge>
                          {log.error && (
                            <div className="text-[10px] text-red-600 dark:text-red-400 mt-1 max-w-[220px] leading-snug">
                              {log.error}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-3 text-[11px] text-neutral-400 whitespace-nowrap">
                          {log.createdAt ? new Date(log.createdAt).toLocaleString() : '-'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
};
