import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { db } from '../firebase';
import { doc, getDoc } from 'firebase/firestore';
import { Order } from '../types';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  XCircle,
  Loader2,
  ShieldCheck,
  ArrowLeft,
  Printer,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

interface UnifiedReceiptData {
  id: string;
  txId: string;
  businessName: string;
  businessLocation: string;
  businessPhone?: string;
  customerName: string;
  typeLabel: string;
  amount: number;
  fee: number;
  deliveryFee?: number;
  subtotal?: number;
  status: string;
  securityMethod: string;
  items?: Array<{ name: string; price: number; qty?: number; quantity?: number; variation?: { name?: string } }>;
  extraNote?: string;
  createdAt: any;
}

export default function PublicReceiptVerification() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [receipt, setReceipt] = useState<UnifiedReceiptData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) {
      setError('ID ya risiti haipo.');
      setLoading(false);
      return;
    }

    const fetchUnifiedReceipt = async () => {
      try {
        setLoading(true);
        setError(null);

        // 1. Try server verification across payments, wallet_transactions & orders
        const resp = await fetch(`/api/payments/verify-receipt/${encodeURIComponent(id)}`, {
          cache: 'no-store',
        }).catch(() => null);
        const json = await resp?.json().catch(() => null);

        if (resp?.ok && json?.ok && json?.receipt) {
          setReceipt({
            id: json.receipt.id,
            txId: json.receipt.txId || json.receipt.id,
            businessName: json.receipt.businessName || 'PapoPay Partner',
            businessLocation: json.receipt.businessLocation || 'Tanzania',
            customerName: json.receipt.customerName || 'Mteja wa PapoPay',
            typeLabel: json.receipt.typeLabel || 'Malipo ya PapoPay',
            amount: Number(json.receipt.amount || 0),
            fee: Number(json.receipt.fee || 0),
            status: json.receipt.status || 'completed',
            securityMethod: json.receipt.securityMethod || 'PapoPay Verified',
            items: Array.isArray(json.receipt.items) ? json.receipt.items : undefined,
            extraNote: json.receipt.extraNote,
            createdAt: json.receipt.createdAt || new Date().toISOString(),
          });
          return;
        }

        // 2. Fallback to direct Firestore `orders` lookup if server misses
        const orderDocRef = doc(db, 'orders', id);
        const orderDoc = await getDoc(orderDocRef);

        if (!orderDoc.exists()) {
          setError('Risiti hii haipatikani kwenye mfumo. Tafadhali thibitisha kama umeskani QR sahihi.');
          return;
        }

        const orderData = { id: orderDoc.id, ...orderDoc.data() } as Order;
        let vendorData: any = null;
        if (orderData.vendorId) {
          const vendorDoc = await getDoc(doc(db, 'vendors', orderData.vendorId)).catch(() => null);
          if (vendorDoc?.exists()) {
            vendorData = { id: vendorDoc.id, ...vendorDoc.data() };
          }
        }

        setReceipt({
          id: orderData.id,
          txId: orderData.id,
          businessName: vendorData?.businessName || vendorData?.ownerName || 'PapoPay Partner',
          businessLocation: vendorData?.businessAddress || vendorData?.address || 'Tanzania',
          businessPhone: vendorData?.phoneNumber,
          customerName: (orderData as any).customerName || 'Mteja',
          typeLabel: 'Agizo & Risiti ya Duka',
          amount: Number(orderData.totalAmount || 0),
          fee: 0,
          deliveryFee: Number(orderData.deliveryFee || 0),
          subtotal: orderData.subtotal,
          status: orderData.paymentStatus === 'paid' || orderData.status === 'completed' ? 'completed' : orderData.status || 'pending',
          securityMethod: orderData.paymentMethod?.replace('_', ' ') || 'MOBILE MONEY',
          items: orderData.items,
          createdAt: orderData.createdAt,
        });
      } catch (err) {
        console.error('Error verifying receipt:', err);
        setError('Hitilafu imetokea wakati wa kuthibitisha risiti. Tafadhali jaribu tena.');
      } finally {
        setLoading(false);
      }
    };

    fetchUnifiedReceipt();
  }, [id]);

  const getSafeDate = (val: any): string => {
    try {
      if (!val) return new Date().toLocaleDateString('sw-TZ');
      if (val instanceof Date) return val.toLocaleDateString('sw-TZ');
      if (typeof val === 'object' && typeof val.seconds === 'number') {
        return new Date(val.seconds * 1000).toLocaleDateString('sw-TZ');
      }
      const parsed = new Date(val);
      return isNaN(parsed.getTime()) ? new Date().toLocaleDateString('sw-TZ') : parsed.toLocaleDateString('sw-TZ');
    } catch {
      return new Date().toLocaleDateString('sw-TZ');
    }
  };

  const getSafeTime = (val: any): string => {
    try {
      if (!val) return '03:00 PM';
      let dateObj: Date;
      if (val instanceof Date) {
        dateObj = val;
      } else if (typeof val === 'object' && typeof val.seconds === 'number') {
        dateObj = new Date(val.seconds * 1000);
      } else {
        dateObj = new Date(val);
      }
      return isNaN(dateObj.getTime())
        ? '03:00 PM'
        : dateObj.toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: true,
          });
    } catch {
      return '03:00 PM';
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-neutral-950 flex flex-col items-center justify-center p-6 text-white">
        <Loader2 className="w-12 h-12 text-orange-500 animate-spin mb-4" />
        <p className="text-sm font-bold uppercase tracking-widest text-neutral-400">
          Inathibitisha Risiti...
        </p>
      </div>
    );
  }

  if (error || !receipt) {
    return (
      <div className="min-h-screen bg-neutral-950 flex flex-col items-center justify-center p-6 text-white text-center">
        <div className="w-16 h-16 rounded-full bg-red-500/10 flex items-center justify-center mb-6 border border-red-500/20">
          <XCircle className="w-8 h-8 text-red-500" />
        </div>
        <h1 className="text-xl font-black mb-2 uppercase tracking-wide">
          Risiti Haikuthibitishwa
        </h1>
        <p className="text-sm text-neutral-400 max-w-sm mb-8 leading-relaxed">
          {error || 'Muamala au risiti haipatikani kwenye mfumo wetu rasmi.'}
        </p>
        <Button
          onClick={() => navigate('/')}
          className="bg-neutral-900 border border-neutral-800 text-white rounded-2xl px-6 h-12 text-xs font-bold uppercase tracking-wider hover:bg-neutral-800"
        >
          <ArrowLeft className="w-4 h-4 mr-2" />
          Rudi Nyumbani
        </Button>
      </div>
    );
  }

  const isPaid = receipt.status === 'paid' || receipt.status === 'completed';

  return (
    <div className="min-h-screen bg-neutral-950 text-white py-12 px-4 flex flex-col items-center justify-center">
      <div className="w-full max-w-md">
        {/* Verification Status Header Banner */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center mb-8"
        >
          <div className="inline-flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/20 rounded-full px-4 py-2 mb-4">
            <CheckCircle2 className="w-5 h-5 text-emerald-500" />
            <span className="text-xs font-black uppercase tracking-wider text-emerald-400">
              IMETHIBITISHWA / VERIFIED
            </span>
          </div>
          <h1 className="text-2xl font-black tracking-tight uppercase">
            RISITI RASMI YA KIDIJITALI
          </h1>
          <p className="text-xs text-neutral-400 font-mono mt-1">
            Muamala ni halali na umeidhinishwa kwenye leja ya PapoPay
          </p>
        </motion.div>

        {/* Digital Thermal Receipt */}
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.1 }}
          className="relative bg-white text-neutral-950 p-6 sm:p-8 rounded-[2rem] shadow-2xl overflow-hidden"
        >
          <div className="absolute top-0 inset-x-0 h-1.5 flex gap-1 justify-between overflow-hidden opacity-30">
            {Array.from({ length: 30 }).map((_, i) => (
              <div key={`zigzag-top-${i}`} className="w-3 h-3 bg-neutral-300 rotate-45 transform -translate-y-1.5 shrink-0" />
            ))}
          </div>

          <div className="text-center space-y-1.5 pt-4">
            <h2 className="text-xl font-black tracking-tighter uppercase text-neutral-900">
              {receipt.businessName}
            </h2>
            <p className="text-[10px] font-bold uppercase text-neutral-500 tracking-wider">
              {receipt.businessLocation}
            </p>
            {receipt.businessPhone && (
              <p className="text-[10px] font-mono text-neutral-400">
                Simu: {receipt.businessPhone}
              </p>
            )}
          </div>

          <div className="border-t border-dashed border-neutral-300 my-5" />

          <div className="space-y-2.5 text-xs font-mono">
            <div className="flex justify-between">
              <span className="text-neutral-400">RISITI NA:</span>
              <span className="font-bold text-neutral-900">{receipt.txId}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-400">AINA:</span>
              <span className="font-bold text-neutral-900 text-right">{receipt.typeLabel}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-400">MTEJA:</span>
              <span className="font-bold text-neutral-900 text-right">{receipt.customerName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-400">TAREHE:</span>
              <span className="font-bold text-neutral-900">{getSafeDate(receipt.createdAt)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-400">MUDA:</span>
              <span className="font-bold text-neutral-900">{getSafeTime(receipt.createdAt)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-400">UTHIBITISHO:</span>
              <span className="font-bold text-neutral-900 uppercase text-right">
                {receipt.securityMethod}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-neutral-400">STATUS:</span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider ${
                  isPaid ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                }`}
              >
                {isPaid ? 'IMELIPWA / PAID ✓' : receipt.status.toUpperCase()}
              </span>
            </div>
          </div>

          {receipt.items && receipt.items.length > 0 && (
            <>
              <div className="border-t border-dashed border-neutral-300 my-5" />
              <div className="space-y-4">
                <div className="flex justify-between text-[10px] font-bold uppercase tracking-wider text-neutral-400 font-mono">
                  <span>BIDHAA (QTY)</span>
                  <span>JUMLA TZS</span>
                </div>
                <div className="space-y-3">
                  {receipt.items.map((item, idx) => {
                    const qty = Number(item.qty ?? item.quantity ?? 1);
                    return (
                      <div key={`receipt-item-${idx}`} className="flex justify-between items-start text-xs font-mono text-neutral-800">
                        <div className="flex-1 pr-4">
                          <span className="font-bold text-neutral-950">{qty}x</span> {item.name}
                          {item.variation?.name && (
                            <p className="text-[9px] text-neutral-400 mt-0.5">({item.variation.name})</p>
                          )}
                        </div>
                        <span className="font-black text-neutral-950 text-right">
                          {(Number(item.price || 0) * qty).toLocaleString()}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {receipt.extraNote && (
            <>
              <div className="border-t border-dashed border-neutral-300 my-4" />
              <p className="text-[11px] font-mono text-neutral-700 bg-neutral-100 p-2.5 rounded-xl">
                {receipt.extraNote}
              </p>
            </>
          )}

          <div className="border-t border-dashed border-neutral-300 my-5" />

          <div className="space-y-1.5 text-xs text-neutral-600 font-mono pb-2">
            <div className="flex justify-between">
              <span>Kiasi Halisi:</span>
              <span>
                TZS {(receipt.subtotal !== undefined ? receipt.subtotal : receipt.amount).toLocaleString()}
              </span>
            </div>
            {receipt.fee > 0 && (
              <div className="flex justify-between text-neutral-500">
                <span>Ada ya Mfumo:</span>
                <span>TZS {receipt.fee.toLocaleString()}</span>
              </div>
            )}
            {receipt.deliveryFee ? (
              <div className="flex justify-between text-neutral-500">
                <span>Usafiri:</span>
                <span>TZS {receipt.deliveryFee.toLocaleString()}</span>
              </div>
            ) : null}
          </div>

          <div className="border-t border-neutral-200 pt-4 mt-2 flex justify-between items-center">
            <span className="text-sm font-black uppercase tracking-tight text-neutral-900">JUMLA / TOTAL:</span>
            <span className="text-lg font-black text-neutral-950">
              TZS {receipt.amount.toLocaleString()}
            </span>
          </div>

          <div className="mt-8 flex flex-col items-center justify-center bg-emerald-500/5 border border-emerald-500/10 rounded-2xl p-4">
            <ShieldCheck className="w-8 h-8 text-emerald-600 mb-1" />
            <span className="text-[9px] font-black uppercase text-emerald-700 tracking-widest text-center">
              CHAPA YA USALAMA / SECURITY SEAL
            </span>
            <span className="text-[7px] text-neutral-400 font-mono select-all uppercase">
              SEC-{receipt.txId.substring(0, 16)}-VERIFIED
            </span>
          </div>

          <div className="absolute bottom-0 inset-x-0 h-1.5 flex gap-1 justify-between overflow-hidden opacity-30">
            {Array.from({ length: 30 }).map((_, i) => (
              <div key={`zigzag-bot-${i}`} className="w-3 h-3 bg-neutral-300 rotate-45 transform translate-y-1.5 shrink-0" />
            ))}
          </div>
        </motion.div>

        <div className="grid grid-cols-2 gap-3 mt-6">
          <Button
            type="button"
            variant="outline"
            onClick={() => window.print()}
            className="h-12 bg-white/10 border-white/15 text-white rounded-2xl text-xs font-bold uppercase tracking-wider hover:bg-white/20 gap-2 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            Chapisha
          </Button>
          <Button
            type="button"
            onClick={() => navigate('/')}
            className="h-12 bg-neutral-900 border border-neutral-800 text-white rounded-2xl text-xs font-bold uppercase tracking-wider hover:bg-neutral-800 gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Rudi Nyumbani
          </Button>
        </div>
      </div>
    </div>
  );
}
