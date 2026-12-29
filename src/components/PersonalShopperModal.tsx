import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { AnimatePresence, motion } from 'motion/react';
import {
  ShoppingBasket,
  X,
  MapPin,
  Phone,
  Wallet,
  Plus,
  Trash2,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import { toast } from 'sonner';
import { db } from '../firebase';
import { useAuth } from '../AuthContext';

interface PersonalShopperModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultAddress?: string;
}

const MARKET_PRESETS = ['Kariakoo', 'Mwenge', 'Buguruni', 'Duka la karibu'];

export default function PersonalShopperModal({
  isOpen,
  onClose,
  defaultAddress = '',
}: PersonalShopperModalProps) {
  const { user, profile } = useAuth();
  const [listText, setListText] = useState('');
  const [quickItem, setQuickItem] = useState('');
  const [marketArea, setMarketArea] = useState('Kariakoo');
  const [customMarket, setCustomMarket] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState(defaultAddress);
  const [customerPhone, setCustomerPhone] = useState('');
  const [estimatedBudget, setEstimatedBudget] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedCode, setSubmittedCode] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setDeliveryAddress((prev) => prev || defaultAddress || '');
    setCustomerPhone((prev) => prev || profile?.phoneNumber || profile?.phone || '');
    setSubmittedCode(null);
  }, [isOpen, defaultAddress, profile]);

  const parsedItems = listText
    .split(/[\r\n,;]+/)
    .map((s) => s.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter((s) => s.length >= 2)
    .slice(0, 25);

  const handleAddQuickItem = () => {
    const clean = quickItem.trim();
    if (!clean) return;
    setListText((prev) => (prev.trim() ? `${prev.trim()}\n${clean}` : clean));
    setQuickItem('');
  };

  const handleRemoveItem = (idx: number) => {
    const next = parsedItems.filter((_, i) => i !== idx);
    setListText(next.join('\n'));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedItems.length === 0) {
      toast.error('Andika angalau bidhaa moja unayohitaji.');
      return;
    }
    const resolvedMarket = customMarket.trim() || marketArea.trim() || 'Duka la karibu';
    const resolvedAddress = deliveryAddress.trim();
    if (resolvedAddress.length < 3) {
      toast.error('Weka mahali pa kuletewa mzigo.');
      return;
    }
    const resolvedPhone = customerPhone.trim();
    if (resolvedPhone.replace(/\D/g, '').length < 9) {
      toast.error('Weka namba sahihi ya simu.');
      return;
    }

    const numericBudget = Math.max(
      0,
      Math.round(Number(estimatedBudget.replace(/[^\d.]/g, '')) || 0)
    );
    const randSuffix = Math.random().toString(36).slice(2, 6).toUpperCase();
    const bookingCode = `SHP-${randSuffix}`;

    setSubmitting(true);
    try {
      const orderDoc = {
        type: 'personal_shopper',
        category: 'personal_shopper',
        vendorId: 'personal-shopper-network',
        vendorName: 'Papo Hapo Personal Shopper',
        status: 'pending',
        bookingCode,
        items: parsedItems.map((name) => ({ name, quantity: 1, price: 0 })),
        shoppingList: parsedItems,
        marketArea: resolvedMarket,
        deliveryAddress: resolvedAddress,
        estimatedBudget: numericBudget,
        totalAmount: numericBudget,
        customerId: user?.uid || `app-guest-${resolvedPhone.replace(/\D/g, '')}`,
        customerName: profile?.displayName || profile?.fullName || user?.displayName || 'Mteja',
        customerPhone: resolvedPhone,
        source: 'app',
        notes: `Ninunulie Sokoni (${resolvedMarket}): ${parsedItems.join(', ')}`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await addDoc(collection(db, 'orders'), orderDoc);
      setSubmittedCode(bookingCode);
      setListText('');
      setEstimatedBudget('');
      setCustomMarket('');
      toast.success(`Ombi limepokelewa! (#${bookingCode})`);
    } catch (err: any) {
      console.error('[PersonalShopperModal] Error saving order:', err);
      toast.error(err?.message || 'Imeshindikana kutuma ombi. Jaribu tena.');
    } finally {
      setSubmitting(false);
    }
  };

  const modalContent = (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[310] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Ninunulie Sokoni"
        >
          <motion.div
            initial={{ opacity: 0, y: 40, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 30, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            className="w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto no-scrollbar bg-white dark:bg-neutral-900 rounded-t-[2rem] sm:rounded-[2rem] shadow-2xl border border-neutral-200 dark:border-neutral-800"
          >
            {/* Header */}
            <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 bg-white/95 dark:bg-neutral-900/95 backdrop-blur border-b border-neutral-100 dark:border-neutral-800 rounded-t-[2rem]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-md shadow-emerald-600/20">
                  <ShoppingBasket className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black uppercase italic tracking-tight text-neutral-900 dark:text-white leading-tight">
                    Ninunulie Sokoni
                  </h3>
                  <p className="text-[11px] text-neutral-500 font-medium">
                    Andika orodha yako, mnunuzi wetu akanunue na kukuletea
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-9 h-9 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 flex items-center justify-center text-neutral-600 dark:text-neutral-300 transition-colors cursor-pointer"
                aria-label="Funga"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {submittedCode ? (
              <div className="p-6 text-center space-y-4">
                <div className="w-16 h-16 mx-auto rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 flex items-center justify-center">
                  <CheckCircle2 className="w-9 h-9" />
                </div>
                <div className="space-y-1">
                  <p className="text-[11px] font-black uppercase tracking-widest text-emerald-600">
                    Ombi Limepokelewa
                  </p>
                  <h4 className="text-2xl font-black tracking-tight text-neutral-900 dark:text-white">
                    #{submittedCode}
                  </h4>
                  <p className="text-xs text-neutral-500 max-w-sm mx-auto leading-relaxed">
                    Mnunuzi wetu wa karibu ataangalia bei halisi ya sokoni, atawasiliana nawe kuthibitisha, kisha atakuletea mzigo hadi mlangoni.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black uppercase tracking-widest transition-colors cursor-pointer"
                >
                  Sawa, Nimeelewa
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="p-5 space-y-4">
                {/* Quick add item */}
                <div className="space-y-2">
                  <label className="text-[11px] font-black uppercase tracking-wider text-neutral-700 dark:text-neutral-300">
                    Orodha ya Vitu Unavyohitaji
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={quickItem}
                      onChange={(e) => setQuickItem(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddQuickItem();
                        }
                      }}
                      placeholder="Mfano: Nyanya kilo 1"
                      className="flex-1 h-10 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-xs font-medium text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={handleAddQuickItem}
                      className="h-10 px-3.5 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-black flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Ongeza
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={listText}
                    onChange={(e) => setListText(e.target.value)}
                    placeholder="Au andika yote hapa (tenganisha kwa koma au mstari mpya):&#10;Nyanya kilo 1, Vitunguu kilo 1, Mafuta lita 1, Sukari kilo 2"
                    className="w-full p-3 rounded-xl bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-xs font-medium text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none"
                  />
                  {parsedItems.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {parsedItems.map((item, idx) => (
                        <span
                          key={`${item}-${idx}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200"
                        >
                          {item}
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(idx)}
                            className="hover:text-red-600 cursor-pointer"
                            aria-label={`Ondoa ${item}`}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Market area */}
                <div className="space-y-2">
                  <label className="text-[11px] font-black uppercase tracking-wider text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                    Soko au Eneo la Kununua
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {MARKET_PRESETS.map((preset) => {
                      const active = !customMarket.trim() && marketArea === preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            setMarketArea(preset);
                            setCustomMarket('');
                          }}
                          className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                            active
                              ? 'bg-emerald-600 text-white shadow-sm'
                              : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700'
                          }`}
                        >
                          {preset}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="text"
                    value={customMarket}
                    onChange={(e) => setCustomMarket(e.target.value)}
                    placeholder="Au andika soko jingine (mfano: Tandale, Ilala)"
                    className="w-full h-10 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-xs font-medium text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                {/* Delivery address */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-black uppercase tracking-wider text-neutral-700 dark:text-neutral-300">
                    Mahali pa Kuletewa
                  </label>
                  <input
                    type="text"
                    required
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    placeholder="Mfano: Sinza Palestina, karibu na duka la..."
                    className="w-full h-10 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-xs font-medium text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                {/* Phone + Optional Budget */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-black uppercase tracking-wider text-neutral-700 dark:text-neutral-300 flex items-center gap-1">
                      <Phone className="w-3 h-3 text-emerald-600" />
                      Namba ya Simu
                    </label>
                    <input
                      type="tel"
                      required
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="07XX XXX XXX"
                      className="w-full h-10 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-xs font-medium text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-black uppercase tracking-wider text-neutral-700 dark:text-neutral-300 flex items-center gap-1">
                      <Wallet className="w-3 h-3 text-emerald-600" />
                      Bajeti ya Kukisia (Hiari)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="500"
                      value={estimatedBudget}
                      onChange={(e) => setEstimatedBudget(e.target.value)}
                      placeholder="TZS (mfano: 35000)"
                      className="w-full h-10 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-xs font-medium text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                <div className="pt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={submitting}
                    className="h-12 px-5 rounded-2xl bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 text-xs font-black uppercase tracking-wider cursor-pointer"
                  >
                    Ghairi
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || parsedItems.length === 0}
                    className="flex-1 h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 transition-colors cursor-pointer"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Inatuma...
                      </>
                    ) : (
                      <>
                        <ShoppingBasket className="w-4 h-4" />
                        Tuma Ombi ({parsedItems.length})
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
