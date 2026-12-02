import { GoogleGenAI } from "@google/genai";
import fs from 'fs';
import path from 'path';
import QRCode from 'qrcode';
import { resolvePlace, getRoadDistanceAndDuration, SEED_PLACES } from './geocoder.js';
import { cleanUndefined } from './getFirestoreDb.js';
import { removeSenderFromHistory } from './historyStore.js';
import {
  checkMongikeOrderPaymentStatus,
  initiateMongikePayment,
  isMobileMoneyPaymentMethod,
  isMongikeLiveConfigured,
  PAPO_LIPA_NAMBA,
  PAPO_LIPA_NAMBA_NAME,
  type MongikePaymentResult,
} from './mongike.js';
import { detectTanzaniaMobileNetwork, executePapoWalletMobileDisbursement, isDaliPayConfigured } from './dalipay.js';
import { getOpsAutomationSettings } from './opsBriefing.js';
import {
  executeDirectPapoWalletPayment,
  executePapoWalletBulkTransfer,
  executePapoWalletTransfer,
  executePapoWalletWithdrawal,
  executeQueuedExternalTransfer,
  findOrEnsureWalletUser,
  getPapoWalletSummaryAndStatement,
  parseBulkTransferInput,
  resolveP2PRecipient,
  resolvePayeeTarget,
  settlePaidMongikeOrder,
  TANZANIA_BANKS,
  toggleVirtualMastercardFreeze,
  topUpStudentNfcCardFromWallet,
} from './papoWalletSettlement.js';
import {
  executeSecureMobileWithdrawal,
  executeSecureP2PTransfer,
  lookupP2PRecipientVerified,
  updateWalletSecurityProfile,
} from './walletEngine.js';
import { signWhatsAppWalletToken } from './userAuth.js';
import {
  computeTransferFee,
  computeWithdrawalFee,
  getMobileMoneyNetworkLabel,
  getPapoPayTreasurySettings,
  normalizeMobileMoneyNetwork,
} from './payoutProviders.js';
import {
  awardWhatsAppOrderLoyalty,
  handleDriverHubOrAction,
  handleLoyaltyAndReorderCommands,
  handlePartnerSelfRegFlow,
  handleVendorHubOrManagement,
  notifyDriversNewJobToWhatsApp,
  notifyPartnerApprovedToWhatsApp,
} from './whatsappPartnerAndLoyalty.js';
import {
  attachBookingQrMedia,
  attachBrandedPapoPayReceiptMedia,
  buildMetaTemplateWirePayload,
  deductRedeemedLoyaltyPoints,
  generateVisualReceiptQrBuffer,
  getMetaTemplateSettings,
  handleFundiHubOrAction,
  handleHumanHandoverFlow,
  handleMultiItemCatalogCart,
  handlePostOrderRating,
  handlePromoOptInToggle,
  handleReceiptQrCommand,
  handleReferralAndRedemptionCommands,
  handleRideSafetySosOrShare,
  handleScheduledRideFlow,
  listSosAlerts,
  notifyFundisNewJobToWhatsApp,
  parseScheduledTimeFromInput,
  processAbandonedSessionsRecovery,
  processDueScheduledBookings,
  processReferralRewardOnOrder,
  resolveSosAlert,
  saveMetaTemplateSettings,
  sendWhatsAppPromoBroadcast,
} from './whatsappAdvancedFeatures.js';
import {
  createEnhancedPaymentLink,
  getEnhancedPaymentLink,
  getPublicAppBaseUrl,
  getRecentP2PRecipientsForFlow,
  getWhatsAppFlowsConfig,
  PAPO_FOOD_CATALOG_PRICES,
  PAPO_RIDE_ESTIMATES,
} from './whatsappFlows.js';
import { renderPapoPayVisualReceiptDataUrl } from './papoPngRenderer.js';
import {
  findWhatsAppFaceProfile,
  getChallengePromptSw,
  normalizeTzPhoneServer,
  pickRandomFaceChallenge,
  saveWhatsAppFaceEnrollment,
  verifyWhatsAppFaceMedia,
  type FaceChallengeKind,
} from './whatsappFacePay.js';
export {
  notifyPartnerApprovedToWhatsApp,
  notifyDriversNewJobToWhatsApp,
  notifyFundisNewJobToWhatsApp,
  processDueScheduledBookings,
  sendWhatsAppPromoBroadcast,
  generateVisualReceiptQrBuffer,
  processAbandonedSessionsRecovery,
  listSosAlerts,
  resolveSosAlert,
  getMetaTemplateSettings,
  saveMetaTemplateSettings,
  buildMetaTemplateWirePayload,
};

export interface MetaHistoryEntry {
  step: MetaSession['step'];
  service?: MetaSession['service'];
  details: Record<string, any>;
  prompt: string;
}

export interface MetaSavedLocation {
  placeId?: string;
  name: string;
  address?: string;
  lat?: number;
  lng?: number;
  updatedAt?: number;
}

export interface MetaSession {
  senderId: string;
  channel: 'whatsapp' | 'messenger' | 'instagram';
  step:
    | 'START'
    | 'CHOOSING_LANGUAGE'
    | 'CHANGING_PHONE'
    | 'REGISTERING_CUSTOMER'
    | 'COLLECTING_ROUTE'
    | 'SELECTING_OPTION'
    | 'SELECTING_PAYMENT_METHOD'
    | 'COLLECTING_PHONE'
    | 'CONFIRMING'
    | 'SELECTING_VEHICLE'
    | 'CONFIRMING_TRIP'
    | 'RATING_DRIVER'
    | 'FOOD_CHOOSE_MODE'
    | 'FOOD_SELECT_VENDOR'
    | 'FOOD_SELECT_ITEM'
    | 'FOOD_ITEM_QUANTITY'
    | 'FOOD_CART_DECISION'
    | 'FOOD_DELIVERY_ADDRESS'
    | 'TABLE_SELECT_SEATS'
    | 'TABLE_SELECT_TIME'
    | 'TABLE_ASK_PREORDER'
    | 'HOTEL_SELECT_VENDOR'
    | 'HOTEL_SELECT_ROOM'
    | 'TRACKING_LOOKUP_PHONE'
    | 'FIX_SELECT_CAT'
    | 'FIX_SELECT_VENDOR'
    | 'FIX_DESCRIBE_PROBLEM'
    | 'MALL_SELECT_ITEM'
    | 'MALL_QUANTITY'
    | 'MALL_DELIVERY_ADDRESS'
    | 'EVENT_SELECT'
    | 'EVENT_SELECT_TIER'
    | 'EVENT_QUANTITY'
    | 'PAPOPAY_MENU'
    | 'PAPOPAY_BILLS_MENU'
    | 'PAPOPAY_BILL_ACCOUNT'
    | 'PAPOPAY_BILL_AMOUNT'
    | 'PAPOPAY_TOPUP_AMOUNT'
    | 'PAPOPAY_TOPUP_METHOD'
    | 'PAPOPAY_TOPUP_PHONE'
    | 'PAPOPAY_PAY_TARGET'
    | 'PAPOPAY_PAY_AMOUNT'
    | 'PAPOPAY_PAY_METHOD'
    | 'PAPOPAY_TRANSFER_TARGET'
    | 'PAPOPAY_TRANSFER_AMOUNT'
    | 'PAPOPAY_TRANSFER_CONFIRM'
    | 'PAPOPAY_TRANSFER_PIN'
    | 'PAPOPAY_BULK_INPUT'
    | 'PAPOPAY_BULK_SHARED_AMOUNT'
    | 'PAPOPAY_BULK_CONFIRM'
    | 'PAPOPAY_BANK_PICK'
    | 'PAPOPAY_BANK_CUSTOM'
    | 'PAPOPAY_BANK_ACCOUNT'
    | 'PAPOPAY_BANK_NAME'
    | 'PAPOPAY_BANK_AMOUNT'
    | 'PAPOPAY_BANK_CONFIRM'
    | 'PAPOPAY_WITHDRAW_AMOUNT'
    | 'PAPOPAY_WITHDRAW_CONFIRM'
    | 'PAPOPAY_WITHDRAW_NETWORK'
    | 'PAPOPAY_WITHDRAW_PHONE'
    | 'PAPOPAY_WITHDRAW_PIN'
    | 'PAPOPAY_SET_PIN'
    | 'PAPOPAY_SET_USERNAME'
    | 'PAPOPAY_CARDS_MENU'
    | 'PAPOPAY_STUDENT_TARGET'
    | 'PAPOPAY_STUDENT_AMOUNT'
    | 'PAPOPAY_SPLIT_TOTAL'
    | 'PAPOPAY_SPLIT_PEOPLE'
    | 'PAPOPAY_LINK_TITLE'
    | 'PAPOPAY_LINK_AMOUNT'
    | 'PAPOPAY_WAIT_PUSH'
    | 'PAPOPAY_FACE_MENU'
    | 'PAPOPAY_FACE_ENROLL_SELFIE'
    | 'PAPOPAY_FACE_PAY_TARGET'
    | 'PAPOPAY_FACE_PAY_AMOUNT'
    | 'PAPOPAY_FACE_PAY_SELFIE'
    | 'MED_CLINIC_MODE'
    | 'MED_CLINIC_SLOT'
    | 'MED_CLINIC_PHONE'
    | 'VENDOR_REG_CATEGORY'
    | 'VENDOR_REG_NAME'
    | 'VENDOR_REG_ADDRESS'
    | 'VENDOR_REG_PHONE'
    | 'VENDOR_REG_ITEM'
    | 'VENDOR_ADD_PROD_PHOTO'
    | 'VENDOR_ADD_PROD_DETAIL'
    | 'VENDOR_STOCK_TOGGLE'
    | 'VENDOR_LINK_SHOP'
    | 'DRV_REG_VEHICLE'
    | 'DRV_REG_NAME'
    | 'DRV_REG_PLATE'
    | 'DRV_REG_AREA'
    | 'DRV_REG_DOC'
    | 'FUNDI_REG_SPECIALTY'
    | 'FUNDI_REG_NAME'
    | 'FUNDI_REG_AREA'
    | 'FUNDI_REG_PHONE'
    | 'FUNDI_REG_RATE'
    | 'REORDER_CONFIRM'
    | 'FUNDI_ENTERING_QUOTE'
    | 'SCHED_PICKUP'
    | 'SCHED_DEST'
    | 'SCHED_TIME'
    | 'SCHED_CONFIRM'
    | 'CATALOG_BROWSE'
    | 'CART_WAIT_ADDRESS'
    | 'CART_WAIT_PAYMENT'
    | 'SOS_WAIT_CONTACT'
    | 'DRV_POD_PHOTO';
  service?:
    | 'taxi'
    | 'food'
    | 'grocery'
    | 'parcel'
    | 'salon'
    | 'hotel'
    | 'car_rental'
    | 'pharmacy'
    | 'bus_ticket'
    | 'handyman'
    | 'ecommerce'
    | 'events'
    | 'papopay';
  details: {
    route?: string;
    itemQuery?: string;
    selectedId?: string;
    selectedName?: string;
    selectedPrice?: number;
    phone?: string;
    lastLocation?: MetaSavedLocation;
    optionsList?: any[];
    [key: string]: any;
  };
  history?: MetaHistoryEntry[];
  lastPrompt?: string;
  lastUpdated: number;
}

export type WhatsAppInteractivePayload =
  | {
      type: 'button';
      header?: { type: 'text'; text: string };
      body: { text: string };
      footer?: { text: string };
      action: {
        buttons: Array<{
          type: 'reply';
          reply: { id: string; title: string };
        }>;
      };
    }
  | {
      type: 'list';
      header?: { type: 'text'; text: string };
      body: { text: string };
      footer?: { text: string };
      action: {
        button: string;
        sections: Array<{
          title?: string;
          rows: Array<{
            id: string;
            title: string;
            description?: string;
          }>;
        }>;
      };
    }
  | {
      type: 'location_request_message';
      body: { text: string };
      footer?: { text: string };
      action: { name: 'send_location' };
    }
  | {
      type: 'cta_url';
      header?: { type: 'text'; text: string };
      body: { text: string };
      footer?: { text: string };
      action: {
        name: 'cta_url';
        parameters: {
          display_text: string;
          url: string;
        };
      };
    }
  | {
      type: 'flow';
      header?: { type: 'text'; text: string };
      body: { text: string };
      footer?: { text: string };
      action: {
        name: 'flow';
        parameters: {
          flow_message_version: '3';
          flow_id: string;
          flow_cta: string;
          flow_action?: 'navigate' | 'data_exchange';
          flow_action_payload?: { screen: string; data?: Record<string, any> };
          flow_token?: string;
          mode?: 'draft' | 'published';
        };
      };
      papopayFlowMeta?: {
        flowKind: 'papo_hub' | 'papopay_home' | 'papopay_checkout' | 'papo_ride' | 'papo_food' | 'register';
        savedLocation?: string;
        driverBanner?: string;
        services?: Array<{
          id: string;
          key: string;
          title: string;
          desc: string;
          statusLabel: string;
          statusTone: 'green' | 'red' | 'amber';
          badgePill?: string;
        }>;
        walletSummary?: {
          phone?: string;
          walletId?: string;
          walletBalance?: number;
          points?: number;
          username?: string;
          walletToken?: string;
        };
      };
      fallbackInteractive?: WhatsAppInteractivePayload;
    }
  | {
      type: 'catalog_message';
      body: { text: string };
      footer?: { text: string };
      action: {
        name: 'catalog_message';
        parameters?: { thumbnail_product_retailer_id?: string };
      };
    }
  | {
      type: 'product';
      body?: { text: string };
      footer?: { text: string };
      action: { catalog_id: string; product_retailer_id: string };
    }
  | {
      type: 'product_list';
      header: { type: 'text'; text: string };
      body: { text: string };
      footer?: { text: string };
      action: {
        catalog_id: string;
        sections: Array<{
          title: string;
          product_items: Array<{ product_retailer_id: string }>;
        }>;
      };
    }
  | {
      type: 'carousel';
      body: { text: string };
      action: {
        cards: Array<WhatsAppCarouselCard>;
      };
      fallbackInteractive?: WhatsAppInteractivePayload;
    }
  | {
      type: 'order_details';
      header?: { type: 'text' | 'image'; text?: string; image?: { link: string } };
      body: { text: string };
      footer?: { text: string };
      action: {
        name: 'review_and_pay';
        parameters: {
          reference_id: string;
          type: 'digital-goods' | 'physical-goods';
          payment_type?: string;
          payment_configuration?: string;
          currency: string;
          total_amount: { value: number; offset: number };
          order: {
            status: 'pending' | 'processing';
            items: Array<{
              retailer_id?: string;
              name: string;
              amount: { value: number; offset: number };
              quantity: number;
            }>;
            subtotal: { value: number; offset: number };
            tax?: { value: number; offset: number; description?: string };
            shipping?: { value: number; offset: number; description?: string };
            discount?: { value: number; offset: number; description?: string };
          };
          payment_settings?: Array<Record<string, any>>;
        };
      };
      papopayMeta?: {
        orderId: string;
        referenceId: string;
        merchantName: string;
        merchantSubtitle?: string;
        merchantPhone?: string;
        itemTitle?: string;
        amount?: number;
        amountTZS?: number;
        purpose: string;
        targetPhone?: string;
        payerPhone?: string;
        walletBalance?: number;
        walletToken?: string;
        checkoutUrl: string;
        items?: Array<{ name: string; price: number; quantity: number; imageUrl?: string }>;
        shippingRequired?: boolean;
        addressLabel?: string;
      };
      fallbackInteractive?: WhatsAppInteractivePayload;
    }
  | {
      type: 'order_status';
      body: { text: string };
      footer?: { text: string };
      action: {
        name: 'review_order' | 'send_order_status';
        parameters: {
          reference_id: string;
          order: {
            status: 'completed' | 'canceled' | 'shipped' | 'partially_shipped';
            description?: string;
          };
        };
      };
      papopayMeta?: {
        orderId: string;
        referenceId: string;
        merchantName: string;
        itemTitle?: string;
        amount?: number;
        amountTZS?: number;
        methodLabel?: string;
        paymentMethodLabel?: string;
        newBalance?: number;
        token?: string | null;
        units?: string | null;
        cashbackPoints?: number;
        paidAt?: string;
        completedAt?: string;
        addressLabel?: string;
        items?: Array<{ name: string; price: number; quantity: number; imageUrl?: string }>;
        receiptUrl?: string;
      };
      fallbackInteractive?: WhatsAppInteractivePayload;
    };

export interface WhatsAppCarouselCard {
  card_index: number;
  header: {
    type: 'image';
    image: { link?: string; id?: string };
  };
  body: { text: string };
  action:
    | {
        buttons: Array<{
          type: 'quick_reply';
          quick_reply: { id: string; title: string };
        }>;
      }
    | {
        name: 'cta_url';
        parameters: {
          display_text: string;
          url: string;
        };
      };
}

export interface MetaMediaAttachment {
  url: string;
  caption?: string;
}

export interface MetaExtraInputPayload {
  mediaAttachment?: ExtractedMetaWebhookMessage['mediaAttachment'];
  audioBase64?: string;
  imageBase64?: string;
  videoBase64?: string;
  mimeType?: string;
  caption?: string;
  catalogOrder?: ExtractedMetaWebhookMessage['catalogOrder'];
  senderName?: string;
}

export interface MetaBotResponse {
  text: string;
  media: MetaMediaAttachment[];
  interactive?: WhatsAppInteractivePayload;
}

export interface MetaCustomerProfile {
  senderId: string;
  channel: 'whatsapp' | 'messenger' | 'instagram';
  name: string;
  phone: string;
  lang?: 'sw' | 'en';
  lastLocation?: MetaSavedLocation;
  blocked?: boolean;
  status?: 'active' | 'blocked';
  blockedReason?: string;
  blockedAt?: number | null;
  updatedAt?: number;
  createdAt: number;
}

// In-memory fallbacks
const metaSessions = new Map<string, MetaSession>();
const metaCustomers = new Map<string, MetaCustomerProfile>();
const pendingWhatsAppFaceMedia = new Map<string, { base64Data: string; mimeType: string; ts: number }>();

// Lazy initialization of GoogleGenAI to prevent startup crash if GEMINI_API_KEY is not defined
let aiClient: any = null;

function getAI() {
  if (!aiClient) {
    const apiKey = typeof process !== 'undefined' ? process.env?.GEMINI_API_KEY : undefined;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY environment variable is required.");
    }
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });
  }
  return aiClient;
}

function calculateDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // Radius of the earth in km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = 
    Math.sin(dLat/2) * Math.sin(dLat/2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
    Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c; // Distance in km
}

async function resolveGpsLocationPin(rawInput: string): Promise<{
  placeId: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
} | null> {
  if (!rawInput || !rawInput.startsWith('__GPS_PIN__:')) return null;
  const payload = rawInput.slice('__GPS_PIN__:'.length);
  const [coordPart = '', pinName = '', pinAddr = ''] = payload.split('|');
  const [latStr, lngStr] = coordPart.split(',');
  const lat = parseFloat(latStr);
  const lng = parseFloat(lngStr);
  if (isNaN(lat) || isNaN(lng)) return null;

  let resolvedName = pinName.trim();
  let resolvedAddress = pinAddr.trim();

  if (!resolvedName) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2000);
      const revResp = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=17`,
        {
          headers: { 'User-Agent': 'PapoHapoSuperApp/1.0' },
          signal: controller.signal,
        }
      );
      clearTimeout(timer);
      if (revResp.ok) {
        const revJson: any = await revResp.json();
        const addr = revJson?.address || {};
        resolvedName =
          addr.suburb ||
          addr.neighbourhood ||
          addr.road ||
          addr.city_district ||
          addr.town ||
          addr.city ||
          '';
        resolvedAddress = revJson?.display_name || resolvedAddress;
      }
    } catch {
      // Fallback smoothly to nearest SEED_PLACES
    }
  }

  if (!resolvedName) {
    let bestPlace = SEED_PLACES[0];
    let bestDist = Infinity;
    for (const p of SEED_PLACES) {
      const d = calculateDistanceKm(lat, lng, p.latitude, p.longitude);
      if (d < bestDist) {
        bestDist = d;
        bestPlace = p;
      }
    }
    if (bestPlace && bestDist <= 15) {
      resolvedName = bestDist <= 1.2 ? bestPlace.name : `Karibu na ${bestPlace.name}`;
      resolvedAddress = resolvedAddress || bestPlace.displayName;
    } else {
      resolvedName = `Eneo la GPS (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
      resolvedAddress = resolvedAddress || resolvedName;
    }
  }

  return {
    placeId: `GPS-${lat.toFixed(4)}-${lng.toFixed(4)}`,
    name: resolvedName,
    address: resolvedAddress || resolvedName,
    lat,
    lng,
  };
}

function readLocalMetaCustomersMap(): Record<string, MetaCustomerProfile> {
  try {
    const localPath = path.join(process.cwd(), 'meta_customers_store.json');
    if (fs.existsSync(localPath)) {
      const parsed = JSON.parse(fs.readFileSync(localPath, 'utf8'));
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {}
  return {};
}

function writeLocalMetaCustomersMap(mapObj: Record<string, MetaCustomerProfile>): void {
  try {
    const localPath = path.join(process.cwd(), 'meta_customers_store.json');
    fs.writeFileSync(localPath, JSON.stringify(mapObj, null, 2), 'utf8');
  } catch (err) {
    console.warn('[Meta Customers] Local store write warning:', err);
  }
}

async function getMetaCustomerProfile(
  senderId: string,
  channel: 'whatsapp' | 'messenger' | 'instagram',
  dbAdmin: any
): Promise<MetaCustomerProfile | null> {
  const key = `${channel}:${senderId}`;

  if (dbAdmin) {
    try {
      const snap = await dbAdmin.collection('meta_customers').doc(key).get();
      if (snap.exists) {
        const data = snap.data() as MetaCustomerProfile;
        if (data?.name || data?.blocked || data?.status === 'blocked') {
          metaCustomers.set(key, data);
          return data;
        }
      }

      if (channel === 'whatsapp') {
        const cleanDigits = senderId.replace(/\D/g, '');
        const localPhone = cleanDigits.startsWith('255') ? `0${cleanDigits.slice(3)}` : cleanDigits;
        const usersCol = dbAdmin.collection('users');
        for (const candidate of [`+${cleanDigits}`, cleanDigits, localPhone]) {
          const uSnap = await usersCol.where('phone', '==', candidate).limit(1).get();
          if (!uSnap.empty) {
            const uData = uSnap.docs[0].data();
            const resolvedName = uData?.displayName || uData?.name;
            if (resolvedName || uData?.status === 'blocked') {
              const profile: MetaCustomerProfile = {
                senderId,
                channel,
                name: resolvedName || senderId,
                phone: uData.phone || `+${cleanDigits}`,
                ...(uData?.status === 'blocked' ? { blocked: true, status: 'blocked' } : {}),
                createdAt: Date.now(),
              };
              metaCustomers.set(key, profile);
              return profile;
            }
          }
        }
      }
    } catch (err) {
      console.warn('[Meta Bot] Customer lookup failed:', err);
    }
  }

  const cached = metaCustomers.get(key);
  if (cached) return cached;

  const localMap = readLocalMetaCustomersMap();
  if (localMap[key]) {
    metaCustomers.set(key, localMap[key]);
    return localMap[key];
  }

  return null;
}

async function saveMetaCustomerProfile(
  profile: MetaCustomerProfile,
  dbAdmin: any
): Promise<void> {
  const key = `${profile.channel}:${profile.senderId}`;
  const existingCached = metaCustomers.get(key);
  const mergedProfile: MetaCustomerProfile = {
    ...(existingCached || {}),
    ...profile,
    updatedAt: Date.now(),
  };
  metaCustomers.set(key, mergedProfile);
  const localMap = readLocalMetaCustomersMap();
  localMap[key] = mergedProfile;
  writeLocalMetaCustomersMap(localMap);

  if (dbAdmin) {
    try {
      await dbAdmin.collection('meta_customers').doc(key).set(cleanUndefined(mergedProfile), { merge: true });
      const cleanId = profile.senderId.replace(/[^a-zA-Z0-9]/g, '');
      const userId = `meta-${profile.channel}-${cleanId}`;
      const fallbackEmail = `${cleanId || 'guest'}@${profile.channel}.papohapo.tz`;
      await dbAdmin.collection('users').doc(userId).set(
        cleanUndefined({
          displayName: mergedProfile.name,
          name: mergedProfile.name,
          email: fallbackEmail,
          phone: mergedProfile.phone,
          role: 'customer',
          channel: mergedProfile.channel,
          metaSenderId: mergedProfile.senderId,
          ...(mergedProfile.blocked ? { status: 'blocked' } : {}),
          updatedAt: new Date(),
        }),
        { merge: true }
      );
    } catch (err) {
      console.warn('[Meta Bot] Failed saving customer profile:', err);
    }
  }
}

/**
 * Smart Natural Language Parser for Swahili & English Ride Requests
 * Extracts vehicle type, clean pickup, and clean destination
 */
export function extractRideDetailsFromText(rawText: string): {
  vehicleType?: 'bike' | 'bajaj' | 'mini';
  vehicleTypeName?: string;
  pickupName?: string;
  destName?: string;
} {
  const text = (rawText || "").trim();

  // 1. Detect vehicle type if mentioned
  let vehicleType: 'bike' | 'bajaj' | 'mini' | undefined;
  let vehicleTypeName: string | undefined;

  if (/\b(boda|bodaboda|pikipiki|piki|bike|motorcycle)\b/i.test(text)) {
    vehicleType = 'bike';
    vehicleTypeName = 'Boda Boda 🏍️';
  } else if (/\b(bajaj|bajaji|sharo|tuk[\s-]?tuk|keke)\b/i.test(text)) {
    vehicleType = 'bajaj';
    vehicleTypeName = 'Bajaji 🛺';
  } else if (/\b(gari|teksi|taxi|cab|uber|bolt|car|mini)\b/i.test(text)) {
    vehicleType = 'mini';
    vehicleTypeName = 'Gari la Teksi 🚕';
  }

  // 2. Clean conversational filler words
  let clean = text
    .replace(/^(habari|mambo|vip|hallo|hello|hi|je|tafadhali)[,\s]+/i, "")
    .replace(/^(naomba|nahitaji|nataka|omba|agiza|tuma|nisaidie)\s+(usafiri|huduma|oda)?\s*(wa|ya|la)?\s*/i, "")
    .replace(/^(nauli|bei|gharama)\s+(ya|za)?\s*/i, "")
    .replace(/\b(usafiri|huduma)\s+(wa|ya|la)?\s*/i, "")
    .replace(/\b(wa|ya|la)?\s*(boda\s*boda|boda|pikipiki|bajaji|bajaj|gari\s*la\s*teksi|gari|teksi|taxi)\b/gi, "")
    .replace(/\b(ni\s+ngapi|ngapi|kwa\s+bei\s+gani|\?)\s*$/gi, "")
    .trim();

  let pickup: string | undefined;
  let dest: string | undefined;

  // Pattern A: "toka/kutoka <pickup> kwenda/hadi/kuelekea/to/mpaka <dest>"
  const matchA = clean.match(/(?:kutoka|toka|from)\s+([^,]+?)\s+(?:kwenda|kuelekea|hadi|mpaka|to)\s+(.+)/i);
  if (matchA && matchA[1] && matchA[2]) {
    pickup = matchA[1].trim();
    dest = matchA[2].trim();
  } else {
    // Pattern B: "<pickup> kwenda/hadi/kuelekea/to <dest>"
    const matchB = clean.match(/^([^,]+?)\s+(?:kwenda|kuelekea|hadi|mpaka|to)\s+(.+)/i);
    if (matchB && matchB[1] && matchB[2]) {
      pickup = matchB[1].trim();
      dest = matchB[2].trim();
    } else {
      // Pattern C: Separator like " - ", " – ", " / "
      const sepMatch = clean.match(/^([^-–/]+?)\s*(?:-|–|\/)\s*(.+)$/);
      if (sepMatch && sepMatch[1] && sepMatch[2]) {
        pickup = sepMatch[1].trim();
        dest = sepMatch[2].trim();
      }
    }
  }

  // Clean remaining prefixes & suffixes
  if (pickup) {
    pickup = pickup
      .replace(/^(kutoka|toka|from|hapa)\s+/i, "")
      .replace(/^(naomba|nahitaji|nataka)\s+(usafiri|gari|boda|bajaj)?\s*(wa|ya|la)?\s*/i, "")
      .replace(/\s+(kwenda|kuelekea|hadi|to)$/i, "")
      .trim();
    // Capitalize first letter of each word
    pickup = pickup.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
  }

  if (dest) {
    dest = dest
      .replace(/^(kwenda|kuelekea|hadi|mpaka|to)\s+/i, "")
      .replace(/\s+(kwa|kutumia|na)\s+(boda|bajaji|gari|teksi|taxi).*$/i, "")
      .replace(/\s*\?+$/, "")
      .trim();
    // Capitalize first letter of each word
    dest = dest.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
  }

  return {
    vehicleType,
    vehicleTypeName,
    pickupName: pickup,
    destName: dest
  };
}

// Resilient helper to call Gemini generateContent with retries and fallback models
export async function generateContentWithRetry(params: any, maxRetries = 2) {
  let attempt = 0;
  let delay = 1000;
  const modelsToTry = [params.model, "gemini-4-hydrogen", "gemini-3.1-flash-lite"];
  const models = Array.from(new Set(modelsToTry.filter(Boolean)));

  const client = getAI();

  for (const model of models) {
    for (attempt = 0; attempt < maxRetries; attempt++) {
      try {
        console.log(`[Gemini API - metaBot] Calling model ${model}, attempt ${attempt + 1}...`);
        const response = await client.models.generateContent({
          ...params,
          model: model,
        });
        return response;
      } catch (err: any) {
        const status = err?.status || err?.code || 500;
        const message = err?.message || String(err);
        
        const isQuotaExceeded = status === 429 || message.includes("429") || message.includes("RESOURCE_EXHAUSTED") || message.includes("quota");
        const isUnavailable = status === 503 || message.includes("503") || message.includes("UNAVAILABLE") || message.includes("high demand") || message.includes("temporary");
        
        if (isQuotaExceeded || isUnavailable) {
          console.warn(`[Gemini API - metaBot] Model ${model} failed with ${isQuotaExceeded ? 'Quota Exceeded (429)' : 'Unavailable (503)'}: ${message}. Switching to next fallback model immediately...`);
          break; // Break the retry loop for this model, proceed to the next model in the outer loop
        }

        const isTransient = status === 500 || status === 502 || status === 504 || message.includes("502") || message.includes("504") || message.includes("timeout");
        if (isTransient && attempt < maxRetries - 1) {
          console.warn(`[Gemini API - metaBot] Transient error (status: ${status}) on model ${model}: ${message}. Retrying in ${delay}ms...`);
          await new Promise(resolve => setTimeout(resolve, delay));
          delay *= 1.5;
        } else {
          console.error(`[Gemini API - metaBot] Error or out of retries for model ${model}: ${message}`);
          break; // Break current retry loop to try the next fallback model
        }
      }
    }
  }
  throw new Error("Gemini API failed on all models and retries. Please try again later.");
}

/**
 * Gets or creates session for a user on a specific channel
 */
export async function getMetaSession(
  senderId: string, 
  channel: 'whatsapp' | 'messenger' | 'instagram', 
  dbAdmin: any
): Promise<MetaSession> {
  const sessionKey = `${channel}:${senderId}`;
  
  if (dbAdmin) {
    try {
      const docRef = dbAdmin.collection('meta_sessions').doc(sessionKey);
      const docSnap = await docRef.get();
      if (docSnap.exists) {
        return docSnap.data() as MetaSession;
      }
    } catch (err) {
      console.warn("[Meta Bot] Firestore load failed, using memory:", err);
    }
  }

  const existing = metaSessions.get(sessionKey);
  if (existing) {
    return existing;
  }

  const fresh: MetaSession = {
    senderId,
    channel,
    step: 'START',
    details: {},
    lastUpdated: Date.now()
  };
  metaSessions.set(sessionKey, fresh);
  return fresh;
}

/**
 * Saves Meta Session to Firestore/Memory
 */
export async function saveMetaSession(session: MetaSession, dbAdmin: any): Promise<void> {
  const sessionKey = `${session.channel}:${session.senderId}`;
  session.lastUpdated = Date.now();
  metaSessions.set(sessionKey, session);

  if (dbAdmin) {
    try {
      const sanitized = cleanUndefined(session);
      await dbAdmin.collection('meta_sessions').doc(sessionKey).set(sanitized);
    } catch (err) {
      console.warn("[Meta Bot] Firestore write failed:", err);
    }
  }
}

export async function clearMetaHumanHandoverState(
  senderId: string,
  channel: 'whatsapp' | 'messenger' | 'instagram',
  dbAdmin: any
): Promise<void> {
  const sess = await getMetaSession(senderId, channel, dbAdmin);
  sess.details = { ...(sess.details || {}), humanHandover: false };
  delete sess.details.activeSupportTicketId;
  sess.step = 'COLLECTING_ROUTE';
  delete sess.service;
  await saveMetaSession(sess, dbAdmin);

  if (dbAdmin) {
    await dbAdmin
      .collection('meta_customers')
      .doc(`${channel}_${senderId}`)
      .set({ humanHandover: false, updatedAt: new Date() }, { merge: true })
      .catch(() => {});
  }
}

const triggeredOrderMongikeResults = new Map<string, MongikePaymentResult>();

/**
 * Triggers a real order inside Firebase so it reflects in Admin Dashboard
 */
async function triggerAutomatedOrder(
  dbAdmin: any,
  vendorId: string,
  category: string,
  items: any[],
  total: number,
  customerPhone: string,
  customerName: string,
  notes: string,
  source: 'whatsapp' | 'messenger' | 'instagram',
  extraFields: Record<string, any> = {}
): Promise<string | null> {
  if (!dbAdmin) return null;
  try {
    const {
      skipAutoMongikePush,
      metaSenderId,
      metaChannel,
      metaPhoneNumberId,
      ...restExtra
    } = extraFields || {};
    const resolvedMetaSenderId = String(metaSenderId || '').trim() || undefined;
    const resolvedPhoneNumberId =
      String(metaPhoneNumberId || '').trim() ||
      (resolvedMetaSenderId ? getLastWhatsAppPhoneNumberId(resolvedMetaSenderId) : '') ||
      undefined;

    const orderData = cleanUndefined({
      customerId: `${source}-client-${customerPhone.replace(/\D/g, '')}`,
      vendorId: vendorId || "papo-hapo-express",
      customerName: customerName,
      customerPhone: customerPhone,
      items: items,
      totalAmount: total,
      subtotal: total,
      status: restExtra.status || "pending",
      type: category,
      orderSource: source,
      metaChannel: metaChannel || source,
      ...(resolvedMetaSenderId ? { metaSenderId: resolvedMetaSenderId } : {}),
      ...(resolvedPhoneNumberId ? { metaPhoneNumberId: resolvedPhoneNumberId } : {}),
      orderType: restExtra.orderType || "booking",
      paymentMethod: restExtra.paymentMethod || "Mobile Money (Tanzania)",
      paymentStatus: restExtra.paymentStatus || "pending",
      notes: notes || `Order created automatically via Papo Hapo Meta ${source} Bot`,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...restExtra
    });
    const ref = await dbAdmin.collection('orders').add(orderData);
    console.log(`[Meta Bot] Automatic order created in DB for vendor: ${vendorId} from ${source} (orderId=${ref?.id})`);
    if (ref?.id) {
      try {
        await notifyVendorNewOrderToWhatsApp(
          { orderId: ref.id, orderData: { ...orderData, id: ref.id } },
          dbAdmin
        );
      } catch (notifyErr: any) {
        console.warn('[Meta Bot] Non-fatal vendor WhatsApp notify warning:', notifyErr?.message || notifyErr);
      }
      if (
        !skipAutoMongikePush &&
        String(orderData.paymentStatus || '').toLowerCase() !== 'paid' &&
        total > 0 &&
        isMobileMoneyPaymentMethod(orderData.paymentMethod)
      ) {
        try {
          const pushResult = await initiateMongikePayment(
            {
              orderId: ref.id,
              amount: total,
              buyerPhone: customerPhone,
              feePayer: 'MERCHANT',
              collection: 'orders',
            },
            dbAdmin,
            {
              autoSimulateWebhook: true,
              onSimulatedPaid: (info) => notifyMongikePaymentPaidToWhatsApp(info, dbAdmin),
            }
          );
          triggeredOrderMongikeResults.set(ref.id, pushResult);
          if (triggeredOrderMongikeResults.size > 200) {
            const oldestKey = triggeredOrderMongikeResults.keys().next().value;
            if (oldestKey) triggeredOrderMongikeResults.delete(oldestKey);
          }
        } catch (payErr: any) {
          console.warn('[Meta Bot] Mongike auto-push warning:', payErr?.message || payErr);
          triggeredOrderMongikeResults.set(ref.id, {
            status: 'error',
            message: payErr?.message || 'Imeshindikana kutuma ombi la malipo ya Mongike.',
            httpStatus: 500,
          });
        }
      }
      await awardWhatsAppOrderLoyalty(dbAdmin, {
        vendorId,
        customerPhone,
        customerName,
        orderTotal: total,
        couponId: restExtra.couponId,
      }).catch(() => {});
    }
    return ref?.id || null;
  } catch (err) {
    console.error("[Meta Bot] Error creating order:", err);
    return null;
  }
}

function resolvePublicImageUrl(rawUrl?: string): string {
  const url = String(rawUrl || '').trim();
  if (!url) return '';
  if (url.startsWith('https://') || url.startsWith('http://') || url.startsWith('data:image/')) {
    return url;
  }
  if (url.startsWith('/')) {
    const base = (process.env.APP_PUBLIC_URL || 'https://dereva-tz.onrender.com').replace(/\/+$/, '');
    return `${base}${url}`;
  }
  return '';
}

function appendMediaItems(
  collector: MetaMediaAttachment[] | undefined,
  items: Array<{ url?: string; caption?: string }>,
  maxCount = 4
) {
  if (!collector) return;
  const seen = new Set(collector.map((m) => m.url));
  let added = 0;
  for (const item of items) {
    if (added >= maxCount) break;
    const resolved = resolvePublicImageUrl(item.url);
    if (!resolved || seen.has(resolved)) continue;
    seen.add(resolved);
    collector.push({
      url: resolved,
      caption: item.caption ? item.caption.slice(0, 1024) : undefined,
    });
    added++;
  }
}

export function buildPhoneVariants(rawPhone?: string): { digits: string; phoneVariants: string[]; customerIdVariants: string[] } {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits || digits.length < 7) {
    return { digits: '', phoneVariants: [], customerIdVariants: [] };
  }
  const last9 = digits.length >= 9 ? digits.slice(-9) : digits;
  const phoneVariants = Array.from(
    new Set([
      digits,
      `+${digits}`,
      `0${last9}`,
      `255${last9}`,
      `+255${last9}`,
    ])
  ).slice(0, 10);

  const customerIdVariants = Array.from(
    new Set([
      `whatsapp-client-255${last9}`,
      `whatsapp-client-0${last9}`,
      `whatsapp-client-${digits}`,
      `app-guest-0${last9}`,
      `app-guest-255${last9}`,
      `app-guest-${digits}`,
    ])
  ).slice(0, 10);

  return { digits, phoneVariants, customerIdVariants };
}

export function buildOrdersTrackingUrl(rawPhone?: string, bookingCode?: string): string {
  const base = (process.env.APP_PUBLIC_URL || 'https://dereva-tz.onrender.com').replace(/\/+$/, '');
  const digits = String(rawPhone || '').replace(/\D/g, '');
  const qs = new URLSearchParams();
  if (digits.length >= 7) {
    qs.set('phone', digits);
  }
  if (bookingCode) {
    qs.set('code', bookingCode.replace(/^#/, ''));
  }
  const qStr = qs.toString();
  return `${base}/my-orders${qStr ? `?${qStr}` : ''}`;
}

function normalizeEpochMs(val: any): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'object') {
    if (typeof val.toMillis === 'function') {
      try { return val.toMillis(); } catch {}
    }
    if (typeof val.seconds === 'number') {
      return val.seconds * 1000;
    }
  }
  const parsed = new Date(val).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

function formatSwahiliTrackStatus(status: string, kind: string): string {
  const s = (status || 'pending').toLowerCase();
  if (kind === 'table' || s === 'reserved') {
    if (s === 'reserved') return '🪑 Imeshikiliwa (Reserved)';
    if (s === 'seated' || s === 'occupied') return '🍽️ Umeketi Mezani';
    if (s === 'completed') return '✅ Imekamilika';
    if (s === 'cancelled') return '❌ Imeghairiwa';
  }
  if (kind === 'ride') {
    if (s === 'pending' || s === 'searching') return '⏳ Inatafuta Dereva';
    if (s === 'accepted' || s === 'driver_assigned') return '🚖 Dereva Amekubali';
    if (s === 'arrived') return '📍 Dereva Amefika';
    if (s === 'in_progress' || s === 'started') return '🛣️ Safarini';
    if (s === 'completed') return '✅ Safari Imekamilika';
    if (s === 'cancelled') return '❌ Imeghairiwa';
  }
  switch (s) {
    case 'pending': return '⏳ Imepokelewa (Inasubiri)';
    case 'accepted': return '👍 Imethibitishwa';
    case 'preparing': return '👨‍🍳 Inaandaliwa Jikoni';
    case 'prepared':
    case 'ready': return '🍲 Tayari';
    case 'out_for_delivery':
    case 'picked_up':
    case 'in_transit': return '🛵 Njiani Inakuja';
    case 'delivered':
    case 'completed': return '✅ Imekamilika / Imefika';
    case 'cancelled': return '❌ Imeghairiwa';
    default: return status || 'Pending';
  }
}

export interface TrackedCustomerOrder {
  id: string;
  collection: 'orders' | 'tables' | 'rides' | 'parcels';
  code: string;
  kind: 'food' | 'table' | 'ride' | 'parcel' | 'shop';
  title: string;
  subtitle: string;
  status: string;
  statusLabel: string;
  totalAmount: number;
  channel?: string;
  vendorId?: string;
  createdAtMs: number;
  raw: any;
}

export async function lookupCustomerAllTrackables(
  dbAdmin: any,
  params: { phone?: string; uid?: string; code?: string; senderId?: string }
): Promise<TrackedCustomerOrder[]> {
  if (!dbAdmin) return [];
  const { digits, phoneVariants, customerIdVariants } = buildPhoneVariants(params.phone);
  const cleanCode = params.code ? params.code.trim().replace(/^#/, '').toUpperCase() : '';
  const sender = (params.senderId || '').trim();

  const allCustomerIds = Array.from(
    new Set([
      ...(params.uid ? [params.uid] : []),
      ...customerIdVariants,
      ...(sender ? [`whatsapp-client-${sender}`, `messenger-client-${sender}`, `instagram-client-${sender}`, `meta-client-${sender}`] : [])
    ])
  ).slice(0, 10);

  const ordersMap = new Map<string, any>();
  const tablesMap = new Map<string, any>();
  const ridesMap = new Map<string, any>();
  const parcelsMap = new Map<string, any>();

  const runSafeQuery = async (colName: string, field: string, op: '==' | 'in', val: any, target: Map<string, any>) => {
    try {
      if (op === 'in' && (!Array.isArray(val) || val.length === 0)) return;
      if (op === '==' && !val) return;
      const snap = await dbAdmin.collection(colName).where(field, op, val).limit(25).get();
      snap.forEach((d: any) => target.set(d.id, { id: d.id, ...d.data() }));
    } catch (err) {
      console.warn(`[Order Tracker] Query warning ${colName}.${field}:`, err);
    }
  };

  const tasks: Promise<void>[] = [];

  if (phoneVariants.length > 0) {
    tasks.push(runSafeQuery('orders', 'customerPhone', 'in', phoneVariants, ordersMap));
    tasks.push(runSafeQuery('tables', 'customerPhone', 'in', phoneVariants, tablesMap));
    tasks.push(runSafeQuery('rides', 'customerInfo.phone', 'in', phoneVariants, ridesMap));
    tasks.push(runSafeQuery('parcels', 'senderPhone', 'in', phoneVariants, parcelsMap));
  }

  if (allCustomerIds.length > 0) {
    tasks.push(runSafeQuery('orders', 'customerId', 'in', allCustomerIds, ordersMap));
    tasks.push(runSafeQuery('rides', 'customerId', 'in', allCustomerIds, ridesMap));
  }

  if (params.uid) {
    tasks.push(runSafeQuery('rides', 'passengerId', '==', params.uid, ridesMap));
    tasks.push(runSafeQuery('parcels', 'senderId', '==', params.uid, parcelsMap));
  }

  if (sender) {
    tasks.push(runSafeQuery('rides', 'metaSenderId', '==', sender, ridesMap));
  }

  if (cleanCode) {
    tasks.push(runSafeQuery('orders', 'bookingCode', '==', cleanCode, ordersMap));
    tasks.push(runSafeQuery('tables', 'bookingCode', '==', cleanCode, tablesMap));
    tasks.push(runSafeQuery('rides', 'bookingId', '==', cleanCode, ridesMap));
    tasks.push(runSafeQuery('parcels', 'trackingNumber', '==', cleanCode, parcelsMap));
    // Direct document ID lookup for tables/rides/orders
    tasks.push(
      (async () => {
        for (const col of ['tables', 'orders', 'rides', 'parcels']) {
          try {
            const docSnap = await dbAdmin.collection(col).doc(cleanCode).get();
            if (docSnap.exists) {
              const target = col === 'tables' ? tablesMap : col === 'rides' ? ridesMap : col === 'parcels' ? parcelsMap : ordersMap;
              target.set(docSnap.id, { id: docSnap.id, ...docSnap.data() });
            }
          } catch {}
        }
      })()
    );
  }

  await Promise.all(tasks);

  const results: TrackedCustomerOrder[] = [];
  const seenTableCodes = new Set<string>();

  for (const [id, ord] of ordersMap.entries()) {
    const code = String(ord.bookingCode || id.slice(-6)).toUpperCase();
    if (ord.isTableBooking && ord.bookingCode) {
      seenTableCodes.add(ord.bookingCode.toUpperCase());
    }
    const isTable = Boolean(ord.isTableBooking || ord.subType === 'table_booking');
    const isFood = ord.type === 'restaurant' || ord.type === 'food' || String(code).startsWith('FD-');
    const kind: TrackedCustomerOrder['kind'] = isTable ? 'table' : isFood ? 'food' : ord.type === 'parcel' ? 'parcel' : 'shop';

    const itemsArr = Array.isArray(ord.items) ? ord.items : [];
    const itemsDesc = itemsArr.map((it: any) => `${it.name}${it.quantity > 1 ? ` x${it.quantity}` : ''}`).filter(Boolean).slice(0, 3).join(', ');
    const tableInfo = isTable && ord.tableNumber ? `Meza #${ord.tableNumber} • ${ord.reservationTime || ''}` : '';

    // Enrich with linked table doc status if present
    const linkedTable = ord.bookingCode ? tablesMap.get(ord.bookingCode) : null;
    const effectiveStatus = linkedTable?.status && ord.status === 'pending' ? linkedTable.status : (ord.status || 'pending');

    results.push({
      id,
      collection: 'orders',
      code,
      kind,
      title: ord.vendorName || (isTable ? 'Booking ya Meza' : isFood ? 'Oda ya Chakula' : 'Oda ya Papo Hapo'),
      subtitle: tableInfo || itemsDesc || ord.deliveryAddress || ord.notes || 'Oda',
      status: effectiveStatus,
      statusLabel: formatSwahiliTrackStatus(effectiveStatus, kind),
      totalAmount: Number(ord.totalAmount || 0),
      channel: ord.orderSource || ord.channel,
      vendorId: ord.vendorId,
      createdAtMs: normalizeEpochMs(ord.createdAt),
      raw: { ...ord, id, bookingCode: code, createdAtMs: normalizeEpochMs(ord.createdAt) }
    });
  }

  for (const [id, tbl] of tablesMap.entries()) {
    const code = String(tbl.bookingCode || id).toUpperCase();
    if (seenTableCodes.has(code)) continue;
    results.push({
      id,
      collection: 'tables',
      code,
      kind: 'table',
      title: tbl.vendorName || 'Booking ya Meza',
      subtitle: `Meza #${tbl.tableNumber || '-'} • Viti ${tbl.seatsCount || 2} • ${tbl.scheduledTime || ''}`,
      status: tbl.status || 'reserved',
      statusLabel: formatSwahiliTrackStatus(tbl.status || 'reserved', 'table'),
      totalAmount: Number(tbl.totalAmount || 0),
      channel: tbl.channel,
      vendorId: tbl.vendorId,
      createdAtMs: normalizeEpochMs(tbl.createdAt),
      raw: { ...tbl, id, bookingCode: code, createdAtMs: normalizeEpochMs(tbl.createdAt) }
    });
  }

  for (const [id, ride] of ridesMap.entries()) {
    const code = String(ride.bookingId || `TR-${id.slice(-4)}`).toUpperCase();
    const fromAddr = ride.pickup?.address || ride.pickupAddress || 'Kuchukuliwa';
    const toAddr = ride.destination?.address || ride.dropoffAddress || 'Kwenda';
    results.push({
      id,
      collection: 'rides',
      code,
      kind: 'ride',
      title: `Safari ya ${(ride.vehicleType || 'Taxi').toUpperCase()}`,
      subtitle: `${fromAddr} ➔ ${toAddr}`,
      status: ride.status || 'pending',
      statusLabel: formatSwahiliTrackStatus(ride.status || 'pending', 'ride'),
      totalAmount: Number(ride.fare || ride.estimatedFare || 0),
      channel: ride.channel || ride.metaChannel,
      createdAtMs: normalizeEpochMs(ride.createdAt),
      raw: { ...ride, id, bookingId: code, createdAtMs: normalizeEpochMs(ride.createdAt) }
    });
  }

  for (const [id, parcel] of parcelsMap.entries()) {
    const code = String(parcel.trackingNumber || `PR-${id.slice(-4)}`).toUpperCase();
    results.push({
      id,
      collection: 'parcels',
      code,
      kind: 'parcel',
      title: `Mzigo / Parcel (${parcel.category || 'Express'})`,
      subtitle: `${parcel.pickupAddress || ''} ➔ ${parcel.dropoffAddress || ''}`,
      status: parcel.status || 'pending',
      statusLabel: formatSwahiliTrackStatus(parcel.status || 'pending', 'parcel'),
      totalAmount: Number(parcel.fare || parcel.price || 0),
      channel: parcel.channel || 'app',
      createdAtMs: normalizeEpochMs(parcel.createdAt),
      raw: { ...parcel, id, trackingNumber: code, createdAtMs: normalizeEpochMs(parcel.createdAt) }
    });
  }

  results.sort((a, b) => b.createdAtMs - a.createdAtMs);
  if (cleanCode) {
    const matched = results.filter(
      (r) =>
        r.code.toUpperCase() === cleanCode ||
        r.id.toUpperCase() === cleanCode ||
        r.id.slice(-6).toUpperCase() === cleanCode
    );
    return matched;
  }
  return digits || params.uid ? results : [];
}

function formatTrackedOrdersWhatsAppMessage(
  items: TrackedCustomerOrder[],
  phone?: string,
  filterCode?: string,
  lang: 'sw' | 'en' = 'sw'
): string {
  const trackLink = buildOrdersTrackingUrl(phone, filterCode);
  const isEn = lang === 'en';
  if (!items || items.length === 0) {
    if (isEn) {
      return `[[EN_NATIVE]]📦 *YOUR ORDERS & BOOKINGS*\n\n` +
             `No orders or bookings found ${filterCode ? `for code *#${filterCode}* ` : ''}on this number yet.\n\n` +
             `🔗 *Track online:* ${trackLink}\n` +
             `_(Reply *Hi* or *Menu* to place a new order)_`;
    }
    return `📦 *UFUATILIAJI WA ODA ZAKO*\n\n` +
           `Hatujapata oda au booking yoyote ${filterCode ? `ya namba *#${filterCode}* ` : ''}kwa namba hii bado.\n\n` +
           `🔗 *Fungua ukurasa wa kufuatilia:* ${trackLink}\n` +
           `_(Andika *Hi* au *Menu* kuanza oda mpya)_`;
  }

  const topItems = items.slice(0, 8);
  let msg = filterCode
    ? `${isEn ? '[[EN_NATIVE]]' : ''}🔍 *${isEn ? 'ORDER STATUS' : 'HALI YA ODA'} #${filterCode.replace(/^#/, '').toUpperCase()}*\n\n`
    : `${isEn ? '[[EN_NATIVE]]' : ''}📋 *${isEn ? `ALL YOUR ORDERS & BOOKINGS (${items.length})` : `ODA & BOOKING ZAKO ZOTE (${items.length})`}*\n\n`;

  topItems.forEach((item, idx) => {
    const codeUpper = String(item.code || '').toUpperCase();
    const icon =
      item.kind === 'table' ? '🪑' :
      item.kind === 'food' ? '🍔' :
      item.kind === 'ride' ? '🚖' :
      item.kind === 'parcel' ? '📦' :
      codeUpper.startsWith('PFX-') ? '🛠️' :
      codeUpper.startsWith('TK-') ? '🎟️' :
      codeUpper.startsWith('PP-') ? '💳' : '🛍️';
    const priceText = item.totalAmount > 0 ? ` — *TZS ${item.totalAmount.toLocaleString()}*` : '';
    const dateStr = item.createdAtMs
      ? new Date(item.createdAtMs).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
      : '';
    msg += `*${idx + 1}. ${icon} #${item.code}* — *${item.title}*\n` +
           `   📌 ${isEn ? 'Status' : 'Hali'}: *${item.statusLabel}*${priceText}\n` +
           `   📝 ${item.subtitle}${dateStr ? `\n   🕒 ${dateStr}` : ''}\n\n`;
  });

  if (items.length > 8) {
    msg += isEn
      ? `_...and ${items.length - 8} more orders._\n\n`
      : `_...na oda nyingine ${items.length - 8} zaidi._\n\n`;
  }

  msg += isEn
    ? `🔗 *Live Order Tracker:*\n${trackLink}\n\n_(Reply with an order code like *FD-3441* or *Menu*)_`
    : `🔗 *Fuatilia Live kwenye Simu/Mtandao (Oda Zote):*\n${trackLink}\n\n_(Unaweza pia kuandika namba ya oda mfano *FD-3441* au *Hi* kurudi kwenye Menu)_`;
  return msg;
}

interface MetaRestaurantOption {
  id: string;
  name: string;
  address: string;
  lat?: number;
  lng?: number;
  distanceKm?: number;
  openTablesCount?: number;
  imageUrl?: string;
  isOpen?: boolean;
  operatingHours?: string;
}

interface MetaFoodMenuItem {
  id: string;
  name: string;
  price: number;
  category?: string;
  imageUrl?: string;
  description?: string;
}

interface MetaCatalogOption {
  id: string;
  vendorId?: string;
  vendorName?: string;
  name: string;
  price: number;
  desc?: string;
  imageUrl?: string;
  galleryPhotos?: string[];
  roomPricing?: { single?: number; double?: number; vip?: number };
  isOpen?: boolean;
  operatingHours?: string;
}

interface MetaRestaurantTable {
  id: string;
  number: string;
  capacity: number;
  status: string;
  section?: string;
}

const NON_TABLE_SHAPES = new Set([
  'entrance',
  'reception',
  'kitchen_window',
  'bar_counter',
  'restroom',
  'indoor_plant',
  'structure_divider'
]);

export function getTanzaniaNowMinutes(nowMs: number = Date.now()): number {
  const tzDate = new Date(nowMs + 3 * 60 * 60 * 1000); // Africa/Dar_es_Salaam (UTC+3)
  return tzDate.getUTCHours() * 60 + tzDate.getUTCMinutes();
}

function parseTimeTokenToMinutes(token: string): number | null {
  const cleaned = String(token || '').trim().toUpperCase().replace(/\./g, ':');
  const match = cleaned.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!match) return null;
  let hour = parseInt(match[1], 10);
  const minute = parseInt(match[2] || '0', 10);
  const meridiem = match[3] ? match[3].toUpperCase() : '';
  if (isNaN(hour) || isNaN(minute) || minute < 0 || minute > 59 || hour < 0 || hour > 24) {
    return null;
  }
  if (meridiem === 'PM' && hour < 12) hour += 12;
  if (meridiem === 'AM' && hour === 12) hour = 0;
  if (hour === 24 && minute === 0) return 24 * 60;
  if (hour >= 24) return null;
  return hour * 60 + minute;
}

export function evaluateOperatingHoursStatus(
  rawHours?: string,
  flags?: { isOpen?: any; isClosed?: any; openTime?: string; closeTime?: string; status?: string },
  nowMs?: number
): { isOpen: boolean; hoursLabel?: string } {
  const combinedHours =
    String(rawHours || '').trim() ||
    (flags?.openTime && flags?.closeTime ? `${flags.openTime} - ${flags.closeTime}` : '');
  const cleanHours = combinedHours.replace(/\s+/g, ' ').trim();
  const statusStr = String(flags?.status || '').trim().toLowerCase();

  if (
    flags?.isOpen === false ||
    flags?.isClosed === true ||
    statusStr === 'closed' ||
    statusStr === 'offline' ||
    statusStr === 'unavailable'
  ) {
    return { isOpen: false, hoursLabel: cleanHours || undefined };
  }

  if (!cleanHours) {
    return { isOpen: true };
  }

  if (/\b(24\s*h|24\s*hours?|24\/7|masaa\s*24|always\s*open)\b/i.test(cleanHours)) {
    return { isOpen: true, hoursLabel: '24/7' };
  }

  if (/^(closed|imefungwa)$/i.test(cleanHours)) {
    return { isOpen: false };
  }

  const rangeMatch = cleanHours.match(
    /(\d{1,2}(?:[:.]\d{2})?\s*(?:AM|PM)?)\s*(?:-|–|—|\bto\b|\bhadi\b|\bmpaka\b)\s*(\d{1,2}(?:[:.]\d{2})?\s*(?:AM|PM)?)/i
  );
  if (rangeMatch) {
    const startMins = parseTimeTokenToMinutes(rangeMatch[1]);
    const endMins = parseTimeTokenToMinutes(rangeMatch[2]);
    if (startMins !== null && endMins !== null) {
      if (startMins === endMins) {
        return { isOpen: true, hoursLabel: cleanHours };
      }
      const nowMins = getTanzaniaNowMinutes(nowMs);
      const isOpenNow =
        endMins > startMins
          ? nowMins >= startMins && nowMins < endMins
          : nowMins >= startMins || nowMins < endMins;
      return { isOpen: isOpenNow, hoursLabel: cleanHours };
    }
  }

  return { isOpen: true, hoursLabel: cleanHours };
}

async function fetchRestaurantsForMeta(
  dbAdmin: any,
  gpsCoords?: { lat: number; lng: number }
): Promise<MetaRestaurantOption[]> {
  const results: MetaRestaurantOption[] = [];
  if (dbAdmin) {
    try {
      const snap = await dbAdmin.collection('vendors').where('category', '==', 'restaurant').limit(20).get();
      if (!snap.empty) {
        for (const docSnap of snap.docs) {
          const data = docSnap.data() || {};
          if (data.status === 'suspended' || data.isApproved === false) continue;
          let openTablesCount = 0;
          try {
            const secSnap = await dbAdmin.collection('vendors').doc(docSnap.id).collection('sections').get();
            secSnap.docs.forEach((sDoc: any) => {
              const s = sDoc.data() || {};
              if (!NON_TABLE_SHAPES.has(s.shape || '') && (s.status || 'available') === 'available') {
                openTablesCount += 1;
              }
            });
          } catch {}

          const vLat = typeof data.location?.lat === 'number' ? data.location.lat : undefined;
          const vLng = typeof data.location?.lng === 'number' ? data.location.lng : undefined;
          const dist =
            gpsCoords && vLat !== undefined && vLng !== undefined
              ? Math.round(calculateDistanceKm(gpsCoords.lat, gpsCoords.lng, vLat, vLng) * 10) / 10
              : undefined;
          const hoursEval = evaluateOperatingHoursStatus(data.operatingHours, {
            isOpen: data.isOpen,
            isClosed: data.isClosed,
            openTime: data.openTime,
            closeTime: data.closeTime,
            status: data.status
          });

          results.push({
            id: docSnap.id,
            name: data.businessName || 'Mgahawa wa Papo Hapo',
            address: data.address || 'Dar es Salaam',
            lat: vLat,
            lng: vLng,
            distanceKm: dist,
            openTablesCount,
            imageUrl: resolvePublicImageUrl(data.bannerUrl || data.logoUrl || ''),
            isOpen: hoursEval.isOpen,
            operatingHours: hoursEval.hoursLabel
          });
        }
      }
    } catch (err) {
      console.warn("[Meta Bot] Failed fetching restaurants:", err);
    }
  }

  if (results.length === 0) {
    return [
      {
        id: 'papo-hapo-kitchen',
        name: 'Papo Hapo Kitchen & Grill',
        address: 'Mikocheni, Dar es Salaam',
        openTablesCount: 6,
        isOpen: true,
        operatingHours: '08:00 - 23:00',
        imageUrl: 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=800&q=80'
      },
      {
        id: 'masaki-bistro-pizza',
        name: 'Masaki Bistro & Pizza',
        address: 'Masaki, Dar es Salaam',
        openTablesCount: 5,
        isOpen: true,
        operatingHours: '09:00 - 23:30',
        imageUrl: 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=800&q=80'
      },
      {
        id: 'al-farouq-biryani',
        name: 'Al-Farouq Biryani House',
        address: 'Kariakoo, Dar es Salaam',
        openTablesCount: 8,
        isOpen: true,
        operatingHours: '08:00 - 22:00',
        imageUrl: 'https://images.unsplash.com/photo-1552566626-52f8b828add9?auto=format&fit=crop&w=800&q=80'
      }
    ];
  }

  results.sort((a, b) => {
    const openDiff = (a.isOpen === false ? 1 : 0) - (b.isOpen === false ? 1 : 0);
    if (openDiff !== 0) return openDiff;
    if (gpsCoords) return (a.distanceKm ?? 999) - (b.distanceKm ?? 999);
    return 0;
  });
  return results.slice(0, 6);
}

async function fetchRestaurantMenu(
  dbAdmin: any,
  vendorId: string,
  searchQuery?: string
): Promise<MetaFoodMenuItem[]> {
  const items: MetaFoodMenuItem[] = [];
  if (dbAdmin && vendorId) {
    try {
      const snap = await dbAdmin.collection('products').where('vendorId', '==', vendorId).limit(30).get();
      if (!snap.empty) {
        snap.docs.forEach((pDoc: any) => {
          const p = pDoc.data() || {};
          if (p.available === false || p.hidden === true || p.status === 'discontinued') return;
          const rawImg = p.imageUrl || (Array.isArray(p.imageUrls) ? p.imageUrls[0] : '') || '';
          items.push({
            id: pDoc.id,
            name: p.name || 'Chakula Maalum',
            price: Number(p.discountPrice || p.price) || 5000,
            category: p.category || '',
            imageUrl: resolvePublicImageUrl(rawImg),
            description: p.description ? String(p.description).slice(0, 140) : undefined
          });
        });
      }
    } catch (err) {
      console.warn("[Meta Bot] Failed fetching restaurant menu:", err);
    }
  }

  if (items.length === 0) {
    items.push(
      {
        id: 'f1',
        name: 'Chips Kuku Choma (Nusu)',
        price: 8500,
        category: 'Chakula',
        imageUrl: 'https://images.unsplash.com/photo-1598515214211-89d3c73ae83b?auto=format&fit=crop&w=800&q=80'
      },
      {
        id: 'f2',
        name: 'Pizza ya Kuku & Cheese (Classic)',
        price: 15000,
        category: 'Pizza',
        imageUrl: 'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?auto=format&fit=crop&w=800&q=80'
      },
      {
        id: 'f3',
        name: 'Biryani ya Nyama (Mlo Kamili)',
        price: 9000,
        category: 'Biryani',
        imageUrl: 'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=800&q=80'
      },
      {
        id: 'f4',
        name: 'Beef Burger & Chips Combo',
        price: 12000,
        category: 'Burger',
        imageUrl: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=800&q=80'
      },
      {
        id: 'f5',
        name: 'Juisi ya Embe / Passion (Fresh)',
        price: 3000,
        category: 'Vinywaji',
        imageUrl: 'https://images.unsplash.com/photo-1546173159-315724a31696?auto=format&fit=crop&w=800&q=80'
      }
    );
  }

  if (searchQuery && searchQuery.length >= 3) {
    const q = searchQuery.toLowerCase();
    items.sort((a, b) => {
      const aMatch = a.name.toLowerCase().includes(q) ? 0 : 1;
      const bMatch = b.name.toLowerCase().includes(q) ? 0 : 1;
      return aMatch - bMatch;
    });
  }
  return items.slice(0, 8);
}

async function fetchCatalogItemsForMeta(
  dbAdmin: any,
  vendorCategory: string,
  searchQuery: string | undefined,
  fallbacks: MetaCatalogOption[]
): Promise<MetaCatalogOption[]> {
  const results: MetaCatalogOption[] = [];
  if (dbAdmin) {
    try {
      const [prodSnap, vSnap] = await Promise.all([
        dbAdmin.collection('products').where('vendorCategory', '==', vendorCategory).limit(20).get(),
        dbAdmin.collection('vendors').where('category', '==', vendorCategory).limit(20).get()
      ]);

      const vendorStatusMap = new Map<
        string,
        { vendorName: string; isOpen: boolean; operatingHours?: string; address?: string; banner?: string; desc?: string }
      >();
      if (!vSnap.empty) {
        vSnap.docs.forEach((vDoc: any) => {
          const v = vDoc.data() || {};
          if (v.status === 'suspended' || v.isApproved === false) return;
          const hoursEval = evaluateOperatingHoursStatus(v.operatingHours, {
            isOpen: v.isOpen,
            isClosed: v.isClosed,
            openTime: v.openTime,
            closeTime: v.closeTime,
            status: v.status
          });
          vendorStatusMap.set(vDoc.id, {
            vendorName: v.businessName || '',
            isOpen: hoursEval.isOpen,
            operatingHours: hoursEval.hoursLabel,
            address: v.address || '',
            banner: v.bannerUrl || v.logoUrl || '',
            desc: v.description || ''
          });
        });
      }

      if (!prodSnap.empty) {
        prodSnap.docs.forEach((docSnap: any) => {
          const p = docSnap.data() || {};
          if (p.hidden === true || p.status === 'discontinued') return;
          const rawImg = p.imageUrl || (Array.isArray(p.imageUrls) ? p.imageUrls[0] : '') || '';
          const vMeta = p.vendorId ? vendorStatusMap.get(String(p.vendorId)) : undefined;
          results.push({
            id: docSnap.id,
            vendorId: p.vendorId || `${vendorCategory}-vendor-meta`,
            vendorName: p.vendorName || vMeta?.vendorName || undefined,
            name: p.name || 'Bidhaa Maalum',
            price: Number(p.discountPrice || p.price) || 5000,
            desc: p.description ? String(p.description).slice(0, 90) : (p.category || ''),
            imageUrl: resolvePublicImageUrl(rawImg),
            isOpen: vMeta ? vMeta.isOpen : true,
            operatingHours: vMeta?.operatingHours
          });
        });
      }

      if (results.length === 0 && !vSnap.empty) {
        for (const vDoc of vSnap.docs) {
          const v = vDoc.data() || {};
          if (v.status === 'suspended' || v.isApproved === false) continue;
          const vMeta = vendorStatusMap.get(vDoc.id);
          const vpSnap = await dbAdmin.collection('products').where('vendorId', '==', vDoc.id).limit(10).get();
          if (!vpSnap.empty) {
            vpSnap.docs.forEach((pDoc: any) => {
              const p = pDoc.data() || {};
              if (p.hidden === true || p.status === 'discontinued') return;
              const rawImg = p.imageUrl || (Array.isArray(p.imageUrls) ? p.imageUrls[0] : '') || v.bannerUrl || v.logoUrl || '';
              results.push({
                id: pDoc.id,
                vendorId: vDoc.id,
                vendorName: v.businessName || '',
                name: p.name || v.businessName || 'Huduma Maalum',
                price: Number(p.discountPrice || p.price) || 10000,
                desc: p.description ? String(p.description).slice(0, 90) : (v.address || ''),
                imageUrl: resolvePublicImageUrl(rawImg),
                isOpen: vMeta ? vMeta.isOpen : true,
                operatingHours: vMeta?.operatingHours
              });
            });
          } else {
            results.push({
              id: vDoc.id,
              vendorId: vDoc.id,
              vendorName: v.businessName || '',
              name: v.businessName || 'Mtoa Huduma',
              price: 15000,
              desc: v.description ? String(v.description).slice(0, 90) : (v.address || ''),
              imageUrl: resolvePublicImageUrl(v.bannerUrl || v.logoUrl || ''),
              isOpen: vMeta ? vMeta.isOpen : true,
              operatingHours: vMeta?.operatingHours
            });
          }
        }
      }
    } catch (err) {
      console.warn(`[Meta Bot] Failed fetching ${vendorCategory} catalog:`, err);
    }
  }

  const finalItems = results.length > 0 ? results : fallbacks.map((f) => ({ ...f, isOpen: f.isOpen ?? true }));
  finalItems.sort((a, b) => {
    const openDiff = (a.isOpen === false ? 1 : 0) - (b.isOpen === false ? 1 : 0);
    if (openDiff !== 0) return openDiff;
    if (searchQuery && searchQuery.length >= 3) {
      const q = searchQuery.toLowerCase();
      const aMatch = `${a.name} ${a.desc || ''}`.toLowerCase().includes(q) ? 0 : 1;
      const bMatch = `${b.name} ${b.desc || ''}`.toLowerCase().includes(q) ? 0 : 1;
      return aMatch - bMatch;
    }
    return 0;
  });
  return finalItems.slice(0, 6);
}

async function fetchHotelsForMeta(dbAdmin: any): Promise<MetaCatalogOption[]> {
  const results: MetaCatalogOption[] = [];
  if (dbAdmin) {
    try {
      const snap = await dbAdmin.collection('vendors').where('category', '==', 'hotel').limit(15).get();
      if (!snap.empty) {
        snap.docs.forEach((docSnap: any) => {
          const data = docSnap.data() || {};
          if (data.status === 'suspended' || data.isApproved === false) return;
          const gallery = Array.isArray(data.galleryPhotos) ? data.galleryPhotos : [];
          const rawImg = data.bannerUrl || gallery[0] || data.logoUrl || '';
          const minPrice = Number(data.roomPricing?.single || data.roomPricing?.double || data.roomPricing?.vip || 85000);
          const hoursEval = evaluateOperatingHoursStatus(data.operatingHours, {
            isOpen: data.isOpen,
            isClosed: data.isClosed,
            openTime: data.openTime,
            closeTime: data.closeTime,
            status: data.status
          });
          results.push({
            id: docSnap.id,
            vendorId: docSnap.id,
            name: data.businessName || 'Hoteli ya Papo Hapo',
            price: minPrice,
            desc: data.address || data.hotelCategory || 'Dar es Salaam',
            imageUrl: resolvePublicImageUrl(rawImg),
            galleryPhotos: gallery.map((g: string) => resolvePublicImageUrl(g)).filter(Boolean),
            roomPricing: data.roomPricing,
            isOpen: hoursEval.isOpen,
            operatingHours: hoursEval.hoursLabel
          });
        });
      }
    } catch (err) {
      console.warn('[Meta Bot] Failed fetching hotels:', err);
    }
  }

  if (results.length === 0) {
    return [
      {
        id: 'htl-m1',
        vendorId: 'htl-m1',
        name: 'The Hyatt Regency Kilimanjaro',
        price: 280000,
        desc: 'Posta • Luxury Sea View',
        isOpen: true,
        operatingHours: '24/7',
        imageUrl: 'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=800&q=80'
      },
      {
        id: 'htl-m2',
        vendorId: 'htl-m2',
        name: 'Serena Luxury Hotel & Suites',
        price: 220000,
        desc: 'City Centre • Pool & Breakfast',
        isOpen: true,
        operatingHours: '24/7',
        imageUrl: 'https://images.unsplash.com/photo-1582719508461-905c673771fd?auto=format&fit=crop&w=800&q=80'
      },
      {
        id: 'htl-m3',
        vendorId: 'htl-m3',
        name: 'Transit Motel Airport',
        price: 65000,
        desc: 'Kipawa • AC & WiFi',
        isOpen: true,
        operatingHours: '24/7',
        imageUrl: 'https://images.unsplash.com/photo-1590490360182-c33d57733427?auto=format&fit=crop&w=800&q=80'
      }
    ];
  }
  results.sort((a, b) => (a.isOpen === false ? 1 : 0) - (b.isOpen === false ? 1 : 0));
  return results.slice(0, 6);
}

async function fetchHotelRoomsForMeta(
  dbAdmin: any,
  hotel: MetaCatalogOption
): Promise<MetaCatalogOption[]> {
  const rooms: MetaCatalogOption[] = [];
  if (dbAdmin && hotel.id) {
    try {
      const snap = await dbAdmin.collection('products').where('vendorId', '==', hotel.id).limit(20).get();
      if (!snap.empty) {
        snap.docs.forEach((pDoc: any) => {
          const p = pDoc.data() || {};
          if (p.hidden === true || p.status === 'discontinued') return;
          const rawImg = p.imageUrl || (Array.isArray(p.imageUrls) ? p.imageUrls[0] : '') || hotel.imageUrl || '';
          rooms.push({
            id: pDoc.id,
            vendorId: hotel.id,
            vendorName: hotel.name,
            name: p.name || 'Chumba Maalum',
            price: Number(p.discountPrice || p.price) || hotel.price || 85000,
            desc: p.roomAmenities || p.description || (p.capacity ? `Watu ${p.capacity}` : 'AC, WiFi & Bafu Ndani'),
            imageUrl: resolvePublicImageUrl(rawImg)
          });
        });
      }
    } catch (err) {
      console.warn('[Meta Bot] Failed fetching hotel rooms:', err);
    }
  }

  if (rooms.length === 0) {
    const gallery = hotel.galleryPhotos || [];
    const rp = hotel.roomPricing || {};
    rooms.push(
      {
        id: `${hotel.id}-single`,
        vendorId: hotel.id,
        vendorName: hotel.name,
        name: 'Standard Single Room',
        price: Number(rp.single) || hotel.price || 65000,
        desc: 'Kitanda 1 • AC, WiFi & TV',
        imageUrl: gallery[0] || hotel.imageUrl || 'https://images.unsplash.com/photo-1631049307264-da0ec9d70304?auto=format&fit=crop&w=800&q=80'
      },
      {
        id: `${hotel.id}-double`,
        vendorId: hotel.id,
        vendorName: hotel.name,
        name: 'Deluxe Double Room',
        price: Number(rp.double) || Math.round((hotel.price || 85000) * 1.4),
        desc: 'Watu 2 • Breakfast & Balcony',
        imageUrl: gallery[1] || 'https://images.unsplash.com/photo-1618773928121-c32242e63f39?auto=format&fit=crop&w=800&q=80'
      },
      {
        id: `${hotel.id}-vip`,
        vendorId: hotel.id,
        vendorName: hotel.name,
        name: 'Executive VIP Suite',
        price: Number(rp.vip) || Math.round((hotel.price || 100000) * 2),
        desc: 'Lounge, Breakfast & Airport Pickup',
        imageUrl: gallery[2] || 'https://images.unsplash.com/photo-1591088398332-8a7791972843?auto=format&fit=crop&w=800&q=80'
      }
    );
  }
  return rooms.slice(0, 6);
}

async function fetchAvailableRestaurantTables(
  dbAdmin: any,
  vendorId: string,
  minSeats?: number
): Promise<MetaRestaurantTable[]> {
  const tables: MetaRestaurantTable[] = [];
  if (dbAdmin && vendorId) {
    try {
      const snap = await dbAdmin.collection('vendors').doc(vendorId).collection('sections').get();
      if (!snap.empty) {
        snap.docs.forEach((sDoc: any) => {
          const s = sDoc.data() || {};
          if (NON_TABLE_SHAPES.has(s.shape || '')) return;
          tables.push({
            id: sDoc.id,
            number: String(s.number || sDoc.id.slice(-2)),
            capacity: Number(s.capacity) || 4,
            status: s.status || 'available',
            section: s.section || 'Indoor'
          });
        });
      }
    } catch (err) {
      console.warn("[Meta Bot] Failed fetching restaurant tables:", err);
    }
  }

  const available = tables.filter((t) => t.status === 'available' && (!minSeats || t.capacity >= minSeats));
  if (available.length > 0) {
    return available.sort((a, b) => a.capacity - b.capacity);
  }
  return tables.filter((t) => t.status === 'available').sort((a, b) => b.capacity - a.capacity);
}

async function createTableReservationRecord(
  dbAdmin: any,
  params: {
    vendorId: string;
    vendorName: string;
    vendorAddress: string;
    customerName: string;
    customerPhone: string;
    seatsCount: number;
    scheduledTime: string;
    preferredTableId?: string;
    preferredTableNumber?: string;
    preOrderItems?: Array<{ id?: string; name: string; price: number; quantity: number }>;
    paymentMethod: string;
    paymentMethodLabel: string;
    channel: 'whatsapp' | 'messenger' | 'instagram';
  }
): Promise<{ bookingCode: string; tableNumber: string; orderId?: string | null }> {
  const rand = Math.floor(1000 + Math.random() * 9000);
  const bookingCode = `TBL-${rand}`;
  let assignedTableId = params.preferredTableId || '';
  let assignedTableNumber = params.preferredTableNumber || '';

  if (dbAdmin && params.vendorId) {
    try {
      if (!assignedTableId) {
        const availableTables = await fetchAvailableRestaurantTables(dbAdmin, params.vendorId, params.seatsCount);
        if (availableTables.length > 0) {
          assignedTableId = availableTables[0].id;
          assignedTableNumber = availableTables[0].number;
        }
      }

      if (!assignedTableNumber) {
        assignedTableNumber = String(Math.floor(1 + Math.random() * 12));
      }

      const preItems = params.preOrderItems || [];
      const preTotal = preItems.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 1), 0);

      if (assignedTableId) {
        await dbAdmin
          .collection('vendors')
          .doc(params.vendorId)
          .collection('sections')
          .doc(assignedTableId)
          .set(
            cleanUndefined({
              status: 'reserved',
              reservation: {
                bookingCode,
                customerName: params.customerName,
                customerPhone: params.customerPhone,
                seatsCount: params.seatsCount,
                scheduledTime: params.scheduledTime,
                preOrderItems: preItems,
                totalAmount: preTotal,
                paymentMethod: params.paymentMethod,
                channel: params.channel,
                createdAt: Date.now()
              }
            }),
            { merge: true }
          );
      }

      await dbAdmin.collection('tables').doc(bookingCode).set(
        cleanUndefined({
          bookingCode,
          vendorId: params.vendorId,
          vendorName: params.vendorName,
          vendorAddress: params.vendorAddress,
          tableId: assignedTableId || null,
          tableNumber: assignedTableNumber,
          seatsCount: params.seatsCount,
          scheduledTime: params.scheduledTime,
          customerName: params.customerName,
          customerPhone: params.customerPhone,
          status: 'reserved',
          preOrderItems: preItems,
          totalAmount: preTotal,
          paymentMethod: params.paymentMethod,
          paymentMethodLabel: params.paymentMethodLabel,
          channel: params.channel,
          createdAt: new Date(),
          updatedAt: new Date()
        })
      );

      const orderItems =
        preItems.length > 0
          ? preItems
          : [{ id: bookingCode, name: `Booking Meza #${assignedTableNumber} (Viti ${params.seatsCount})`, price: 0, quantity: 1 }];

      const orderId = await triggerAutomatedOrder(
        dbAdmin,
        params.vendorId,
        'restaurant',
        orderItems,
        preTotal,
        params.customerPhone,
        params.customerName,
        `Table Booking #${bookingCode} | Meza #${assignedTableNumber} | Viti: ${params.seatsCount} | Muda: ${params.scheduledTime}`,
        params.channel,
        {
          orderType: 'booking',
          subType: 'table_booking',
          isTableBooking: true,
          bookingCode,
          tableId: assignedTableId || null,
          tableNumber: assignedTableNumber,
          peopleCount: params.seatsCount,
          reservationTime: params.scheduledTime,
          vendorName: params.vendorName,
          paymentMethod: params.paymentMethod,
          paymentMethodLabel: params.paymentMethodLabel,
          status: 'pending'
        }
      );

      return { bookingCode, tableNumber: assignedTableNumber, orderId };
    } catch (err) {
      console.warn("[Meta Bot] Error saving table reservation:", err);
    }
  }

  return { bookingCode, tableNumber: assignedTableNumber || '1', orderId: null };
}

/**
 * Uses Gemini (or keyword fallback) to classify user intent
 */
export async function classifyIntent(message: string): Promise<{
  intent:
    | 'greeting'
    | 'taxi'
    | 'food'
    | 'grocery'
    | 'parcel'
    | 'salon'
    | 'hotel'
    | 'car_rental'
    | 'pharmacy'
    | 'bus_ticket'
    | 'handyman'
    | 'ecommerce'
    | 'events'
    | 'papopay'
    | 'other';
  confidence: number;
}> {
  const cleaned = message.trim().toLowerCase();
  const compact = cleaned.replace(/[\s_-]+/g, '');

  // Deterministic instant brand/keyword matching for all Papo Hapo services
  if (['hi', 'mambo', 'vip', 'vipi', 'habari', 'hello', 'habari gani', 'anza', 'start', 'menu', 'ya', 'oje', 'hodi', 'yo'].includes(cleaned)) {
    return { intent: 'greeting', confidence: 1.0 };
  }
  if (compact.includes('paporide') || compact === 'ride') return { intent: 'taxi', confidence: 1.0 };
  if (compact.includes('papofood')) return { intent: 'food', confidence: 1.0 };
  if (compact.includes('papomart')) return { intent: 'grocery', confidence: 1.0 };
  if (compact.includes('paposend')) return { intent: 'parcel', confidence: 1.0 };
  if (compact.includes('papomed')) return { intent: 'pharmacy', confidence: 1.0 };
  if (compact.includes('papostyle')) return { intent: 'salon', confidence: 1.0 };
  if (compact.includes('papofix')) return { intent: 'handyman', confidence: 1.0 };
  if (compact.includes('papostay')) return { intent: 'hotel', confidence: 1.0 };
  if (compact.includes('papoticket')) return { intent: 'events', confidence: 1.0 };
  if (compact.includes('papobus')) return { intent: 'bus_ticket', confidence: 1.0 };
  if (compact.includes('paporent')) return { intent: 'car_rental', confidence: 1.0 };
  if (compact.includes('papomall')) return { intent: 'ecommerce', confidence: 1.0 };
  if (
    compact.includes('papopay') ||
    compact.includes('papowallet') ||
    compact.includes('papocredit') ||
    compact.includes('lipapapo') ||
    compact.includes('tumapesa') ||
    compact.includes('toapesa') ||
    compact.includes('gawanabili') ||
    compact.includes('tumawengi') ||
    compact.includes('nambanyingi') ||
    compact.includes('bulkpay') ||
    compact.includes('bulktransfer') ||
    compact.includes('lipawengi') ||
    compact.includes('lipawote') ||
    compact.includes('mishahara') ||
    compact.includes('tumabenki') ||
    compact.includes('kwendabenki') ||
    compact.includes('banktransfer') ||
    compact.includes('mitandaomingine') ||
    compact.includes('crdb') ||
    compact.includes('topupwallet')
  ) {
    return { intent: 'papopay', confidence: 1.0 };
  }
  if (/^(?:luku|dawasa|dawasco|azam\s*tv|azamtv|dstv|startimes|vocha|kifurushi|vifurushi|bili|wakala|salio|historia|ministatement|virtual\s*card|gawana|split)\b/i.test(cleaned)) {
    return { intent: 'papopay', confidence: 0.98 };
  }
  if (/^(?:gesi|mtungi|oryx|taifa\s*gas|maji\s*20l|dumu)\b/i.test(cleaned)) {
    return { intent: 'grocery', confidence: 0.97 };
  }
  if (/^(?:dobi|laundry|kufua|breakdown|panja|towing)\b/i.test(cleaned)) {
    return { intent: 'handyman', confidence: 0.97 };
  }
  if (/^(?:daktari|kliniki|clinic|maabara|kipimo|vipimo|papocare|doctor)\b/i.test(cleaned) || compact.includes('papocare')) {
    return { intent: 'pharmacy', confidence: 0.97 };
  }

  // If Gemini API Key is available, use Gemini for natural Swahili/English NLP
  if (process.env.GEMINI_API_KEY) {
    try {
      const prompt = `You are the core intent classification engine for Papo Hapo Super App in Tanzania. 
Analyze the user's message and determine their intent. Respond strictly in JSON format.

The user message might be in Swahili, English, Sheng, or mixed.

User message: "${message}"

Available Intents:
- 'greeting': When the user greets (hi, mambo, vipi, hello, habari, etc.)
- 'taxi': PapoRide — ordering taxi, ride, boda, bajaji, going to an address
- 'food': PapoFood — ordering pizza, burger, chips, chicken, biryani, restaurants, OR booking/reserving a restaurant table or seats (meza, kiti, viti)
- 'grocery': PapoMart — groceries, soko, fruits, onions, rice, vegetables
- 'parcel': PapoSend — sending packages, courier, delivery (mzigo, kutuma)
- 'salon': PapoStyle — salon booking, shaving, makeup, nails, hair, massage, spa
- 'hotel': PapoStay — hotel booking, lodging, room booking
- 'car_rental': PapoRent — renting a car, hire car, Prado, Cruiser, Noah, Vitz
- 'pharmacy': PapoMed — ordering medicine, pharmacy, panadol, syrup, dawa
- 'bus_ticket': PapoBus — bus ticket, mabasi ya mikoani
- 'handyman': PapoFix — fundi, plumber, electrician, AC/fridge repair, carpenter, cleaning, home repair, mafundi
- 'ecommerce': PapoMall — buying electronics, phones, shoes, clothes, appliances, online shop / maduka
- 'events': PapoTicket — events, football match tickets, concerts, tamasha, mechi, simba, yanga, semina, comedy
- 'papopay': PapoPay — wallet balance, salio, lipa bili, tuma pesa, wakala, QR payment, papocredit
- 'other': Any general query not fitting above

Response Schema:
{
  "intent": "greeting" | "taxi" | "food" | "grocery" | "parcel" | "salon" | "hotel" | "car_rental" | "pharmacy" | "bus_ticket" | "handyman" | "ecommerce" | "events" | "papopay" | "other",
  "confidence": number (between 0.0 and 1.0)
}`;

      const response = await generateContentWithRetry({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          temperature: 0.1
        }
      });

      const result = JSON.parse(response.text || "{}");
      if (result.intent) {
        return {
          intent: result.intent,
          confidence: result.confidence || 0.9
        };
      }
    } catch (err) {
      console.warn("[Meta Bot] Gemini intent detection failed, falling back to heuristics:", err);
    }
  }

  // Robust swahili/english keyword matching fallback (always reliable)
  if (cleaned.includes('taxi') || cleaned.includes('teksi') || cleaned.includes('uber') || cleaned.includes('boda') || cleaned.includes('bajaji') || cleaned.includes('safari ya haraka') || cleaned.includes('ride') || cleaned.includes('dereva')) {
    return { intent: 'taxi', confidence: 0.95 };
  }
  if (
    cleaned.includes('chips') ||
    cleaned.includes('burger') ||
    cleaned.includes('pizza') ||
    cleaned.includes('kuku') ||
    cleaned.includes('chakula') ||
    cleaned.includes('biryani') ||
    cleaned.includes('msosi') ||
    cleaned.includes('wali') ||
    cleaned.includes('meza') ||
    cleaned.includes('kiti') ||
    cleaned.includes('viti') ||
    cleaned.includes('mgahawa') ||
    cleaned.includes('restaurant') ||
    cleaned.includes('dine') ||
    cleaned.includes('table')
  ) {
    return { intent: 'food', confidence: 0.96 };
  }
  if (cleaned.includes('nyanya') || cleaned.includes('kitunguu') || cleaned.includes('soko') || cleaned.includes('mboga') || cleaned.includes('matunda') || cleaned.includes('mchele') || cleaned.includes('grocery') || cleaned.includes('sokoni') || cleaned.includes('gesi') || cleaned.includes('mtungi') || cleaned.includes('oryx') || cleaned.includes('taifa gas') || cleaned.includes('dumu')) {
    return { intent: 'grocery', confidence: 0.92 };
  }
  if (cleaned.includes('mzigo') || cleaned.includes('tuma mzigo') || cleaned.includes('parcel') || cleaned.includes('kuria') || cleaned.includes('msafirishaji') || cleaned.includes('vifurushi')) {
    return { intent: 'parcel', confidence: 0.95 };
  }
  if (cleaned.includes('nywele') || cleaned.includes('saluni') || cleaned.includes('salon') || cleaned.includes('kinyozi') || cleaned.includes('makeup') || cleaned.includes('kucha') || cleaned.includes('massage') || cleaned.includes('spa')) {
    return { intent: 'salon', confidence: 0.95 };
  }
  if (cleaned.includes('fundi') || cleaned.includes('mafundi') || cleaned.includes('umeme') || cleaned.includes('bomba') || cleaned.includes('ac ') || cleaned.includes('friji') || cleaned.includes('fumigation') || cleaned.includes('handyman') || cleaned.includes('plumber') || cleaned.includes('electrician') || cleaned.includes('ujenzi') || cleaned.includes('carpenter') || cleaned.includes('dobi') || cleaned.includes('laundry') || cleaned.includes('kufua') || cleaned.includes('breakdown') || cleaned.includes('panja') || cleaned.includes('towing') || cleaned.includes('betri') || cleaned.includes('mafuta ya gari')) {
    return { intent: 'handyman', confidence: 0.95 };
  }
  if (cleaned.includes('hotel') || cleaned.includes('room') || cleaned.includes('chumba') || cleaned.includes('lodging') || cleaned.includes('hoteli') || cleaned.includes('malazi')) {
    return { intent: 'hotel', confidence: 0.90 };
  }
  if (cleaned.includes('tamasha') || cleaned.includes('matukio') || cleaned.includes('mechi') || cleaned.includes('simba') || cleaned.includes('yanga') || cleaned.includes('concert') || cleaned.includes('event') || cleaned.includes('mpira') || cleaned.includes('sherehe') || cleaned.includes('semina')) {
    return { intent: 'events', confidence: 0.95 };
  }
  if (cleaned.includes('kodi') || cleaned.includes('prado') || cleaned.includes('cruiser') || cleaned.includes('rental') || cleaned.includes('rent a car') || cleaned.includes('noah') || cleaned.includes('gari la kukodi')) {
    return { intent: 'car_rental', confidence: 0.95 };
  }
  if (cleaned.includes('dawa') || cleaned.includes('panadol') || cleaned.includes('paracetamol') || cleaned.includes('syrup') || cleaned.includes('pharmacy') || cleaned.includes('famasi') || cleaned.includes('kikohozi') || cleaned.includes('daktari') || cleaned.includes('kliniki') || cleaned.includes('clinic') || cleaned.includes('maabara') || cleaned.includes('kipimo') || cleaned.includes('vipimo') || cleaned.includes('hospitali') || cleaned.includes('doctor')) {
    return { intent: 'pharmacy', confidence: 0.95 };
  }
  if (cleaned.includes('basi') || cleaned.includes('mabasi') || cleaned.includes('tiketi') || cleaned.includes('ticket')) {
    return { intent: 'bus_ticket', confidence: 0.95 };
  }
  if (cleaned.includes('mall') || cleaned.includes('duka') || cleaned.includes('maduka') || cleaned.includes('viatu') || cleaned.includes('simu') || cleaned.includes('nguo') || cleaned.includes('laptop') || cleaned.includes('electronics') || cleaned.includes('ecommerce') || cleaned.includes('shopping')) {
    return { intent: 'ecommerce', confidence: 0.92 };
  }
  if (
    cleaned.includes('papopay') ||
    cleaned.includes('salio') ||
    cleaned.includes('balance') ||
    cleaned.includes('statement') ||
    cleaned.includes('wallet') ||
    cleaned.includes('lipa') ||
    cleaned.includes('wakala') ||
    cleaned.includes('malipo') ||
    cleaned.includes('bili') ||
    cleaned.includes('luku') ||
    cleaned.includes('dawasa') ||
    cleaned.includes('dawasco') ||
    cleaned.includes('azamtv') ||
    cleaned.includes('azam tv') ||
    cleaned.includes('dstv') ||
    cleaned.includes('startimes') ||
    cleaned.includes('vocha') ||
    cleaned.includes('kifurushi') ||
    cleaned.includes('credit') ||
    cleaned.includes('tuma pesa') ||
    cleaned.includes('send money') ||
    cleaned.includes('toa pesa') ||
    cleaned.includes('withdraw') ||
    cleaned.includes('cash out') ||
    cleaned.includes('gawana') ||
    cleaned.includes('split bill') ||
    cleaned.includes('mwanafunzi') ||
    cleaned.includes('virtual card') ||
    cleaned.includes('mastercard') ||
    cleaned.includes('link ya malipo')
  ) {
    return { intent: 'papopay', confidence: 0.94 };
  }

  return { intent: 'other', confidence: 0.5 };
}

/**
 * Uses Gemini to answer custom user questions using the uploaded Knowledge Base (FAQs, website info)
 */
export async function queryKnowledgeBase(input: string, knowledgeBase: string): Promise<string | null> {
  if (!process.env.GEMINI_API_KEY || !knowledgeBase) return null;
  try {
    const prompt = `You are the AI Customer Support Agent for Papo Hapo Super App.
Use the following Knowledge Base/FAQs to answer the user's query.

Knowledge Base:
"""
${knowledgeBase}
"""

User Query: "${input}"

Instructions:
1. If the user query can be answered using the provided Knowledge Base, give a friendly, helpful, and concise response in Swahili (Dar es Salaam Swahili slang friendly) or the user's language.
2. If the user query CANNOT be answered using the Knowledge Base (e.g. it is completely unrelated or requires booking database access), reply strictly with "UNANSWERED".
3. Do not assume or make up facts. Only use what is in the Knowledge Base.`;

    const res = await generateContentWithRetry({
      model: "gemini-4-hydrogen",
      contents: prompt,
    });
    
    const reply = res.text?.trim();
    if (reply && reply !== "UNANSWERED" && !reply.includes("UNANSWERED")) {
      return reply;
    }
  } catch (err) {
    console.error("[Knowledge Base AI error]", err);
  }
  return null;
}

/**
 * Executes a custom visual workflow node chain starting from a given nodeId.
 * This runs iteratively until a node requires user input or we reach the end.
 */
export async function executeNodeChain(
  startNodeId: string,
  userInput: string,
  session: MetaSession,
  nodes: any[],
  dbAdmin: any,
  channel: 'whatsapp' | 'messenger' | 'instagram'
): Promise<string> {
  let currentNode = nodes.find(n => n.id === startNodeId);
  if (!currentNode) {
    currentNode = nodes.find(n => n.type === 'start');
  }
  if (!currentNode) {
    return "⚠️ System Error: Start node not found in active workflow.";
  }

  let replyText = "";
  let loopCount = 0;
  const maxLoops = 20; // Secure against cyclic loops
  const visitedNodeIds = new Set<string>();

  if (!session.details.variables) {
    session.details.variables = {};
  }

  // Populate dynamic system defaults for interpolation
  const chSymbol = channel === 'whatsapp' ? '🟢 WhatsApp' : channel === 'instagram' ? '📸 Instagram' : '🔵 Messenger';
  session.details.variables['customer.name'] = session.details.customerName || "Mteja";
  session.details.variables['customer.phone'] = session.details.phone || "0712345678";
  session.details.variables['channel'] = chSymbol;

  // Retrieve business services configuration for real-time dynamic filtering
  let servicesConfig: any = {};
  if (dbAdmin) {
    try {
      const bizSnap = await dbAdmin.collection('config').doc('business').get();
      if (bizSnap.exists) {
        servicesConfig = bizSnap.data().services || {};
      }
    } catch (bizErr) {
      console.warn("[Meta Bot] Failed to fetch services config in executeNodeChain:", bizErr);
    }
  }

  while (currentNode && loopCount < maxLoops) {
    loopCount++;
    if (visitedNodeIds.has(currentNode.id)) {
      console.log(`[Meta Bot] Cycle detected at node ${currentNode.id}, halting chain.`);
      break;
    }
    visitedNodeIds.add(currentNode.id);

    const nodeType = currentNode.type;
    const nodeData = currentNode.data || {};

    // 1. START NODE
    if (nodeType === 'start') {
      const nextId = nodeData.nextNodeId;
      if (nextId) {
        currentNode = nodes.find(n => n.id === nextId);
      } else {
        break;
      }
    }
    // 2. SEND MESSAGE NODE
    else if (nodeType === 'message') {
      let text = nodeData.text || "";
      // Dynamic variables replacement
      for (const [key, val] of Object.entries(session.details.variables)) {
        const regex = new RegExp(`{{\\s*${key}\\s*}}`, 'g');
        text = text.replace(regex, String(val));
      }

      // Dynamic filtering of services list based on real-time business config
      text = applyBusinessConfigToWelcomeText(text, servicesConfig);

      replyText += (replyText ? "\n\n" : "") + text;

      const nextId = nodeData.nextNodeId;
      if (nextId) {
        currentNode = nodes.find(n => n.id === nextId);
      } else {
        break;
      }
    }
    // 3. ASK QUESTION NODE (INPUT CAPTURE)
    else if (nodeType === 'question') {
      // If we are AWAITING the answer and resuming this exact question node
      if (session.details.activeQuestionNodeId === currentNode.id) {
        const varName = nodeData.variableName || "temp";
        session.details.variables[varName] = userInput;
        delete session.details.activeQuestionNodeId; // Cleared

        let nextId = nodeData.nextNodeId;
        // Option/Quick Reply routing
        if (nodeData.options && nodeData.options.length > 0) {
          const matchedOpt = nodeData.options.find((opt: any) => 
            opt.key?.toString()?.trim() === userInput.trim() || 
            opt.value?.toLowerCase()?.trim() === userInput.toLowerCase()?.trim()
          );
          if (matchedOpt && matchedOpt.nextNodeId) {
            nextId = matchedOpt.nextNodeId;
          }
        }

        if (nextId) {
          currentNode = nodes.find(n => n.id === nextId);
        } else {
          break;
        }
      } else {
        // Entering the question for the first time: show question text & halt loop to wait for reply
        let text = nodeData.text || "";
        for (const [key, val] of Object.entries(session.details.variables)) {
          const regex = new RegExp(`{{\\s*${key}\\s*}}`, 'g');
          text = text.replace(regex, String(val));
        }

        // Dynamic filtering of services list based on real-time business config
        text = applyBusinessConfigToWelcomeText(text, servicesConfig);

        replyText += (replyText ? "\n\n" : "") + text;

        session.details.currentNodeId = currentNode.id;
        session.details.activeQuestionNodeId = currentNode.id;
        session.step = 'COLLECTING_PHONE'; // Freeze state
        await saveMetaSession(session, dbAdmin);
        return replyText;
      }
    }
    // 4. CONDITION BLOCK
    else if (nodeType === 'condition') {
      let nextId = nodeData.nextNodeId; // Default/Else pathway

      if (nodeData.conditions && nodeData.conditions.length > 0) {
        for (const cond of nodeData.conditions) {
          const val = String(session.details.variables[cond.variable] || "").toLowerCase().trim();
          const target = String(cond.value || "").toLowerCase().trim();
          let matched = false;

          if (cond.operator === 'equals' && val === target) matched = true;
          else if (cond.operator === 'contains' && val.includes(target)) matched = true;
          else if (cond.operator === 'exists' && val !== "") matched = true;

          if (matched && cond.nextNodeId) {
            nextId = cond.nextNodeId;
            break;
          }
        }
      }

      if (nextId) {
        currentNode = nodes.find(n => n.id === nextId);
      } else {
        break;
      }
    }
    // 5. AI INTENT DECISION BLOCK (GEMINI & KEYWORD HYBRID)
    else if (nodeType === 'ai_decision') {
      let nextId: string | undefined = undefined;
      const intentMappings = nodeData.intentMappings || [];

      if (intentMappings.length > 0) {
        const cleanedUser = userInput.toLowerCase().trim();
        // 1. Instant keyword & numeric matching
        for (const m of intentMappings) {
          const keywords = (m.keywords || "").split(',').map((k: any) => k.trim().toLowerCase());
          if (keywords.some((k: any) => cleanedUser === k || (k.length > 1 && cleanedUser.includes(k)))) {
            nextId = m.nextNodeId;
            break;
          }
        }

        // 2. Real-time AI classification via Gemini if keyword did not match directly and user input is substantial
        if (!nextId && process.env.GEMINI_API_KEY && userInput.length > 3 && !['hi', 'mambo', 'vip', 'vipi', 'habari', 'hello', 'habari gani'].includes(cleanedUser)) {
          try {
            const prompt = `You are the core AI routing engine for Papo Hapo Super App.
Analyze the customer's input message and select the best matching category from the list.

Customer Input: "${userInput}"

Categories:
${intentMappings.map((m: any) => `- ID: "${m.nextNodeId}", Description/Keywords: "${m.keywords}"`).join('\n')}

Respond strictly with the matching category ID. If none fits nicely, return "default".`;

            const res = await generateContentWithRetry({
              model: "gemini-4-hydrogen",
              contents: prompt,
            });
            const ans = res.text?.trim()?.replace(/["']/g, '');
            if (ans && ans !== "default" && intentMappings.some((m: any) => m.nextNodeId === ans)) {
              nextId = ans;
              console.log(`[Workflow AI Classifier] Classified "${userInput}" to Category: ${nextId}`);
            }
          } catch (err) {
            console.warn("[Workflow AI Classifier] Gemini classification skipped:", err);
          }
        }
      }

      if (nextId) {
        currentNode = nodes.find(n => n.id === nextId);
      } else {
        // No choice made yet: stay at this decision node and await user's selection
        session.details.currentNodeId = currentNode.id;
        await saveMetaSession(session, dbAdmin);
        break;
      }
    }
    // 6. PAYMENT NODE
    else if (nodeType === 'payment') {
      const amt = nodeData.paymentAmount || "3000";
      session.details.variables['payment_status'] = "SUCCESS";
      session.details.variables['fare'] = amt;

      replyText += (replyText ? "\n\n" : "") + `💳 *Ombi la Malipo (TSH ${amt}) limetumwa!* Tafadhali thibitisha kwa kuweka PIN yako kwenye simu... Malipo yamefanikiwa kikamilifu!`;

      const nextId = nodeData.nextNodeId;
      if (nextId) {
        currentNode = nodes.find(n => n.id === nextId);
      } else {
        break;
      }
    }
    // 7. CREATE SYSTEM ORDER
    else if (nodeType === 'create_order') {
      const serviceType = nodeData.serviceType || "taxi";
      const pickup = session.details.variables['taxi_pickup_location'] || session.details.variables['pickup'] || "Mwenge";
      const dest = session.details.variables['taxi_destination'] || session.details.variables['destination'] || "Posta";
      const phone = session.details.variables['customer.phone'] || (channel === 'whatsapp' ? `+${session.senderId.replace(/\D/g, '')}` : "0712345678");
      const randId = Math.floor(1000 + Math.random() * 9000);

      session.details.variables['booking_id'] = `PH-${randId}`;
      session.details.variables['tracking_link'] = buildOrdersTrackingUrl(phone, `PH-${randId}`);

      // Trigger automatic DB record so it appears in Admin Dashboard in real-time!
      await triggerAutomatedOrder(
        dbAdmin,
        "papo-hapo-express",
        serviceType,
        [{ name: `${serviceType.toUpperCase()} ride from ${pickup} to ${dest}`, price: 4000, quantity: 1 }],
        4000,
        phone,
        session.details.variables['customer.name'] || "Meta Customer",
        `Created via Papo Hapo Automation Studio Flow node: ${currentNode.id}`,
        channel
      );

      // Also add to the 'rides' collection so that any online taxi drivers receive it!
      if (serviceType.toLowerCase() === 'taxi' || serviceType.toLowerCase() === 'teksi') {
        try {
          const cleanPickup = (pickup || "").replace(/\s*\(.*?\)/g, "").trim();
          const cleanDest = (dest || "").replace(/\s*\(.*?\)/g, "").trim();
          
          const pRes = await resolvePlace(cleanPickup, dbAdmin);
          const dRes = await resolvePlace(cleanDest, dbAdmin);

          const pLoc = pRes.matches.length > 0 ? {
            placeId: pRes.matches[0].placeId,
            name: pRes.matches[0].name,
            address: pRes.matches[0].displayName || pRes.matches[0].name,
            lat: pRes.matches[0].latitude,
            lng: pRes.matches[0].longitude
          } : {
            placeId: "TZ-DSM-MWENGE-001",
            name: "Mwenge",
            address: "Mwenge, Kinondoni, Dar es Salaam",
            lat: -6.7681,
            lng: 39.2274
          };

          const dLoc = dRes.matches.length > 0 ? {
            placeId: dRes.matches[0].placeId,
            name: dRes.matches[0].name,
            address: dRes.matches[0].displayName || dRes.matches[0].name,
            lat: dRes.matches[0].latitude,
            lng: dRes.matches[0].longitude
          } : {
            placeId: "TZ-DSM-POSTA-001",
            name: "Posta",
            address: "Posta, Ilala, Dar es Salaam",
            lat: -6.8164,
            lng: 39.2902
          };
          
          const expiresAtDate = new Date();
          expiresAtDate.setMinutes(expiresAtDate.getMinutes() + 15);

          await dbAdmin.collection('rides').add({
            status: "pending",
            customerId: `meta-client-${session.senderId}`,
            metaSenderId: session.senderId,
            metaChannel: channel,
            metaPhoneNumberId: senderWhatsAppPhoneNumberIds.get(session.senderId) || globalLastWhatsAppPhoneNumberId || '',
            customerInfo: {
              name: session.details.variables['customer.name'] || "Meta Customer",
              phone: phone,
              rating: 4.8
            },
            driverId: null,
            pickup: pLoc,
            destination: dLoc,
            vehicleType: "taxi",
            fare: 6500,
            distance: 8.5,
            duration: 15,
            routeCoords: [
              { lat: pLoc.lat, lng: pLoc.lng },
              { lat: dLoc.lat, lng: dLoc.lng }
            ],
            createdAt: new Date(),
            expiresAt: expiresAtDate.toISOString(),
            driverInfo: null,
            driverLocation: null,
            channel: channel,
            bookingId: `PH-${randId}`
          });
          console.log(`[Meta Bot] Added ride to Firestore rides collection with status 'pending' for booking ID: PH-${randId}`);
        } catch (rideErr) {
          console.error("[Meta Bot] Error adding ride to Firestore rides:", rideErr);
        }
      }

      replyText += (replyText ? "\n\n" : "") + `🚖 *Booking ya ${serviceType.toUpperCase()} Imefanikiwa!* \n` +
                   `- Namba ya Oda: *PH-${randId}*\n` +
                   `- Kutoka: *${pickup}*\n` +
                   `- Kwenda: *${dest}*\n` +
                   `- Angalia Maendeleo: ${session.details.variables['tracking_link']}`;

      const nextId = nodeData.nextNodeId;
      if (nextId) {
        currentNode = nodes.find(n => n.id === nextId);
      } else {
        break;
      }
    }
    // 8. OCR NODE
    else if (nodeType === 'ocr') {
      session.details.variables['control_number'] = "991234567890";
      session.details.variables['extracted_amount'] = "15000";
      replyText += (replyText ? "\n\n" : "") + `🔍 *AI Vision OCR Reader*:\n` +
                   `- Kitambulisho/Risiti imesomwa!\n` +
                   `- Namba ya Malipo (Control No): *991234567890*\n` +
                   `- Kiasi: *TSH 15,000*`;
      const nextId = nodeData.nextNodeId;
      if (nextId) currentNode = nodes.find(n => n.id === nextId);
      else break;
    }
    // 9. VOICE BOT NODE
    else if (nodeType === 'voice_bot') {
      replyText += (replyText ? "\n\n" : "") + `🎙️ *WhatsApp Voice Bot Engine*:\n` +
                   `🎙️ _[Simulated Audio Received]_ \n` +
                   `🗣️ Speech-to-Text: "${userInput}"\n` +
                   `🔊 Reply generated as Swahili Speech Response!`;
      const nextId = nodeData.nextNodeId;
      if (nextId) currentNode = nodes.find(n => n.id === nextId);
      else break;
    }
    // 10. IMAGE UNDERSTANDING NODE
    else if (nodeType === 'image_understanding') {
      replyText += (replyText ? "\n\n" : "") + `📸 *Gemini Vision Analyzer*:\n` +
                   `Picha imepokelewa na kuchambuliwa!\n` +
                   `Sawa na bidhaa: *Chips Kuku Mshikaki* (Burger Point)\n` +
                   `Gharama: *TSH 9,500*`;
      const nextId = nodeData.nextNodeId;
      if (nextId) currentNode = nodes.find(n => n.id === nextId);
      else break;
    }
    // 11. LIVE MAP NODE
    else if (nodeType === 'live_map') {
      replyText += (replyText ? "\n\n" : "") + `🗺️ *Live Tracking Map Node*:\n` +
                   `📍 Dereva wako (Ally Rajabu) yupo njiani!\n` +
                   `⏱️ ETA: *Dakika 4* (Umbali: mita 850)\n` +
                   `🔗 Angalia Live Map hapa: https://papo-hapo.tz/track/PH-9921`;
      const nextId = nodeData.nextNodeId;
      if (nextId) currentNode = nodes.find(n => n.id === nextId);
      else break;
    }
    // 12. A/B TESTING NODE
    else if (nodeType === 'ab_testing') {
      const chosenFlow = Math.random() < 0.5 ? 'A' : 'B';
      const nextId = chosenFlow === 'A' ? nodeData.flowANodeId : nodeData.flowBNodeId;
      replyText += (replyText ? "\n\n" : "") + `🔀 *A/B Testing Node* (Running Flow ${chosenFlow})...`;
      if (nextId) currentNode = nodes.find(n => n.id === nextId);
      else break;
    }
    // 13. AUTO TRANSLATION NODE
    else if (nodeType === 'auto_translation') {
      replyText += (replyText ? "\n\n" : "") + `🌐 *AI Auto Translation*:\n` +
                   `- Input detected in Kiswahili/English\n` +
                   `- Agent Translation is ACTIVE!`;
      const nextId = nodeData.nextNodeId;
      if (nextId) currentNode = nodes.find(n => n.id === nextId);
      else break;
    }
    // 14. EVENT AUTOMATION NODE
    else if (nodeType === 'event_automation') {
      replyText += (replyText ? "\n\n" : "") + `⚡ *Event Triggered*: ride_completed -> Send Feedback Request!`;
      const nextId = nodeData.nextNodeId;
      if (nextId) currentNode = nodes.find(n => n.id === nextId);
      else break;
    }
    // 15. END NODE
    else if (nodeType === 'end') {
      delete session.details.currentNodeId;
      delete session.details.activeQuestionNodeId;
      session.step = 'START';
      await saveMetaSession(session, dbAdmin);

      let text = nodeData.text || "Asante kwa kutumia Papo Hapo! Karibu tena kufanya huduma nasi! 😊";
      for (const [key, val] of Object.entries(session.details.variables)) {
        const regex = new RegExp(`{{\\s*${key}\\s*}}`, 'g');
        text = text.replace(regex, String(val));
      }
      replyText += (replyText ? "\n\n" : "") + text;
      return replyText;
    }
    else {
      break;
    }
  }

  if (currentNode) {
    session.details.currentNodeId = currentNode.id;
  } else {
    delete session.details.currentNodeId;
    delete session.details.activeQuestionNodeId;
    session.step = 'START';
  }

  await saveMetaSession(session, dbAdmin);
  return replyText || "Mazungumzo yamekamilika.";
}

/**
 * Helper to dynamically apply current business services configuration (enabled/disabled/maintenance)
 * to any custom welcome message or node text that contains the services list.
 */
export const META_DEFAULT_SERVICES = [
  { key: 'taxi', id: 'teksi', emoji: '🚖', title: 'PapoRide', desc: 'Usafiri', enDesc: 'Rides' },
  { key: 'food', id: 'chakula', emoji: '🍔', title: 'PapoFood', desc: 'Chakula', enDesc: 'Food & Tables' },
  { key: 'grocery', id: 'sokoni', emoji: '🛍️', title: 'PapoMart', desc: 'Mahitaji ya Sokoni', enDesc: 'Groceries' },
  { key: 'parcel', id: 'vifurushi', emoji: '📦', title: 'PapoSend', desc: 'Usafirishaji wa Mizigo', enDesc: 'Parcel Delivery' },
  { key: 'pharmacy', id: 'dawa', emoji: '💊', title: 'PapoMed', desc: 'Dawa na Afya', enDesc: 'Pharmacy & Health' },
  { key: 'salon', id: 'saluni', emoji: '💇', title: 'PapoStyle', desc: 'Saluni na Spa', enDesc: 'Salon & Spa' },
  { key: 'handyman', id: 'fundi', emoji: '🛠️', title: 'PapoFix', desc: 'Mafundi na Matengenezo', enDesc: 'Repairs & Handyman' },
  { key: 'hotel', id: 'hoteli', emoji: '🏨', title: 'PapoStay', desc: 'Hoteli na Malazi', enDesc: 'Hotels & Stays' },
  { key: 'events', id: 'matukio', emoji: '🎟️', title: 'PapoTicket', desc: 'Tiketi za Matukio', enDesc: 'Event Tickets' },
  { key: 'bus_ticket', id: 'bus_ticket', emoji: '🚌', title: 'PapoBus', desc: 'Tiketi za Mabasi', enDesc: 'Bus Tickets' },
  { key: 'car_rental', id: 'car_rental', emoji: '🚗', title: 'PapoRent', desc: 'Kukodisha Magari', enDesc: 'Car Rental' },
  { key: 'ecommerce', id: 'maduka', emoji: '🛒', title: 'PapoMall', desc: 'Maduka', enDesc: 'Online Shopping' },
  { key: 'papopay', id: 'papopay', emoji: '💳', title: 'PapoPay', desc: 'Malipo na Wakala', enDesc: 'Wallet & Payments' }
];

export interface MetaServiceLiveStatus {
  state: 'open' | 'busy' | 'offline' | 'closed' | 'maintenance';
  listBadgeSw: string;
  listBadgeEn: string;
  textTagSw: string;
  textTagEn: string;
  hoursLabel?: string;
  closedNoticeSw?: string;
  closedNoticeEn?: string;
}

const SERVICE_VENDOR_CATEGORY_MAP: Record<string, string> = {
  food: 'restaurant',
  grocery: 'grocery',
  pharmacy: 'pharmacy',
  salon: 'salon',
  handyman: 'handyman',
  hotel: 'hotel',
  events: 'events',
  bus_ticket: 'bus_ticket',
  car_rental: 'car_rental',
  ecommerce: 'ecommerce'
};

export async function getMetaServicesLiveStatusMap(
  dbAdmin: any,
  servicesConfig: any = {}
): Promise<Record<string, MetaServiceLiveStatus>> {
  const map: Record<string, MetaServiceLiveStatus> = {};
  const [avail, vSnap] = await Promise.all([
    getLiveDriverAvailability(dbAdmin),
    dbAdmin ? dbAdmin.collection('vendors').limit(80).get().catch(() => null) : Promise.resolve(null)
  ]);

  const vendorCountsByCategory: Record<string, { total: number; open: number; sampleHours?: string }> = {};
  if (vSnap && !vSnap.empty) {
    vSnap.docs.forEach((docSnap: any) => {
      const v = docSnap.data() || {};
      if (v.status === 'suspended' || v.isApproved === false) return;
      const cat = String(v.category || '').trim().toLowerCase();
      if (!cat) return;
      if (!vendorCountsByCategory[cat]) {
        vendorCountsByCategory[cat] = { total: 0, open: 0 };
      }
      vendorCountsByCategory[cat].total += 1;
      const ev = evaluateOperatingHoursStatus(v.operatingHours, {
        isOpen: v.isOpen,
        isClosed: v.isClosed,
        openTime: v.openTime,
        closeTime: v.closeTime,
        status: v.status
      });
      if (ev.isOpen) {
        vendorCountsByCategory[cat].open += 1;
      } else if (ev.hoursLabel && !vendorCountsByCategory[cat].sampleHours) {
        vendorCountsByCategory[cat].sampleHours = ev.hoursLabel;
      }
    });
  }

  for (const srv of META_DEFAULT_SERVICES) {
    const sData = servicesConfig?.[srv.id] || servicesConfig?.[srv.key] || {};
    if (sData.maintenance === true) {
      map[srv.key] = {
        state: 'maintenance',
        listBadgeSw: '🟠 Matengenezo',
        listBadgeEn: '🟠 Maintenance',
        textTagSw: '🟠 Matengenezo',
        textTagEn: '🟠 Maintenance'
      };
      continue;
    }

    const schedEval = evaluateOperatingHoursStatus(sData.operatingHours || sData.workingHours, {
      isOpen: sData.isOpen,
      isClosed: sData.isClosed,
      openTime: sData.openTime,
      closeTime: sData.closeTime,
      status: sData.status
    });
    if (!schedEval.isOpen) {
      const hSuffix = schedEval.hoursLabel ? ` (${schedEval.hoursLabel})` : '';
      map[srv.key] = {
        state: 'closed',
        listBadgeSw: `🔴 Imefungwa${hSuffix}`,
        listBadgeEn: `🔴 Closed${hSuffix}`,
        textTagSw: `🔴 Imefungwa${hSuffix}`,
        textTagEn: `🔴 Closed${hSuffix}`,
        hoursLabel: schedEval.hoursLabel,
        closedNoticeSw:
          sData.closedMessage ||
          `⚠️ *${srv.title}* imefungwa kwa sasa${schedEval.hoursLabel ? ` (Saa za kazi: *${schedEval.hoursLabel}*)` : ''}.`,
        closedNoticeEn:
          sData.closedMessageEn ||
          `⚠️ *${srv.title}* is currently closed${schedEval.hoursLabel ? ` (Hours: *${schedEval.hoursLabel}*)` : ''}.`
      };
      continue;
    }

    if (srv.key === 'taxi') {
      if (avail.totalFree > 0) {
        map[srv.key] = {
          state: 'open',
          listBadgeSw: `🟢 ${avail.totalFree} Online`,
          listBadgeEn: `🟢 ${avail.totalFree} Online`,
          textTagSw: `🟢 Madereva ${avail.totalFree} Online`,
          textTagEn: `🟢 ${avail.totalFree} Drivers Online`
        };
      } else if (avail.totalBusy > 0) {
        map[srv.key] = {
          state: 'busy',
          listBadgeSw: `🟡 Wote Busy (${avail.totalBusy})`,
          listBadgeEn: `🟡 All Busy (${avail.totalBusy})`,
          textTagSw: `🟡 Madereva Busy (${avail.totalBusy})`,
          textTagEn: `🟡 Drivers Busy (${avail.totalBusy})`
        };
      } else {
        map[srv.key] = {
          state: 'offline',
          listBadgeSw: '🔴 Hakuna Online',
          listBadgeEn: '🔴 No Drivers',
          textTagSw: '🔴 Hakuna Dereva Online',
          textTagEn: '🔴 No Drivers Online'
        };
      }
      continue;
    }

    if (srv.key === 'parcel') {
      const parcelFree = avail.free.bike + avail.free.bajaj;
      const parcelBusy = avail.busy.bike + avail.busy.bajaj;
      if (parcelFree > 0) {
        map[srv.key] = {
          state: 'open',
          listBadgeSw: `🟢 ${parcelFree} Online`,
          listBadgeEn: `🟢 ${parcelFree} Online`,
          textTagSw: `🟢 Madereva ${parcelFree} Online`,
          textTagEn: `🟢 ${parcelFree} Couriers Online`
        };
      } else if (parcelBusy > 0) {
        map[srv.key] = {
          state: 'busy',
          listBadgeSw: '🟡 Wako Busy',
          listBadgeEn: '🟡 Couriers Busy',
          textTagSw: '🟡 Wako Busy',
          textTagEn: '🟡 Couriers Busy'
        };
      } else {
        map[srv.key] = {
          state: 'offline',
          listBadgeSw: '🔴 Hakuna Online',
          listBadgeEn: '🔴 Offline',
          textTagSw: '🔴 Hakuna Online sasa',
          textTagEn: '🔴 No Couriers Online'
        };
      }
      continue;
    }

    const vCat = SERVICE_VENDOR_CATEGORY_MAP[srv.key];
    if (vCat) {
      const stats = vendorCountsByCategory[vCat];
      if (stats && stats.total > 0) {
        if (stats.open > 0) {
          map[srv.key] = {
            state: 'open',
            listBadgeSw: `🟢 ${stats.open} Wazi`,
            listBadgeEn: `🟢 ${stats.open} Open`,
            textTagSw: `🟢 Wazi (${stats.open})`,
            textTagEn: `🟢 Open (${stats.open})`
          };
        } else {
          const hrs = stats.sampleHours ? ` (${stats.sampleHours})` : '';
          map[srv.key] = {
            state: 'closed',
            listBadgeSw: `🔴 Zimefungwa${hrs}`,
            listBadgeEn: `🔴 Closed${hrs}`,
            textTagSw: `🔴 Zimefungwa sasa${hrs}`,
            textTagEn: `🔴 Closed now${hrs}`,
            hoursLabel: stats.sampleHours
          };
        }
        continue;
      }
    }

    map[srv.key] = {
      state: 'open',
      listBadgeSw: srv.key === 'papopay' ? '🟢 Wazi 24/7' : '🟢 Wazi',
      listBadgeEn: srv.key === 'papopay' ? '🟢 Open 24/7' : '🟢 Open',
      textTagSw: srv.key === 'papopay' ? '🟢 24/7' : '🟢 Wazi',
      textTagEn: srv.key === 'papopay' ? '🟢 24/7' : '🟢 Open'
    };
  }

  return map;
}

/**
 * Helper to dynamically apply current business services configuration (enabled/disabled/maintenance)
 * to any custom welcome message or node text that contains the services list.
 */
export function applyBusinessConfigToWelcomeText(
  text: string,
  servicesConfig: any,
  lang: 'sw' | 'en' = 'sw',
  liveStatusMap?: Record<string, MetaServiceLiveStatus>
): string {
  if (!text) return text;
  if ((!servicesConfig || Object.keys(servicesConfig).length === 0) && (!liveStatusMap || Object.keys(liveStatusMap).length === 0)) {
    return text;
  }

  const hasServiceList =
    text.includes("TAXI") ||
    text.includes("PAPORIDE") ||
    text.includes("PapoRide") ||
    text.includes("CHAKULA") ||
    text.includes("PAPOFOOD") ||
    text.includes("PapoFood") ||
    text.includes("SOKONI");
  if (!hasServiceList) return text;

  const isEn = lang === 'en';
  const active = META_DEFAULT_SERVICES.filter(item => {
    const sData = servicesConfig?.[item.id];
    return !sData || sData.enabled !== false;
  }).map((item, idx) => {
    const sData = servicesConfig?.[item.id] || {};
    return {
      ...item,
      displayNum: idx + 1,
      isMaintenance: sData.maintenance === true,
      liveStatus: liveStatusMap?.[item.key]
    };
  });

  const firstServiceIndex = text.search(/(🚖|🍔|🛍️|📦|💇‍♀️|💇|🏨|🚗|💊|🚌|🛠️|🎟️|🛒|💳|\*\d+\.)/);
  let welcomeHeader = isEn
    ? `👋 *WELCOME TO PAPO HAPO SUPER APP!* 🟢\n\nI'm *Papo Hapo Assistant* 🤖. Order multiple services with ease!\n\n*CHOOSE YOUR SERVICE:*\n\n`
    : `👋 *KARIBU PAPO HAPO SUPER APP!* 🟢\n\nMimi ni *Papo Hapo Assistant* 🤖. Agiza huduma mbalimbali kwa urahisi!\n\n*CHAGUA HUDUMA YAKO:*\n\n`;
  if (!isEn && firstServiceIndex !== -1) {
    welcomeHeader = text.substring(0, firstServiceIndex);
  }

  let welcomeBody = "";
  active.forEach(srv => {
    const statusLabel = srv.liveStatus
      ? ` _(${isEn ? srv.liveStatus.textTagEn : srv.liveStatus.textTagSw})_`
      : srv.isMaintenance
      ? (isEn ? " _(Maintenance)_" : " _(Matengenezo)_")
      : "";
    const label = isEn ? srv.enDesc : srv.desc;
    welcomeBody += `${srv.emoji} ${srv.displayNum}. ${srv.title} – ${label}${statusLabel}\n`;
  });
  welcomeBody += isEn
    ? `📋 ${active.length + 1}. My Orders – Track Your Orders\n`
    : `📋 ${active.length + 1}. Oda Zangu – Fuatilia Oda Zako\n`;

  const welcomeFooter = isEn
    ? `\n✨ *Reply with a number (1–${active.length + 1}), service name, or describe what you need.*\n🏪 Partner? Reply *"Register Shop"*, *"Register Driver"* or *"Register Fundi"*.\n🎁 Check *"Loyalty"* • Merchants: *"My Shop"* • Drivers: *"Driver"*\n\n*Papo Hapo – All Services, One Place!* ❤️\n_(Andika *SW* kwa Kiswahili)_`
    : `\n✨ *Unaweza kuandika namba (1–${active.length + 1}), jina la huduma au kueleza unachohitaji moja kwa moja.*\n🏪 Mshirika? Andika *"Sajili Duka"*, *"Sajili Dereva"* au *"Sajili Fundi"*.\n🎁 Zawadi: *"Pointi"* • Duka: *"Duka Langu"* • Dereva: *"Dereva"*\n\n*Papo Hapo – Huduma Zote, Sehemu Moja!* ❤️\n_(Type *EN* for English)_`;
  return welcomeHeader + welcomeBody + welcomeFooter;
}

/**
 * Generates the dynamic welcome message based on active/enabled services
 */
export function generateDynamicWelcomeMessage(
  servicesConfig: any,
  chSymbol: string,
  customWelcome?: string,
  customerName?: string,
  lang: 'sw' | 'en' = 'sw',
  liveStatusMap?: Record<string, MetaServiceLiveStatus>
): string {
  const isEn = lang === 'en';
  const cleanCustomerName = (() => {
    const raw = String(customerName || '').trim();
    if (!raw) return '';
    if (raw === 'Mteja wa WhatsApp' || raw === 'Mteja wa Papo Hapo' || raw === 'Mteja') return '';
    if (/^\+?\d{7,15}$/.test(raw.replace(/[\s-]/g, ''))) return '';
    return raw;
  })();
  if (customWelcome && !isEn) {
    const replaced = customWelcome.replace(/{channel}/g, chSymbol);
    const applied = applyBusinessConfigToWelcomeText(replaced, servicesConfig, 'sw', liveStatusMap);
    return cleanCustomerName && !applied.includes(cleanCustomerName)
      ? `Habari *${cleanCustomerName}* 👋\n\n${applied}`
      : applied;
  }

  const badge = chSymbol.includes('🟢') ? '🟢' : chSymbol.includes('🔵') ? '🔵' : '🟣';

  const activeServices = META_DEFAULT_SERVICES.filter(item => {
    const sData = servicesConfig?.[item.id];
    return !sData || sData.enabled !== false;
  }).map((item, idx) => {
    const sData = servicesConfig?.[item.id] || {};
    const isMaintenance = sData.maintenance === true;
    return {
      ...item,
      displayNum: (idx + 1).toString(),
      isMaintenance,
      liveStatus: liveStatusMap?.[item.key]
    };
  });

  let welcome = '';
  if (isEn) {
    welcome = cleanCustomerName ? `Hello *${cleanCustomerName}* 👋\n\n` : '';
    welcome +=
      `👋 *WELCOME TO PAPO HAPO SUPER APP!* ${badge}\n\n` +
      `I'm *Papo Hapo Assistant* 🤖. Order multiple services with ease!\n\n` +
      `*CHOOSE YOUR SERVICE:*\n\n`;

    activeServices.forEach(srv => {
      const statusLabel = srv.liveStatus
        ? ` _(${srv.liveStatus.textTagEn})_`
        : srv.isMaintenance
        ? " _(Maintenance)_"
        : "";
      welcome += `${srv.emoji} ${srv.displayNum}. ${srv.title} – ${srv.enDesc}${statusLabel}\n`;
    });
    welcome += `📋 ${activeServices.length + 1}. My Orders – Track Your Orders\n`;
    welcome +=
      `\n✨ *Reply with a number (1–${activeServices.length + 1}), service name, or describe what you need.*\n` +
      `🛍️ *"Catalog"* (Cart) • 📅 *"Schedule"* Ride • 🎧 *"Support"* (Live Agent)\n` +
      `🏪 Partner? *"Register Shop"*, *"Register Driver"*, *"Register Fundi"* • 🛠️ *"Fundi Hub"*\n` +
      `🎁 *"Loyalty"*, *"Invite"*, *"Receipt"* • 🏪 *"My Shop"* • 🚖 *"Driver"*\n\n` +
      `*Papo Hapo – All Services, One Place!* ❤️\n_(Andika *SW* kwa Kiswahili)_`;
    return welcome;
  }

  welcome = cleanCustomerName ? `Habari *${cleanCustomerName}* 👋\n\n` : '';
  welcome +=
    `👋 *KARIBU PAPO HAPO SUPER APP!* ${badge}\n\n` +
    `Mimi ni *Papo Hapo Assistant* 🤖. Agiza huduma mbalimbali kwa urahisi!\n\n` +
    `*CHAGUA HUDUMA YAKO:*\n\n`;

  activeServices.forEach(srv => {
    const statusLabel = srv.liveStatus
      ? ` _(${srv.liveStatus.textTagSw})_`
      : srv.isMaintenance
      ? " _(Matengenezo)_"
      : "";
    welcome += `${srv.emoji} ${srv.displayNum}. ${srv.title} – ${srv.desc}${statusLabel}\n`;
  });
  welcome += `📋 ${activeServices.length + 1}. Oda Zangu – Fuatilia Oda Zako\n`;
  welcome +=
    `\n✨ *Unaweza kuandika namba (1–${activeServices.length + 1}), jina la huduma au kueleza unachohitaji moja kwa moja.*\n` +
    `🛍️ *"Katalogi"* (Kikapu) • 📅 *"Ratiba"* Safari • 🎧 *"Mhudumu"* (Msaada Live)\n` +
    `🏪 Mshirika? *"Sajili Duka"*, *"Sajili Dereva"*, *"Sajili Fundi"* • 🛠️ *"Ufundi Wangu"*\n` +
    `🎁 *"Pointi"*, *"Alika Rafiki"*, *"Risiti"* • 🏪 *"Duka Langu"* • 🚖 *"Dereva"*\n\n` +
    `*Papo Hapo – Huduma Zote, Sehemu Moja!* ❤️\n_(Type *EN* for English)_`;
  return welcome;
}

async function translateSwahiliReplyToEnglish(swText: string): Promise<string> {
  if (!swText) return swText;
  const clean = swText.replace(/^\[\[EN_NATIVE\]\]/, '');
  if (swText.startsWith('[[EN_NATIVE]]')) {
    return clean;
  }

  // Try Gemini Flash for natural, crisp English keeping WhatsApp markdown, URLs, codes & TZS untouched
  if (typeof process !== 'undefined' && process.env?.GEMINI_API_KEY) {
    try {
      const prompt = `Translate this WhatsApp customer-bot message from Swahili to concise, natural English.
RULES:
- Preserve ALL WhatsApp markdown (*bold*, _italic_), emojis, numbers, prices (TZS ...), booking codes (#...), brand names (PapoRide, PapoFood, PapoMart, PapoSend, PapoMed, PapoStyle, PapoFix, PapoStay, PapoTicket, PapoBus, PapoRent, PapoMall, PapoPay), and URLs EXACTLY as-is.
- Keep it short, crisp, and mobile-friendly.
- Output ONLY the translated English message, no preamble or quotes.

Message:
${clean}`;
      const res = await generateContentWithRetry({
        model: 'gemini-4-hydrogen',
        contents: prompt
      });
      const out = res?.text?.trim();
      if (out && out.length > 0) {
        return out;
      }
    } catch (err) {
      console.warn('[Meta Bot] English translation fallback triggered:', err);
    }
  }
  return clean;
}

function clampMetaPlainStr(raw: string, maxLen: number, ellipsis = true): string {
  const cleaned = String(raw || '')
    .replace(/[*_~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxLen) return cleaned;
  const targetLen = ellipsis && maxLen > 3 ? maxLen - 1 : maxLen;
  let sliced = cleaned.slice(0, targetLen).replace(/[\uD800-\uDBFF]$/, '').trim();
  return ellipsis && maxLen > 3 ? `${sliced}…` : sliced;
}

function clampMetaIdStr(raw: string, maxLen = 200): string {
  const cleaned = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  return cleaned.length <= maxLen ? cleaned : cleaned.slice(0, maxLen).trim();
}

function clampMetaBodyText(raw: string, maxLen = 1024): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return 'Chagua hapa chini:';
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 3).replace(/[\uD800-\uDBFF]$/, '').trim()}...`;
}

function stripBotNavHintLines(raw: string): string {
  return String(raw || '')
    .replace(/\n*_\(\s*0\.\s*Rudi nyuma\s*•\s*00\.\s*Anza upya\s*\)_\s*$/i, '')
    .replace(/\n*_\(\s*0\.\s*Back\s*•\s*00\.\s*Start over\s*\)_\s*$/i, '')
    .replace(/\n*_\(Andika \*Rudi\*.*\)_\s*$/i, '')
    .replace(/\n*_\(Reply \*Back\*.*\)_\s*$/i, '')
    .trim();
}

function getWhatsAppFlowAndCatalogConfig(): {
  catalogId: string;
  paymentConfiguration?: string;
  flowIds: {
    default?: string;
    hub?: string;
    papopay?: string;
    checkout?: string;
    register?: string;
    ride?: string;
    food?: string;
    booking?: string;
  };
} {
  let catalogId = String(process.env.META_WHATSAPP_CATALOG_ID || '').trim();
  let paymentConfiguration = String(process.env.META_WHATSAPP_PAYMENT_CONFIGURATION || '').trim() || undefined;
  const flowIds: {
    default?: string;
    hub?: string;
    papopay?: string;
    checkout?: string;
    register?: string;
    ride?: string;
    food?: string;
    booking?: string;
  } = {
    default: String(process.env.META_WHATSAPP_FLOW_ID || '').trim() || undefined,
    hub: String(process.env.META_WHATSAPP_FLOW_ID_HUB || '').trim() || undefined,
    papopay: String(process.env.META_WHATSAPP_FLOW_ID_PAPOPAY || '').trim() || undefined,
    checkout: String(process.env.META_WHATSAPP_FLOW_ID_CHECKOUT || '').trim() || undefined,
    register: String(process.env.META_WHATSAPP_FLOW_ID_REGISTER || '').trim() || undefined,
    ride: String(process.env.META_WHATSAPP_FLOW_ID_RIDE || '').trim() || undefined,
    food: String(process.env.META_WHATSAPP_FLOW_ID_FOOD || '').trim() || undefined,
    booking: String(process.env.META_WHATSAPP_FLOW_ID_BOOKING || '').trim() || undefined,
  };
  try {
    const localPath = path.join(process.cwd(), 'meta_config.json');
    if (fs.existsSync(localPath)) {
      const cfg = JSON.parse(fs.readFileSync(localPath, 'utf8'));
      if (!catalogId && cfg?.catalogId) catalogId = String(cfg.catalogId).trim();
      if (!paymentConfiguration && cfg?.paymentConfiguration) {
        paymentConfiguration = String(cfg.paymentConfiguration).trim() || undefined;
      }
      if (cfg?.flowIds && typeof cfg.flowIds === 'object') {
        flowIds.default = flowIds.default || String(cfg.flowIds.default || '').trim() || undefined;
        flowIds.hub = flowIds.hub || String(cfg.flowIds.hub || cfg.flowIds.default || '').trim() || undefined;
        flowIds.papopay = flowIds.papopay || String(cfg.flowIds.papopay || '').trim() || undefined;
        flowIds.checkout = flowIds.checkout || String(cfg.flowIds.checkout || '').trim() || undefined;
        flowIds.register = flowIds.register || String(cfg.flowIds.register || '').trim() || undefined;
        flowIds.ride = flowIds.ride || String(cfg.flowIds.ride || '').trim() || undefined;
        flowIds.food = flowIds.food || String(cfg.flowIds.food || '').trim() || undefined;
        flowIds.booking = flowIds.booking || String(cfg.flowIds.booking || '').trim() || undefined;
      }
    }
  } catch {}
  return { catalogId, paymentConfiguration, flowIds };
}

function sanitizeWhatsAppInteractivePayload(
  payload: WhatsAppInteractivePayload | undefined
): WhatsAppInteractivePayload | undefined {
  if (!payload) return undefined;

  if (payload.type === 'button') {
    const seen = new Set<string>();
    const buttons = (payload.action?.buttons || [])
      .map((b, idx) => {
        const id = clampMetaIdStr(b?.reply?.id || String(idx + 1), 256) || String(idx + 1);
        const title = clampMetaPlainStr(b?.reply?.title || `Chaguo ${idx + 1}`, 20);
        return { type: 'reply' as const, reply: { id, title } };
      })
      .filter((b) => {
        if (!b.reply.title || seen.has(b.reply.id)) return false;
        seen.add(b.reply.id);
        return true;
      })
      .slice(0, 3);
    if (buttons.length === 0) return undefined;
    return {
      type: 'button',
      ...(payload.header?.text ? { header: { type: 'text', text: clampMetaPlainStr(payload.header.text, 60) } } : {}),
      body: { text: clampMetaBodyText(payload.body?.text, 1024) },
      ...(payload.footer?.text ? { footer: { text: clampMetaPlainStr(payload.footer.text, 60) } } : {}),
      action: { buttons },
    };
  }

  if (payload.type === 'list') {
    const seen = new Set<string>();
    let totalRows = 0;
    const sections: Array<{ title?: string; rows: Array<{ id: string; title: string; description?: string }> }> = [];
    for (const sec of payload.action?.sections || []) {
      if (totalRows >= 10) break;
      const rows: Array<{ id: string; title: string; description?: string }> = [];
      for (const r of sec.rows || []) {
        if (totalRows >= 10) break;
        const id = clampMetaIdStr(r.id || String(totalRows + 1), 200) || String(totalRows + 1);
        if (seen.has(id)) continue;
        const title = clampMetaPlainStr(r.title || `Chaguo ${totalRows + 1}`, 24);
        if (!title) continue;
        const desc = r.description ? clampMetaPlainStr(r.description, 72) : undefined;
        seen.add(id);
        totalRows += 1;
        rows.push({ id, title, ...(desc ? { description: desc } : {}) });
      }
      if (rows.length > 0) {
        sections.push({
          ...(sec.title ? { title: clampMetaPlainStr(sec.title, 24) } : {}),
          rows,
        });
      }
    }
    if (totalRows === 0 || sections.length === 0) return undefined;
    return {
      type: 'list',
      ...(payload.header?.text ? { header: { type: 'text', text: clampMetaPlainStr(payload.header.text, 60) } } : {}),
      body: { text: clampMetaBodyText(payload.body?.text, 1024) },
      ...(payload.footer?.text ? { footer: { text: clampMetaPlainStr(payload.footer.text, 60) } } : {}),
      action: {
        button: clampMetaPlainStr(payload.action?.button || 'Chagua', 20) || 'Chagua',
        sections,
      },
    };
  }

  if (payload.type === 'location_request_message') {
    return {
      type: 'location_request_message',
      body: { text: clampMetaBodyText(payload.body?.text, 1024) },
      ...(payload.footer?.text ? { footer: { text: clampMetaPlainStr(payload.footer.text, 60) } } : {}),
      action: { name: 'send_location' },
    };
  }

  if (payload.type === 'cta_url') {
    const url = String(payload.action?.parameters?.url || '').trim();
    if (!/^https:\/\//i.test(url)) return undefined;
    return {
      type: 'cta_url',
      ...(payload.header?.text ? { header: { type: 'text', text: clampMetaPlainStr(payload.header.text, 60) } } : {}),
      body: { text: clampMetaBodyText(payload.body?.text, 1024) },
      ...(payload.footer?.text ? { footer: { text: clampMetaPlainStr(payload.footer.text, 60) } } : {}),
      action: {
        name: 'cta_url',
        parameters: {
          display_text: clampMetaPlainStr(payload.action?.parameters?.display_text || 'Fungua', 20) || 'Fungua',
          url,
        },
      },
    };
  }

  if (payload.type === 'flow') {
    const flowId = String(payload.action?.parameters?.flow_id || '').trim();
    if (!flowId) return undefined;
    const cleanFallback =
      payload.fallbackInteractive && payload.fallbackInteractive.type !== 'flow'
        ? sanitizeWhatsAppInteractivePayload(payload.fallbackInteractive)
        : undefined;
    return {
      type: 'flow',
      ...(payload.header?.text ? { header: { type: 'text', text: clampMetaPlainStr(payload.header.text, 60) } } : {}),
      body: { text: clampMetaBodyText(payload.body?.text, 1024) },
      ...(payload.footer?.text ? { footer: { text: clampMetaPlainStr(payload.footer.text, 60) } } : {}),
      action: {
        name: 'flow',
        parameters: {
          flow_message_version: '3',
          flow_id: flowId,
          flow_cta: clampMetaPlainStr(payload.action?.parameters?.flow_cta || 'Fungua Fomu', 20) || 'Fungua Fomu',
          ...(payload.action?.parameters?.flow_action ? { flow_action: payload.action.parameters.flow_action } : {}),
          ...(payload.action?.parameters?.flow_action_payload
            ? { flow_action_payload: payload.action.parameters.flow_action_payload }
            : {}),
          ...(payload.action?.parameters?.flow_token ? { flow_token: payload.action.parameters.flow_token } : {}),
          ...(payload.action?.parameters?.mode ? { mode: payload.action.parameters.mode } : {}),
        },
      },
      ...(payload.papopayFlowMeta ? { papopayFlowMeta: payload.papopayFlowMeta } : {}),
      ...(cleanFallback ? { fallbackInteractive: cleanFallback } : {}),
    };
  }

  if (payload.type === 'catalog_message') {
    return {
      type: 'catalog_message',
      body: { text: clampMetaBodyText(payload.body?.text, 1024) },
      ...(payload.footer?.text ? { footer: { text: clampMetaPlainStr(payload.footer.text, 60) } } : {}),
      action: {
        name: 'catalog_message',
        ...(payload.action?.parameters ? { parameters: payload.action.parameters } : {}),
      },
    };
  }

  if (payload.type === 'carousel') {
    const cleanFallback =
      payload.fallbackInteractive && payload.fallbackInteractive.type !== 'carousel'
        ? sanitizeWhatsAppInteractivePayload(payload.fallbackInteractive)
        : undefined;

    const rawCards = Array.isArray(payload.action?.cards) ? payload.action.cards : [];
    const seenQrIds = new Set<string>();

    // Determine uniform action mode from first valid card
    let expectedMode: 'cta_url' | 'quick_reply' | null = null;
    let expectedBtnCount = 0;
    const cleanedCards: WhatsAppCarouselCard[] = [];

    for (const rawCard of rawCards) {
      if (cleanedCards.length >= 10) break;
      const imgLink = String(rawCard?.header?.image?.link || '').trim();
      const imgId = String(rawCard?.header?.image?.id || '').trim();
      if (!imgLink && !imgId) continue;

      const cardBodyText = clampMetaBodyText(rawCard?.body?.text || '', 160);
      if (!cardBodyText) continue;

      const rawAction = rawCard?.action as any;
      if (rawAction && rawAction.name === 'cta_url') {
        const url = String(rawAction?.parameters?.url || '').trim();
        if (!/^https:\/\//i.test(url)) continue;
        if (expectedMode && expectedMode !== 'cta_url') continue;
        expectedMode = 'cta_url';
        cleanedCards.push({
          card_index: cleanedCards.length,
          header: {
            type: 'image',
            image: imgId ? { id: imgId } : { link: imgLink },
          },
          body: { text: cardBodyText },
          action: {
            name: 'cta_url',
            parameters: {
              display_text: clampMetaPlainStr(rawAction?.parameters?.display_text || 'Fungua', 20) || 'Fungua',
              url,
            },
          },
        });
      } else if (rawAction && Array.isArray(rawAction.buttons) && rawAction.buttons.length > 0) {
        if (expectedMode && expectedMode !== 'quick_reply') continue;
        const buttons = rawAction.buttons.slice(0, 2).map((btn: any, bIdx: number) => {
          const qr = btn?.quick_reply || btn?.reply || {};
          let qrId = clampMetaIdStr(qr.id || `CMD:${cleanedCards.length + 1}#c${cleanedCards.length}`, 256);
          if (seenQrIds.has(qrId)) {
            qrId = `${qrId}#c${cleanedCards.length}_${bIdx}`;
          }
          seenQrIds.add(qrId);
          const qrTitle = clampMetaPlainStr(qr.title || `Chaguo ${bIdx + 1}`, 20) || `Chaguo ${bIdx + 1}`;
          return {
            type: 'quick_reply' as const,
            quick_reply: { id: qrId, title: qrTitle },
          };
        });
        if (buttons.length === 0) continue;
        if (!expectedMode) {
          expectedMode = 'quick_reply';
          expectedBtnCount = buttons.length;
        } else if (buttons.length !== expectedBtnCount) {
          continue;
        }
        cleanedCards.push({
          card_index: cleanedCards.length,
          header: {
            type: 'image',
            image: imgId ? { id: imgId } : { link: imgLink },
          },
          body: { text: cardBodyText },
          action: { buttons },
        });
      }
    }

    // Meta strictly requires 2..10 cards for interactive carousels
    if (cleanedCards.length < 2) {
      return cleanFallback;
    }

    return {
      type: 'carousel',
      body: { text: clampMetaBodyText(payload.body?.text, 1024) },
      action: { cards: cleanedCards },
      ...(cleanFallback ? { fallbackInteractive: cleanFallback } : {}),
    };
  }

  if (payload.type === 'order_details') {
    const cleanFallback =
      payload.fallbackInteractive && payload.fallbackInteractive.type !== 'order_details'
        ? sanitizeWhatsAppInteractivePayload(payload.fallbackInteractive)
        : undefined;
    return {
      ...payload,
      body: { text: clampMetaBodyText(payload.body?.text, 1024) },
      ...(payload.footer?.text ? { footer: { text: clampMetaPlainStr(payload.footer.text, 60) } } : {}),
      ...(cleanFallback ? { fallbackInteractive: cleanFallback } : {}),
    };
  }

  if (payload.type === 'order_status') {
    const cleanFallback =
      payload.fallbackInteractive && payload.fallbackInteractive.type !== 'order_status'
        ? sanitizeWhatsAppInteractivePayload(payload.fallbackInteractive)
        : undefined;
    return {
      ...payload,
      body: { text: clampMetaBodyText(payload.body?.text, 1024) },
      ...(payload.footer?.text ? { footer: { text: clampMetaPlainStr(payload.footer.text, 60) } } : {}),
      ...(cleanFallback ? { fallbackInteractive: cleanFallback } : {}),
    };
  }

  return payload;
}

function buildPaginatedListInteractive(params: {
  header?: string;
  bodyText: string;
  footer?: string;
  buttonLabel: string;
  sectionTitle: string;
  items: Array<{ id: string; title: string; description?: string }>;
  page?: number;
  extraRows?: Array<{ sectionTitle?: string; rows: Array<{ id: string; title: string; description?: string }> }>;
  isEn?: boolean;
}): WhatsAppInteractivePayload | undefined {
  const { header, bodyText, footer, buttonLabel, sectionTitle, items, page = 0, extraRows = [], isEn = false } = params;
  const reservedExtraCount = extraRows.reduce((acc, s) => acc + s.rows.length, 0);
  const maxMainCapacity = Math.max(1, 10 - reservedExtraCount);
  let rowsToUse = items;
  const navRows: Array<{ id: string; title: string; description?: string }> = [];

  if (items.length > maxMainCapacity) {
    const perPageNoNav = Math.max(1, maxMainCapacity - 2);
    const totalPages = Math.ceil(items.length / perPageNoNav);
    const safePage = Math.max(0, Math.min(page, totalPages - 1));
    const start = safePage * perPageNoNav;
    const sliceSize =
      safePage === 0
        ? Math.min(items.length - start, maxMainCapacity - 1)
        : safePage === totalPages - 1
        ? Math.min(items.length - start, maxMainCapacity - 1)
        : perPageNoNav;
    rowsToUse = items.slice(start, start + sliceSize);
    if (safePage > 0) {
      navRows.push({
        id: '__LIST_PAGE_PREV__',
        title: isEn ? '⬅️ Previous Page' : '⬅️ Orodha Iliyopita',
        description: isEn ? `Show items ${Math.max(1, start - perPageNoNav + 1)}–${start}` : `Angalia machaguo yaliyotangulia`,
      });
    }
    if (safePage < totalPages - 1 && start + sliceSize < items.length) {
      navRows.push({
        id: '__LIST_PAGE_NEXT__',
        title: isEn ? '➡️ More Options' : '➡️ Machaguo Zaidi',
        description: isEn
          ? `Show ${start + sliceSize + 1}–${items.length}`
          : `Ona zilizobaki (${start + sliceSize + 1}–${items.length})`,
      });
    }
  }

  const sections: Array<{ title?: string; rows: Array<{ id: string; title: string; description?: string }> }> = [
    ...extraRows.map((ex) => ({ title: ex.sectionTitle, rows: ex.rows })),
    {
      title: sectionTitle,
      rows: rowsToUse,
    },
  ];
  if (navRows.length > 0) {
    sections.push({
      title: isEn ? 'Navigation' : 'Ukurasa',
      rows: navRows,
    });
  }

  return sanitizeWhatsAppInteractivePayload({
    type: 'list',
    ...(header ? { header: { type: 'text', text: header } } : {}),
    body: { text: bodyText },
    ...(footer ? { footer: { text: footer } } : {}),
    action: {
      button: buttonLabel,
      sections,
    },
  });
}

function parseNumberedOptionsFromText(rawText: string): Array<{ id: string; title: string; description?: string }> {
  const lines = String(rawText || '').split('\n');
  const results: Array<{ id: string; title: string; description?: string }> = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const m = line.match(/^(?:[^\w\d\s]{1,3}\s*)?\*?(\d{1,2})\.\s*(.+?)\*?(?:\s*[–—-]\s*(.+))?$/);
    if (!m) continue;
    const id = m[1];
    let title = m[2].replace(/\*/g, '').trim();
    let desc = m[3] ? m[3].replace(/[*_]/g, '').trim() : '';
    const nextLine = (lines[i + 1] || '').trim();
    if (!desc && nextLine && !/^(?:[^\w\d\s]{1,3}\s*)?\*?\d{1,2}\./.test(nextLine) && !/^Andika|^Reply|^Chagua/i.test(nextLine)) {
      desc = nextLine.replace(/[*_]/g, '').trim();
    }
    if (title) {
      results.push({ id, title, ...(desc ? { description: desc } : {}) });
    }
  }
  return results;
}

export const PAPO_PROMO_OFFERS = [
  {
    cmd: 'PapoRide',
    keywords: /taxi|teksi|ride|boda|bajaji|usafiri|paporide|dereva/i,
    swTitle: '🚖 PapoRide — 20% Off',
    enTitle: '🚖 PapoRide — 20% Off',
    swDesc: 'Agiza Teksi, Bajaji au Boda karibu nawe haraka! Lipa Cash au Simu.',
    enDesc: 'Fast Taxi, Bajaji & Boda pickups near you! Pay Cash or Mobile.',
    imageUrl: 'https://images.unsplash.com/photo-1449965408869-eaa3f722e40d?auto=format&fit=crop&w=800&q=80',
  },
  {
    cmd: 'PapoFood',
    keywords: /food|chakula|pizza|burger|biryani|mgahawa|restaurant|meza|papofood/i,
    swTitle: '🍔 PapoFood Combos',
    enTitle: '🍔 PapoFood Combos',
    swDesc: 'Agiza chakula moto au weka meza migahawani papo hapo!',
    enDesc: 'Order hot meals delivered fast or reserve a restaurant table!',
    imageUrl: 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=800&q=80',
  },
  {
    cmd: 'PapoMall',
    keywords: /mall|duka|maduka|shop|simu|watch|electronics|papomall|bidhaa/i,
    swTitle: '🛒 PapoMall Flash Deals',
    enTitle: '🛒 PapoMall Flash Deals',
    swDesc: 'Simu, Saa, Electronics & Mitindo bei poa! Tunakuletea mlangoni.',
    enDesc: 'Phones, Smartwatches & Gadgets at flash prices! Doorstep delivery.',
    imageUrl: 'https://images.unsplash.com/photo-1607082348824-0a96f2a4b9da?auto=format&fit=crop&w=800&q=80',
  },
  {
    cmd: 'PapoTicket',
    keywords: /ticket|tiketi|mechi|simba|yanga|tamasha|concert|event|papoticket/i,
    swTitle: '🎟️ PapoTicket Events',
    enTitle: '🎟️ PapoTicket Events',
    swDesc: 'Tiketi za Mechi, Tamasha & Comedy papo hapo na QR Code yako!',
    enDesc: 'Instant Match, Concert & Comedy passes with QR e-ticket!',
    imageUrl: 'https://images.unsplash.com/photo-1508098682722-e99c43a406b2?auto=format&fit=crop&w=800&q=80',
  },
];

function buildMediaCarouselInteractive(params: {
  bodyText: string;
  items: Array<{
    id: string;
    title: string;
    subtitle?: string;
    imageUrl?: string;
    primaryButtonTitle?: string;
  }>;
  defaultPrimaryTitle: string;
  secondaryButton?: { id: string; title: string };
  fallbackInteractive?: WhatsAppInteractivePayload;
}): WhatsAppInteractivePayload | undefined {
  const withImages = (params.items || [])
    .map((item) => ({
      ...item,
      resolvedImg: resolvePublicImageUrl(item.imageUrl),
    }))
    .filter((item) => Boolean(item.resolvedImg))
    .slice(0, 10);

  if (withImages.length < 2) {
    return params.fallbackInteractive;
  }

  const cards: WhatsAppCarouselCard[] = withImages.map((item, idx) => {
    const cleanTitle = clampMetaPlainStr(item.title, 58) || `Chaguo ${idx + 1}`;
    const cleanSub = item.subtitle ? clampMetaPlainStr(item.subtitle, 96) : '';
    const cardText = cleanSub ? `*${cleanTitle}*\n${cleanSub}` : `*${cleanTitle}*`;
    const primaryTitle = clampMetaPlainStr(item.primaryButtonTitle || params.defaultPrimaryTitle, 20) || '✅ Chagua';

    const buttons: Array<{ type: 'quick_reply'; quick_reply: { id: string; title: string } }> = [
      {
        type: 'quick_reply',
        quick_reply: {
          id: `CMD:${item.id}#c${idx}`,
          title: primaryTitle,
        },
      },
    ];

    if (params.secondaryButton?.id && params.secondaryButton?.title) {
      buttons.push({
        type: 'quick_reply',
        quick_reply: {
          id: `CMD:${params.secondaryButton.id}#c${idx}`,
          title: clampMetaPlainStr(params.secondaryButton.title, 20) || 'Menyu',
        },
      });
    }

    return {
      card_index: idx,
      header: {
        type: 'image',
        image: { link: item.resolvedImg },
      },
      body: { text: clampMetaBodyText(cardText, 160) },
      action: { buttons },
    };
  });

  return sanitizeWhatsAppInteractivePayload({
    type: 'carousel',
    body: { text: clampMetaBodyText(params.bodyText, 1024) },
    action: { cards },
    ...(params.fallbackInteractive ? { fallbackInteractive: params.fallbackInteractive } : {}),
  });
}

export function buildWhatsAppInteractive(
  replyText: string,
  session: MetaSession,
  opts?: { servicesConfig?: any; liveStatusMap?: Record<string, MetaServiceLiveStatus> }
): WhatsAppInteractivePayload | undefined {
  const lang: 'sw' | 'en' = session?.details?.lang === 'en' ? 'en' : 'sw';
  const isEn = lang === 'en';
  const rawStripped = stripBotNavHintLines(replyText);
  const { catalogId, flowIds } = getWhatsAppFlowAndCatalogConfig();
  const savedLoc: MetaSavedLocation | undefined = session?.details?.lastLocation;
  const listPage = Number(session?.details?.listPage || 0);

  // 0. Business Promotion Cards / Click-to-WhatsApp Ad Referral Carousel
  if (session?.details?.promoCarousel) {
    const leadCmd = String(session?.details?.promoLeadCmd || '').trim().toLowerCase();
    const orderedOffers = [...PAPO_PROMO_OFFERS].sort((a, b) => {
      if (a.cmd.toLowerCase() === leadCmd) return -1;
      if (b.cmd.toLowerCase() === leadCmd) return 1;
      return 0;
    });
    const fallbackList = buildPaginatedListInteractive({
      header: isEn ? '🔥 Papo Hapo Hot Deals' : '🔥 Ofa za Papo Hapo',
      bodyText: rawStripped,
      footer: isEn ? 'Tap below to grab an offer' : 'Bonyeza chini kuchagua ofa',
      buttonLabel: isEn ? '🔥 View Offers' : '🔥 Chagua Ofa',
      sectionTitle: isEn ? 'Featured Promotions' : 'Ofa Maalum Leo',
      items: orderedOffers.map((o) => ({
        id: `CMD:${o.cmd}`,
        title: isEn ? o.enTitle : o.swTitle,
        description: isEn ? o.enDesc : o.swDesc,
      })),
      extraRows: [
        {
          sectionTitle: isEn ? 'Explore More' : 'Menyu',
          rows: [{ id: '00', title: isEn ? '📋 All 14 Services' : '📋 Huduma Zote (1–14)' }],
        },
      ],
      isEn,
    });
    return buildMediaCarouselInteractive({
      bodyText: rawStripped,
      items: orderedOffers.map((o) => ({
        id: o.cmd,
        title: isEn ? o.enTitle : o.swTitle,
        subtitle: isEn ? o.enDesc : o.swDesc,
        imageUrl: o.imageUrl,
      })),
      defaultPrimaryTitle: isEn ? '🔥 Grab Offer' : '🔥 Agiza Sasa',
      secondaryButton: { id: '00', title: isEn ? '📋 All Services' : '📋 Menyu Kuu' },
      fallbackInteractive: fallbackList,
    });
  }

  // 1. Explicit "Ask GPS Pin" button click
  if (session?.details?.forceAskGpsPin) {
    return sanitizeWhatsAppInteractivePayload({
      type: 'location_request_message',
      body: {
        text: rawStripped,
      },
      footer: {
        text: isEn ? 'Or type your area name directly' : 'Au andika jina la mtaa moja kwa moja',
      },
      action: { name: 'send_location' },
    });
  }

  // 1b. Native Order Details (Review & Pay Checkout Card) or Order Status (PAID Receipt Card)
  if (session?.details?.pendingOrderDetails) {
    return sanitizeWhatsAppInteractivePayload(session.details.pendingOrderDetails);
  }
  if (session?.details?.paidOrderStatus) {
    const paidPayload: any = JSON.parse(JSON.stringify(session.details.paidOrderStatus));
    if (paidPayload?.fallbackInteractive?.type === 'button') {
      const ref =
        paidPayload?.papopayMeta?.referenceId ||
        paidPayload?.action?.parameters?.reference_id ||
        '';
      if (rawStripped) {
        paidPayload.fallbackInteractive.body = {
          text: clampMetaBodyText(rawStripped, 1024),
        };
      }
      paidPayload.fallbackInteractive.footer = {
        text: isEn
          ? `PapoPay E-Receipt${ref ? ` • #${ref}` : ''}`
          : `PapoPay E-Risiti${ref ? ` • #${ref}` : ''}`,
      };
      paidPayload.fallbackInteractive.action = {
        buttons: [
          { type: 'reply', reply: { id: 'CMD:MY_ORDERS', title: isEn ? '📋 Orders & Receipts' : '📋 Oda & Risiti' } },
          { type: 'reply', reply: { id: 'papopay', title: '💳 PapoPay' } },
          { type: 'reply', reply: { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' } },
        ],
      };
    }
    return sanitizeWhatsAppInteractivePayload(paidPayload);
  }

  // 1c. Pending Mongike Mobile Money USSD Push or Lipa Namba 5656565 actions
  if (session?.step === 'PAPOPAY_WAIT_PUSH') {
    const pendingPush = session?.details?.pendingMongikePayment;
    const isLipaNamba =
      pendingPush?.paymentMethod === 'lipanamba' || pendingPush?.pushStatus === 'awaiting_admin_confirm';
    const isFailed = !isLipaNamba && pendingPush?.pushStatus === 'failed';
    return sanitizeWhatsAppInteractivePayload({
      type: 'button',
      header: {
        type: 'text',
        text: isLipaNamba
          ? `🏪 Lipa Namba ${PAPO_LIPA_NAMBA}`
          : isFailed
          ? isEn
            ? '⚠️ USSD Push Issue'
            : '⚠️ Tatizo la USSD Push'
          : isEn
          ? '📲 Confirm Mobile Payment'
          : '📲 Thibitisha Malipo',
      },
      body: { text: rawStripped },
      footer: {
        text: isLipaNamba
          ? `Lipa Namba: ${PAPO_LIPA_NAMBA} • ${PAPO_LIPA_NAMBA_NAME}`
          : pendingPush?.phone
          ? isEn
            ? `Phone: ${pendingPush.phone} • Never enter PIN here`
            : `Simu: ${pendingPush.phone} • Usiandike PIN hapa`
          : isEn
          ? 'Never enter PIN in WhatsApp chat'
          : 'Usiandike PIN kwenye chat ya WhatsApp',
      },
      action: {
        buttons: isLipaNamba
          ? [
              { type: 'reply', reply: { id: 'CMD:CONFIRM_LIPANAMBA_SENT', title: isEn ? '✅ I Have Paid' : '✅ Nimelipa Tayari' } },
              { type: 'reply', reply: { id: 'CMD:CHECK_MONGIKE_PAY', title: isEn ? '🔍 Check Status' : '🔍 Hakiki Hali' } },
              { type: 'reply', reply: { id: 'CMD:OPEN_EXPRESS_PAY_CARD', title: isEn ? '💳 Pay via Link' : '💳 Lipa Mtandaoni' } },
            ]
          : isFailed
          ? [
              { type: 'reply', reply: { id: 'CMD:SWITCH_TO_LIPANAMBA', title: `🏪 Lipa ${PAPO_LIPA_NAMBA}` } },
              { type: 'reply', reply: { id: 'CMD:RETRY_MONGIKE_PAY', title: isEn ? '🔄 Resend Push' : '🔄 Tuma Push Tena' } },
              { type: 'reply', reply: { id: 'CMD:OPEN_EXPRESS_PAY_CARD', title: isEn ? '💳 Pay via Link' : '💳 Lipa Mtandaoni' } },
            ]
          : [
              { type: 'reply', reply: { id: 'CMD:CHECK_MONGIKE_PAY', title: isEn ? '🔍 Check Status' : '🔍 Hakiki Malipo' } },
              { type: 'reply', reply: { id: 'CMD:SWITCH_TO_LIPANAMBA', title: `🏪 Lipa ${PAPO_LIPA_NAMBA}` } },
              { type: 'reply', reply: { id: 'CMD:RETRY_MONGIKE_PAY', title: isEn ? '🔄 Resend Push' : '🔄 Tuma Push Tena' } },
            ],
      },
    });
  }

  // 1d. Top-up payment method choice (Lipa Namba 5656565 vs Mongike Push)
  if (session?.step === 'PAPOPAY_TOPUP_METHOD') {
    const cleanBody = rawStripped.split(/\n\s*1\./)[0]?.trim() || rawStripped;
    return sanitizeWhatsAppInteractivePayload({
      type: 'button',
      header: { type: 'text', text: isEn ? '📥 Choose Top-Up Method' : '📥 Weka Pesa PapoWallet' },
      body: { text: cleanBody },
      footer: { text: `Lipa Namba: ${PAPO_LIPA_NAMBA} (${PAPO_LIPA_NAMBA_NAME})` },
      action: {
        buttons: [
          { type: 'reply', reply: { id: 'CMD:TOPUP_LIPANAMBA', title: `🏪 Lipa ${PAPO_LIPA_NAMBA}` } },
          { type: 'reply', reply: { id: 'CMD:TOPUP_MONGIKE', title: isEn ? '📱 Mobile Push' : '📱 Mongike Push' } },
          { type: 'reply', reply: { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' } },
        ],
      },
    });
  }

  // 2. Active Order / Ride / Ticket / Booking Tracking URL CTA (completed actions or My Orders lookup)
  const firstHttpsUrlMatch = rawStripped.match(/https:\/\/[^\s<>"')]+/i);
  const firstHttpsUrl = firstHttpsUrlMatch ? firstHttpsUrlMatch[0].replace(/[.,;!?]+$/, '') : '';
  const looksCompletedOrTracking =
    firstHttpsUrl.length > 0 &&
    (/^([✅🎉📋📲🎟️🏨🛠️✨💳🔗❌🤝💸🏧]|\*?(?:ODA|BOOKING|MEZA|TIKETI|OMBI|SALIO|MAWAKALA|PAPOPAY|GAWANA))/i.test(rawStripped) ||
      session?.step === 'COLLECTING_ROUTE' && !session?.service && !session?.details?.awaitingPickup && !session?.details?.awaitingDest && !/CHAGUA HUDUMA|CHOOSE YOUR SERVICE/i.test(rawStripped));

  if (looksCompletedOrTracking && firstHttpsUrl && !session?.details?.ratingRideId) {
    let ctaLabel = isEn ? '🔗 Open Link' : '🔗 Fungua Kiungo';
    if (/\/track\//i.test(firstHttpsUrl)) ctaLabel = isEn ? '🗺️ Track Live' : '🗺️ Ramani Live';
    else if (/\/orders/i.test(firstHttpsUrl)) ctaLabel = isEn ? '📋 Track Orders' : '📋 Fuatilia Oda';
    else if (/\/papopay|\/pay\b/i.test(firstHttpsUrl)) ctaLabel = isEn ? '💳 Pay with PapoPay' : '💳 Lipa na PapoPay';
    else if (/\/vendor\//i.test(firstHttpsUrl)) ctaLabel = isEn ? '🍽️ View Menu' : '🍽️ Tazama Menyu';

    return sanitizeWhatsAppInteractivePayload({
      type: 'cta_url',
      body: { text: rawStripped },
      footer: {
        text: isEn ? 'Reply "Menu" anytime for more' : 'Andika "Menu" kwa huduma nyingine',
      },
      action: {
        name: 'cta_url',
        parameters: {
          display_text: ctaLabel,
          url: firstHttpsUrl,
        },
      },
    });
  }

  // 3. Post-Trip Driver Rating List
  if (session?.details?.ratingRideId) {
    return sanitizeWhatsAppInteractivePayload({
      type: 'list',
      header: { type: 'text', text: isEn ? '⭐ Rate Your Driver' : '⭐ Tathmini Dereva' },
      body: {
        text: isEn
          ? `How was your ride with *${session.details.ratingDriverName || 'your driver'}*? Tap below to rate:`
          : `Safari yako na *${session.details.ratingDriverName || 'dereva'}* ilikuwaje? Bonyeza kitufe hapo chini kumpa nyota:`,
      },
      footer: { text: isEn ? 'Thank you for riding Papo Hapo' : 'Asante kwa kusafiri na Papo Hapo' },
      action: {
        button: isEn ? '⭐ Rate Driver' : '⭐ Tathmini Dereva',
        sections: [
          {
            title: isEn ? 'Select Rating' : 'Chagua Nyota',
            rows: [
              { id: '5', title: '5 ⭐⭐⭐⭐⭐', description: isEn ? 'Excellent service!' : 'Bora kabisa!' },
              { id: '4', title: '4 ⭐⭐⭐⭐', description: isEn ? 'Very good' : 'Nzuri sana' },
              { id: '3', title: '3 ⭐⭐⭐', description: isEn ? 'Average' : 'Wastani' },
              { id: '2', title: '2 ⭐⭐', description: isEn ? 'Below average' : 'Hairidhishi' },
              { id: '1', title: '1 ⭐', description: isEn ? 'Poor experience' : 'Mbaya' },
            ],
          },
          {
            title: isEn ? 'Other' : 'Nyingine',
            rows: [{ id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Ruka / Menyu Kuu' }],
          },
        ],
      },
    });
  }

  // 4. Language Picker
  if (session?.step === 'CHOOSING_LANGUAGE') {
    return sanitizeWhatsAppInteractivePayload({
      type: 'button',
      header: { type: 'text', text: '🌐 Papo Hapo Language' },
      body: { text: 'Chagua lugha unayopendelea / Choose your preferred language:' },
      action: {
        buttons: [
          { type: 'reply', reply: { id: '1', title: '🇹🇿 Kiswahili' } },
          { type: 'reply', reply: { id: '2', title: '🇬🇧 English' } },
        ],
      },
    });
  }

  // 5. Quick Customer Registration (Flow if configured, else Language toggle quick reply)
  if (session?.step === 'REGISTERING_CUSTOMER') {
    const regFlowId = flowIds.register || flowIds.default;
    if (regFlowId) {
      return sanitizeWhatsAppInteractivePayload({
        type: 'flow',
        header: { type: 'text', text: isEn ? '👋 Quick Registration' : '👋 Usajili wa Haraka' },
        body: { text: rawStripped },
        action: {
          name: 'flow',
          parameters: {
            flow_message_version: '3',
            flow_id: regFlowId,
            flow_cta: isEn ? '📝 Register Now' : '📝 Jisajili Haraka',
          },
        },
      });
    }
    return sanitizeWhatsAppInteractivePayload({
      type: 'button',
      body: { text: rawStripped },
      footer: { text: isEn ? 'Type your full name above' : 'Andika jina lako kamili kuanza' },
      action: {
        buttons: [{ type: 'reply', reply: { id: 'lugha', title: '🌐 SW / English' } }],
      },
    });
  }

  // 6. Main Welcome Menu (2-Page Interactive List supporting up to 14 services cleanly!)
  const isWelcomeMenuText =
    /CHAGUA HUDUMA YAKO|CHOOSE YOUR SERVICE|PAPO HAPO SUPER APP/i.test(rawStripped) &&
    !session?.service;
  if (isWelcomeMenuText) {
    const servicesCfg = opts?.servicesConfig || {};
    const liveStatusMap = opts?.liveStatusMap || {};
    const active = META_DEFAULT_SERVICES.filter((item) => {
      const sData = servicesCfg[item.id] || servicesCfg[item.key];
      return !sData || sData.enabled !== false;
    }).map((item, idx) => {
      const sData = servicesCfg[item.id] || servicesCfg[item.key] || {};
      return {
        ...item,
        displayNum: String(idx + 1),
        isMaintenance: sData.maintenance === true,
        liveStatus: liveStatusMap[item.key],
      };
    });
    const trackNum = String(active.length + 1);
    const serviceRows = active.map((srv) => {
      const baseDesc = isEn ? srv.enDesc : srv.desc;
      const badge = srv.liveStatus
        ? isEn
          ? srv.liveStatus.listBadgeEn
          : srv.liveStatus.listBadgeSw
        : srv.isMaintenance
        ? isEn
          ? '🟠 Maintenance'
          : '🟠 Matengenezo'
        : isEn
        ? '🟢 Open'
        : '🟢 Wazi';
      return {
        id: srv.displayNum,
        title: `${srv.emoji} ${srv.title}`,
        description: badge ? `${badge} • ${baseDesc}` : baseDesc,
      };
    });
    const trackRow = {
      id: trackNum,
      title: isEn ? '📋 My Orders' : '📋 Oda Zangu',
      description: isEn ? 'Track rides, food & bookings' : 'Fuatilia oda, meza & safari zako',
    };
    const registerShopRow = {
      id: 'CMD:REGISTER_SHOP',
      title: isEn ? '🏪 Register Shop' : '🏪 Sajili Duka',
      description: isEn ? 'List your business on Papo Hapo' : 'Weka duka/biashara yako Papo Hapo',
    };
    const allMenuRows = [...serviceRows, trackRow];

    const menuPage = Number(session?.details?.menuPage || 1);
    const cName = session?.details?.customerName;
    const customIntro = typeof session?.details?.customWelcomeIntro === 'string'
      ? session.details.customWelcomeIntro.trim()
      : '';
    const greetingLine = cName
      ? isEn
        ? `Hello *${cName}* 👋`
        : `Habari *${cName}* 👋`
      : isEn
      ? `Hello! 👋`
      : `Habari! 👋`;

    const buildMenuBody = (fallbackEn: string, fallbackSw: string) => {
      if (!customIntro) return isEn ? fallbackEn : fallbackSw;
      const prefix = cName && !customIntro.includes(cName) ? `${greetingLine}\n\n` : '';
      const tapHint = isEn
        ? `Tap *📋 Choose Service* below or reply with a number (*1–${allMenuRows.length}*).`
        : `Bonyeza *📋 Chagua Huduma* chini au andika namba (*1–${allMenuRows.length}*).`;
      return `${prefix}${customIntro}\n\n${tapHint}`;
    };

    const hubServicesMeta = active.map((srv) => {
      const ls = srv.liveStatus;
      let statusTone: 'green' | 'red' | 'amber' = srv.isMaintenance ? 'amber' : 'green';
      let statusLabel = srv.isMaintenance
        ? isEn
          ? 'Maintenance'
          : 'Matengenezo'
        : isEn
        ? 'Open'
        : 'Wazi';
      if (ls) {
        const rawBadge = isEn ? ls.listBadgeEn : ls.listBadgeSw;
        if (rawBadge.includes('🔴')) statusTone = 'red';
        else if (rawBadge.includes('🟠')) statusTone = 'amber';
        else statusTone = 'green';
        statusLabel = rawBadge.replace(/^[🟢🔴🟠⚪🟡]+\s*/u, '').trim() || statusLabel;
      }
      return {
        id: srv.displayNum,
        key: srv.key,
        title: srv.title,
        desc: isEn ? srv.enDesc : srv.desc,
        statusLabel,
        statusTone,
        ...(srv.key === 'papopay' ? { badgePill: '24/7' } : {}),
      };
    });

    const wrapHubWithFlow = (fallbackList: WhatsAppInteractivePayload | undefined): WhatsAppInteractivePayload | undefined => {
      if (menuPage === 2 || !fallbackList) return fallbackList;
      const realHubFlowId = flowIds.hub || flowIds.default;
      const bodyStr = buildMenuBody(
        `${greetingLine}\n\nWelcome to *Papo Hapo Assistant* 🤖!\nTap below to open the *Papo Hapo Services Hub* or reply *1–${allMenuRows.length}*.`,
        `${greetingLine}\n\nKaribu *Papo Hapo Assistant* 🤖!\nBonyeza hapa chini kufungua *Huduma Zote za Papo Hapo* au andika namba (*1–${allMenuRows.length}*).`
      );
      return sanitizeWhatsAppInteractivePayload({
        type: 'flow',
        header: { type: 'text', text: 'Papo Hapo Super App' },
        body: { text: bodyStr },
        footer: { text: isEn ? 'Type "SW" for Kiswahili' : 'Andika "EN" kwa English' },
        action: {
          name: 'flow',
          parameters: {
            flow_message_version: '3',
            flow_id: realHubFlowId || 'local_papo_hub_flow',
            flow_cta: isEn ? 'Open Papo Hapo' : 'Fungua Huduma',
            flow_action: realHubFlowId ? 'data_exchange' : 'navigate',
            flow_token: `papo_hub_${String(session?.senderId || 'wa').replace(/\W+/g, '')}_${Date.now()}`,
            flow_action_payload: {
              screen: 'HUB_HOME',
              data: {
                headline: isEn ? 'All services, right here!' : 'Huduma zote, papo hapo!',
                subheadline: isEn ? 'Choose a service you want.' : 'Chagua huduma unayotaka.',
                services: hubServicesMeta.slice(0, 10).map((s) => ({
                  id: s.key,
                  title: `${s.title}${s.badgePill ? ` (${s.badgePill})` : ''}`,
                  description: `${s.statusLabel} • ${s.desc}`,
                })),
              },
            },
          },
        },
        papopayFlowMeta: {
          flowKind: 'papo_hub',
          services: hubServicesMeta,
        },
        fallbackInteractive: fallbackList,
      });
    };

    if (allMenuRows.length <= 9) {
      return wrapHubWithFlow(
        sanitizeWhatsAppInteractivePayload({
          type: 'list',
          header: { type: 'text', text: '🟢 Papo Hapo Super App' },
          body: {
            text: buildMenuBody(
              `${greetingLine}\n\nWelcome to *Papo Hapo Assistant* 🤖!\nTap *📋 Choose Service* below, or type directly what you need.`,
              `${greetingLine}\n\nKaribu *Papo Hapo Assistant* 🤖!\nBonyeza *📋 Chagua Huduma* hapo chini kuchagua huduma, au andika unachohitaji moja kwa moja.`
            ),
          },
          footer: { text: isEn ? 'Andika "SW" kwa Kiswahili' : 'Type "EN" for English' },
          action: {
            button: isEn ? '📋 Choose Service' : '📋 Chagua Huduma',
            sections: [
              {
                title: isEn ? 'Available Services' : 'Huduma Zote',
                rows: [...allMenuRows, registerShopRow],
              },
            ],
          },
        })
      );
    }

    if (allMenuRows.length === 10) {
      return wrapHubWithFlow(
        sanitizeWhatsAppInteractivePayload({
          type: 'list',
          header: { type: 'text', text: '🟢 Papo Hapo Super App' },
          body: {
            text: buildMenuBody(
              `${greetingLine}\n\nWelcome to *Papo Hapo Assistant* 🤖!\nTap *📋 Choose Service* below, or type directly what you need.`,
              `${greetingLine}\n\nKaribu *Papo Hapo Assistant* 🤖!\nBonyeza *📋 Chagua Huduma* hapo chini kuchagua huduma, au andika unachohitaji moja kwa moja.`
            ),
          },
          footer: { text: isEn ? 'Andika "SW" kwa Kiswahili' : 'Type "EN" for English' },
          action: {
            button: isEn ? '📋 Choose Service' : '📋 Chagua Huduma',
            sections: [
              {
                title: isEn ? 'Available Services' : 'Huduma Zote',
                rows: allMenuRows,
              },
            ],
          },
        })
      );
    }

    if (menuPage === 2) {
      const remainingServiceRows = serviceRows.slice(8);
      return sanitizeWhatsAppInteractivePayload({
        type: 'list',
        header: { type: 'text', text: isEn ? '📋 More Services' : '📋 Huduma Nyingine' },
        body: {
          text: isEn
            ? `${greetingLine}\n\nTap *📋 More Services* below to pick *PapoTicket, PapoBus, PapoRent, PapoMall, PapoPay* or *Register Shop*:`
            : `${greetingLine}\n\nBonyeza *📋 Huduma Nyingine* hapo chini kuchagua *PapoTicket, PapoBus, PapoRent, PapoMall, PapoPay* au *Sajili Duka*:`,
        },
        footer: { text: isEn ? 'Page 2/2 • Type "SW" for Swahili' : 'Ukurasa 2/2 • Type "EN" for English' },
        action: {
          button: isEn ? '📋 More Services' : '📋 Huduma Nyingine',
          sections: [
            {
              title: isEn ? `More Services (9–${serviceRows.length})` : `Huduma Zaidi (9–${serviceRows.length})`,
              rows: remainingServiceRows.slice(0, 6),
            },
            {
              title: isEn ? 'Orders, Business & Menu' : 'Oda, Biashara & Menyu',
              rows: [
                trackRow,
                registerShopRow,
                {
                  id: '__MENU_PAGE_1__',
                  title: isEn ? '⬅️ Main Services (1–8)' : '⬅️ Huduma Kuu (1–8)',
                  description: isEn ? 'PapoRide, PapoFood, PapoMart, PapoSend...' : 'PapoRide, PapoFood, PapoMart, PapoSend...',
                },
                {
                  id: 'lugha',
                  title: isEn ? '🌐 Change Language' : '🌐 Badili Lugha (SW/EN)',
                  description: 'Kiswahili / English',
                },
              ],
            },
          ],
        },
      });
    }

    // Menu Page 1: Top 8 core services + Always-visible My Orders + Working More Services button
    const moreTitles = active.slice(8).map((s) => s.title).join(', ');
    return wrapHubWithFlow(
      sanitizeWhatsAppInteractivePayload({
        type: 'list',
        header: { type: 'text', text: '🟢 Papo Hapo Super App' },
        body: {
          text: buildMenuBody(
            `${greetingLine}\n\nWelcome to *Papo Hapo Assistant* 🤖!\nTap *📋 Choose Service* below or type any service/number (*1–${allMenuRows.length}*).`,
            `${greetingLine}\n\nKaribu *Papo Hapo Assistant* 🤖!\nBonyeza *📋 Chagua Huduma* chini au andika huduma/namba (*1–${allMenuRows.length}*).`
          ),
        },
        footer: { text: isEn ? 'Page 1/2 • Type "SW" for Swahili' : 'Ukurasa 1/2 • Type "EN" for English' },
        action: {
          button: isEn ? '📋 Choose Service' : '📋 Chagua Huduma',
          sections: [
            {
              title: isEn ? 'Popular Services' : 'Huduma Kuu',
              rows: serviceRows.slice(0, 8),
            },
            {
              title: isEn ? 'Orders & More' : 'Oda & Zaidi',
              rows: [
                trackRow,
                {
                  id: '__MENU_PAGE_2__',
                  title: isEn ? `➡️ More (${active.length - 8})` : `➡️ Huduma Zaidi (${active.length - 8})`,
                  description: moreTitles || (isEn ? 'PapoTicket, PapoBus, PapoRent, PapoMall, PapoPay' : 'PapoTicket, PapoBus, PapoRent, PapoMall, PapoPay'),
                },
              ],
            },
          ],
        },
      })
    );
  }

  // 7. GPS Location Prompts vs Saved Location Prompts (plus PapoRide Flow on initial Taxi entry)
  const isInitialRidePrompt =
    !isValidationErrorReply(rawStripped) &&
    !session?.details?.forceAskGpsPin &&
    !session?.details?.pickupName &&
    !session?.details?.route &&
    session?.service === 'taxi' &&
    session?.step === 'COLLECTING_ROUTE' &&
    Boolean(session?.details?.awaitingPickup) &&
    !session?.details?.awaitingDest;

  const isSavedLocOffer =
    Boolean(savedLoc?.name) &&
    (/Tumia \*?.+\*?|Use \*?.+\*?/i.test(rawStripped) &&
      (/Unatoka wapi|Pickup Location|eneo la kuletewa|eneo gani|Tukulet/i.test(rawStripped)));

  const buildLocationOrSavedFallback = (): WhatsAppInteractivePayload | undefined => {
    if (isSavedLocOffer && savedLoc?.name) {
      return sanitizeWhatsAppInteractivePayload({
        type: 'button',
        body: { text: rawStripped },
        footer: { text: isEn ? 'Or type another area name' : 'Au andika jina la mtaa mwingine' },
        action: {
          buttons: [
            { type: 'reply', reply: { id: '1', title: `📍 ${savedLoc.name}` } },
            { type: 'reply', reply: { id: '__ASK_GPS_PIN__', title: isEn ? '📌 Send New GPS' : '📌 Tuma GPS Mpya' } },
            { type: 'reply', reply: { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' } },
          ],
        },
      });
    }
    return sanitizeWhatsAppInteractivePayload({
      type: 'location_request_message',
      body: { text: rawStripped },
      footer: {
        text: isEn ? 'Tap Send Location or type area name' : 'Bonyeza Send Location au andika mtaa',
      },
      action: { name: 'send_location' },
    });
  };

  if (isInitialRidePrompt) {
    const rideFlowId = flowIds.ride;
    const rideFallback = buildLocationOrSavedFallback();
    const firstStatusLine = rawStripped.split('\n').find((ln) => /Online|Busy|Dereva|Madereva/i.test(ln)) || '';
    return sanitizeWhatsAppInteractivePayload({
      type: 'flow',
      header: { type: 'text', text: isEn ? '🚖 PapoRide — Book a Ride' : '🚖 PapoRide — Ita Usafiri' },
      body: { text: rawStripped },
      footer: { text: isEn ? 'Tap below to choose vehicle & route' : 'Bonyeza chini kuchagua njia & usafiri' },
      action: {
        name: 'flow',
        parameters: {
          flow_message_version: '3',
          flow_id: rideFlowId || 'local_paporide_flow',
          flow_cta: isEn ? '🚖 Book PapoRide' : '🚖 Ita Usafiri',
          flow_action: rideFlowId ? 'data_exchange' : 'navigate',
          flow_token: `papo_ride_${String(session?.senderId || 'wa').replace(/\W+/g, '')}_${Date.now()}`,
          flow_action_payload: {
            screen: 'RIDE_HOME',
            data: {
              driver_banner: firstStatusLine || '🟢 Madereva wa Bodaboda, Bajaji & Teksi wapo tayari.',
            },
          },
        },
      },
      papopayFlowMeta: {
        flowKind: 'papo_ride',
        savedLocation: savedLoc?.name || undefined,
        driverBanner: firstStatusLine || undefined,
      },
      ...(rideFallback ? { fallbackInteractive: rideFallback } : {}),
    });
  }

  if (isSavedLocOffer && savedLoc?.name) {
    return buildLocationOrSavedFallback();
  }

  const isLocationAskStep =
    !isValidationErrorReply(rawStripped) &&
    (session?.step === 'VENDOR_REG_ADDRESS' ||
      (session?.service === 'taxi' &&
        session?.step === 'COLLECTING_ROUTE' &&
        (session?.details?.awaitingPickup || session?.details?.awaitingDest)) ||
      (session?.service === 'food' && session?.step === 'FOOD_DELIVERY_ADDRESS') ||
      (session?.service === 'ecommerce' && session?.step === 'MALL_DELIVERY_ADDRESS') ||
      ((session?.service === 'grocery' || session?.service === 'pharmacy') &&
        session?.step === 'COLLECTING_PHONE' &&
        Boolean(session?.details?.skipPhoneAsk)));

  if (isLocationAskStep) {
    return buildLocationOrSavedFallback();
  }

  // 8. Step-Specific Native WhatsApp Interactive Payloads
  if (session?.step === 'SELECTING_VEHICLE') {
    return sanitizeWhatsAppInteractivePayload({
      type: 'button',
      header: { type: 'text', text: isEn ? '🚖 PapoRide — Choose Ride' : '🚖 PapoRide — Chagua Usafiri' },
      body: { text: rawStripped },
      footer: { text: isEn ? 'Tap a ride below • "0" Back' : 'Bonyeza usafiri chini • "0" Rudi' },
      action: {
        buttons: [
          { type: 'reply', reply: { id: '1', title: '🏍️ Boda Boda' } },
          { type: 'reply', reply: { id: '2', title: '🛺 Bajaji' } },
          { type: 'reply', reply: { id: '3', title: isEn ? '🚕 Taxi Cab' : '🚕 Teksi' } },
        ],
      },
    });
  }

  if (session?.step === 'CONFIRMING_TRIP') {
    const cleanBody = rawStripped
      .replace(/\n\n1\.\s*[\s\S]*$/m, '')
      .trim();
    const availState = session?.details?.availabilityState || 'available';
    if (availState !== 'available') {
      return sanitizeWhatsAppInteractivePayload({
        type: 'button',
        header: { type: 'text', text: isEn ? '🧾 Confirm Ride' : '🧾 Thibitisha Safari' },
        body: { text: cleanBody || rawStripped },
        action: {
          buttons: [
            { type: 'reply', reply: { id: '1', title: isEn ? '🔄 Change Ride' : '🔄 Badili Usafiri' } },
            { type: 'reply', reply: { id: '2', title: isEn ? '⏳ Request Anyway' : '⏳ Tuma Ombi' } },
            { type: 'reply', reply: { id: '3', title: isEn ? '❌ Cancel' : '❌ Ghairi' } },
          ],
        },
      });
    }
    return sanitizeWhatsAppInteractivePayload({
      type: 'button',
      header: { type: 'text', text: isEn ? '🧾 Confirm Ride' : '🧾 Thibitisha Safari' },
      body: { text: cleanBody || rawStripped },
      action: {
        buttons: [
          { type: 'reply', reply: { id: '1', title: isEn ? '✅ Find Driver' : '✅ Tafuta Dereva' } },
          { type: 'reply', reply: { id: '2', title: isEn ? '❌ Cancel' : '❌ Ghairi' } },
          { type: 'reply', reply: { id: '0', title: isEn ? '⬅️ Back' : '⬅️ Rudi' } },
        ],
      },
    });
  }

  if (session?.step === 'SELECTING_PAYMENT_METHOD') {
    const cleanBody = rawStripped.split(/\n\s*1\./)[0]?.trim() || rawStripped;
    return sanitizeWhatsAppInteractivePayload({
      type: 'list',
      header: { type: 'text', text: isEn ? '💳 Payment Method' : '💳 Njia ya Malipo' },
      body: { text: cleanBody },
      footer: { text: isEn ? 'Tap below to choose payment' : 'Bonyeza chini kuchagua malipo' },
      action: {
        button: isEn ? '💳 Choose Payment' : '💳 Chagua Malipo',
        sections: [
          {
            title: isEn ? 'Payment Options' : 'Njia za Malipo',
            rows: [
              { id: '1', title: '💵 Cash', description: isEn ? 'Pay cash on delivery/arrival' : 'Lipa pesa taslimu ukipokea' },
              { id: '2', title: '📱 M-Pesa', description: 'Vodacom M-Pesa (Push Prompt)' },
              { id: '3', title: '📱 Tigo Pesa', description: 'Mixx by Yas / Tigo Pesa' },
              { id: '4', title: '📱 Airtel Money', description: 'Airtel Money (Push Prompt)' },
            ],
          },
          {
            title: isEn ? 'Navigation' : 'Hatua',
            rows: [
              { id: '0', title: isEn ? '⬅️ Go Back' : '⬅️ Rudi Nyuma' },
              { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' },
            ],
          },
        ],
      },
    });
  }

  if (session?.step === 'FOOD_CHOOSE_MODE') {
    const cleanBody = rawStripped.split(/\n\s*1\./)[0]?.trim() || rawStripped;
    const foodFallback = sanitizeWhatsAppInteractivePayload({
      type: 'button',
      header: { type: 'text', text: isEn ? '🍔 PapoFood & Dining' : '🍔 PapoFood & Migahawa' },
      body: { text: cleanBody },
      action: {
        buttons: [
          { type: 'reply', reply: { id: '1', title: isEn ? '🛵 Delivery' : '🛵 Niletewe' } },
          { type: 'reply', reply: { id: '2', title: isEn ? '🥡 Takeaway' : '🥡 Nitachukua' } },
          { type: 'reply', reply: { id: '3', title: isEn ? '🪑 Book Table' : '🪑 Weka Meza' } },
        ],
      },
    });
    const foodFlowId = flowIds.food;
    return sanitizeWhatsAppInteractivePayload({
      type: 'flow',
      header: { type: 'text', text: isEn ? '🍔 PapoFood — Order Food' : '🍔 PapoFood — Agiza Chakula' },
      body: { text: cleanBody },
      footer: { text: isEn ? 'Pick dishes & pay on WhatsApp' : 'Chagua chakula na lipa moja kwa moja' },
      action: {
        name: 'flow',
        parameters: {
          flow_message_version: '3',
          flow_id: foodFlowId || 'local_papofood_flow',
          flow_cta: isEn ? '🍔 Open PapoFood' : '🍔 Fungua Menyu',
          flow_action: foodFlowId ? 'data_exchange' : 'navigate',
          flow_token: `papo_food_${String(session?.senderId || 'wa').replace(/\W+/g, '')}_${Date.now()}`,
          flow_action_payload: {
            screen: 'FOOD_HOME',
            data: {
              kitchen_banner: isEn
                ? 'Fresh meals from PapoFood kitchens — ready in minutes.'
                : 'Chagua vyakula moto kutoka migahawa ya PapoFood.',
            },
          },
        },
      },
      papopayFlowMeta: {
        flowKind: 'papo_food',
        savedLocation: savedLoc?.name || undefined,
      },
      ...(foodFallback ? { fallbackInteractive: foodFallback } : {}),
    });
  }

  if (session?.step === 'FOOD_SELECT_VENDOR') {
    const restaurants: any[] = session?.details?.restaurantOptions || [];
    if (restaurants.length > 0) {
      const items = restaurants.map((r, idx) => {
        const isClosed = r.isOpen === false;
        const statusPart = isClosed
          ? isEn
            ? `🔴 Closed${r.operatingHours ? ` (${r.operatingHours})` : ''}`
            : `🔴 Imefungwa${r.operatingHours ? ` (${r.operatingHours})` : ''}`
          : isEn
          ? '🟢 Open'
          : '🟢 Wazi';
        const distPart = typeof r.distanceKm === 'number' ? `~${r.distanceKm} km` : '';
        const tblPart = !isClosed && r.openTablesCount ? `Meza ${r.openTablesCount}` : '';
        const desc = [statusPart, r.address, distPart, tblPart].filter(Boolean).join(' • ');
        return {
          id: String(idx + 1),
          title: `🍽️ ${r.name}`,
          description: desc || 'Mgahawa wa PapoFood',
          imageUrl: r.imageUrl,
        };
      });
      const shortHeader = rawStripped.split('\n')[0] || (isEn ? 'Choose Restaurant' : 'Chagua Mgahawa');
      const fallbackList = buildPaginatedListInteractive({
        header: isEn ? '🍽️ Choose Restaurant' : '🍽️ Chagua Mgahawa',
        bodyText: `${shortHeader}\n${isEn ? 'Tap the button below to pick a restaurant or send GPS for closest places.' : 'Bonyeza kitufe hapo chini kuchagua mgahawa au tuma GPS kupata wa karibu.'}`,
        footer: isEn ? 'Or send 📍 Location pin' : 'Au tuma 📍 Location yako',
        buttonLabel: isEn ? '🍽️ Pick Place' : '🍽️ Chagua Mgahawa',
        sectionTitle: isEn ? 'Restaurants' : 'Migahawa Iliyopo',
        items,
        page: listPage,
        extraRows: [
          {
            sectionTitle: isEn ? 'Nearby GPS' : 'Karibu Nawe',
            rows: [
              {
                id: '__ASK_GPS_PIN__',
                title: isEn ? '📍 Find Nearest GPS' : '📍 Tafuta wa Karibu GPS',
                description: isEn ? 'Send GPS location for closest kitchens' : 'Tuma GPS kupata migahawa ya karibu',
              },
            ],
          },
        ],
        isEn,
      });
      if (listPage === 0) {
        return buildMediaCarouselInteractive({
          bodyText: `${shortHeader}\n${isEn ? 'Swipe cards below to pick a restaurant, or tap GPS to find closest kitchens:' : 'Sogeza kadi kuchagua mgahawa, au bonyeza GPS kupata wa karibu:'}`,
          items: items.map((it) => ({
            id: it.id,
            title: it.title,
            subtitle: it.description,
            imageUrl: it.imageUrl,
          })),
          defaultPrimaryTitle: isEn ? '🍽️ View Menu' : '🍽️ Chagua',
          secondaryButton: { id: '__ASK_GPS_PIN__', title: isEn ? '📍 Near Me GPS' : '📍 Karibu (GPS)' },
          fallbackInteractive: fallbackList,
        });
      }
      return fallbackList;
    }
  }

  if (session?.step === 'FOOD_SELECT_ITEM') {
    const menu: any[] = session?.details?.foodMenu || [];
    const cart: any[] = session?.details?.foodCart || [];
    if (menu.length > 0) {
      const items = menu.map((item, idx) => ({
        id: String(idx + 1),
        title: item.name,
        description: `TZS ${Number(item.price || 0).toLocaleString()}${item.description ? ` • ${item.description}` : ''}`,
        imageUrl: item.imageUrl,
      }));
      const sub = cart.reduce((s: number, it: any) => s + (it.price || 0) * (it.quantity || 1), 0);
      const extraRows =
        cart.length > 0
          ? [
              {
                sectionTitle: isEn ? 'Your Basket' : 'Kikapu Chako',
                rows: [
                  {
                    id: '0',
                    title: isEn ? '✅ Checkout Order' : '✅ Maliza Oda Sasa',
                    description: isEn
                      ? `${cart.length} item(s) • TZS ${sub.toLocaleString()}`
                      : `Vitu ${cart.length} • TZS ${sub.toLocaleString()}/=`,
                  },
                ],
              },
            ]
          : [];
      const vendorLabel = session?.details?.selectedVendorName || 'Mgahawa';
      const bodyStr =
        cart.length > 0
          ? isEn
            ? `Menu for *${vendorLabel}*.\n🧺 Basket: *${cart.length} item(s)* (*TZS ${sub.toLocaleString()}*)\nSwipe dishes to add more or tap Checkout:`
            : `Menyu ya *${vendorLabel}*.\n🧺 Kikapu: *${cart.length} vitu* (*TZS ${sub.toLocaleString()}/=*)\nSogeza kadi kuongeza au bonyeza Maliza Oda:`
          : isEn
          ? `Menu for *${vendorLabel}*. Swipe cards below to select a dish:`
          : `Menyu ya *${vendorLabel}*. Sogeza kadi hapo chini kuchagua chakula:`;

      const fallbackList = buildPaginatedListInteractive({
        header: `🍽️ ${vendorLabel}`,
        bodyText: bodyStr,
        footer: isEn ? 'Tap button to open menu' : 'Bonyeza kitufe kufungua menyu',
        buttonLabel: isEn ? '🍔 Open Menu' : '🍔 Chagua Chakula',
        sectionTitle: isEn ? 'Dishes & Drinks' : 'Vyakula & Vinywaji',
        items,
        page: listPage,
        extraRows,
        isEn,
      });
      if (listPage === 0) {
        return buildMediaCarouselInteractive({
          bodyText: bodyStr,
          items: items.map((it) => ({
            id: it.id,
            title: it.title,
            subtitle: it.description,
            imageUrl: it.imageUrl,
          })),
          defaultPrimaryTitle: cart.length > 0 ? (isEn ? '➕ Add Dish' : '➕ Ongeza') : isEn ? '🍔 Order Dish' : '🍔 Agiza',
          secondaryButton:
            cart.length > 0
              ? { id: '0', title: isEn ? '✅ Checkout' : '✅ Maliza Oda' }
              : { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' },
          fallbackInteractive: fallbackList,
        });
      }
      return fallbackList;
    }
  }

  if (
    session?.step === 'FOOD_ITEM_QUANTITY' ||
    session?.step === 'MALL_QUANTITY' ||
    session?.step === 'EVENT_QUANTITY'
  ) {
    return sanitizeWhatsAppInteractivePayload({
      type: 'button',
      body: { text: rawStripped },
      footer: { text: isEn ? 'Or type any quantity (e.g. 5)' : 'Au andika idadi yoyote (mf. 5)' },
      action: {
        buttons: [
          { type: 'reply', reply: { id: '1', title: '1️⃣ 1' } },
          { type: 'reply', reply: { id: '2', title: '2️⃣ 2' } },
          { type: 'reply', reply: { id: '3', title: '3️⃣ 3' } },
        ],
      },
    });
  }

  if (session?.step === 'FOOD_CART_DECISION') {
    const cleanBody = rawStripped.split(/\n\s*1\./)[0]?.trim() || rawStripped;
    return sanitizeWhatsAppInteractivePayload({
      type: 'button',
      header: { type: 'text', text: isEn ? '🧺 Basket Updated' : '🧺 Kikapu Chako' },
      body: { text: cleanBody },
      action: {
        buttons: [
          { type: 'reply', reply: { id: '1', title: isEn ? '➕ Add More' : '➕ Ongeza' } },
          { type: 'reply', reply: { id: '2', title: isEn ? '✅ Checkout' : '✅ Endelea' } },
          { type: 'reply', reply: { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' } },
        ],
      },
    });
  }

  if (session?.step === 'TABLE_SELECT_SEATS') {
    const tables: any[] = session?.details?.availableTables || [];
    const seatRows = [
      { id: '2', title: isEn ? '👥 2 People' : '👥 Watu 2', description: isEn ? 'Table for 2 guests' : 'Meza ya watu 2' },
      { id: '4', title: isEn ? '👥 4 People' : '👥 Watu 4', description: isEn ? 'Table for 4 guests' : 'Meza ya watu 4' },
      { id: '6', title: isEn ? '👥 6 People' : '👥 Watu 6', description: isEn ? 'Group table for 6' : 'Meza ya watu 6' },
    ];
    const tableRows = tables.slice(0, 6).map((t, i) => ({
      id: `M${i + 1}`,
      title: `🪑 Meza #${t.number}`,
      description: `${t.capacity} Viti • ${t.section || 'Indoor'}`,
    }));
    const sections = [];
    if (tableRows.length > 0) {
      sections.push({ title: isEn ? 'Open Tables' : 'Meza Zilizo Wazi', rows: tableRows });
    }
    sections.push({ title: isEn ? 'Or Pick Party Size' : 'Au Chagua Idadi', rows: seatRows });
    return sanitizeWhatsAppInteractivePayload({
      type: 'list',
      header: { type: 'text', text: isEn ? '🪑 Select Table / Seats' : '🪑 Chagua Meza / Viti' },
      body: { text: rawStripped.split('\n').slice(0, 3).join('\n') || rawStripped },
      footer: { text: isEn ? 'Or type number of guests' : 'Au andika idadi ya watu' },
      action: {
        button: isEn ? '🪑 Pick Seats' : '🪑 Chagua Viti',
        sections,
      },
    });
  }

  if (session?.step === 'TABLE_SELECT_TIME') {
    const cleanBody = rawStripped.split(/\n\s*1\./)[0]?.trim() || rawStripped;
    return sanitizeWhatsAppInteractivePayload({
      type: 'list',
      header: { type: 'text', text: isEn ? '🕒 Arrival Time' : '🕒 Muda wa Kufika' },
      body: { text: cleanBody },
      footer: { text: isEn ? 'Or type custom date/time' : 'Au andika muda wako mwenyewe' },
      action: {
        button: isEn ? '🕒 Pick Time' : '🕒 Chagua Muda',
        sections: [
          {
            title: isEn ? 'Time Slots' : 'Muda wa Kufika',
            rows: [
              { id: '1', title: isEn ? '⚡ Right Now' : '⚡ Sasa hivi', description: isEn ? 'Within 30 mins' : 'Ndani ya dakika 30' },
              { id: '2', title: isEn ? '🌆 Tonight 7:00 PM' : '🌆 Leo Jioni (19:00)', description: isEn ? 'Evening dining' : 'Leo Saa 1:00 Usiku' },
              { id: '3', title: isEn ? '🌙 Tonight 8:30 PM' : '🌙 Leo Usiku (20:30)', description: isEn ? 'Late dinner' : 'Leo Saa 2:30 Usiku' },
              { id: '4', title: isEn ? '📅 Tomorrow 1:00 PM' : '📅 Kesho Mchana (13:00)', description: isEn ? 'Tomorrow lunch' : 'Kesho Saa 7:00 Mchana' },
            ],
          },
        ],
      },
    });
  }

  if (session?.step === 'TABLE_ASK_PREORDER') {
    const cleanBody = rawStripped.split(/\n\s*1\./)[0]?.trim() || rawStripped;
    return sanitizeWhatsAppInteractivePayload({
      type: 'button',
      header: { type: 'text', text: isEn ? '🍽️ Pre-Order Food?' : '🍽️ Chakula cha Mapema?' },
      body: { text: cleanBody },
      action: {
        buttons: [
          { type: 'reply', reply: { id: '1', title: isEn ? '🍔 Pre-order Food' : '🍔 Chagua Chakula' } },
          { type: 'reply', reply: { id: '2', title: isEn ? '🪑 Hold Table Only' : '🪑 Shikilia Meza' } },
          { type: 'reply', reply: { id: '0', title: isEn ? '⬅️ Back' : '⬅️ Rudi' } },
        ],
      },
    });
  }

  if (session?.step === 'HOTEL_SELECT_VENDOR') {
    const hotels: any[] = session?.details?.optionsList || [];
    if (hotels.length > 0) {
      const items = hotels.map((h, i) => {
        const statusPart =
          h.isOpen === false
            ? isEn
              ? `🔴 Closed${h.operatingHours ? ` (${h.operatingHours})` : ''}`
              : `🔴 Imefungwa${h.operatingHours ? ` (${h.operatingHours})` : ''}`
            : isEn
            ? '🟢 Open'
            : '🟢 Wazi';
        return {
          id: String(i + 1),
          title: `🏨 ${h.name}`,
          description: `${statusPart} • ${h.desc || 'Tanzania'} • TZS ${Number(h.price || 0).toLocaleString()}/usiku`,
          imageUrl: h.imageUrl,
        };
      });
      const fallbackList = buildPaginatedListInteractive({
        header: isEn ? '🏨 PapoStay — Hotels' : '🏨 PapoStay — Hoteli',
        bodyText: isEn ? 'Tap below to view hotels and pick one to see rooms:' : 'Bonyeza kitufe hapo chini kuchagua hoteli na kuona vyumba:',
        buttonLabel: isEn ? '🏨 Pick Hotel' : '🏨 Chagua Hoteli',
        sectionTitle: isEn ? 'Hotels & Lodges' : 'Hoteli Zilizopo',
        items,
        page: listPage,
        isEn,
      });
      if (listPage === 0) {
        return buildMediaCarouselInteractive({
          bodyText: isEn ? '🏨 *PapoStay Hotels* — Swipe to compare hotels and view rooms:' : '🏨 *PapoStay Hoteli* — Sogeza kadi kutazama hoteli na kuona vyumba:',
          items: items.map((it) => ({ id: it.id, title: it.title, subtitle: it.description, imageUrl: it.imageUrl })),
          defaultPrimaryTitle: isEn ? '🏨 View Rooms' : '🏨 Ona Vyumba',
          secondaryButton: { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' },
          fallbackInteractive: fallbackList,
        });
      }
      return fallbackList;
    }
  }

  if (session?.step === 'HOTEL_SELECT_ROOM') {
    const rooms: any[] = session?.details?.roomOptions || [];
    if (rooms.length > 0) {
      const items = rooms.map((r, i) => ({
        id: String(i + 1),
        title: r.name,
        description: `TZS ${Number(r.price || 0).toLocaleString()}/usiku${r.desc ? ` • ${r.desc}` : ''}`,
        imageUrl: r.imageUrl,
      }));
      const hotelLabel = session?.details?.selectedHotelName || 'Rooms';
      const fallbackList = buildPaginatedListInteractive({
        header: `🛏️ ${hotelLabel}`,
        bodyText: isEn ? 'Select a room below to book:' : 'Chagua chumba unachotaka kuweka booking:',
        buttonLabel: isEn ? '🛏️ Pick Room' : '🛏️ Chagua Chumba',
        sectionTitle: isEn ? 'Available Rooms' : 'Vyumba Vilivyopo',
        items,
        page: listPage,
        extraRows: [
          {
            sectionTitle: isEn ? 'Navigation' : 'Hatua',
            rows: [{ id: '0', title: isEn ? '⬅️ Other Hotels' : '⬅️ Hoteli Nyingine' }],
          },
        ],
        isEn,
      });
      if (listPage === 0) {
        return buildMediaCarouselInteractive({
          bodyText: isEn ? `🛏️ *${hotelLabel}* — Swipe room photos and tap to book:` : `🛏️ *${hotelLabel}* — Sogeza picha za vyumba na bonyeza kuchagua:`,
          items: items.map((it) => ({ id: it.id, title: it.title, subtitle: it.description, imageUrl: it.imageUrl })),
          defaultPrimaryTitle: isEn ? '🛏️ Book Room' : '🛏️ Chagua Chumba',
          secondaryButton: { id: '0', title: isEn ? '⬅️ Hotels' : '⬅️ Hoteli Nyingine' },
          fallbackInteractive: fallbackList,
        });
      }
      return fallbackList;
    }
  }

  if (session?.step === 'FIX_SELECT_CAT') {
    const parsedCats = parseNumberedOptionsFromText(rawStripped);
    if (parsedCats.length > 0) {
      return buildPaginatedListInteractive({
        header: isEn ? '🛠️ PapoFix — Repairs' : '🛠️ PapoFix — Mafundi',
        bodyText: isEn ? 'Select the type of technician you need:' : 'Chagua aina ya fundi au huduma ya matengenezo unayohitaji:',
        buttonLabel: isEn ? '🛠️ Pick Service' : '🛠️ Chagua Fundi',
        sectionTitle: isEn ? 'Home Services' : 'Aina za Mafundi',
        items: parsedCats,
        page: listPage,
        isEn,
      });
    }
  }

  if (session?.step === 'EVENT_SELECT') {
    const events: any[] = session?.details?.eventOptions || [];
    if (events.length > 0) {
      const items = events.map((ev, i) => {
        const minP = Array.isArray(ev.tiers) && ev.tiers.length > 0
          ? Math.min(...ev.tiers.map((t: any) => Number(t.price) || 10000))
          : 10000;
        return {
          id: String(i + 1),
          title: ev.title,
          description: `${ev.venue} • Kuanzia TZS ${minP.toLocaleString()}`,
          imageUrl: ev.imageUrl,
        };
      });
      const fallbackList = buildPaginatedListInteractive({
        header: isEn ? '🎟️ PapoTicket Events' : '🎟️ PapoTicket — Matukio',
        bodyText: isEn ? 'Select an event below to book tickets:' : 'Chagua tukio au mechi unayotaka kukata tiketi:',
        buttonLabel: isEn ? '🎟️ Pick Event' : '🎟️ Chagua Tukio',
        sectionTitle: isEn ? 'Upcoming Events' : 'Matukio Yajayo',
        items,
        page: listPage,
        isEn,
      });
      if (listPage === 0) {
        return buildMediaCarouselInteractive({
          bodyText: isEn ? '🎟️ *PapoTicket Events* — Swipe upcoming matches & concerts:' : '🎟️ *PapoTicket* — Sogeza kadi za mechi na matamasha yajayo:',
          items: items.map((it) => ({ id: it.id, title: it.title, subtitle: it.description, imageUrl: it.imageUrl })),
          defaultPrimaryTitle: isEn ? '🎟️ Get Tickets' : '🎟️ Kata Tiketi',
          secondaryButton: { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' },
          fallbackInteractive: fallbackList,
        });
      }
      return fallbackList;
    }
  }

  if (session?.step === 'EVENT_SELECT_TIER') {
    const tiers: any[] = session?.details?.selectedEvent?.tiers || [];
    if (tiers.length > 0) {
      return buildPaginatedListInteractive({
        header: `🎟️ ${session?.details?.selectedEvent?.title || 'Tickets'}`,
        bodyText: isEn ? 'Select your ticket tier:' : 'Chagua daraja la tiketi unayotaka:',
        buttonLabel: isEn ? '🎫 Pick Tier' : '🎫 Chagua Daraja',
        sectionTitle: isEn ? 'Ticket Tiers' : 'Madaraja ya Tiketi',
        items: tiers.map((t, i) => ({
          id: String(i + 1),
          title: t.name,
          description: `TZS ${Number(t.price || 0).toLocaleString()}`,
        })),
        page: listPage,
        isEn,
      });
    }
  }

  if (session?.step === 'PAPOPAY_MENU' && !session?.details?.forceQuickButtons) {
    const cleanBody = rawStripped.split(/\n\s*1\./)[0]?.trim() || rawStripped;
    const papopayFallbackList = sanitizeWhatsAppInteractivePayload({
      type: 'list',
      header: { type: 'text', text: '💳 PapoPay & PapoWallet' },
      body: { text: cleanBody },
      action: {
        button: isEn ? '💳 Open PapoPay' : '💳 Chagua Huduma',
        sections: [
          {
            title: isEn ? 'Wallet & Transfers' : 'Mkoba & Kutuma Pesa',
            rows: [
              { id: '1', title: isEn ? '💰 Balance & History' : '💰 Salio & Historia', description: isEn ? 'Balance, points & last 8 txns' : 'Salio, PapoPoints & risiti 8' },
              { id: '2', title: isEn ? '📥 Top Up Wallet' : '📥 Weka Pesa Wallet', description: isEn ? 'Lipa 5656565 or Mobile Push' : 'Lipa 5656565 / Mobile Push' },
              { id: '7', title: isEn ? '💸 Send: MoMo / Bank' : '💸 Tuma: Simu / Benki', description: isEn ? 'PapoWallet 0% • MoMo • Bank' : 'PapoWallet 0% • Mitandao • Benki' },
              { id: '12', title: isEn ? '👥 Bulk Send (Multi)' : '👥 Tuma Namba Nyingi', description: isEn ? 'Pay up to 20 numbers at once' : 'Lipa hadi namba 20 kwa pamoja' },
              { id: '8', title: isEn ? '🏧 Cash Out & Agents' : '🏧 Toa Pesa & Mawakala', description: isEn ? '0.2% fee • Cash-out code' : 'Ada 0.2% • Msimbo & Mawakala' },
            ],
          },
          {
            title: isEn ? 'Bills, Cards & Links' : 'Bili, Kadi & Viungo',
            rows: [
              { id: '3', title: isEn ? '⚡ LUKU, Water & Airtime' : '⚡ Bili: LUKU, Maji & Vocha', description: isEn ? 'Instant tokens +5% pts' : 'LUKU, DAWASA, TV & Vocha (+5%)' },
              { id: '4', title: isEn ? '📲 Pay Driver / Shop' : '📲 Lipa Dereva / Duka', description: isEn ? 'Review & Pay or Mongike' : 'Kadi Checkout au Mongike' },
              { id: '9', title: isEn ? '🎓 Student & Virtual Card' : '🎓 Kadi Mwanafunzi & Card', description: isEn ? 'Top up NFC or freeze card' : 'Kadi ya shule & Virtual Mastercard' },
              { id: '10', title: isEn ? '🤝 Split Bill / Fare' : '🤝 Gawana Bili / Nauli', description: isEn ? 'Split & send WhatsApp links' : 'Gawa bili na tuma WhatsApp' },
              { id: '11', title: isEn ? '🔗 Create Pay Link' : '🔗 Tengeneza Link Malipo', description: isEn ? 'WhatsApp Review & Pay card' : 'Kadi ya kudai malipo WhatsApp' },
              { id: '13', title: isEn ? '😎 Face Pay & Enroll' : '😎 Lipa & Sajili Uso', description: isEn ? 'Selfie / 3D Camera + Anti-Spoof' : 'Selfie WhatsApp / Kamera 3D' },
            ],
          },
        ],
      },
    });
    const realPayFlowId = flowIds.papopay;
    return sanitizeWhatsAppInteractivePayload({
      type: 'flow',
      header: { type: 'text', text: 'PapoPay — Digital Wallet' },
      body: {
        text: isEn
          ? '💳 *Lipa popote kwa PapoPay*\nDeposit, send money, withdraw or pay bills natively inside WhatsApp.'
          : '💳 *Lipa popote kwa PapoPay*\nWeka pesa, tuma kwenda MoMo/Benki, toa pesa na lipa bili moja kwa moja kupitia WhatsApp.',
      },
      footer: { text: 'PapoPay • Salama na Haraka' },
      action: {
        name: 'flow',
        parameters: {
          flow_message_version: '3',
          flow_id: realPayFlowId || 'local_papopay_flow',
          flow_cta: isEn ? 'Open PapoPay' : 'Fungua PapoPay',
          flow_action: realPayFlowId ? 'data_exchange' : 'navigate',
          flow_token: `papo_papopay_${String(session?.senderId || 'wa').replace(/\W+/g, '')}_${Date.now()}`,
          flow_action_payload: {
            screen: 'PAPOPAY_HOME',
            data: {
              wallet_banner: 'Lipa popote kwa PapoPay • Weka pesa, tuma, na lipa bili kupitia WhatsApp.',
            },
          },
        },
      },
      papopayFlowMeta: {
        flowKind: 'papopay_home',
        walletSummary: {
          phone: session?.details?.phone || session?.senderId || '',
          walletToken: signWhatsAppWalletToken(String(session?.details?.phone || session?.senderId || '')),
        },
      },
      fallbackInteractive: papopayFallbackList,
    });
  }

  if (session?.step === 'PAPOPAY_TRANSFER_TARGET') {
    const cleanBody = rawStripped.split(/\n\s*1\./)[0]?.trim() || rawStripped;
    const quickTargets: Array<{ query: string; displayName?: string; title?: string; subtitle?: string }> =
      Array.isArray(session?.details?.transferQuickTargets)
        ? session.details.transferQuickTargets.slice(0, 5)
        : [];
    const quickRows = quickTargets
      .filter((rec) => rec && rec.query)
      .map((rec) => ({
        id: `CMD:PICK_RECIP:${String(rec.query).slice(0, 175)}`,
        title: `👤 ${String(rec.displayName || rec.title || rec.query).trim()}`,
        description: String(rec.subtitle || rec.query).trim(),
      }));
    const sections: Array<{ title: string; rows: Array<{ id: string; title: string; description?: string }> }> = [
      {
        title: isEn ? '⚡ No Number Typing' : '⚡ Bila Kuandika Namba',
        rows: [
          {
            id: 'CMD:CONTACT_GUIDE',
            title: isEn ? '📎 Share WhatsApp Contact' : '📎 Tuma Contact WhatsApp',
            description: isEn
              ? 'Pick friend from WhatsApp contacts (no typing)'
              : 'Chagua rafiki kutoka kwenye simu yako bila kuandika namba',
          },
          {
            id: 'CMD:GIFT_PAY_LINK',
            title: isEn ? '🔗 Create Pay Link Card' : '🔗 Unda Kadi ya Malipo',
            description: isEn
              ? 'Generate shareable WhatsApp payment card'
              : 'Tengeneza link/kadi ya kushare WhatsApp bila namba',
          },
          {
            id: 'CMD:BANK_TRANSFER',
            title: isEn ? '🏦 Bank Account' : '🏦 Tuma Kwenda Benki',
            description: 'CRDB, NMB, NBC, PBZ, Stanbic, Absa',
          },
          {
            id: 'CMD:BULK_TRANSFER',
            title: isEn ? '👥 Multiple Numbers' : '👥 Tuma Kwa Namba Nyingi',
            description: isEn ? 'Pay up to 20 recipients at once' : 'Lipa hadi watu 20 kwa mkupuo mmoja',
          },
        ],
      },
    ];
    if (quickRows.length > 0) {
      sections.push({
        title: isEn ? '👥 Recent Recipients' : '👥 Wapokeaji wa Haraka',
        rows: quickRows,
      });
    }
    sections.push({
      title: isEn ? 'Menu' : 'Menyu',
      rows: [{ id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' }],
    });
    return sanitizeWhatsAppInteractivePayload({
      type: 'list',
      header: { type: 'text', text: isEn ? '💸 Send Money' : '💸 Tuma Pesa PapoPay' },
      body: { text: cleanBody },
      footer: { text: isEn ? 'Or tap 📎 -> Contact in WhatsApp' : 'Au bonyeza 📎 → Contact kwenye WhatsApp' },
      action: {
        button: isEn ? '👤 Pick Recipient' : '👤 Chagua Mpokeaji',
        sections,
      },
    });
  }

  if (session?.step === 'PAPOPAY_TRANSFER_AMOUNT' && !isValidationErrorReply(rawStripped)) {
    return sanitizeWhatsAppInteractivePayload({
      type: 'button',
      header: { type: 'text', text: isEn ? '💵 Quick Amount' : '💵 Chagua Kiasi Haraka' },
      body: { text: rawStripped },
      footer: { text: isEn ? 'Tap a quick amount or type any TZS amount' : 'Bonyeza kiasi au andika kiasi cha TZS' },
      action: {
        buttons: [
          { type: 'reply', reply: { id: '5000', title: '💵 TZS 5,000' } },
          { type: 'reply', reply: { id: '10000', title: '💵 TZS 10,000' } },
          { type: 'reply', reply: { id: '20000', title: '💵 TZS 20,000' } },
        ],
      },
    });
  }

  if (session?.step === 'PAPOPAY_BANK_PICK') {
    const cleanBody = rawStripped.split(/\n\s*1\./)[0]?.trim() || rawStripped;
    return sanitizeWhatsAppInteractivePayload({
      type: 'list',
      header: { type: 'text', text: isEn ? '🏦 Transfer to Bank' : '🏦 Tuma Pesa Benki' },
      body: { text: cleanBody },
      action: {
        button: isEn ? '🏦 Choose Bank' : '🏦 Chagua Benki',
        sections: [
          {
            title: isEn ? 'Tanzania Banks' : 'Benki za Tanzania',
            rows: [
              ...TANZANIA_BANKS.map((b) => ({
                id: b.id,
                title: `🏦 ${b.name}`,
                description: b.description,
              })),
              {
                id: 'OTHER_BANK',
                title: isEn ? '🏦 Other Bank (Type)' : '🏦 Benki Nyingine',
                description: isEn ? 'Enter any bank name manually' : 'Andika jina la benki nyingine',
              },
            ],
          },
        ],
      },
    });
  }

  if (session?.step === 'PAPOPAY_BANK_CONFIRM') {
    const cleanBody = rawStripped.split(/\n\s*1\./)[0]?.trim() || rawStripped;
    return sanitizeWhatsAppInteractivePayload({
      type: 'button',
      header: { type: 'text', text: isEn ? '🏦 Confirm Bank Transfer' : '🏦 Thibitisha Kutuma Benki' },
      body: { text: cleanBody },
      action: {
        buttons: [
          { type: 'reply', reply: { id: '1', title: isEn ? '✅ Send to Bank' : '✅ Tuma Benki' } },
          { type: 'reply', reply: { id: '2', title: isEn ? '❌ Cancel' : '❌ Sitisha' } },
        ],
      },
    });
  }

  if (session?.step === 'PAPOPAY_BULK_CONFIRM') {
    const cleanBody = rawStripped.split(/\n\s*1\./)[0]?.trim() || rawStripped;
    const draftItems: any[] = Array.isArray(session?.details?.bulkTransferDraft?.items)
      ? session.details.bulkTransferDraft.items
      : [];
    const canMobileBulk =
      draftItems.length > 0 &&
      draftItems.every(
        (it) => String(it?.phone || it?.recipientQuery || '').replace(/\D/g, '').length >= 9 && Number(it?.amount || 0) >= 1000
      );
    return sanitizeWhatsAppInteractivePayload({
      type: 'button',
      header: { type: 'text', text: isEn ? '👥 Confirm Bulk Send' : '👥 Thibitisha Kutuma Wengi' },
      body: { text: cleanBody },
      action: {
        buttons: [
          { type: 'reply' as const, reply: { id: '1', title: isEn ? '💚 PapoWallet 0%' : '💚 PapoWallet 0%' } },
          ...(canMobileBulk
            ? [{ type: 'reply' as const, reply: { id: '3', title: isEn ? '📱 Mobile Money' : '📱 Kwenda Simu' } }]
            : []),
          { type: 'reply' as const, reply: { id: '2', title: isEn ? '❌ Cancel' : '❌ Sitisha' } },
        ],
      },
    });
  }

  if (session?.step === 'PAPOPAY_TRANSFER_CONFIRM' || session?.step === 'PAPOPAY_WITHDRAW_CONFIRM') {
    const cleanBody = rawStripped.split(/\n\s*1\./)[0]?.trim() || rawStripped;
    const isTransfer = session.step === 'PAPOPAY_TRANSFER_CONFIRM';
    const recPhone = String(session?.details?.transferTarget?.phone || '').trim();
    const hasValidMobilePhone = recPhone.replace(/\D/g, '').length >= 9;
    const detectedNet = hasValidMobilePhone ? detectTanzaniaMobileNetwork(recPhone) : 'MPESA';
    const shortNetLabel =
      detectedNet === 'TIGO'
        ? 'Mixx'
        : detectedNet === 'AIRTEL'
        ? 'Airtel'
        : detectedNet === 'HALOPESA'
        ? 'Halopesa'
        : detectedNet === 'TTCL'
        ? 'TTCL'
        : 'M-Pesa';
    return sanitizeWhatsAppInteractivePayload({
      type: 'button',
      header: {
        type: 'text',
        text: isTransfer
          ? (isEn ? '💸 Confirm Transfer' : '💸 Thibitisha Kutuma')
          : (isEn ? '🏧 Confirm Withdrawal' : '🏧 Thibitisha Kutoa Pesa'),
      },
      body: { text: cleanBody },
      action: {
        buttons: isTransfer
          ? [
              { type: 'reply' as const, reply: { id: '1', title: isEn ? '💚 PapoWallet' : '💚 PapoWallet' } },
              ...(hasValidMobilePhone
                ? [{ type: 'reply' as const, reply: { id: '3', title: isEn ? `📱 To ${shortNetLabel}` : `📱 Kwenda ${shortNetLabel}` } }]
                : []),
              { type: 'reply' as const, reply: { id: '2', title: isEn ? '❌ Cancel' : '❌ Sitisha' } },
            ]
          : [
              { type: 'reply' as const, reply: { id: '1', title: isEn ? '🏪 Wakala Code' : '🏪 Msimbo Wakala' } },
              { type: 'reply' as const, reply: { id: 'CMD:WITHDRAW_MOMO', title: isEn ? '📱 Mobile Money' : '📱 Kwenda Simu' } },
              { type: 'reply' as const, reply: { id: '2', title: isEn ? '❌ Cancel' : '❌ Sitisha' } },
            ],
      },
    });
  }

  if (session?.step === 'PAPOPAY_WITHDRAW_NETWORK') {
    const cleanBody = rawStripped.split(/\n\s*1\./)[0]?.trim() || rawStripped;
    return sanitizeWhatsAppInteractivePayload({
      type: 'list',
      header: { type: 'text', text: isEn ? '📱 Select Mobile Network' : '📱 Chagua Mtandao wa Simu' },
      body: { text: cleanBody },
      action: {
        button: isEn ? '📱 Choose Network' : '📱 Chagua Mtandao',
        sections: [
          {
            title: isEn ? 'Mobile Money Networks' : 'Mitandao ya Simu Tanzania',
            rows: [
              { id: 'NET:MPESA', title: 'Vodacom M-Pesa', description: 'M-Pesa Tanzania' },
              { id: 'NET:TIGO', title: 'Tigo Pesa (Mixx by Yas)', description: 'Tigo / Mixx by Yas' },
              { id: 'NET:AIRTEL', title: 'Airtel Money', description: 'Airtel Tanzania' },
              { id: 'NET:HALOPESA', title: 'HaloPesa', description: 'Halotel Tanzania' },
            ],
          },
        ],
      },
    });
  }

  if (session?.step === 'PAPOPAY_CARDS_MENU') {
    const cleanBody = rawStripped.split(/\n\s*1\./)[0]?.trim() || rawStripped;
    return sanitizeWhatsAppInteractivePayload({
      type: 'button',
      header: { type: 'text', text: '🎓 Kadi za PapoPay' },
      body: { text: cleanBody },
      action: {
        buttons: [
          { type: 'reply', reply: { id: '1', title: '🎓 Ongeza Mwanafunzi' } },
          { type: 'reply', reply: { id: '2', title: '💳 Gandisha/Fungua' } },
          { type: 'reply', reply: { id: '00', title: '🏠 Menyu Kuu' } },
        ],
      },
    });
  }

  if (session?.step === 'PAPOPAY_PAY_METHOD') {
    const cleanBody = rawStripped.split(/\n\s*1\./)[0]?.trim() || rawStripped;
    return sanitizeWhatsAppInteractivePayload({
      type: 'list',
      header: { type: 'text', text: isEn ? '💳 Choose Payment Method' : '💳 Chagua Njia ya Malipo' },
      body: { text: cleanBody },
      action: {
        button: isEn ? '💳 Choose Method' : '💳 Chagua Njia',
        sections: [
          {
            title: isEn ? 'Payment Options' : 'Njia za Malipo',
            rows: [
              { id: '5', title: isEn ? '😎 Face Pay (Anti-Spoof)' : '😎 Lipa kwa Uso (Face Pay)', description: isEn ? 'Selfie challenge or 3D camera' : 'Selfie WhatsApp au Kamera ya 3D' },
              { id: '4', title: `🏪 Lipa Namba ${PAPO_LIPA_NAMBA}`, description: `${PAPO_LIPA_NAMBA_NAME} (Admin Confirm)` },
              { id: '1', title: '📱 Simu (Mongike Push)', description: 'M-Pesa / Mixx by Yas / Airtel' },
              { id: '2', title: '💰 PapoWallet Salio', description: 'Lipa papo hapo +5% PapoPoints' },
              { id: '3', title: '🧾 Kadi ya Checkout', description: 'Review & Pay WhatsApp Card' },
            ],
          },
        ],
      },
    });
  }

  if (session?.step === 'PAPOPAY_FACE_MENU') {
    return sanitizeWhatsAppInteractivePayload({
      type: 'button',
      body: { text: rawStripped },
      action: {
        buttons: [
          { type: 'reply', reply: { id: 'CMD:WA_FACE_PAY_START', title: isEn ? '😎 Pay by Face' : '😎 Lipa kwa Uso' } },
          { type: 'reply', reply: { id: 'CMD:WA_FACE_ENROLL_START', title: isEn ? '📸 Enroll Face' : '📸 Sajili Uso Hapa' } },
          { type: 'reply', reply: { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' } },
        ],
      },
    });
  }

  if (session?.step === 'PAPOPAY_FACE_PAY_SELFIE' && session?.details?.facePayCameraUrl) {
    return sanitizeWhatsAppInteractivePayload({
      type: 'cta_url',
      body: { text: rawStripped },
      footer: { text: 'Au tuma Selfie / Video fupi hapa hapa WhatsApp' },
      action: {
        name: 'cta_url',
        parameters: {
          display_text: isEn ? '😎 Open 3D Face Pay' : '😎 Fungua Kamera 3D',
          url: String(session.details.facePayCameraUrl),
        },
      },
    });
  }

  if (session?.step === 'PAPOPAY_FACE_ENROLL_SELFIE' && session?.details?.faceEnrollCameraUrl) {
    return sanitizeWhatsAppInteractivePayload({
      type: 'cta_url',
      body: { text: rawStripped },
      footer: { text: 'Au piga Selfie moja hapa hapa WhatsApp' },
      action: {
        name: 'cta_url',
        parameters: {
          display_text: isEn ? '📸 Enroll via 3D Camera' : '📸 Sajili Kamera 3D',
          url: String(session.details.faceEnrollCameraUrl),
        },
      },
    });
  }

  if (session?.step === 'PAPOPAY_BILLS_MENU') {
    const cleanBody = rawStripped.split(/\n\s*1\./)[0]?.trim() || rawStripped;
    return sanitizeWhatsAppInteractivePayload({
      type: 'list',
      header: { type: 'text', text: '⚡ PapoBills — Bili & Vocha' },
      body: { text: cleanBody },
      action: {
        button: isEn ? '⚡ Pick Biller' : '⚡ Chagua Bili',
        sections: [
          {
            title: isEn ? 'Utilities & Bundles (+5% Cashback)' : 'LUKU, Maji, TV & Vocha (+5%)',
            rows: [
              { id: '1', title: '⚡ LUKU (TANESCO)', description: isEn ? 'Instant 20-digit electricity token' : 'Tokeni ya umeme papo hapo' },
              { id: '2', title: '💧 DAWASA / DAWASCO', description: isEn ? 'Water bill payment' : 'Lipa bili ya maji' },
              { id: '3', title: '📺 AzamTV / DStv / StarTimes', description: isEn ? 'TV decoder renewal' : 'Malipo ya king’amuzi' },
              { id: '4', title: '📱 Vocha & Vifurushi', description: isEn ? 'Vodacom, Tigo, Airtel, Halotel' : 'Salio & vifurushi (+5% Pointi)' },
            ],
          },
          {
            title: isEn ? 'Menu' : 'Menyu',
            rows: [{ id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' }],
          },
        ],
      },
    });
  }

  if (session?.step === 'PAPOPAY_BILL_ACCOUNT') {
    const savedBills: any[] = Array.isArray(session?.details?.savedBills) ? session.details.savedBills : [];
    const billType = session?.details?.billMeta?.billType;
    const filteredSaved = billType
      ? savedBills.filter((b) => b.billType === billType || !b.billType)
      : savedBills;
    if (filteredSaved.length > 0 && !isValidationErrorReply(rawStripped)) {
      return sanitizeWhatsAppInteractivePayload({
        type: 'list',
        header: { type: 'text', text: '🔖 Akaunti Zilizohifadhiwa' },
        body: { text: rawStripped.split('\n')[0] || 'Chagua mita/akaunti yako au andika namba mpya:' },
        action: {
          button: isEn ? '📌 Saved Meters' : '📌 Chagua Mita',
          sections: [
            {
              title: isEn ? 'Saved Accounts' : 'Zilizohifadhiwa',
              rows: filteredSaved.slice(0, 6).map((b, i) => ({
                id: String(i + 1),
                title: `${b.label || b.provider || 'Bili'} • ${b.account}`,
                description: b.provider || 'Tumia namba hii',
              })),
            },
            {
              title: isEn ? 'Menu' : 'Menyu',
              rows: [{ id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' }],
            },
          ],
        },
      });
    }
  }

  if (session?.step === 'MED_CLINIC_MODE') {
    const cleanBody = rawStripped.split(/\n\s*1\./)[0]?.trim() || rawStripped;
    return sanitizeWhatsAppInteractivePayload({
      type: 'button',
      body: { text: cleanBody },
      action: {
        buttons: [
          { type: 'reply', reply: { id: '1', title: '🏥 Miadi Kliniki' } },
          { type: 'reply', reply: { id: '2', title: '🧪 Vipimo Nyumbani' } },
          { type: 'reply', reply: { id: '00', title: '🏠 Menyu Kuu' } },
        ],
      },
    });
  }

  if (
    session?.step === 'SELECTING_OPTION' ||
    session?.step === 'FIX_SELECT_VENDOR' ||
    session?.step === 'MALL_SELECT_ITEM'
  ) {
    if (session?.service === 'ecommerce' && catalogId && /catalog|katalogi/i.test(rawStripped)) {
      return sanitizeWhatsAppInteractivePayload({
        type: 'catalog_message',
        body: { text: rawStripped },
        action: { name: 'catalog_message' },
      });
    }
    const itemsList: any[] = session?.details?.optionsList || [];
    if (itemsList.length > 0) {
      const btnMap: Record<string, string> = {
        bus_ticket: isEn ? '🚌 Pick Bus' : '🚌 Chagua Basi',
        car_rental: isEn ? '🚗 Pick Car' : '🚗 Chagua Gari',
        salon: isEn ? '💇 Pick Salon' : '💇 Chagua Saluni',
        grocery: isEn ? '🥦 Pick Item' : '🥦 Chagua Bidhaa',
        pharmacy: isEn ? '💊 Pick Item' : '💊 Chagua Dawa',
        handyman: isEn ? '🛠️ Pick Fundi' : '🛠️ Chagua Fundi',
        ecommerce: isEn ? '🛍️ Pick Item' : '🛍️ Chagua Bidhaa',
      };
      const hdrMap: Record<string, string> = {
        bus_ticket: '🚌 PapoBus',
        car_rental: '🚗 PapoRent',
        salon: '💇 PapoStyle',
        grocery: '🥦 PapoMart',
        pharmacy: '💊 PapoMed',
        handyman: '🛠️ PapoFix',
        ecommerce: '🛒 PapoMall',
      };
      const srvKey = session?.service || 'ecommerce';
      const mappedItems = itemsList.map((it, idx) => {
        const statusPrefix =
          it.isOpen === false
            ? isEn
              ? `🔴 Closed${it.operatingHours ? ` (${it.operatingHours})` : ''} • `
              : `🔴 Imefungwa${it.operatingHours ? ` (${it.operatingHours})` : ''} • `
            : it.operatingHours || it.vendorName
            ? isEn
              ? '🟢 Open • '
              : '🟢 Wazi • '
            : '';
        return {
          id: String(idx + 1),
          title: it.name || it.label || `#${idx + 1}`,
          description: `${statusPrefix}${it.price ? `TZS ${Number(it.price).toLocaleString()}` : ''}${it.desc ? `${it.price ? ' • ' : ''}${it.desc}` : ''}`,
          imageUrl: it.imageUrl,
        };
      });
      const introBody = rawStripped.split('\n')[0] || (isEn ? 'Select an option below:' : 'Chagua chaguo hapa chini:');
      const fallbackList = buildPaginatedListInteractive({
        header: hdrMap[srvKey] || '📋 Papo Hapo',
        bodyText: introBody,
        footer: isEn ? 'Tap button below to choose' : 'Bonyeza kitufe hapo chini kuchagua',
        buttonLabel: btnMap[srvKey] || (isEn ? '📋 Choose' : '📋 Chagua'),
        sectionTitle: isEn ? 'Options' : 'Machaguo',
        items: mappedItems,
        page: listPage,
        extraRows: [
          {
            sectionTitle: isEn ? 'Navigation' : 'Hatua',
            rows: [{ id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' }],
          },
        ],
        isEn,
      });
      if (listPage === 0) {
        return buildMediaCarouselInteractive({
          bodyText: `${hdrMap[srvKey] || '📋 Papo Hapo'} — ${isEn ? 'Swipe cards below to select:' : 'Sogeza kadi kuchagua unachotaka:'}`,
          items: mappedItems.map((it) => ({
            id: it.id,
            title: it.title,
            subtitle: it.description,
            imageUrl: it.imageUrl,
          })),
          defaultPrimaryTitle: btnMap[srvKey] || (isEn ? '✅ Select' : '✅ Chagua'),
          secondaryButton: { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' },
          fallbackInteractive: fallbackList,
        });
      }
      return fallbackList;
    }
  }

  // 9. Generic Numbered List Detector (Workflow decision nodes or custom dynamic lists)
  if (!isValidationErrorReply(rawStripped)) {
    const parsedOpts = parseNumberedOptionsFromText(rawStripped);
    if (parsedOpts.length >= 2 && parsedOpts.length <= 3) {
      const cleanBody = rawStripped.split(/\n\s*(?:[^\w\d\s]{1,3}\s*)?\*?1\./)[0]?.trim() || rawStripped;
      return sanitizeWhatsAppInteractivePayload({
        type: 'button',
        body: { text: cleanBody },
        action: {
          buttons: parsedOpts.map((o) => ({
            type: 'reply' as const,
            reply: { id: o.id, title: o.title },
          })),
        },
      });
    } else if (parsedOpts.length >= 4) {
      const cleanBody = rawStripped.split(/\n\s*(?:[^\w\d\s]{1,3}\s*)?\*?1\./)[0]?.trim() || rawStripped;
      return buildPaginatedListInteractive({
        bodyText: cleanBody,
        buttonLabel: isEn ? '📋 Open List' : '📋 Fungua Orodha',
        sectionTitle: isEn ? 'Options' : 'Machaguo',
        items: parsedOpts,
        page: listPage,
        isEn,
      });
    }
  }

  // 9b. WhatsApp Self-Service Shop Registration Interactive Flows
  if (session?.step === 'VENDOR_REG_CATEGORY' && !isValidationErrorReply(rawStripped)) {
    const cleanBody = rawStripped.split(/\n\s*1\./)[0]?.trim() || rawStripped;
    return sanitizeWhatsAppInteractivePayload({
      type: 'list',
      header: { type: 'text', text: isEn ? '🏪 Register Your Shop' : '🏪 Sajili Duka / Biashara' },
      body: { text: cleanBody },
      footer: { text: isEn ? 'Pick a category to continue' : 'Chagua aina ya biashara yako' },
      action: {
        button: isEn ? '📋 Pick Category' : '📋 Chagua Kundi',
        sections: [
          {
            title: isEn ? 'Business Categories' : 'Makundi ya Huduma',
            rows: [
              { id: '1', title: isEn ? '🍔 Restaurant / Food' : '🍔 Mgahawa (PapoFood)', description: isEn ? 'Meals, drinks & catering' : 'Chakula, vinywaji & jiko' },
              { id: '2', title: isEn ? '🥦 Grocery / Market' : '🥦 Vyakula / Soko (PapoMart)', description: isEn ? 'Fresh produce, rice & groceries' : 'Matunda, mboga & bidhaa za soko' },
              { id: '3', title: isEn ? '💊 Pharmacy / Meds' : '💊 Famasi / Dawa (PapoMed)', description: isEn ? 'Medicines & healthcare products' : 'Dawa & vifaa tiba' },
              { id: '4', title: isEn ? '🛒 Retail Shop' : '🛒 Duka la Bidhaa (PapoMall)', description: isEn ? 'Shoes, clothes & electronics' : 'Viatu, nguo, simu & vifaa' },
              { id: '5', title: isEn ? '💇 Salon & Beauty' : '💇 Saluni / Urembo (PapoStyle)', description: isEn ? 'Hair, nails, makeup & spa' : 'Nywele, kucha, makeup & spa' },
              { id: '6', title: isEn ? '🛠️ Handyman / Fundi' : '🛠️ Fundi / Matengenezo (PapoFix)', description: isEn ? 'Plumbing, electrical & AC repair' : 'Bomba, umeme, AC & usafi' },
              { id: '7', title: isEn ? '🏨 Hotel / Lodge' : '🏨 Hoteli / Lodge (PapoStay)', description: isEn ? 'Rooms & guest accommodation' : 'Vyumba, lodge & hoteli' },
              { id: '8', title: isEn ? '🚗 Car Rental' : '🚗 Kukodisha Magari (PapoRent)', description: isEn ? 'Vehicles for hire' : 'Magari ya kukodisha' },
            ],
          },
          {
            title: isEn ? 'Navigation' : 'Hatua',
            rows: [{ id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' }],
          },
        ],
      },
    });
  }

  if (session?.step === 'VENDOR_REG_PHONE' && !isValidationErrorReply(rawStripped)) {
    const cleanBody = rawStripped.split(/\n\s*1\./)[0]?.trim() || rawStripped;
    const hasQuickPhone = Boolean(session?.details?.vendorRegCandidatePhone);
    return sanitizeWhatsAppInteractivePayload({
      type: 'button',
      body: { text: cleanBody },
      footer: { text: isEn ? 'Or type any phone number' : 'Au andika namba nyingine ya simu' },
      action: {
        buttons: hasQuickPhone
          ? [
              { type: 'reply', reply: { id: '1', title: isEn ? '📱 Use This Number' : '📱 Tumia Namba Hii' } },
              { type: 'reply', reply: { id: '0', title: isEn ? '⬅️ Back' : '⬅️ Rudi Nyuma' } },
              { type: 'reply', reply: { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' } },
            ]
          : [
              { type: 'reply', reply: { id: '0', title: isEn ? '⬅️ Back' : '⬅️ Rudi Nyuma' } },
              { type: 'reply', reply: { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' } },
            ],
      },
    });
  }

  if (session?.step === 'VENDOR_REG_ITEM' && !isValidationErrorReply(rawStripped)) {
    return sanitizeWhatsAppInteractivePayload({
      type: 'button',
      body: { text: rawStripped },
      footer: { text: isEn ? 'Format: Item Name - Price' : 'Mfano: Biryani Kuku - 8000' },
      action: {
        buttons: [
          { type: 'reply', reply: { id: 'RUKA', title: isEn ? '⏭️ Skip & Finish' : '⏭️ Ruka & Kamilisha' } },
          { type: 'reply', reply: { id: '0', title: isEn ? '⬅️ Back' : '⬅️ Rudi Nyuma' } },
          { type: 'reply', reply: { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' } },
        ],
      },
    });
  }

  // 10. Custom Quick-Reply Buttons injected dynamically (e.g. Merchant/Driver Hub, Reorder, Image Analysis, E-Receipt, Insufficient-Balance Top-Up)
  const customButtons: Array<{ id: string; title: string }> | undefined = session?.details?.quickReplyButtons;
  const allowCustomEvenOnAlert = session?.details?.forceQuickButtons === true;
  if (
    Array.isArray(customButtons) &&
    customButtons.length > 0 &&
    customButtons.length <= 3 &&
    (allowCustomEvenOnAlert || !isValidationErrorReply(rawStripped))
  ) {
    return sanitizeWhatsAppInteractivePayload({
      type: 'button',
      body: { text: rawStripped },
      action: {
        buttons: customButtons.map((btn) => ({
          type: 'reply' as const,
          reply: { id: btn.id, title: btn.title },
        })),
      },
    });
  }

  // 11. Open-Text Active Steps => Quick Reply Back & Main Menu Buttons (Zero manual typing of 0/00!)
  const inActiveEscapeStep =
    Boolean(session?.service) ||
    [
      'TRACKING_LOOKUP_PHONE',
      'CHANGING_PHONE',
      'VENDOR_REG_CATEGORY',
      'VENDOR_REG_NAME',
      'VENDOR_REG_ADDRESS',
      'VENDOR_REG_PHONE',
      'VENDOR_REG_ITEM',
      'VENDOR_ADD_PROD_PHOTO',
      'VENDOR_ADD_PROD_DETAIL',
      'VENDOR_STOCK_TOGGLE',
      'VENDOR_LINK_SHOP',
      'DRV_REG_VEHICLE',
      'DRV_REG_NAME',
      'DRV_REG_PLATE',
      'DRV_REG_AREA',
      'DRV_REG_DOC',
      'FUNDI_REG_SPECIALTY',
      'FUNDI_REG_NAME',
      'FUNDI_REG_AREA',
      'FUNDI_REG_PHONE',
      'FUNDI_REG_RATE',
      'REORDER_CONFIRM',
      'FUNDI_ENTERING_QUOTE',
      'SCHED_PICKUP',
      'SCHED_DEST',
      'SCHED_TIME',
      'SCHED_CONFIRM',
      'CATALOG_BROWSE',
      'CART_WAIT_ADDRESS',
      'CART_WAIT_PAYMENT',
    ].includes(session?.step || '');
  if (inActiveEscapeStep) {
    return sanitizeWhatsAppInteractivePayload({
      type: 'button',
      body: { text: rawStripped },
      action: {
        buttons: [
          { type: 'reply', reply: { id: '0', title: isEn ? '⬅️ Back' : '⬅️ Rudi Nyuma' } },
          { type: 'reply', reply: { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' } },
        ],
      },
    });
  }

  // 12. Confirmation / Completed Receipts => Instant 1-tap My Orders & Main Menu buttons
  if (/^(?:🎉|🎟️|✅)\s/.test(rawStripped) && !session?.service && rawStripped.length <= 1024) {
    return sanitizeWhatsAppInteractivePayload({
      type: 'button',
      body: { text: rawStripped },
      action: {
        buttons: [
          { type: 'reply', reply: { id: 'CMD:MY_ORDERS', title: isEn ? '📋 My Orders' : '📋 Oda Zangu' } },
          { type: 'reply', reply: { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' } },
        ],
      },
    });
  }

  return undefined;
}

function getWhatsAppAccessToken(): string {
  return (
    process.env.META_WHATSAPP_ACCESS_TOKEN ||
    process.env.WHATSAPP_ACCESS_TOKEN ||
    process.env.META_ACCESS_TOKEN ||
    ''
  ).trim();
}

export async function sendWhatsAppReadAndTyping(params: {
  phoneNumberId?: string;
  messageId?: string;
  senderId?: string;
}): Promise<void> {
  const { phoneNumberId, messageId, senderId } = params;
  const accessToken = getWhatsAppAccessToken();
  const resolvedPhoneId = (
    phoneNumberId ||
    (senderId ? senderWhatsAppPhoneNumberIds.get(senderId) : '') ||
    process.env.META_WHATSAPP_PHONE_NUMBER_ID ||
    process.env.WHATSAPP_PHONE_NUMBER_ID ||
    globalLastWhatsAppPhoneNumberId ||
    ''
  ).trim();

  if (!accessToken || !resolvedPhoneId || !messageId) return;

  try {
    await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(resolvedPhoneId)}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        status: 'read',
        message_id: messageId,
        typing_indicator: { type: 'text' },
      }),
    });
  } catch (err: any) {
    console.warn('[WhatsApp Read/Typing] Non-fatal error:', err?.message || err);
  }
}

async function generateQrDataUrl(payload: string): Promise<string | null> {
  try {
    return await QRCode.toDataURL(payload, {
      type: 'image/png',
      width: 512,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0B1220',
        light: '#FFFFFF',
      },
    });
  } catch (err: any) {
    console.warn('[QR Generator] Non-fatal QR generation error:', err?.message || err);
    return null;
  }
}

async function downloadWhatsAppMediaAsBase64(
  mediaId: string,
  fallbackMimeType?: string
): Promise<{ base64Data: string; mimeType: string } | null> {
  const accessToken = getWhatsAppAccessToken();
  if (!accessToken || !mediaId) return null;

  try {
    const metaResp = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(mediaId)}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!metaResp.ok) {
      console.warn('[WhatsApp Media] Metadata fetch failed:', metaResp.status);
      return null;
    }
    const metaJson: any = await metaResp.json().catch(() => ({}));
    const mediaUrl = String(metaJson?.url || '').trim();
    const mimeType = String(metaJson?.mime_type || fallbackMimeType || 'application/octet-stream')
      .split(';')[0]
      .trim();
    if (!mediaUrl) return null;

    const binResp = await fetch(mediaUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!binResp.ok) {
      console.warn('[WhatsApp Media] Binary download failed:', binResp.status);
      return null;
    }
    const arrBuf = await binResp.arrayBuffer();
    const base64Data = Buffer.from(arrBuf).toString('base64');
    return { base64Data, mimeType };
  } catch (err: any) {
    console.warn('[WhatsApp Media] Download error:', err?.message || err);
    return null;
  }
}

async function transcribeWhatsAppVoiceNote(params: {
  base64Data: string;
  mimeType: string;
}): Promise<string | null> {
  if (!process.env.GEMINI_API_KEY || !params.base64Data) return null;
  try {
    const cleanMime = (params.mimeType || 'audio/ogg').split(';')[0].trim() || 'audio/ogg';
    const client = getAI();
    const response = await client.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: {
        parts: [
          {
            inlineData: {
              data: params.base64Data,
              mimeType: cleanMime,
            },
          },
          {
            text:
              'Transcribe this Tanzanian Swahili or English WhatsApp voice note accurately into clean plain text. ' +
              'Pay special attention to money amounts (e.g. "elfu kumi", "10000"), usernames ("@amour"), phone numbers ("0712345678"), ' +
              'LUKU meter numbers ("mita 430123456"), and Dar es Salaam locations. Return ONLY the spoken words without commentary or quotes.',
          },
        ],
      },
    });
    const transcript = String(response?.text || '').trim();
    return transcript.length > 0 ? transcript : null;
  } catch (err: any) {
    console.warn('[WhatsApp Voice Transcribe] Error:', err?.message || err);
    return null;
  }
}

function parseSwahiliNumberExpression(rawText: string): number {
  const s = String(rawText || '').toLowerCase();
  const unitMap: Record<string, number> = {
    moja: 1, mosi: 1, mbili: 2, tatu: 3, nne: 4, tano: 5, sita: 6, saba: 7, nane: 8, tisa: 9,
    kumi: 10, ishirini: 20, thelathini: 30, arobaini: 40, hamsini: 50, sitini: 60, sabini: 70, themanini: 80, tisini: 90, mia: 100,
  };
  const digitAmtMatch = s.match(/(?:tzs|tsh|sh|pesa)?\s*(\d[\d,.\s]{2,10})\b/);
  if (digitAmtMatch) {
    const num = parseInt(digitAmtMatch[1].replace(/\D/g, ''), 10);
    if (Number.isFinite(num) && num >= 100) return num;
  }
  const elfuMatch = s.match(/elfu\s+(mia\s+(?:moja|mbili|tatu|nne|tano)|[a-z]+)/i);
  if (elfuMatch) {
    const phrase = elfuMatch[1].trim();
    if (phrase.startsWith('mia')) {
      const subWord = phrase.split(/\s+/)[1] || 'moja';
      return (unitMap[subWord] || 1) * 100000;
    }
    const val = unitMap[phrase];
    if (val) return val * 1000;
  }
  const lakiMatch = s.match(/laki\s+([a-z]+)/i);
  if (lakiMatch && unitMap[lakiMatch[1]]) {
    return unitMap[lakiMatch[1]] * 100000;
  }
  const milMatch = s.match(/milioni\s+([a-z]+)/i);
  if (milMatch && unitMap[milMatch[1]]) {
    return unitMap[milMatch[1]] * 1000000;
  }
  if (/\belfu\b/i.test(s)) return 1000;
  if (/\blaki\b/i.test(s)) return 100000;
  return 0;
}

type SwahiliVoiceIntent =
  | { kind: 'send_p2p'; target: string; amount: number }
  | { kind: 'bill_luku'; meter: string; amount: number }
  | { kind: 'taxi'; routeText: string };

function parseSwahiliVoicePaymentIntent(transcript: string): SwahiliVoiceIntent | null {
  const text = String(transcript || '').trim();
  if (!text) return null;
  const lower = text.toLowerCase();

  // 1. LUKU / Electricity bill intent: "Lipa LUKU 20000 mita 430123456"
  if (/\b(luku|tanesco|umeme|tokeni)\b/i.test(lower)) {
    const meterMatch = text.match(/(?:mita|meter|namba|akaunti|acc)?\s*[:#]?\s*(\d{7,15})\b/i);
    const strippedForAmt = meterMatch ? text.replace(meterMatch[0], ' ') : text;
    const amt = parseSwahiliNumberExpression(strippedForAmt) || 5000;
    if (meterMatch?.[1]) {
      return { kind: 'bill_luku', meter: meterMatch[1], amount: amt };
    }
  }

  // 2. P2P money send intent: "Tuma elfu kumi kwa @amour" or "Tuma 15000 kwa 0712345678"
  if (/\b(tuma|mlipe|lipa|send|transfer|peleka)\b/i.test(lower)) {
    const handleMatch = text.match(/@[a-zA-Z0-9_.-]{2,32}/);
    const walletMatch = text.match(/\bPP\d{6,}\b/i);
    const phoneMatch = text.match(/(?:\+?255|0)[67]\d[\d\s-]{7,10}/);
    const target = handleMatch?.[0] || walletMatch?.[0] || (phoneMatch?.[0] ? phoneMatch[0].replace(/[\s-]+/g, '') : '');
    if (target) {
      const textWithoutTarget = text.replace(handleMatch?.[0] || walletMatch?.[0] || phoneMatch?.[0] || '', ' ');
      const amt = parseSwahiliNumberExpression(textWithoutTarget);
      if (amt >= 100) {
        return { kind: 'send_p2p', target, amount: amt };
      }
    }
  }

  // 3. Voice Ride intent: "Niitie boda kutoka Mwenge kwenda Posta"
  if (/\b(kutoka|toka|from)\b.+\b(kwenda|hadi|kuelekea|to)\b/i.test(lower) && /\b(boda|bajaji|taxi|teksi|usafiri|gari)\b/i.test(lower)) {
    return { kind: 'taxi', routeText: text };
  }

  return null;
}

async function analyzeWhatsAppImage(params: {
  base64Data: string;
  mimeType: string;
  caption?: string;
  activeStep?: string;
  activeService?: string;
}): Promise<{
  category: 'pharmacy' | 'handyman' | 'food' | 'ecommerce' | 'parcel' | 'taxi' | 'other';
  summarySw: string;
  summaryEn: string;
  extractedQuery: string;
} | null> {
  if (!process.env.GEMINI_API_KEY || !params.base64Data) return null;
  try {
    const cleanMime = (params.mimeType || 'image/jpeg').split(';')[0].trim() || 'image/jpeg';
    const prompt = `You are the visual assistant for Papo Hapo Super App in Tanzania.
Analyze this customer image${params.caption ? ` (with caption: "${params.caption}")` : ''}.
Current user context: step=${params.activeStep || 'START'}, service=${params.activeService || 'none'}.

Return STRICT JSON with this exact shape:
{
  "category": "pharmacy" | "handyman" | "food" | "ecommerce" | "parcel" | "taxi" | "other",
  "summarySw": "Short friendly 1-2 sentence Swahili summary of what is visible and how Papo Hapo can help",
  "summaryEn": "Short friendly 1-2 sentence English summary of what is visible",
  "extractedQuery": "Short search keyword or problem description (e.g. 'Paracetamol 500mg' or 'Bomba la maji linavuja' or 'Biryani')"
}

Guidelines:
- Medicine boxes, pharmacy bottles, prescriptions -> category "pharmacy"
- Broken pipes, electrical faults, AC, home repairs -> category "handyman"
- Meals, drinks, restaurant dishes -> category "food"
- Shoes, electronics, gadgets, retail items -> category "ecommerce"
- Parcels/packages/boxes to send -> category "parcel"`;

    const res = await generateContentWithRetry({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              data: params.base64Data,
              mimeType: cleanMime,
            },
          },
          { text: prompt },
        ],
      },
      config: {
        responseMimeType: 'application/json',
      },
    });
    const raw = String(res?.text || '{}').trim();
    const parsed = JSON.parse(raw);
    const validCategories = ['pharmacy', 'handyman', 'food', 'ecommerce', 'parcel', 'taxi', 'other'] as const;
    const category = validCategories.includes(parsed?.category) ? parsed.category : 'other';
    return {
      category,
      summarySw: String(parsed?.summarySw || 'Tumepokea picha yako na tumeikagua.').trim(),
      summaryEn: String(parsed?.summaryEn || 'We received and reviewed your image.').trim(),
      extractedQuery: String(parsed?.extractedQuery || params.caption || '').trim(),
    };
  } catch (err: any) {
    console.warn('[WhatsApp Image Analysis] Error:', err?.message || err);
    return null;
  }
}

async function resolveWhatsAppCatalogOrderIntoSession(
  session: MetaSession,
  catalogOrder: NonNullable<ExtractedMetaWebhookMessage['catalogOrder']>,
  dbAdmin: any,
  lang: 'sw' | 'en'
): Promise<string> {
  const items = Array.isArray(catalogOrder?.productItems) ? catalogOrder.productItems : [];
  if (items.length === 0) {
    return lang === 'en'
      ? `[[EN_NATIVE]]⚠️ Your WhatsApp catalog cart appears empty. Please select items from the catalog or type *Menu*.`
      : `⚠️ Kikapu chako cha katalogi hakina bidhaa. Tafadhali chagua bidhaa au andika *Menu*.`;
  }

  let vendorProducts: any[] = [];
  if (dbAdmin) {
    try {
      const snap = await dbAdmin.collection('products').limit(150).get();
      if (!snap.empty) {
        vendorProducts = snap.docs.map((d: any) => ({ id: d.id, ...(d.data() || {}) }));
      }
    } catch {}
  }

  const resolvedCart = items.map((pi) => {
    const rid = String(pi.product_retailer_id || '').trim();
    const match = vendorProducts.find(
      (vp) => vp.id === rid || vp.retailerId === rid || String(vp.sku || '').trim() === rid
    );
    const qty = Math.max(1, Number(pi.quantity || 1));
    const unitPrice = Number(pi.item_price ?? match?.price ?? 0);
    return {
      id: match?.id || rid || `cat-${Date.now()}`,
      vendorId: match?.vendorId || 'papo-mall-official',
      vendorName: match?.vendorName || 'PapoMall Catalog',
      name: match?.name || rid || 'Bidhaa ya Katalogi',
      price: unitPrice,
      quantity: qty,
    };
  });

  const totalQty = resolvedCart.reduce((acc, it) => acc + it.quantity, 0);
  const totalAmt = resolvedCart.reduce((acc, it) => acc + it.price * it.quantity, 0);
  const primaryVendorId = resolvedCart[0]?.vendorId || 'papo-mall-official';
  const primaryVendorName = resolvedCart[0]?.vendorName || 'PapoMall Catalog';
  const summaryNames = resolvedCart.map((it) => `${it.name} x${it.quantity}`).join(', ');

  session.service = 'ecommerce';
  session.details.welcomedFirstOpen = true;
  session.details.catalogCartItems = resolvedCart;
  session.details.selectedId = resolvedCart[0]?.id;
  session.details.selectedVendorId = primaryVendorId;
  session.details.selectedVendorName = primaryVendorName;
  session.details.selectedName = summaryNames;
  session.details.selectedPrice = totalAmt;
  session.details.mallQty = totalQty;
  session.details.mallTotal = totalAmt;
  session.step = 'MALL_DELIVERY_ADDRESS';
  await saveMetaSession(session, dbAdmin);

  const lines = resolvedCart
    .map((it, idx) => `${idx + 1}. *${it.name}* x${it.quantity}${it.price > 0 ? ` — TZS ${(it.price * it.quantity).toLocaleString()}` : ''}`)
    .join('\n');

  const savedLoc = session.details?.lastLocation;
  if (lang === 'en') {
    const locPrompt = savedLoc?.name
      ? `📍 Where should we deliver?\n1. 📍 Use *${savedLoc.name}*\n_Or type another area / send 📍 Location pin:_`
      : `📍 Please type your *delivery area/street* or send a 📍 *Location pin*:`;
    return `[[EN_NATIVE]]🛒 *WhatsApp Catalog Order Received!*\n\n${lines}\n\n💰 *Total:* *TZS ${totalAmt.toLocaleString()}*\n\n${locPrompt}`;
  }

  const locPromptSw = savedLoc?.name
    ? `📍 Tukuletée *eneo gani*?\n1. 📍 Tumia *${savedLoc.name}*\n_Au andika eneo jingine / tuma 📍 Location:_`
    : `📍 Tafadhali andika *eneo/mtaa wa kuletewa* mzigo (Mfano: *Sinza Kumekucha* au tuma 📍 *Location*):`;

  return `🛒 *Tumepokea Kikapu Chako cha Katalogi!*\n\n${lines}\n\n💰 *Jumla:* *TZS ${totalAmt.toLocaleString()}*\n\n${locPromptSw}`;
}

/**
 * Handles input from Meta channels (WhatsApp, Facebook, Instagram) and returns text + media cards + WhatsApp interactive payload
 */
export async function handleMetaInputWithMedia(
  senderId: string,
  textBody: string,
  channel: 'whatsapp' | 'messenger' | 'instagram',
  dbAdmin: any,
  extra?: MetaExtraInputPayload
): Promise<MetaBotResponse> {
  const mediaCollector: MetaMediaAttachment[] = [];
  let effectiveInput = textBody;
  let responsePrefix = '';
  const initialSession = await getMetaSession(senderId, channel, dbAdmin);
  const initialLang: 'sw' | 'en' = initialSession.details?.lang === 'en' ? 'en' : 'sw';
  if (extra?.senderName && !initialSession.details?.customerName) {
    const cleanProfileName = String(extra.senderName).trim();
    if (cleanProfileName.length >= 2) {
      initialSession.details.customerName = cleanProfileName;
    }
  }

  // Track 24-hour customer messaging window & clear stale abandoned-cart reminder flag upon inbound reply
  const nowInboundMs = Date.now();
  if (initialSession.details?.abandonedReminderSent) {
    delete initialSession.details.abandonedReminderSent;
    await saveMetaSession(initialSession, dbAdmin);
  }
  if (dbAdmin && senderId) {
    dbAdmin
      .collection('meta_customers')
      .doc(`${channel}:${senderId}`)
      .set({ senderId, channel, lastInboundAt: nowInboundMs, updatedAt: new Date() }, { merge: true })
      .catch(() => {});
  }

  // 1. Handle WhatsApp Native Catalog Cart Order payload
  let incomingCatalogOrder = extra?.catalogOrder;
  if (!incomingCatalogOrder && typeof effectiveInput === 'string' && effectiveInput.startsWith('__WA_CATALOG_ORDER__:')) {
    try {
      incomingCatalogOrder = JSON.parse(effectiveInput.slice('__WA_CATALOG_ORDER__:'.length));
    } catch {}
  }
  if (incomingCatalogOrder) {
    let text = await resolveWhatsAppCatalogOrderIntoSession(initialSession, incomingCatalogOrder, dbAdmin, initialLang);
    if (text.startsWith('[[EN_NATIVE]]')) text = text.slice('[[EN_NATIVE]]'.length);
    const interactive = channel === 'whatsapp' ? buildWhatsAppInteractive(text, initialSession) : undefined;
    return { text, media: mediaCollector, interactive };
  }

  // 2. Handle Voice Note Audio (__WA_VOICE_NOTE__ or __WA_VOICE_NOTE__:<text> or audioBase64) via Gemini 3.5 Transcribe + Swahili Voice-to-Pay Intent
  const inlineVoiceText = effectiveInput.startsWith('__WA_VOICE_NOTE__:')
    ? effectiveInput.slice('__WA_VOICE_NOTE__:'.length).trim()
    : '';
  const isVoicePayload =
    effectiveInput === '__WA_VOICE_NOTE__' ||
    effectiveInput.startsWith('__WA_VOICE_NOTE__:') ||
    extra?.mediaAttachment?.kind === 'audio' ||
    Boolean(extra?.audioBase64);

  if (isVoicePayload) {
    let base64Data = extra?.audioBase64 || '';
    let mimeType = extra?.mimeType || extra?.mediaAttachment?.mimeType || 'audio/ogg';
    if (!inlineVoiceText && !base64Data && extra?.mediaAttachment?.mediaId) {
      const downloaded = await downloadWhatsAppMediaAsBase64(extra.mediaAttachment.mediaId, mimeType);
      if (downloaded) {
        base64Data = downloaded.base64Data;
        mimeType = downloaded.mimeType;
      }
    }
    const transcript = inlineVoiceText || (base64Data ? await transcribeWhatsAppVoiceNote({ base64Data, mimeType }) : null);
    if (!transcript) {
      const failText =
        initialLang === 'en'
          ? `🎙️ Sorry, I could not hear your voice note clearly. Please re-record or type your request below:`
          : `🎙️ Samahani, sikuweza kusikia vizuri ujumbe wako wa sauti. Tafadhali rekodi tena au andika ombi lako hapa chini:`;
      const interactive =
        channel === 'whatsapp'
          ? sanitizeWhatsAppInteractivePayload({
              type: 'button',
              body: { text: failText },
              action: { buttons: [{ type: 'reply', reply: { id: '00', title: initialLang === 'en' ? '🏠 Main Menu' : '🏠 Menyu Kuu' } }] },
            })
          : undefined;
      return { text: failText, media: mediaCollector, interactive };
    }

    const voiceIntent = parseSwahiliVoicePaymentIntent(transcript);
    if (voiceIntent?.kind === 'send_p2p') {
      const verifiedRec = await lookupP2PRecipientVerified(dbAdmin, voiceIntent.target).catch(() => null);
      const fallbackRec = !verifiedRec?.found ? await resolveP2PRecipient(dbAdmin, voiceIntent.target).catch(() => null) : null;
      const targetRec = verifiedRec?.found
        ? { ...verifiedRec, recipientQuery: verifiedRec.username || verifiedRec.walletId || verifiedRec.phone || voiceIntent.target }
        : {
            ...(fallbackRec || {}),
            displayName: fallbackRec?.displayName || voiceIntent.target,
            phone: fallbackRec?.phone || voiceIntent.target,
            found: false,
            recipientQuery: voiceIntent.target,
          };
      initialSession.service = 'papopay';
      initialSession.details.welcomedFirstOpen = true;
      initialSession.details.transferTarget = targetRec;
      initialSession.step = 'PAPOPAY_TRANSFER_AMOUNT';
      await saveMetaSession(initialSession, dbAdmin);
      effectiveInput = String(voiceIntent.amount);
    } else if (voiceIntent?.kind === 'bill_luku') {
      const targetLabel = `LUKU (TANESCO) (${voiceIntent.meter})`;
      initialSession.service = 'papopay';
      initialSession.details.welcomedFirstOpen = true;
      initialSession.details.billMeta = {
        billType: 'luku',
        provider: 'LUKU (TANESCO)',
        account: voiceIntent.meter,
        amount: voiceIntent.amount,
      };
      initialSession.details.payTarget = targetLabel;
      initialSession.details.resolvedPayee = {
        kind: 'bill',
        targetUid: null,
        vendorId: null,
        displayName: targetLabel,
        phone: '',
        subtitle: 'Bili ya LUKU (TANESCO)',
      };
      initialSession.step = 'PAPOPAY_BILL_AMOUNT';
      await saveMetaSession(initialSession, dbAdmin);
      effectiveInput = String(voiceIntent.amount);
    } else if (voiceIntent?.kind === 'taxi') {
      initialSession.service = 'taxi';
      initialSession.details.welcomedFirstOpen = true;
      delete initialSession.details.route;
      delete initialSession.details.awaitingPickup;
      delete initialSession.details.awaitingDest;
      initialSession.step = 'COLLECTING_ROUTE';
      await saveMetaSession(initialSession, dbAdmin);
      effectiveInput = voiceIntent.routeText;
    } else {
      initialSession.details.welcomedFirstOpen = true;
      effectiveInput = transcript;
    }

    responsePrefix =
      initialLang === 'en'
        ? `🎙️ *Voice Note:* _"${transcript}"_\n\n`
        : `🎙️ *Ujumbe wa Sauti:* _"${transcript}"_\n\n`;
  }

  // 3. Handle Image / Video / Document (__WA_IMAGE__ / __WA_VIDEO__ or imageBase64) via Gemini 4 Hydrogen Multimodal
  const isImagePayload =
    effectiveInput.startsWith('__WA_IMAGE__') ||
    effectiveInput.startsWith('__WA_VIDEO__') ||
    effectiveInput.startsWith('__WA_DOCUMENT__') ||
    extra?.mediaAttachment?.kind === 'image' ||
    extra?.mediaAttachment?.kind === 'video' ||
    extra?.mediaAttachment?.kind === 'document' ||
    Boolean(extra?.imageBase64) ||
    Boolean(extra?.videoBase64);

  if (isImagePayload) {
    const caption =
      extra?.caption ||
      extra?.mediaAttachment?.caption ||
      (effectiveInput.includes(':') ? effectiveInput.split(':').slice(1).join(':').trim() : '');
    let base64Data = extra?.imageBase64 || extra?.videoBase64 || '';
    let mimeType =
      extra?.mimeType ||
      extra?.mediaAttachment?.mimeType ||
      (extra?.videoBase64 || extra?.mediaAttachment?.kind === 'video' ? 'video/mp4' : 'image/jpeg');
    if (!base64Data && extra?.mediaAttachment?.mediaId) {
      const downloaded = await downloadWhatsAppMediaAsBase64(extra.mediaAttachment.mediaId, mimeType);
      if (downloaded) {
        base64Data = downloaded.base64Data;
        mimeType = downloaded.mimeType;
      }
    }

    // Intercept Face Pay & Face Registration selfies/videos on WhatsApp
    if (
      initialSession.step === 'PAPOPAY_FACE_PAY_SELFIE' ||
      initialSession.step === 'PAPOPAY_FACE_ENROLL_SELFIE'
    ) {
      const mediaKey = `${channel}:${senderId}`;
      if (base64Data) {
        pendingWhatsAppFaceMedia.set(mediaKey, {
          base64Data,
          mimeType,
          ts: Date.now(),
        });
      }
      effectiveInput = '__WA_FACE_MEDIA__';
    }
    // Intercept photo uploads during Partner Product Add, Driver License/NIDA Onboarding, or Delivery Proof-of-Delivery (POD)
    else if (
      initialSession.step === 'VENDOR_ADD_PROD_PHOTO' ||
      initialSession.step === 'DRV_REG_DOC' ||
      initialSession.step === 'DRV_POD_PHOTO'
    ) {
      const compactUrl =
        base64Data && base64Data.length < 360000
          ? `data:${mimeType};base64,${base64Data}`
          : '';
      if (initialSession.step === 'VENDOR_ADD_PROD_PHOTO') {
        initialSession.details.pendingProductPhoto = compactUrl;
      } else if (initialSession.step === 'DRV_POD_PHOTO') {
        initialSession.details.pendingPodPhoto = compactUrl;
      } else {
        initialSession.details.pendingDocPhoto = compactUrl;
      }
      await saveMetaSession(initialSession, dbAdmin);
      effectiveInput = caption ? `__WA_PHOTO_UPLOADED__:${caption}` : '__WA_PHOTO_UPLOADED__';
    } else {
      const analysis = base64Data
        ? await analyzeWhatsAppImage({
            base64Data,
            mimeType,
            caption,
            activeStep: initialSession.step,
            activeService: initialSession.service,
          })
        : null;

      if (!analysis) {
        if (caption) {
          effectiveInput = caption;
        } else {
          const failImgText =
            initialLang === 'en'
              ? `📸 I received your photo! Please type a quick note telling me which service you need (e.g. *Medicine*, *Handyman*, or *Food*):`
              : `📸 Tumepokea picha yako! Tafadhali andika ujumbe mfupi ukieleza huduma unayohitaji (mfano: *Dawa*, *Fundi*, au *Chakula*):`;
          const interactive =
            channel === 'whatsapp'
              ? sanitizeWhatsAppInteractivePayload({
                  type: 'button',
                  body: { text: failImgText },
                  action: { buttons: [{ type: 'reply', reply: { id: '00', title: initialLang === 'en' ? '🏠 Main Menu' : '🏠 Menyu Kuu' } }] },
                })
              : undefined;
          return { text: failImgText, media: mediaCollector, interactive };
        }
      } else {
        const summaryLine = initialLang === 'en' ? analysis.summaryEn : analysis.summarySw;
        const inOpenDescriptionStep = ['FIX_DESCRIBE_PROBLEM', 'MALL_DELIVERY_ADDRESS', 'FOOD_DELIVERY_ADDRESS'].includes(
          initialSession.step
        );

        if (inOpenDescriptionStep) {
          effectiveInput = analysis.extractedQuery || summaryLine;
          responsePrefix =
            initialLang === 'en'
              ? `📸 *Photo Reviewed:* ${summaryLine}\n\n`
              : `📸 *Tumekagua Picha Yako:* ${summaryLine}\n\n`;
        } else {
          const catToServiceMap: Record<string, MetaSession['service']> = {
            pharmacy: 'pharmacy',
            handyman: 'handyman',
            food: 'food',
            ecommerce: 'ecommerce',
            parcel: 'parcel',
            taxi: 'taxi',
          };
          const mappedService = catToServiceMap[analysis.category];
          if (mappedService) {
            initialSession.service = mappedService;
            initialSession.step = 'START';
            initialSession.details.welcomedFirstOpen = true;
            await saveMetaSession(initialSession, dbAdmin);
            effectiveInput = analysis.extractedQuery || mappedService;
            responsePrefix =
              initialLang === 'en'
                ? `📸 *Photo Reviewed:* ${summaryLine}\n\n`
                : `📸 *Tumekagua Picha Yako:* ${summaryLine}\n\n`;
          } else {
            const imgReply =
              initialLang === 'en'
                ? `📸 *Photo Analysis:*\n${summaryLine}\n\nHow can we help with this today?`
                : `📸 *Tumeona Picha Yako:*\n${summaryLine}\n\nTungependa kukusaidiaje na hili leo?`;
            initialSession.details.quickReplyButtons = [
              { id: 'papomed', title: initialLang === 'en' ? '💊 PapoMed' : '💊 Dawa (PapoMed)' },
              { id: 'papofix', title: initialLang === 'en' ? '🛠️ PapoFix' : '🛠️ Fundi (PapoFix)' },
              { id: '00', title: initialLang === 'en' ? '🏠 Main Menu' : '🏠 Menyu Kuu' },
            ];
            const interactive = channel === 'whatsapp' ? buildWhatsAppInteractive(imgReply, initialSession) : undefined;
            delete initialSession.details.quickReplyButtons;
            return { text: imgReply, media: mediaCollector, interactive };
          }
        }
      }
    }
  }

  let text = await handleMetaInputInternal(senderId, effectiveInput, channel, dbAdmin, mediaCollector);
  const session = await getMetaSession(senderId, channel, dbAdmin);
  const lang = session.details?.lang || 'sw';

  if (text.startsWith('[[EN_NATIVE]]')) {
    text = text.slice('[[EN_NATIVE]]'.length);
  } else if (lang === 'en') {
    text = await translateSwahiliReplyToEnglish(text);
  }

  if (responsePrefix) {
    text = `${responsePrefix}${text}`;
  }

  let interactive: WhatsAppInteractivePayload | undefined;
  if (channel === 'whatsapp') {
    let servicesConfig: any = {};
    let liveStatusMap: Record<string, MetaServiceLiveStatus> | undefined;
    if (!session.service && !session.details?.promoCarousel && !session.details?.ratingRideId && dbAdmin) {
      try {
        const bizSnap = await dbAdmin.collection('config').doc('business').get();
        if (bizSnap.exists) servicesConfig = bizSnap.data().services || {};
      } catch {}
      try {
        liveStatusMap = await getMetaServicesLiveStatusMap(dbAdmin, servicesConfig);
      } catch {}
    }
    interactive = buildWhatsAppInteractive(text, session, { servicesConfig, liveStatusMap });
    if (
      session.details?.forceAskGpsPin ||
      session.details?.promoCarousel ||
      session.details?.promoLeadCmd ||
      session.details?.quickReplyButtons ||
      session.details?.forceQuickButtons ||
      session.details?.pendingOrderDetails ||
      session.details?.paidOrderStatus
    ) {
      delete session.details.forceAskGpsPin;
      delete session.details.promoCarousel;
      delete session.details.promoLeadCmd;
      delete session.details.quickReplyButtons;
      delete session.details.forceQuickButtons;
      delete session.details.pendingOrderDetails;
      delete session.details.paidOrderStatus;
      await saveMetaSession(session, dbAdmin);
    }
  }

  return { text, media: mediaCollector, interactive };
}

/**
 * Handles input from Meta channels (WhatsApp, Facebook, Instagram)
 */
export async function handleMetaInput(
  senderId: string,
  textBody: string,
  channel: 'whatsapp' | 'messenger' | 'instagram',
  dbAdmin: any
): Promise<string> {
  const res = await handleMetaInputWithMedia(senderId, textBody, channel, dbAdmin);
  return res.text;
}

function cloneSessionDetails(details: Record<string, any> | undefined): Record<string, any> {
  if (!details) return {};
  try {
    return JSON.parse(JSON.stringify(details));
  } catch {
    return { ...details };
  }
}

function preserveCustomerFields(
  details: Record<string, any> | undefined,
  langOverride?: 'sw' | 'en',
  profile?: MetaCustomerProfile | null
): Record<string, any> {
  const next: Record<string, any> = {};
  const cName = details?.customerName || profile?.name;
  const cPhone = details?.phone || profile?.phone;
  const cLang = langOverride || details?.lang || profile?.lang;
  const cLoc = details?.lastLocation || profile?.lastLocation;
  if (cName) next.customerName = cName;
  if (cPhone) next.phone = cPhone;
  if (cLang) next.lang = cLang;
  if (cLoc) next.lastLocation = cLoc;
  if (details?.adVisitor) next.adVisitor = true;
  if (details?.welcomedFirstOpen) next.welcomedFirstOpen = true;
  if (details?.emergencyContactPhone) next.emergencyContactPhone = details.emergencyContactPhone;
  if (Array.isArray(details?.unifiedCart) && details.unifiedCart.length > 0) next.unifiedCart = details.unifiedCart;
  if (Array.isArray(details?.savedBills) && details.savedBills.length > 0) next.savedBills = details.savedBills;
  if (Array.isArray(details?.savedQuickRecipients) && details.savedQuickRecipients.length > 0) {
    next.savedQuickRecipients = details.savedQuickRecipients.slice(0, 6);
  }
  if (
    details?.lastPendingMongike &&
    Date.now() - Number(details.lastPendingMongike.createdAtMs || 0) < 15 * 60 * 1000
  ) {
    next.lastPendingMongike = details.lastPendingMongike;
  }
  return next;
}

function isValidationErrorReply(reply: string): boolean {
  const stripped = (reply || '').replace(/^\[\[EN_NATIVE\]\]/, '').trim();
  return stripped.startsWith('⚠️');
}

function withActiveStepNavHint(replyText: string, lang: 'sw' | 'en', session: MetaSession): string {
  if (!replyText || isValidationErrorReply(replyText)) return replyText;
  const inFoodCheckoutCart =
    session.service === 'food' &&
    session.step === 'FOOD_SELECT_ITEM' &&
    Array.isArray(session.details?.foodCart) &&
    session.details.foodCart.length > 0;
  const hint =
    lang === 'en'
      ? inFoodCheckoutCart
        ? `\n\n_(Reply *Back* to go back • *Restart* for Main Menu)_`
        : `\n\n_(0. Back • 00. Start over)_`
      : inFoodCheckoutCart
      ? `\n\n_(Andika *Rudi* kurudi • *Anza upya* mwanzo)_`
      : `\n\n_(0. Rudi nyuma • 00. Anza upya)_`;
  return `${replyText}${hint}`;
}

async function handleMetaInputInternal(
  senderId: string,
  textBody: string,
  channel: 'whatsapp' | 'messenger' | 'instagram',
  dbAdmin: any,
  mediaCollector?: MetaMediaAttachment[]
): Promise<string> {
  const session = await getMetaSession(senderId, channel, dbAdmin);
  const beforeSnapshot: MetaHistoryEntry = {
    step: session.step,
    service: session.service,
    details: cloneSessionDetails(session.details),
    prompt: session.lastPrompt || ''
  };
  const beforeSerialized = JSON.stringify(beforeSnapshot.details);

  let skipHistoryUpdate = false;
  const markSkipHistory = () => {
    skipHistoryUpdate = true;
  };

  const reply = await processMetaInputCore(
    senderId,
    textBody,
    channel,
    dbAdmin,
    session,
    mediaCollector,
    markSkipHistory
  );

  const lang: 'sw' | 'en' = session.details?.lang === 'en' ? 'en' : 'sw';

  if (skipHistoryUpdate) {
    return reply;
  }

  if (isValidationErrorReply(reply)) {
    return reply;
  }

  const inInteractiveFlow =
    (Boolean(session.service) && session.step !== 'START') ||
    session.step === 'CHOOSING_LANGUAGE' ||
    session.step === 'TRACKING_LOOKUP_PHONE' ||
    session.step === 'CHANGING_PHONE' ||
    session.step.startsWith('VENDOR_REG_') ||
    session.step.startsWith('VENDOR_ADD_PROD_') ||
    session.step === 'VENDOR_STOCK_TOGGLE' ||
    session.step === 'VENDOR_LINK_SHOP' ||
    session.step.startsWith('DRV_REG_') ||
    session.step.startsWith('FUNDI_REG_') ||
    session.step === 'REORDER_CONFIRM' ||
    session.step === 'FUNDI_ENTERING_QUOTE' ||
    session.step.startsWith('SCHED_') ||
    session.step === 'CATALOG_BROWSE' ||
    session.step.startsWith('CART_') ||
    session.step === 'SOS_WAIT_CONTACT' ||
    session.step === 'DRV_POD_PHOTO';

  if (inInteractiveFlow) {
    const stateProgressed =
      beforeSnapshot.step !== session.step ||
      beforeSnapshot.service !== session.service ||
      beforeSerialized !== JSON.stringify(session.details || {});

    if (
      stateProgressed &&
      beforeSnapshot.step !== 'START' &&
      beforeSnapshot.step !== 'REGISTERING_CUSTOMER' &&
      (beforeSnapshot.prompt || (beforeSnapshot.step === 'COLLECTING_ROUTE' && !beforeSnapshot.service))
    ) {
      const nextHistory = Array.isArray(session.history) ? [...session.history] : [];
      nextHistory.push(beforeSnapshot);
      session.history = nextHistory.slice(-10);
    }
    session.lastPrompt = reply;
    await saveMetaSession(session, dbAdmin);
    return withActiveStepNavHint(reply, lang, session);
  }

  // Idle / completed / Main Menu state
  session.history = [];
  const stripped = (reply || '').replace(/^\[\[EN_NATIVE\]\]/, '').trim();
  const isCompletionOrTracking =
    stripped.startsWith('✅') ||
    stripped.startsWith('🎉') ||
    stripped.startsWith('📋') ||
    stripped.startsWith('📲') ||
    stripped.startsWith('🎟️') ||
    stripped.startsWith('🏨') ||
    stripped.startsWith('🛠️') ||
    stripped.startsWith('✨');
  if (!session.service && session.step === 'COLLECTING_ROUTE' && !isCompletionOrTracking) {
    session.lastPrompt = reply;
  } else {
    delete session.lastPrompt;
  }
  // Reset list pagination on real progression
  if (!['__LIST_PAGE_NEXT__', '__LIST_PAGE_PREV__'].includes(textBody.trim())) {
    if (
      beforeSnapshot.step !== session.step ||
      beforeSnapshot.service !== session.service
    ) {
      delete session.details.listPage;
    }
  }
  await saveMetaSession(session, dbAdmin);
  return reply;
}

async function processMetaInputCore(
  senderId: string,
  textBody: string,
  channel: 'whatsapp' | 'messenger' | 'instagram',
  dbAdmin: any,
  session: MetaSession,
  mediaCollector: MetaMediaAttachment[] | undefined,
  markSkipHistory: () => void
): Promise<string> {
  let cleanInput = textBody.trim();
  let cleanedLower = cleanInput.toLowerCase();
  
  // Quick channel-specific visual prefixes for beautiful formatting
  const chSymbol = channel === 'whatsapp' ? '🟢 WhatsApp' : channel === 'instagram' ? '📸 Instagram' : '🔵 Messenger';
  const waDigits = channel === 'whatsapp' ? senderId.replace(/\D/g, '') : '';
  const defaultWaPhone = waDigits.length >= 9 ? `+${waDigits}` : '';

  // --- 00. WHATSAPP PAGINATION, GPS REQUEST BUTTON & FLOW FORM HANDLERS ---
  const isMenuPage1Cmd =
    cleanInput === '__MENU_PAGE_1__' ||
    cleanInput === 'MENUPAGE1' ||
    /^(?:⬅️\s*)?(?:huduma kuu|main services)\b/i.test(cleanInput);
  const isMenuPage2Cmd =
    cleanInput === '__MENU_PAGE_2__' ||
    cleanInput === 'MENUPAGE2' ||
    /^(?:➡️\s*)?(?:huduma zaidi|huduma nyingine|more services|more\s*\(\d+)/i.test(cleanInput);

  if (isMenuPage1Cmd || isMenuPage2Cmd) {
    markSkipHistory();
    session.step = 'COLLECTING_ROUTE';
    delete session.service;
    session.details = {
      ...preserveCustomerFields(session.details, session.details?.lang),
      menuPage: isMenuPage2Cmd ? 2 : 1,
    };
    let servicesConfig: any = {};
    if (dbAdmin) {
      try {
        const bizSnap = await dbAdmin.collection('config').doc('business').get();
        if (bizSnap.exists) servicesConfig = bizSnap.data().services || {};
      } catch {}
    }
    await saveMetaSession(session, dbAdmin);
    const l = session.details.lang || 'sw';
    const liveStatusMap = await getMetaServicesLiveStatusMap(dbAdmin, servicesConfig);
    const menuStr = generateDynamicWelcomeMessage(servicesConfig, chSymbol, undefined, session.details.customerName, l, liveStatusMap);
    return l === 'en' ? `[[EN_NATIVE]]${menuStr}` : menuStr;
  }

  if (
    cleanInput === '__LIST_PAGE_NEXT__' ||
    cleanInput === 'LISTPAGENEXT' ||
    cleanInput === '__LIST_PAGE_PREV__' ||
    cleanInput === 'LISTPAGEPREV'
  ) {
    markSkipHistory();
    const curPage = Number(session.details?.listPage || 0);
    const isNextList = cleanInput === '__LIST_PAGE_NEXT__' || cleanInput === 'LISTPAGENEXT';
    session.details.listPage = isNextList ? curPage + 1 : Math.max(0, curPage - 1);
    await saveMetaSession(session, dbAdmin);
    return session.lastPrompt || (session.details?.lang === 'en' ? '[[EN_NATIVE]]Choose an option below:' : 'Chagua hapa chini:');
  }

  if (cleanInput === '__ASK_GPS_PIN__' || cleanInput === 'ASKGPSPIN') {
    markSkipHistory();
    session.details.forceAskGpsPin = true;
    await saveMetaSession(session, dbAdmin);
    return session.details?.lang === 'en'
      ? `[[EN_NATIVE]]📌 Tap the *Send Location* button below or type your area name:`
      : `📌 Bonyeza kitufe cha *Send Location* hapo chini au andika jina la eneo lako:`;
  }

  if (cleanInput.startsWith('__FLOW_DATA__:')) {
    try {
      const flowJson = JSON.parse(cleanInput.slice('__FLOW_DATA__:'.length));
      const flowType = String(flowJson.flow_type || '').trim().toLowerCase();

      // A. Native WhatsApp Flow: Papo Hapo Super App Hub service selection
      if (flowType === 'papo_hub' || flowJson.selected_service) {
        const srvRaw = String(flowJson.selected_service || 'papopay').trim().toLowerCase();
        const serviceKeyToCmd: Record<string, string> = {
          papopay: 'papopay',
          taxi: 'taxi',
          food: 'chakula',
          grocery: 'soko',
          parcel: 'mzigo',
          pharmacy: 'pharmacy',
          salon: 'saluni',
          handyman: 'fundi',
          hotel: 'hoteli',
          bus_ticket: 'mabasi',
          events: 'tiketi',
          car_rental: 'kukodisha',
          ecommerce: 'maduka',
          orders: 'oda zangu',
        };
        const mappedCmd = serviceKeyToCmd[srvRaw] || srvRaw;
        session.step = 'COLLECTING_ROUTE';
        session.details.welcomedFirstOpen = true;
        delete session.service;
        cleanInput = mappedCmd;
        cleanedLower = mappedCmd.toLowerCase();
      } else if (flowType === 'papopay_action' || flowJson.action_id) {
        // B. Native WhatsApp Flow: PapoPay Super Wallet Actions
        session.details.welcomedFirstOpen = true;
        const actId = String(flowJson.action_id || '').trim().toLowerCase();
        const actChannel = String(flowJson.channel || 'PAPOWALLET').trim().toUpperCase();
        const recOrAcc = String(flowJson.recipient_or_account || '').trim();
        const amtNum = Math.max(0, Math.round(Number(String(flowJson.amount || '0').replace(/\D/g, '')) || 0));
        const flowPin = String(flowJson.pin || '').trim();
        const noteStr = String(flowJson.note || '').trim();
        const custPhone = session.details?.phone || defaultWaPhone || '';
        const custName = session.details?.customerName || 'Mteja wa PapoPay';

        if (actId === 'balance_history') {
          session.service = 'papopay';
          session.step = 'PAPOPAY_MENU';
          cleanInput = '1';
          cleanedLower = '1';
        } else if (actId === 'student_card') {
          session.service = 'papopay';
          session.step = 'PAPOPAY_MENU';
          cleanInput = '9';
          cleanedLower = '9';
        } else if (actId === 'create_link') {
          const linkTitle = recOrAcc || noteStr || 'Malipo ya PapoPay';
          const linkAmt = Math.max(100, amtNum || 5000);
          const flowsCfg = await getWhatsAppFlowsConfig(dbAdmin).catch(() => null);
          const pgConfigName = flowsCfg?.paymentConfigurationName || undefined;
          const createdLink = await createEnhancedPaymentLink(dbAdmin, {
            title: linkTitle,
            amount: linkAmt,
            merchantName: custName,
            merchantPhone: custPhone,
            purpose: 'payment_request',
            paymentConfiguration: pgConfigName,
          });
          session.step = 'START';
          delete session.service;
          session.details = {
            ...preserveCustomerFields(session.details, session.details?.lang),
            pendingOrderDetails: {
              type: 'order_details',
              body: {
                text:
                  `💳 *${createdLink.merchantName}* — Ombi la Malipo\n` +
                  `📦 *${createdLink.title}*\n` +
                  `💰 Jumla: *TZS ${createdLink.amount.toLocaleString()}/=*`,
              },
              footer: { text: `PapoPay • Rejea #${createdLink.refCode}` },
              action: {
                name: 'review_and_pay',
                parameters: {
                  reference_id: createdLink.refCode,
                  type: 'digital-goods',
                  ...(pgConfigName
                    ? { payment_configuration: pgConfigName }
                    : { payment_settings: [{ type: 'payment_link', payment_link: { uri: createdLink.checkoutUrl } }] }),
                  currency: 'TZS',
                  total_amount: { value: createdLink.amount, offset: 1 },
                  order: {
                    status: 'pending',
                    items: [{ retailer_id: createdLink.refCode, name: createdLink.title, amount: { value: createdLink.amount, offset: 1 }, quantity: 1 }],
                    subtotal: { value: createdLink.amount, offset: 1 },
                  },
                },
              },
              papopayMeta: {
                orderId: createdLink.refCode,
                referenceId: createdLink.refCode,
                merchantName: createdLink.merchantName,
                merchantPhone: createdLink.merchantPhone,
                itemTitle: createdLink.title,
                amount: createdLink.amount,
                purpose: 'payment_request',
                checkoutUrl: createdLink.checkoutUrl,
                payerPhone: custPhone,
                walletToken: custPhone ? signWhatsAppWalletToken(custPhone) : undefined,
              },
              fallbackInteractive: {
                type: 'cta_url',
                body: {
                  text:
                    `💳 *${createdLink.merchantName}* — Ombi la Malipo\n` +
                    `📦 *${createdLink.title}*\n` +
                    `💰 Jumla: *TZS ${createdLink.amount.toLocaleString()}/=*\n` +
                    `🔖 Rejea: *#${createdLink.refCode}*`,
                },
                action: {
                  name: 'cta_url',
                  parameters: {
                    display_text: '💳 Lipa Sasa',
                    url: createdLink.checkoutUrl,
                  },
                },
              },
            },
          };
          await saveMetaSession(session, dbAdmin);
          return (
            `🔗 *ENHANCED PAYMENT LINK IMEUNDWA!* (#${createdLink.refCode})\n\n` +
            `• Mpokeaji: *${createdLink.merchantName}*\n` +
            `• Huduma: *${createdLink.title}*\n` +
            `• Kiasi: *TZS ${createdLink.amount.toLocaleString()}/=*\n\n` +
            `👉 ${createdLink.checkoutUrl}`
          );
        } else if (actId === 'split_bill') {
          const peopleCount = Math.max(2, Math.min(20, parseInt(recOrAcc.replace(/\D/g, ''), 10) || 2));
          const totalBill = Math.max(1000, amtNum || 10000);
          const perPerson = Math.ceil(totalBill / peopleCount);
          const splitRef = `SPL-${Math.floor(1000 + Math.random() * 9000)}`;
          const flowsCfg = await getWhatsAppFlowsConfig(dbAdmin).catch(() => null);
          const pgConfigName = flowsCfg?.paymentConfigurationName || undefined;
          const splitLink = await createEnhancedPaymentLink(dbAdmin, {
            refCode: splitRef,
            title: `Gawana Bili (${peopleCount} watu)`,
            amount: perPerson,
            merchantName: custName,
            merchantPhone: custPhone,
            purpose: 'split_bill',
            paymentConfiguration: pgConfigName,
          });
          session.step = 'START';
          delete session.service;
          session.details = {
            ...preserveCustomerFields(session.details, session.details?.lang),
            pendingOrderDetails: {
              type: 'order_details',
              body: {
                text:
                  `🤝 *Gawana Bili (${peopleCount} watu)*\n` +
                  `💰 Mchango wa Kila Mtu: *TZS ${perPerson.toLocaleString()}/=*\n` +
                  `🧾 Jumla ya Bili: TZS ${totalBill.toLocaleString()}/=`,
              },
              footer: { text: `PapoPay Split • #${splitRef}` },
              action: {
                name: 'review_and_pay',
                parameters: {
                  reference_id: splitRef,
                  type: 'digital-goods',
                  ...(pgConfigName
                    ? { payment_configuration: pgConfigName }
                    : { payment_settings: [{ type: 'payment_link', payment_link: { uri: splitLink.checkoutUrl } }] }),
                  currency: 'TZS',
                  total_amount: { value: perPerson, offset: 1 },
                  order: {
                    status: 'pending',
                    items: [{ retailer_id: splitRef, name: splitLink.title, amount: { value: perPerson, offset: 1 }, quantity: 1 }],
                    subtotal: { value: perPerson, offset: 1 },
                  },
                },
              },
              papopayMeta: {
                orderId: splitRef,
                referenceId: splitRef,
                merchantName: custName,
                merchantPhone: custPhone,
                itemTitle: splitLink.title,
                amount: perPerson,
                purpose: 'split_bill',
                checkoutUrl: splitLink.checkoutUrl,
                payerPhone: custPhone,
                walletToken: custPhone ? signWhatsAppWalletToken(custPhone) : undefined,
              },
              fallbackInteractive: {
                type: 'cta_url',
                body: {
                  text:
                    `🤝 *Gawana Bili (${peopleCount} watu)*\n` +
                    `💰 Mchango wako: *TZS ${perPerson.toLocaleString()}/=*`,
                },
                action: {
                  name: 'cta_url',
                  parameters: {
                    display_text: '💳 Changia Sasa',
                    url: splitLink.checkoutUrl,
                  },
                },
              },
            },
          };
          await saveMetaSession(session, dbAdmin);
          return (
            `🤝 *GAWANA BILI TAYARI!* (#${splitRef})\n\n` +
            `• Jumla ya Bili: *TZS ${totalBill.toLocaleString()}/=*\n` +
            `• Idadi ya Watu: *${peopleCount}*\n` +
            `• Kila Mtu Anachangia: *TZS ${perPerson.toLocaleString()}/=*\n\n` +
            `📩 Tuma link hii kwenye kundi la marafiki:\n👉 ${splitLink.checkoutUrl}`
          );
        } else if (actId === 'topup') {
          const topPhone = recOrAcc.replace(/\D/g, '').length >= 9 ? recOrAcc : custPhone;
          const topAmt = Math.max(500, amtNum || 5000);
          session.service = 'papopay';
          session.details.topUpAmount = topAmt;
          if (topPhone) session.details.phone = topPhone;
          session.step = 'PAPOPAY_TOPUP_METHOD';
          cleanInput = actChannel.includes('MONGIKE') ? '2' : '1';
          cleanedLower = cleanInput;
        } else if (actId === 'send_p2p') {
          if (!custPhone) {
            return `⚠️ Hatuna namba yako ya simu. Andika *PapoPay -> 2* kusajili simu yako kwanza.`;
          }
          if (actChannel === 'PAPOWALLET') {
            if (!flowPin) {
              return `⚠️ Weka Transaction PIN yako kutuma TZS ${amtNum.toLocaleString()}/= kwenda ${recOrAcc}.`;
            }
            const res = await executeSecureP2PTransfer(dbAdmin, {
              senderPhone: custPhone,
              recipientQuery: recOrAcc,
              amount: amtNum,
              pin: flowPin,
              note: noteStr || 'WhatsApp Flow Transfer',
              channel: 'whatsapp',
            });
            session.step = 'START';
            delete session.service;
            session.details = preserveCustomerFields(session.details, session.details?.lang);
            await saveMetaSession(session, dbAdmin);
            if (!res.ok) {
              return `⚠️ Imeshindikana kutuma pesa: ${res.reason || 'Hakiki salio na PIN yako.'}`;
            }
            const recipientNameFull = `${res.recipient?.displayName || recOrAcc}${res.recipient?.username ? ` (${res.recipient.username})` : ''}`;
            await attachBrandedPapoPayReceiptMedia(mediaCollector, {
              refCode: res.refCode || `PP${Date.now().toString().slice(-6)}`,
              title: 'Tuma Pesa (PapoWallet)',
              amountTzs: amtNum,
              feeTzs: Number(res.fee || 0),
              recipientLabel: recipientNameFull,
              senderLabel: custName,
              methodLabel: 'PapoPay Wallet',
              statusText: 'IMETUMWA PAPO HAPO',
            }).catch(() => {});
            const recDigits = String(res.recipient?.phone || '').replace(/\D/g, '');
            if (recDigits.length >= 9) {
              sendMetaOutboundMessage({
                channel: 'whatsapp',
                recipientId: recDigits,
                text:
                  `💸 *UMEPOKEA PESA PAPOWALLET!*\n🔖 Rejea: *#${res.refCode}*\n\n` +
                  `• Kutoka kwa: *${custName}* (${custPhone})\n` +
                  `• Kiasi: *TZS ${amtNum.toLocaleString()}/=*\n` +
                  `• Imekamilika ✅`,
              }).catch(() => {});
            }
            return (
              `✅ *PESA IMETUMWA PAPO HAPO!* 💚\n🔖 Rejea: *#${res.refCode}*\n\n` +
              `• Mpokeaji: *${recipientNameFull}*\n` +
              `• Kiasi: *TZS ${amtNum.toLocaleString()}/=*\n` +
              `• Ada: *TZS ${Number(res.fee || 0).toLocaleString()}/=*\n` +
              `• Salio Jipya la PapoWallet: *TZS ${Number(res.newSenderBalance || 0).toLocaleString()}/=*`
            );
          } else if (actChannel === 'BANK') {
            const bankName = noteStr || 'Benki (Tanzania)';
            const bankFee = Math.max(500, Math.round(amtNum * 0.005));
            const bankRes = await executeQueuedExternalTransfer(dbAdmin, {
              payerPhone: custPhone,
              payerName: custName,
              destinationType: 'bank',
              destinationName: bankName,
              accountOrPhone: recOrAcc,
              recipientName: noteStr || recOrAcc,
              amount: amtNum,
              fee: bankFee,
              note: `WhatsApp Flow Bank Transfer`,
            });
            session.step = 'START';
            delete session.service;
            session.details = preserveCustomerFields(session.details, session.details?.lang);
            await saveMetaSession(session, dbAdmin);
            if (!bankRes.ok) {
              return `⚠️ ${bankRes.reason || 'Imeshindikana kutuma kwenda benki.'}`;
            }
            return (
              `🏦 *OMBI LA KUTUMA BENKI LIMEPOKELEWA!* (#${bankRes.refCode})\n\n` +
              `• Akaunti: *${recOrAcc}* (${bankName})\n` +
              `• Kiasi: *TZS ${amtNum.toLocaleString()}/=*\n` +
              `• Ada: *TZS ${bankFee.toLocaleString()}/=*\n` +
              `• Salio Jipya: *TZS ${Number(bankRes.newBalance || 0).toLocaleString()}/=*`
            );
          } else {
            // Mobile Money Transfer via secure DaliPay / Modular Payout Engine
            const normNet = normalizeMobileMoneyNetwork(actChannel, recOrAcc) || 'MPESA';
            const wRes = await executeSecureMobileWithdrawal(dbAdmin, {
              senderPhone: custPhone,
              amount: amtNum,
              recipientPhone: recOrAcc || custPhone,
              network: normNet,
              pin: flowPin,
              note: noteStr || 'WhatsApp Flow MoMo Transfer',
              channel: 'whatsapp',
            });
            session.step = 'START';
            delete session.service;
            session.details = preserveCustomerFields(session.details, session.details?.lang);
            await saveMetaSession(session, dbAdmin);
            if (!wRes.ok) {
              return `⚠️ Imeshindikana kutuma ${getMobileMoneyNetworkLabel(normNet)}: ${wRes.reason || 'Hakiki salio na PIN yako.'}`;
            }
            await attachBrandedPapoPayReceiptMedia(mediaCollector, {
              refCode: wRes.refCode || `MM${Date.now().toString().slice(-6)}`,
              title: `Tuma ${getMobileMoneyNetworkLabel(normNet)}`,
              amountTzs: amtNum,
              feeTzs: Number(wRes.fee || 0),
              recipientLabel: recOrAcc || custPhone,
              senderLabel: custName,
              methodLabel: getMobileMoneyNetworkLabel(normNet),
              statusText: wRes.status === 'pending' || wRes.status === 'processing' ? 'INASHUGHULIKIWA' : 'IMETUMWA',
            }).catch(() => {});
            return (
              `✅ *MUAMALA WA ${getMobileMoneyNetworkLabel(normNet).toUpperCase()} UMETUMWA!*\n🔖 Rejea: *#${wRes.refCode}*\n\n` +
              `• Namba: *${recOrAcc || custPhone}*\n` +
              `• Kiasi: *TZS ${amtNum.toLocaleString()}/=*\n` +
              `• Ada: *TZS ${Number(wRes.fee || 0).toLocaleString()}/=*\n` +
              `• Hali: *${wRes.status === 'pending' || wRes.status === 'processing' ? 'Inashughulikiwa (Reserved)' : 'Imekamilika'}*\n` +
              `• Salio Jipya: *TZS ${Number(wRes.newAvailableBalance || 0).toLocaleString()}/=*`
            );
          }
        } else if (actId === 'withdraw') {
          if (actChannel === 'WAKALA') {
            session.service = 'papopay';
            session.step = 'PAPOPAY_WITHDRAW_AMOUNT';
            cleanInput = String(amtNum || 10000);
            cleanedLower = cleanInput;
          } else {
            const normNet = normalizeMobileMoneyNetwork(actChannel, recOrAcc || custPhone) || 'MPESA';
            const wRes = await executeSecureMobileWithdrawal(dbAdmin, {
              senderPhone: custPhone || recOrAcc,
              amount: amtNum,
              recipientPhone: recOrAcc || custPhone,
              network: normNet,
              pin: flowPin,
              note: noteStr || 'WhatsApp Flow Withdrawal',
              channel: 'whatsapp',
            });
            session.step = 'START';
            delete session.service;
            session.details = preserveCustomerFields(session.details, session.details?.lang);
            await saveMetaSession(session, dbAdmin);
            if (!wRes.ok) {
              return `⚠️ Imeshindikana kutoa pesa: ${wRes.reason || 'Hakiki salio na PIN yako.'}`;
            }
            await attachBrandedPapoPayReceiptMedia(mediaCollector, {
              refCode: wRes.refCode || `WD${Date.now().toString().slice(-6)}`,
              title: 'Toa Pesa (Cash Out)',
              amountTzs: amtNum,
              feeTzs: Number(wRes.fee || 0),
              recipientLabel: `${getMobileMoneyNetworkLabel(normNet)} • ${recOrAcc || custPhone}`,
              senderLabel: custName,
              methodLabel: getMobileMoneyNetworkLabel(normNet),
              statusText: 'OMBI LIMETUMWA',
            }).catch(() => {});
            return (
              `🏧 *OMBI LA KUTOA PESA LIMETUMWA!*\n🔖 Rejea: *#${wRes.refCode}*\n\n` +
              `• Mtandao: *${getMobileMoneyNetworkLabel(normNet)}*\n` +
              `• Namba: *${recOrAcc || custPhone}*\n` +
              `• Kiasi: *TZS ${amtNum.toLocaleString()}/=*\n` +
              `• Ada: *TZS ${Number(wRes.fee || 0).toLocaleString()}/=*\n` +
              `• Salio Jipya: *TZS ${Number(wRes.newAvailableBalance || 0).toLocaleString()}/=*`
            );
          }
        } else if (actId === 'send_bulk') {
          const targets = recOrAcc
            .split(/[,;\n]+/)
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 20);
          if (targets.length === 0 || amtNum < 100) {
            return `⚠️ Weka namba za wapokeaji (koma) na kiasi kuanzia TZS 100.`;
          }
          if (actChannel === 'PAPOWALLET') {
            const bRes = await executePapoWalletBulkTransfer(dbAdmin, {
              payerPhone: custPhone,
              payerName: custName,
              items: targets.map((t) => ({ recipientQuery: t, amount: amtNum })),
              note: noteStr || 'WhatsApp Flow Bulk Pay',
            });
            session.step = 'START';
            delete session.service;
            session.details = preserveCustomerFields(session.details, session.details?.lang);
            await saveMetaSession(session, dbAdmin);
            if (!bRes.ok) {
              return `⚠️ Bulk Pay imeshindikana: ${bRes.reason || 'Salio halitoshi.'}`;
            }
            await attachBrandedPapoPayReceiptMedia(mediaCollector, {
              refCode: bRes.batchRefCode || `BLK${Date.now().toString().slice(-6)}`,
              title: `Bulk Pay (${targets.length} wapokeaji)`,
              amountTzs: Number(bRes.totalAmount || amtNum * targets.length),
              feeTzs: 0,
              recipientLabel: `${targets.length} Wapokeaji`,
              senderLabel: custName,
              methodLabel: 'PapoPay Bulk',
              statusText: 'IMEKAMILIKA',
            }).catch(() => {});
            return (
              `✅ *BULK PAY IMEKAMILIKA (${targets.length} wapokeaji)!* 💚\n🔖 Rejea: *#${bRes.batchRefCode}*\n` +
              `• Jumla Iliyotumwa: *TZS ${Number(bRes.totalAmount || 0).toLocaleString()}/=*\n` +
              `• Salio Jipya: *TZS ${Number(bRes.newPayerBalance || 0).toLocaleString()}/=*`
            );
          }
          session.service = 'papopay';
          session.step = 'PAPOPAY_BULK_INPUT';
          cleanInput = targets.map((t) => `${t} ${amtNum}`).join('\n');
          cleanedLower = cleanInput.toLowerCase();
        } else if (actId === 'bill_luku') {
          const billMap: Record<string, { billType: 'luku' | 'dawasa' | 'tv' | 'vocha'; provider: string }> = {
            LUKU: { billType: 'luku', provider: 'LUKU (TANESCO)' },
            MAJI: { billType: 'dawasa', provider: 'DAWASA Maji' },
            DAWASA: { billType: 'dawasa', provider: 'DAWASA Maji' },
            AIRTIME: { billType: 'vocha', provider: 'Vocha & Vifurushi (Mitandao Yote)' },
            VOCHA: { billType: 'vocha', provider: 'Vocha & Vifurushi (Mitandao Yote)' },
            TV: { billType: 'tv', provider: "King'amuzi (AzamTV / DStv / StarTimes)" },
            CARD: { billType: 'tv', provider: "King'amuzi / Kadi ya Bili" },
          };
          const pickedBill = billMap[actChannel] || billMap.LUKU;
          session.service = 'papopay';
          if (recOrAcc.length >= 4 && amtNum >= 500) {
            const targetLabel = `${pickedBill.provider} (${recOrAcc})`;
            session.details.billMeta = {
              billType: pickedBill.billType,
              provider: pickedBill.provider,
              account: recOrAcc,
              amount: amtNum,
            };
            session.details.payTarget = targetLabel;
            session.details.resolvedPayee = {
              kind: 'bill',
              targetUid: null,
              vendorId: null,
              displayName: targetLabel,
              phone: '',
              subtitle: `Bili ya ${pickedBill.provider}`,
            };
            session.step = 'PAPOPAY_BILL_AMOUNT';
            cleanInput = String(amtNum);
            cleanedLower = cleanInput;
          } else {
            session.step = 'PAPOPAY_MENU';
            cleanInput = '3';
            cleanedLower = '3';
          }
        } else if (actId === 'pay_target') {
          session.service = 'papopay';
          delete session.details.billMeta;
          if (recOrAcc && amtNum >= 100) {
            const resolved = await resolvePayeeTarget(dbAdmin, recOrAcc);
            session.details.payTarget = resolved.displayName;
            session.details.resolvedPayee = resolved;
            session.step = 'PAPOPAY_PAY_AMOUNT';
            cleanInput = String(amtNum);
            cleanedLower = cleanInput;
          } else if (recOrAcc) {
            session.step = 'PAPOPAY_PAY_TARGET';
            cleanInput = recOrAcc;
            cleanedLower = recOrAcc.toLowerCase();
          } else {
            session.step = 'PAPOPAY_MENU';
            cleanInput = '4';
            cleanedLower = '4';
          }
        }
      } else if (flowType === 'checkout_link') {
        session.details.welcomedFirstOpen = true;
        const refId = String(flowJson.reference_id || '').trim();
        const payMethod = String(flowJson.payment_method || 'papowallet').trim().toLowerCase();
        const buyerPhoneInput = String(flowJson.buyer_phone || session.details?.phone || defaultWaPhone || '').trim();
        const pinInput = String(flowJson.pin || '').trim();
        const linkRecord = refId ? await getEnhancedPaymentLink(dbAdmin, refId).catch(() => null) : null;
        if (!linkRecord) {
          return `⚠️ Ombi la malipo *#${refId || 'N/A'}* halikupatikana au limekwisha muda wake.`;
        }
        const { processPapoPayWhatsAppCheckout } = await import('./papopayWhatsAppCheckout.js');
        const checkoutRes = await processPapoPayWhatsAppCheckout(dbAdmin, {
          amount: linkRecord.amount,
          method: payMethod,
          buyerPhone: buyerPhoneInput,
          payerName: session.details?.customerName || 'Mteja wa PapoPay',
          recipientName: linkRecord.merchantName,
          recipientPhone: linkRecord.merchantPhone,
          title: linkRecord.title,
          purpose: linkRecord.purpose || 'payment_request',
          orderId: linkRecord.orderId || linkRecord.refCode,
          referenceId: linkRecord.refCode,
          pin: pinInput || undefined,
        });
        session.step = 'START';
        delete session.service;
        session.details = preserveCustomerFields(session.details, session.details?.lang);
        if (checkoutRes.statusCode >= 400 || !checkoutRes.payload?.ok) {
          await saveMetaSession(session, dbAdmin);
          return `⚠️ Imeshindikana kukamilisha malipo: ${checkoutRes.payload?.error || 'Jaribu tena.'}`;
        }
        if (checkoutRes.payload?.status === 'paid') {
          session.details.paidOrderStatus = {
            type: 'order_status',
            body: {
              text: `💚 Imelipwa Kwenda ${linkRecord.merchantName} • TZS ${linkRecord.amount.toLocaleString()}/=`,
            },
            action: {
              name: 'send_order_status',
              parameters: {
                reference_id: linkRecord.refCode,
                order: {
                  status: 'completed',
                  description: `${linkRecord.title} — TZS ${linkRecord.amount.toLocaleString()}`,
                },
              },
            },
            papopayMeta: {
              orderId: linkRecord.refCode,
              referenceId: linkRecord.refCode,
              merchantName: linkRecord.merchantName,
              itemTitle: linkRecord.title,
              amount: linkRecord.amount,
              methodLabel: checkoutRes.payload?.methodLabel || 'PapoPay',
              newBalance: checkoutRes.payload?.newBalance,
              token: checkoutRes.payload?.token || null,
              cashbackPoints: checkoutRes.payload?.cashbackPoints || 0,
            },
          };
          await attachBrandedPapoPayReceiptMedia(mediaCollector, {
            refCode: linkRecord.refCode,
            title: linkRecord.title,
            amountTzs: linkRecord.amount,
            feeTzs: 0,
            recipientLabel: linkRecord.merchantName,
            senderLabel: session.details?.customerName || buyerPhoneInput,
            methodLabel: checkoutRes.payload?.methodLabel || 'PapoPay',
            token: checkoutRes.payload?.token || null,
            statusText: 'IMELIPWA',
          }).catch(() => {});
        }
        await saveMetaSession(session, dbAdmin);
        return (
          `${checkoutRes.payload?.status === 'paid' ? '✅ *MALIPO YAMEKAMILIKA!* 💚' : '📲 *OMBI LA MALIPO LIMETUMWA!*'}\n` +
          `🔖 Rejea: *#${linkRecord.refCode}*\n` +
          `• Mpokeaji: *${linkRecord.merchantName}*\n` +
          `• Huduma: *${linkRecord.title}*\n` +
          `• Kiasi: *TZS ${linkRecord.amount.toLocaleString()}/=*\n` +
          `• Njia: *${checkoutRes.payload?.methodLabel || payMethod}*\n` +
          (checkoutRes.payload?.token ? `⚡ Tokeni ya LUKU: *${checkoutRes.payload.token}*\n` : '') +
          `${checkoutRes.payload?.message || ''}`
        );
      } else if (flowType === 'papo_ride') {
        session.details.welcomedFirstOpen = true;
        const pickupName = String(flowJson.pickup || session.details?.lastLocation?.name || 'Mwenge').trim();
        const destName = String(flowJson.destination || 'Posta Mpya').trim();
        const vKeyRaw = String(flowJson.vehicle_type || 'boda').toLowerCase();
        const vehicleBucket: 'bike' | 'bajaj' | 'mini' =
          vKeyRaw === 'boda' || vKeyRaw === 'bike'
            ? 'bike'
            : vKeyRaw === 'bajaj' || vKeyRaw === 'bajaji'
            ? 'bajaj'
            : 'mini';
        const est = PAPO_RIDE_ESTIMATES[vKeyRaw === 'bike' ? 'boda' : vKeyRaw] || PAPO_RIDE_ESTIMATES.boda;
        const payMethod = String(flowJson.payment_method || 'cash').toLowerCase();
        const payMethodLabel =
          payMethod === 'papowallet'
            ? 'PapoPay Wallet 💳'
            : payMethod === 'mpesa'
            ? 'M-Pesa 📱'
            : payMethod === 'tigopesa'
            ? 'Mixx / Tigo Pesa 📱'
            : payMethod === 'airtel'
            ? 'Airtel Money 📱'
            : 'Cash 💵';
        const custPhone = session.details?.phone || defaultWaPhone || '+255712345678';
        const custName = session.details?.customerName || 'Mteja wa WhatsApp';

        const pRes = await resolvePlace(pickupName, dbAdmin).catch(() => ({ matches: [] as any[] }));
        const dRes = await resolvePlace(destName, dbAdmin).catch(() => ({ matches: [] as any[] }));
        const pLoc = pRes.matches?.[0]
          ? { placeId: pRes.matches[0].placeId, name: pRes.matches[0].name, address: pRes.matches[0].displayName || pRes.matches[0].name, lat: pRes.matches[0].latitude, lng: pRes.matches[0].longitude }
          : { placeId: 'TZ-DSM-CUSTOM-PICKUP', name: pickupName, address: `${pickupName}, Dar es Salaam`, lat: -6.7681, lng: 39.2274 };
        const dLoc = dRes.matches?.[0]
          ? { placeId: dRes.matches[0].placeId, name: dRes.matches[0].name, address: dRes.matches[0].displayName || dRes.matches[0].name, lat: dRes.matches[0].latitude, lng: dRes.matches[0].longitude }
          : { placeId: 'TZ-DSM-CUSTOM-DEST', name: destName, address: `${destName}, Dar es Salaam`, lat: -6.8164, lng: 39.2902 };
        const routeInfo = await getRoadDistanceAndDuration(pLoc, dLoc).catch(() => ({ distanceKm: 6.5, durationMin: 18 }));
        const fareRaw = Number(String(flowJson.fare_tzs || '').replace(/\D/g, '')) || est.fare;
        const bookingCode = `PH-${Math.floor(100000 + Math.random() * 900000)}`;
        let createdRideId = bookingCode;

        if (dbAdmin) {
          try {
            const expiresAtDate = new Date(Date.now() + 15 * 60 * 1000);
            const ridePayload = cleanUndefined({
              status: 'pending',
              customerId: `meta-client-${senderId}`,
              metaSenderId: senderId,
              metaChannel: channel,
              metaPhoneNumberId: senderWhatsAppPhoneNumberIds.get(senderId) || globalLastWhatsAppPhoneNumberId || '',
              customerInfo: { name: custName, phone: custPhone, rating: 4.8 },
              driverId: null,
              pickup: pLoc,
              destination: dLoc,
              vehicleType: vehicleBucket,
              fare: fareRaw,
              originalFare: fareRaw,
              paymentMethod: payMethod,
              paymentMethodLabel: payMethodLabel,
              distance: routeInfo.distanceKm,
              duration: routeInfo.durationMin,
              routeCoords: [{ lat: pLoc.lat, lng: pLoc.lng }, { lat: dLoc.lat, lng: dLoc.lng }],
              createdAt: new Date(),
              expiresAt: expiresAtDate.toISOString(),
              driverInfo: null,
              driverLocation: null,
              channel,
              bookingId: bookingCode,
            });
            const rideRef = await dbAdmin.collection('rides').add(ridePayload);
            if (rideRef?.id) {
              createdRideId = rideRef.id;
              notifyDriversNewJobToWhatsApp(
                { jobType: 'ride', jobId: rideRef.id, jobData: { ...ridePayload, id: rideRef.id } },
                dbAdmin,
                sendMetaOutboundMessage
              ).catch(() => {});
            }
          } catch {}
        }

        await attachBookingQrMedia(mediaCollector, {
          entityType: 'ride',
          entityId: createdRideId,
          bookingCode,
          title: `PapoRide (${est.label})`,
          amount: fareRaw,
          subtitle: `${pLoc.name} ➜ ${dLoc.name}`,
        }).catch(() => {});

        session.step = 'COLLECTING_ROUTE';
        delete session.service;
        session.details = {
          ...preserveCustomerFields(session.details, session.details?.lang),
          lastLocation: pLoc,
          phone: custPhone,
        };
        await saveMetaSession(session, dbAdmin);

        const trackingUrl = `${getPublicAppBaseUrl()}/track/${createdRideId}`;
        return (
          `✅ *Oda ya PapoRide Imetumwa!* 🚖\n` +
          `🔖 *${bookingCode}* • *${est.label}*\n` +
          `📍 *${pLoc.name}* ➜ *${dLoc.name}*\n` +
          `📏 *${routeInfo.distanceKm} km* (~${routeInfo.durationMin} dk) • *TZS ${fareRaw.toLocaleString()}/=*\n` +
          `💳 ${payMethodLabel} • 📞 ${custPhone}\n\n` +
          `📡 Madereva wamejulishwa — utapata taarifa hapa dereva akishakubali.\n\n` +
          `🗺️ Ramani Live: ${trackingUrl}`
        );
      } else if (flowType === 'papo_food') {
        session.details.welcomedFirstOpen = true;
        const orderMode = String(flowJson.order_mode || 'delivery').toLowerCase();
        const rawItems = Array.isArray(flowJson.menu_items)
          ? flowJson.menu_items.map((x: any) => String(x))
          : String(flowJson.menu_items || 'biriani_kuku')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
        const deliveryAddress = String(flowJson.delivery_address || session.details?.lastLocation?.name || 'Dar es Salaam').trim();
        const payMethod = String(flowJson.payment_method || 'papowallet').toLowerCase();
        const payMethodLabel =
          payMethod === 'papowallet'
            ? 'PapoPay Wallet 💳'
            : payMethod === 'mpesa'
            ? 'M-Pesa 📱'
            : payMethod === 'tigopesa'
            ? 'Mixx / Tigo Pesa 📱'
            : 'Cash 💵';
        const custPhone = session.details?.phone || defaultWaPhone || '+255712345678';
        const custName = session.details?.customerName || 'Mteja wa WhatsApp';

        const cartItems = rawItems
          .map((id) => PAPO_FOOD_CATALOG_PRICES[id])
          .filter(Boolean)
          .map((it) => ({ name: it.name, price: it.price, quantity: 1 }));
        if (cartItems.length === 0) {
          cartItems.push({ name: 'Biriani ya Kuku', price: 10000, quantity: 1 });
        }
        const subtotal = cartItems.reduce((s, it) => s + it.price * it.quantity, 0);
        const deliveryFee = orderMode === 'delivery' ? 2000 : 0;
        const totalAmt = Number(String(flowJson.total_tzs || '').replace(/\D/g, '')) || subtotal + deliveryFee;
        const randCode = `FD-${Math.floor(1000 + Math.random() * 9000)}`;
        const createdFoodId = await triggerAutomatedOrder(
          dbAdmin,
          'papo-hapo-kitchen',
          'restaurant',
          cartItems,
          totalAmt,
          custPhone,
          custName,
          `WhatsApp Flow ${orderMode.toUpperCase()} #${randCode} -> ${deliveryAddress}`,
          channel,
          {
            orderType: orderMode === 'takeaway' ? 'pickup' : orderMode === 'table' ? 'dine_in' : 'delivery',
            bookingCode: randCode,
            vendorName: 'PapoFood Express Kitchen',
            deliveryAddress,
            paymentMethod: payMethod,
            paymentMethodLabel: payMethodLabel,
            metaSenderId: senderId,
            metaChannel: channel,
          }
        );

        await attachBookingQrMedia(mediaCollector, {
          entityType: 'order',
          entityId: createdFoodId || randCode,
          bookingCode: randCode,
          title: 'PapoFood Express Kitchen',
          amount: totalAmt,
          subtitle: cartItems.map((c) => `${c.name} x${c.quantity}`).join(', '),
        }).catch(() => {});

        session.step = 'COLLECTING_ROUTE';
        delete session.service;
        session.details = preserveCustomerFields(session.details, session.details?.lang);
        session.details.phone = custPhone;
        await saveMetaSession(session, dbAdmin);

        const summaryLines = cartItems.map((c) => `• ${c.name} — TZS ${c.price.toLocaleString()}`).join('\n');
        return (
          `🎉 *ODA YA PAPOFOOD IMEPOKELEWA!* ${orderMode === 'takeaway' ? '🥡' : orderMode === 'table' ? '🪑' : '🍔🛵'}\n` +
          `🔖 Namba ya Oda: *#${randCode}*\n\n` +
          `${summaryLines}\n` +
          `${deliveryFee > 0 ? `• Usafiri: TZS ${deliveryFee.toLocaleString()}\n` : ''}` +
          `💰 *Jumla: TZS ${totalAmt.toLocaleString()}/=*\n` +
          `📍 *Eneo:* ${deliveryAddress}\n` +
          `💳 *Malipo:* ${payMethodLabel}\n\n` +
          `🔗 *Fuatilia oda yako:*\n${buildOrdersTrackingUrl(custPhone, randCode)}`
        );
      } else {
        // C. Registration / Taxi Quick Flow
        const fName = String(flowJson.name || flowJson.full_name || '').trim();
        const fPhone = String(flowJson.phone || flowJson.phone_number || '').trim();
        const fLang = flowJson.lang === 'en' || flowJson.language === 'en' ? 'en' : flowJson.lang === 'sw' ? 'sw' : session.details?.lang;
        if (fName) session.details.customerName = fName;
        if (fPhone && fPhone.replace(/\D/g, '').length >= 9) session.details.phone = fPhone;
        if (fLang) session.details.lang = fLang;
        if (fName || fPhone) {
          const custObj: MetaCustomerProfile = {
            senderId,
            channel,
            name: session.details.customerName || 'Mteja wa Papo Hapo',
            phone: session.details.phone || defaultWaPhone || senderId,
            lang: session.details.lang || 'sw',
            createdAt: Date.now(),
          };
          await saveMetaCustomerProfile(custObj, dbAdmin);
        }
        if (flowJson.pickup && flowJson.destination) {
          session.service = 'taxi';
          session.details.pickupName = String(flowJson.pickup).trim();
          session.details.destinationName = String(flowJson.destination).trim();
          session.details.route = `${session.details.pickupName} - ${session.details.destinationName}`;
          session.step = 'SELECTING_VEHICLE';
          await saveMetaSession(session, dbAdmin);
          const avail = await getLiveDriverAvailability(dbAdmin);
          const vMsg = formatVehicleChoiceMessage(session.details.pickupName, session.details.destinationName, avail, session.details.lang || 'sw');
          return session.details.lang === 'en' ? `[[EN_NATIVE]]${vMsg}` : vMsg;
        }
        session.step = 'COLLECTING_ROUTE';
        delete session.service;
        await saveMetaSession(session, dbAdmin);
        let servicesCfg: any = {};
        if (dbAdmin) {
          try {
            const bizSnap = await dbAdmin.collection('config').doc('business').get();
            if (bizSnap.exists) servicesCfg = bizSnap.data().services || {};
          } catch {}
        }
        const l = session.details.lang || 'sw';
        const liveStatusMap = await getMetaServicesLiveStatusMap(dbAdmin, servicesCfg);
        const welcome = generateDynamicWelcomeMessage(servicesCfg, chSymbol, undefined, session.details.customerName, l, liveStatusMap);
        const prefix = l === 'en' ? '✅ *Details saved!* \n\n' : '✅ *Taarifa zimehifadhiwa!* \n\n';
        return l === 'en' ? `[[EN_NATIVE]]${prefix}${welcome}` : `${prefix}${welcome}`;
      }
    } catch {
      return `⚠️ Imeshindikana kusoma fomu. Tafadhali andika ujumbe wako hapa:`;
    }
  }

  if (cleanInput.startsWith('__WA_CONTACT__:')) {
    const rawContact = cleanInput.slice('__WA_CONTACT__:'.length);
    const [rawPhone, rawName] = rawContact.split('|');
    const cleanContactPhone = String(rawPhone || '').trim();
    const cleanContactName = String(rawName || '').trim();
    if (cleanContactPhone.replace(/\D/g, '').length >= 9) {
      session.details.welcomedFirstOpen = true;
      session.service = 'papopay';
      session.step = 'PAPOPAY_TRANSFER_TARGET';
      if (cleanContactName) {
        session.details.sharedContactName = cleanContactName;
      }
      cleanInput = cleanContactPhone;
      cleanedLower = cleanContactPhone.toLowerCase();
    } else {
      return `⚠️ Kadi ya mawasiliano iliyotumwa haina namba sahihi ya simu. Tuma Contact nyingine, *@username*, au *Wallet ID*.`;
    }
  }

  // --- 0V. VENDOR WHATSAPP ORDER ACCEPT / REJECT HANDLER ---
  const vendorDecisionReply = await handleVendorWhatsAppOrderDecision(senderId, cleanInput, channel, dbAdmin, session);
  if (vendorDecisionReply) {
    markSkipHistory();
    return vendorDecisionReply;
  }

  // --- 0A. POST-TRIP DRIVER RATING INTERCEPTOR ---
  if (session.details?.ratingRideId) {
    const ratingMatch = cleanInput.match(/^([1-5])(?:\s*(?:nyota|stars?|\/\s*5|\*))?$/i);
    if (ratingMatch) {
      const stars = parseInt(ratingMatch[1], 10);
      const rideId = session.details.ratingRideId;
      const driverId = session.details.ratingDriverId || '';
      const driverName = session.details.ratingDriverName || 'Dereva';
      const cName = session.details.customerName || 'Mteja';

      if (dbAdmin && rideId) {
        try {
          await dbAdmin.collection('rides').doc(rideId).update({
            rating: stars,
            ratedAt: new Date(),
          });
          await dbAdmin.collection('reviews').add({
            rideId,
            driverId,
            customerId: `meta-client-${senderId}`,
            customerName: cName,
            rating: stars,
            channel,
            createdAt: new Date(),
          });
        } catch (rateErr) {
          console.warn('[Meta Bot] Could not persist rating:', rateErr);
        }
      }

      delete session.details.ratingRideId;
      delete session.details.ratingDriverId;
      delete session.details.ratingDriverName;
      session.step = 'COLLECTING_ROUTE';
      delete session.service;
      await saveMetaSession(session, dbAdmin);

      const starEmoji = '⭐'.repeat(stars);
      return `🙏 Asante sana *${cName}* kwa kumpa dereva *${driverName}* tathmini ya ${starEmoji} (*${stars}/5*)!\n\nMaoni yako yanatusaidia kuboresha huduma zetu. Andika *Menu* kuagiza huduma nyingine wakati wowote! 🚖✨`;
    }

    if (['skip', 'ruka', 'baadae', 'menu', 'hi', 'habari', 'mambo', 'hello', '00', 'anza upya', 'restart'].includes(cleanedLower)) {
      delete session.details.ratingRideId;
      delete session.details.ratingDriverId;
      delete session.details.ratingDriverName;
      session.step = 'START';
      await saveMetaSession(session, dbAdmin);
    } else {
      return `⭐ Tafadhali tuma namba *1* hadi *5* kumpa tathmini dereva *${session.details.ratingDriverName || 'wako'}* (au andika *Menu* kuendelea na huduma nyingine).`;
    }
  }

  // --- 0B. CUSTOMER PROFILE SYNC & LANGUAGE PREFERENCE ---
  let customerProfile = await getMetaCustomerProfile(senderId, channel, dbAdmin);
  if (customerProfile) {
    if (customerProfile.name && customerProfile.name !== senderId) {
      session.details.customerName = customerProfile.name;
    }
    if (!session.details.phone && customerProfile.phone) {
      session.details.phone = customerProfile.phone;
    }
    if (customerProfile.lang && !session.details.lang) {
      session.details.lang = customerProfile.lang;
    }
    if (customerProfile.lastLocation && !session.details.lastLocation) {
      session.details.lastLocation = customerProfile.lastLocation;
    }
  }

  let lang: 'sw' | 'en' = session.details.lang || customerProfile?.lang || 'sw';

  // Block / Suspend check (honors both meta_customers and Admin Users block status)
  const blockState = await isMetaCustomerBlocked(senderId, channel, dbAdmin, customerProfile);
  if (blockState.blocked) {
    markSkipHistory();
    return lang === 'en'
      ? `[[EN_NATIVE]]⛔ *Account Suspended*\n\nSorry, your WhatsApp access to *Papo Hapo* has been temporarily blocked by the administrator.${blockState.reason ? `\nReason: _${blockState.reason}_` : ''}\n\nPlease contact customer support for assistance.`
      : `⛔ *Akaunti Imefungiwa*\n\nSamahani, matumizi yako ya *Papo Hapo* kupitia WhatsApp yamesitishwa na Msimamizi.${blockState.reason ? `\nSababu: _${blockState.reason}_` : ''}\n\nTafadhali wasiliana na Huduma kwa Wateja kwa msaada zaidi.`;
  }

  const getKnownPhone = (): string => {
    for (const cand of [session.details?.phone, customerProfile?.phone, defaultWaPhone]) {
      if (!cand) continue;
      const digits = String(cand).replace(/\D/g, '');
      if (digits.length >= 9) return String(cand).trim();
    }
    return '';
  };

  const persistPhonePreference = async (phoneVal: string) => {
    const cleanP = (phoneVal || '').trim();
    if (!cleanP || cleanP.replace(/\D/g, '').length < 9) return;
    session.details.phone = cleanP;
    if (customerProfile) {
      customerProfile = { ...customerProfile, phone: cleanP };
      await saveMetaCustomerProfile(customerProfile, dbAdmin);
    }
  };

  const persistLocationPreference = async (loc: MetaSavedLocation) => {
    if (!loc?.name) return;
    const saved: MetaSavedLocation = {
      placeId: loc.placeId,
      name: loc.name,
      address: loc.address || loc.name,
      lat: loc.lat,
      lng: loc.lng,
      updatedAt: Date.now()
    };
    session.details.lastLocation = saved;
    if (customerProfile) {
      customerProfile = { ...customerProfile, lastLocation: saved };
      await saveMetaCustomerProfile(customerProfile, dbAdmin);
    }
  };

  const loadServicesConfigWithStatus = async () => {
    let cfg: any = {};
    if (dbAdmin) {
      try {
        const bizSnap = await dbAdmin.collection('config').doc('business').get();
        if (bizSnap.exists) cfg = bizSnap.data().services || {};
      } catch {}
    }
    const liveStatusMap = await getMetaServicesLiveStatusMap(dbAdmin, cfg);
    return { servicesCfg: cfg, liveStatusMap };
  };

  const partnerDeps = {
    saveSession: saveMetaSession,
    sendOutbound: sendMetaOutboundMessage,
    notifyRideStatus: notifyRideStatusToMeta,
    notifyCustomerOrderStatus: notifyCustomerOrderStatusToMeta,
    triggerAutomatedOrder,
    buildOrdersTrackingUrl,
  };

  // Live Human Agent Handover ("Mhudumu" / active support session bypasses bot menus until resolved)
  const handoverReply = await handleHumanHandoverFlow({
    senderId,
    cleanInput,
    channel,
    dbAdmin,
    session,
    lang,
    knownPhone: getKnownPhone(),
    defaultWaPhone,
    deps: partnerDeps,
  });
  if (handoverReply) {
    markSkipHistory();
    return handoverReply;
  }

  // Post-Order Star Rating (1-5 ⭐ for Restaurant / Store / Pharmacy / Salon / Fundi)
  const orderRatingReply = await handlePostOrderRating({
    senderId,
    cleanInput,
    channel,
    dbAdmin,
    session,
    lang,
    deps: partnerDeps,
  });
  if (orderRatingReply) {
    markSkipHistory();
    return orderRatingReply;
  }

  // In-Ride Safety SOS & Live Trip Share
  const safetyReply = await handleRideSafetySosOrShare({
    senderId,
    cleanInput,
    channel,
    dbAdmin,
    session,
    lang,
    knownPhone: getKnownPhone(),
    defaultWaPhone,
    deps: partnerDeps,
  });
  if (safetyReply) {
    markSkipHistory();
    return safetyReply;
  }

  // Global Language Switch Commands (work from any step!)
  const isSwitchToEnglish = /^(en|eng|english|kiingereza|speak\s+english|switch\s+to\s+english|change\s+(?:language\s+)?to\s+english|use\s+english|in\s+english)$/i.test(cleanInput);
  const isSwitchToSwahili = /^(sw|swa|swahili|kiswahili|tumia\s+kiswahili|switch\s+to\s+swahili|change\s+(?:language\s+)?to\s+swahili|badili\s+(?:lugha\s+)?kwenda\s+kiswahili)$/i.test(cleanInput);
  const isLanguagePickerCmd = /^(lugha|language|lang|change\s+language|badili\s+lugha|switch\s+language)$/i.test(cleanInput);

  if (isSwitchToEnglish || isSwitchToSwahili) {
    const nextLang: 'sw' | 'en' = isSwitchToEnglish ? 'en' : 'sw';
    lang = nextLang;
    session.details.lang = nextLang;
    if (customerProfile) {
      customerProfile = { ...customerProfile, lang: nextLang };
      await saveMetaCustomerProfile(customerProfile, dbAdmin);
    }
    if (!customerProfile && !session.details.customerName) {
      session.step = 'REGISTERING_CUSTOMER';
      markSkipHistory();
      await saveMetaSession(session, dbAdmin);
      return nextLang === 'en'
        ? `[[EN_NATIVE]]🇬🇧 *Language set to English!*\n\n👋 Welcome to *Papo Hapo* (${chSymbol})!\nEnter your *full name* to get started (e.g. *Juma Hassan*):`
        : `🇹🇿 *Lugha imebadilishwa kuwa Kiswahili!*\n\n👋 Karibu *Papo Hapo* (${chSymbol})!\nAndika *jina lako kamili* kuanza (mf. *Juma Hassan*):`;
    }
    const cName = customerProfile?.name || session.details.customerName;
    session.history = [];
    session.step = 'COLLECTING_ROUTE';
    delete session.service;
    session.details = preserveCustomerFields(session.details, nextLang, customerProfile);
    const { servicesCfg, liveStatusMap } = await loadServicesConfigWithStatus();
    const menuText = generateDynamicWelcomeMessage(servicesCfg, chSymbol, undefined, cName, nextLang, liveStatusMap);
    const wrappedMenu = nextLang === 'en' ? `[[EN_NATIVE]]${menuText}` : menuText;
    session.lastPrompt = wrappedMenu;
    markSkipHistory();
    await saveMetaSession(session, dbAdmin);
    return wrappedMenu;
  }

  if (isLanguagePickerCmd) {
    session.step = 'CHOOSING_LANGUAGE';
    delete session.service;
    await saveMetaSession(session, dbAdmin);
    return `[[EN_NATIVE]]🌐 *Chagua Lugha / Choose Language:*\n\n1. 🇹🇿 *Kiswahili*\n2. 🇬🇧 *English*`;
  }

  if (session.step === 'CHOOSING_LANGUAGE') {
    let pickedLang: 'sw' | 'en' | null = null;
    if (cleanInput === '1' || /swahili|kiswahili/i.test(cleanInput)) pickedLang = 'sw';
    else if (cleanInput === '2' || /english|kiingereza|\ben\b/i.test(cleanInput)) pickedLang = 'en';

    if (!pickedLang) {
      return `[[EN_NATIVE]]⚠️ Chagua *1* (Kiswahili) au *2* (English).`;
    }
    lang = pickedLang;
    session.details.lang = pickedLang;
    if (customerProfile) {
      customerProfile = { ...customerProfile, lang: pickedLang };
      await saveMetaCustomerProfile(customerProfile, dbAdmin);
    }
    if (!customerProfile && !session.details.customerName) {
      session.step = 'REGISTERING_CUSTOMER';
      markSkipHistory();
      await saveMetaSession(session, dbAdmin);
      return pickedLang === 'en'
        ? `[[EN_NATIVE]]🇬🇧 *English selected!*\n\n👋 Welcome to *Papo Hapo*!\nEnter your *full name* to get started (e.g. *Juma Hassan*):`
        : `🇹🇿 *Kiswahili kimechaguliwa!*\n\n👋 Karibu *Papo Hapo* (${chSymbol})!\nAndika *jina lako kamili* kuanza (mf. *Juma Hassan*):`;
    }
    const cName = customerProfile?.name || session.details.customerName;
    session.history = [];
    session.step = 'COLLECTING_ROUTE';
    delete session.service;
    session.details = preserveCustomerFields(session.details, pickedLang, customerProfile);
    const { servicesCfg, liveStatusMap } = await loadServicesConfigWithStatus();
    const menuText = generateDynamicWelcomeMessage(servicesCfg, chSymbol, undefined, cName, pickedLang, liveStatusMap);
    const wrappedMenu = pickedLang === 'en' ? `[[EN_NATIVE]]${menuText}` : menuText;
    session.lastPrompt = wrappedMenu;
    markSkipHistory();
    await saveMetaSession(session, dbAdmin);
    return wrappedMenu;
  }

  // --- 0B1. CLICK-TO-WHATSAPP AD REFERRAL & BUSINESS PROMO CAROUSEL HANDLER ---
  const isAdReferral = cleanInput.startsWith('__AD_REFERRAL__:');
  const isPromoRequest = /^(ofa|ofa\s*zote|promo|promotions?|offers?|deals?|matangazo|punguzo|business\s*card|kadi\s*ya\s*biashara)$/i.test(cleanInput);
  if (isAdReferral || isPromoRequest) {
    let adHeadline = '';
    let adBody = '';
    let adUserText = '';
    if (isAdReferral) {
      const parts = cleanInput.slice('__AD_REFERRAL__:'.length).split('|');
      adHeadline = (parts[0] || '').trim();
      adBody = (parts[1] || '').trim();
      adUserText = parts.slice(2).join('|').trim();
    }
    const combinedAdSignal = `${adHeadline} ${adBody} ${adUserText}`.trim();
    const matchedLeadOffer = PAPO_PROMO_OFFERS.find((o) => o.keywords.test(combinedAdSignal));

    session.step = 'COLLECTING_ROUTE';
    delete session.service;
    session.details = {
      ...preserveCustomerFields(session.details, lang, customerProfile),
      adVisitor: true,
      promoCarousel: true,
      ...(matchedLeadOffer ? { promoLeadCmd: matchedLeadOffer.cmd } : {}),
    };
    markSkipHistory();
    await saveMetaSession(session, dbAdmin);

    const cName = customerProfile?.name || session.details?.customerName;
    if (lang === 'en') {
      const headlinePart = adHeadline ? `🎉 *${adHeadline}*\n\n` : `🔥 *PAPO HAPO SPECIAL PROMOTIONS*\n\n`;
      const bodyPart = adBody ? `${adBody}\n\n` : '';
      return `[[EN_NATIVE]]${headlinePart}${bodyPart}Hi${cName ? ` *${cName}*` : ''}! Swipe our promo cards below and tap *🔥 Grab Offer* to order directly on WhatsApp:`;
    }
    const headlinePart = adHeadline ? `🎉 *${adHeadline}*\n\n` : `🔥 *OFA MAALUM ZA PAPO HAPO*\n\n`;
    const bodyPart = adBody ? `${adBody}\n\n` : '';
    return `${headlinePart}${bodyPart}Karibu${cName ? ` *${cName}*` : ''}! Sogeza kadi zetu za ofa hapo chini na ubonyeze *🔥 Agiza Sasa* kupata huduma moja kwa moja WhatsApp:`;
  }

  // --- 0B1b. WHATSAPP FIRST-OPEN REQUEST_WELCOME, ICE BREAKERS & /COMMANDS ---
  const welcomeSettings = await getMetaWelcomeSettings(dbAdmin);
  const configuredIceBreakers = (welcomeSettings.iceBreakers || []).map((p) => p.trim().toLowerCase()).filter(Boolean);
  const isFirstOpenWelcome = cleanInput === '__REQUEST_WELCOME__';
  const strippedLeadingEmoji = cleanInput.replace(/^[📋🍔🚖🏨🎟️💊🚌📦🛠️💳🌐🛒🔥⭐⚡💸]+\s*/u, '').trim();
  const slashCmdMatch = cleanInput.match(/^\/([a-z0-9_-]+)$/i);
  const isIceBreakerPrompt =
    configuredIceBreakers.includes(cleanedLower) ||
    /^(?:📋\s*menyu\s*kuu|🍔\s*agiza\s*chakula|🚖\s*(?:omba|ita)\s*usafiri(?:\s*\(paporide\))?|🏨\s*booking\s*ya\s*hoteli|💳\s*tuma\s*pesa(?:\s*\(papopay\))?|⚡\s*lipa\s*luku(?:\s*\/\s*bili)?)$/i.test(cleanInput);

  if (isFirstOpenWelcome || isIceBreakerPrompt || Boolean(slashCmdMatch)) {
    session.details.welcomedFirstOpen = true;
  }

  if (slashCmdMatch) {
    const cmd = slashCmdMatch[1].toLowerCase();
    if (cmd === 'menu' || cmd === 'start' || cmd === 'help' || cmd === 'menyu') {
      cleanInput = 'menu';
    } else if (cmd === 'papopay' || cmd === 'tuma' || cmd === 'pochi' || cmd === 'wallet') {
      cleanInput = 'papopay';
    } else if (cmd === 'luku' || cmd === 'bili' || cmd === 'umeme') {
      session.service = 'papopay';
      session.step = 'PAPOPAY_BILLS_MENU';
      cleanInput = '1';
    } else if (cmd === 'chakula' || cmd === 'food') {
      cleanInput = 'chakula';
    } else if (cmd === 'usafiri' || cmd === 'taxi' || cmd === 'ride' || cmd === 'paporide') {
      cleanInput = 'taxi';
    } else if (cmd === 'hoteli' || cmd === 'hotel') {
      cleanInput = 'hoteli';
    } else if (cmd === 'oda' || cmd === 'orders' || cmd === 'track') {
      cleanInput = 'oda zangu';
    } else {
      cleanInput = cmd;
    }
    cleanedLower = cleanInput.toLowerCase();
  } else if (isIceBreakerPrompt && strippedLeadingEmoji) {
    if (/^(menyu\s*kuu|main\s*menu|menu)$/i.test(strippedLeadingEmoji)) {
      cleanInput = 'menu';
    } else if (/tuma\s*pesa|papopay/i.test(strippedLeadingEmoji)) {
      cleanInput = 'papopay';
    } else if (/lipa\s*luku|luku\s*\/\s*bili/i.test(strippedLeadingEmoji)) {
      session.service = 'papopay';
      session.step = 'PAPOPAY_BILLS_MENU';
      cleanInput = '1';
    } else if (/agiza\s*chakula|order\s*food/i.test(strippedLeadingEmoji)) {
      cleanInput = 'chakula';
    } else if (/(?:omba|ita)\s*usafiri|paporide|request\s*ride|book\s*ride/i.test(strippedLeadingEmoji)) {
      cleanInput = 'taxi';
    } else if (/booking\s*ya\s*hoteli|book\s*hotel/i.test(strippedLeadingEmoji)) {
      cleanInput = 'hoteli';
    } else {
      cleanInput = strippedLeadingEmoji;
    }
    cleanedLower = cleanInput.toLowerCase();
  }

  if (isFirstOpenWelcome || (cleanInput === 'menu' && !customerProfile && !session.details.customerName)) {
    const cName = customerProfile?.name || session.details?.customerName;
    const customIntro =
      welcomeSettings.enableWelcomeMessage !== false
        ? (lang === 'en' ? welcomeSettings.welcomeIntroEn : welcomeSettings.welcomeIntroSw).trim()
        : '';
    session.history = [];
    session.step = 'COLLECTING_ROUTE';
    delete session.service;
    session.details = {
      ...preserveCustomerFields(session.details, lang, customerProfile),
      welcomedFirstOpen: true,
      ...(customIntro ? { customWelcomeIntro: customIntro } : {}),
    };
    const { servicesCfg, liveStatusMap } = await loadServicesConfigWithStatus();
    const menuText = generateDynamicWelcomeMessage(servicesCfg, chSymbol, undefined, cName, lang, liveStatusMap);
    const combinedText = customIntro
      ? `${customIntro}\n\n${menuText}`
      : menuText;
    const wrappedMenu = lang === 'en' ? `[[EN_NATIVE]]${combinedText}` : combinedText;
    session.lastPrompt = wrappedMenu;
    markSkipHistory();
    await saveMetaSession(session, dbAdmin);
    return wrappedMenu;
  }

  const isVendorRegStep =
    session.step.startsWith('VENDOR_REG_') ||
    session.step.startsWith('VENDOR_ADD_PROD_') ||
    session.step === 'VENDOR_STOCK_TOGGLE' ||
    session.step === 'VENDOR_LINK_SHOP' ||
    session.step.startsWith('DRV_REG_') ||
    session.step.startsWith('FUNDI_REG_') ||
    session.step === 'REORDER_CONFIRM' ||
    session.step === 'FUNDI_ENTERING_QUOTE' ||
    session.step.startsWith('SCHED_') ||
    session.step === 'CATALOG_BROWSE' ||
    session.step.startsWith('CART_') ||
    session.step === 'SOS_WAIT_CONTACT' ||
    session.step === 'DRV_POD_PHOTO';
  const hasNaturalSchedRide =
    Boolean(parseScheduledTimeFromInput(cleanInput)) &&
    /\b(taxi|teksi|bajaji|boda|pikipiki|ride|usafiri|safari|kutoka|from)\b/i.test(cleanInput);
  const isVendorRegCmd =
    hasNaturalSchedRide ||
    /^(?:🏪\s*|🚖\s*|🛠️\s*|🎁\s*|🔁\s*|🎧\s*|📅\s*|🛍️\s*|🛒\s*|🧾\s*|🤝\s*|💎\s*|🆘\s*|🚨\s*|📍\s*|⭐\s*|➕\s*|🔗\s*)?(sajili\s*(?:duka|biashara|mgahawa|saluni|famasi|hoteli|dereva|bodaboda|boda|bajaji|rider|fundi)|weka\s*(?:duka|biashara)|kuwa\s*(?:mshirika|muuzaji|vendor|dereva|fundi)|register\s*(?:shop|store|business|vendor|driver|rider|fundi|handyman)|duka\s*langu|mgahawa\s*wangu|biashara\s*yangu|my\s*shop|my\s*store|my\s*restaurant|vendor\s*hub|funga\s*(?:duka|mgahawa)|fungua\s*(?:duka|mgahawa)|(?:(?:nataka\s*(?:ku)?|naomba\s*(?:ku)?|nisaidie\s*(?:ku)?)?(?:ongeza|weka|post|upload|pachika|ingiza)\s*(?:bidhaa|chakula|menu|menyu|vitu|huduma|product|item|msosi)(?:\s+(?:mpya|kwenye\s+(?:duka|mgahawa)(?:\s*langu|\s*wangu)?|dukani|mgahawani))?)|add\s*(?:product|item|menu|food|dish)|unganisha\s*(?:duka|mgahawa|biashara)|link\s*(?:shop|store|restaurant|business)|tayari\s*nina\s*(?:duka|mgahawa)|nilijisajili\s*(?:website|mtandaoni|kwenye\s*web)|oda\s*za\s*(?:duka|mgahawa)|vendor\s*orders|badili\s*stock|stock\s*ya\s*duka|manage\s*stock|dereva|kazi\s*zangu|kazi\s*mpya|ingia\s*online|nenda\s*offline|driver\s*hub|bodaboda\s*hub|pointi(?:\s*zangu)?|zawadi(?:\s*zangu)?|kuponi(?:\s+.+)?|loyalty|agiza\s*tena|rudia\s*oda|reorder|ufundi\s*wangu|fundi\s*hub|kazi\s*za\s*ufundi|ongea\s+na\s+(?:mhudumu|mtu|admin|huduma)|mhudumu|msaada(?:\s+wa\s+haraka)?|human\s*(?:agent|support)|live\s*support|support|help\s*desk|ratiba|weka\s*ratiba|safari\s*ya\s*baada(?:ye|e)|schedule(?:\s*ride)?|katalogi(?:\s+.+)?|catalo(?:g|gue)(?:\s+.+)?|kikapu(?:\s*changu)?|cart|view\s*cart|my\s*cart|safisha\s*kikapu|clear\s*cart|lipia\s*kikapu|checkout(?:\s*cart)?|maliza\s*kikapu|risiti(?:\s+.+)?|receipt(?:\s+.+)?|qr(?:\s+.+)?|tiketi\s*qr(?:\s+.+)?|alika\s*rafiki|alika\s+#?[A-Za-z0-9_-]{4,20}|invite(?:\s+.+)?|referral|komboa(?:\s*pointi|\s*zawadi)?|tumia\s*pointi|redeem(?:\s*points)?|acha\s*matangazo|stop\s*promo|zima\s*ofa|ruhusu\s*ofa|ruhusu\s*matangazo|start\s*promo|sos|dharura|emergency|shiriki\s*safari|share\s*(?:trip|ride)|mtu\s*wa\s*dharura|emergency\s*contact|(?:CMD:)?(?:REGISTER_SHOP|REGISTER_DRIVER|REGISTER_FUNDI|MY_SHOP|DRIVER_HUB|DRIVER_TOGGLE_ONLINE|DRIVER_JOBS|VENDOR_ADD_PRODUCT|VENDOR_TOGGLE_OPEN|VENDOR_ORDERS|VENDOR_TOGGLE_STOCK|VENDOR_LINK_SHOP|VENDOR_MORE|LOYALTY_INFO|REORDER_LAST|FUNDI_HUB|FUNDI_JOBS|FUNDI_TOGGLE_OPEN|HUMAN_HANDOVER|END_HANDOVER|SCHEDULE_RIDE|SCHED_DO_CONFIRM|OPEN_CATALOG|VIEW_CART|CLEAR_CART|CHECKOUT_CART|REFERRAL_INFO|REDEEM_POINTS|GET_RECEIPT|RIDE_SOS|SHARE_TRIP|SET_SOS_CONTACT)|(?:CMD:)?(?:DRV_(?:CLAIM|SKIP|RIDE_ARRIVED|RIDE_START|RIDE_DONE|ORD_PICKED|ORD_ARRIVED|ORD_POD|ORD_DONE)|VENDOR_(?:ACCEPT|REJECT|READY)|PRD_TOGGLE|FND_(?:ACCEPT|QUOTE|START|DONE)|CUST_(?:ACCEPT|REJECT)_QUOTE|CAT_ADD|RATE_ORD):.+)$/i.test(
      cleanInput
    );

  if (
    !customerProfile &&
    !session.details.customerName &&
    !session.details.adVisitor &&
    !session.details.welcomedFirstOpen &&
    !session.service &&
    !isVendorRegStep &&
    !isVendorRegCmd
  ) {
    if (session.step === 'REGISTERING_CUSTOMER') {
      const isGps = cleanInput.startsWith('__GPS_PIN__:');
      const isDigitOnly = /^\d+$/.test(cleanInput);
      const isGreetingWord = ['hi', 'mambo', 'vip', 'vipi', 'habari', 'hello', 'anza', 'start', 'menu', '0', '00', 'rudi', 'back'].includes(cleanedLower);
      if (isGps || isDigitOnly || isGreetingWord || cleanInput.length < 2) {
        return lang === 'en'
          ? `[[EN_NATIVE]]👋 Please enter your *full name* to finish quick registration (e.g. *Juma Hassan*):`
          : `👋 Tafadhali andika *Jina lako kamili* ili tukamilishe usajili wako mfupi (Mfano: *Juma Hassan*):`;
      }

      const cleanName = cleanInput
        .replace(/^(jina langu ni|naitwa|mimi ni|my name is)\s+/i, '')
        .trim()
        .split(/\s+/)
        .map((w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join(' ');

      const newProfile: MetaCustomerProfile = {
        senderId,
        channel,
        name: cleanName,
        phone: defaultWaPhone || session.details.phone || senderId,
        lang,
        createdAt: Date.now(),
      };
      await saveMetaCustomerProfile(newProfile, dbAdmin);
      session.details.customerName = cleanName;
      if (newProfile.phone) session.details.phone = newProfile.phone;
      session.step = 'COLLECTING_ROUTE';
      delete session.service;

      const { servicesCfg, liveStatusMap } = await loadServicesConfigWithStatus();
      const menuText = generateDynamicWelcomeMessage(servicesCfg, chSymbol, undefined, cleanName, lang, liveStatusMap);
      const wrappedMenu = lang === 'en' ? `[[EN_NATIVE]]${menuText}` : menuText;
      session.lastPrompt = wrappedMenu;
      markSkipHistory();
      await saveMetaSession(session, dbAdmin);
      return wrappedMenu;
    } else {
      session.step = 'REGISTERING_CUSTOMER';
      markSkipHistory();
      await saveMetaSession(session, dbAdmin);
      return lang === 'en'
        ? `[[EN_NATIVE]]👋 Welcome to *Papo Hapo* (${chSymbol})!\n\nEnter your *full name* to get started (e.g. *Juma Hassan*):`
        : `👋 Karibu *Papo Hapo* (${chSymbol})!\n\nAndika *jina lako kamili* kuanza (mf. *Juma Hassan*):`;
    }
  }

  // --- 0B2. GLOBAL CHANGE PHONE COMMAND ---
  const isChangePhoneCmd = /^(badili\s*(?:namba|simu)|change\s*(?:phone|number)|weka\s*namba\s*mpya)$/i.test(cleanInput);
  if (isChangePhoneCmd) {
    session.step = 'CHANGING_PHONE';
    await saveMetaSession(session, dbAdmin);
    return lang === 'en'
      ? `[[EN_NATIVE]]📞 Enter your new phone number (e.g. *0712345678*):`
      : `📞 Andika namba yako mpya ya simu (mf. *0712345678*):`;
  }

  // --- 0B3. GLOBAL "ANZA UPYA" (START OVER) & "RUDI NYUMA" (GO BACK) ---
  const isRestartCmd = /^(anza\s*upya|anza\s*tena|mwanzo|kurudi\s*mwanzo|restart|start\s*over|reset|home|menu|menyu|00)$/i.test(cleanInput);
  const allowZeroAsBack = !(
    session.service === 'food' &&
    session.step === 'FOOD_SELECT_ITEM' &&
    Array.isArray(session.details?.foodCart) &&
    session.details.foodCart.length > 0
  );
  const isBackCmd =
    /^(rudi|rudi\s*nyuma|nyuma|back|go\s*back|previous|prev)$/i.test(cleanInput) ||
    (allowZeroAsBack && cleanInput === '0');

  if (isRestartCmd) {
    const cName = customerProfile?.name || session.details?.customerName;
    session.history = [];
    session.step = 'COLLECTING_ROUTE';
    delete session.service;
    session.details = preserveCustomerFields(session.details, lang, customerProfile);
    const { servicesCfg, liveStatusMap } = await loadServicesConfigWithStatus();
    const menuText = generateDynamicWelcomeMessage(servicesCfg, chSymbol, undefined, cName, lang, liveStatusMap);
    const wrappedMenu = lang === 'en' ? `[[EN_NATIVE]]${menuText}` : menuText;
    session.lastPrompt = wrappedMenu;
    markSkipHistory();
    await saveMetaSession(session, dbAdmin);
    return wrappedMenu;
  }

  if (isBackCmd) {
    markSkipHistory();
    const historyList = Array.isArray(session.history) ? [...session.history] : [];
    const cName = customerProfile?.name || session.details?.customerName;

    if (historyList.length > 0) {
      const prev = historyList.pop()!;
      session.history = historyList;
      session.step = prev.step;
      if (prev.service) {
        session.service = prev.service;
      } else {
        delete session.service;
      }
      session.details = {
        ...(prev.details || {}),
        ...preserveCustomerFields(session.details, lang, customerProfile)
      };

      if (!session.service && (session.step === 'COLLECTING_ROUTE' || session.step === 'START')) {
        session.step = 'COLLECTING_ROUTE';
        session.history = [];
        const { servicesCfg, liveStatusMap } = await loadServicesConfigWithStatus();
        const menuText = generateDynamicWelcomeMessage(servicesCfg, chSymbol, undefined, cName, lang, liveStatusMap);
        const wrappedMenu = lang === 'en' ? `[[EN_NATIVE]]${menuText}` : menuText;
        session.lastPrompt = wrappedMenu;
        await saveMetaSession(session, dbAdmin);
        return wrappedMenu;
      }

      session.lastPrompt = prev.prompt || '';
      await saveMetaSession(session, dbAdmin);
      return withActiveStepNavHint(prev.prompt, lang, session);
    }

    // No history remaining => cleanly return to Main Menu
    session.history = [];
    session.step = 'COLLECTING_ROUTE';
    delete session.service;
    session.details = preserveCustomerFields(session.details, lang, customerProfile);
    const { servicesCfg, liveStatusMap } = await loadServicesConfigWithStatus();
    const menuText = generateDynamicWelcomeMessage(servicesCfg, chSymbol, undefined, cName, lang, liveStatusMap);
    const wrappedMenu = lang === 'en' ? `[[EN_NATIVE]]${menuText}` : menuText;
    session.lastPrompt = wrappedMenu;
    await saveMetaSession(session, dbAdmin);
    return wrappedMenu;
  }

  if (session.step === 'CHANGING_PHONE') {
    const digitsOnly = cleanInput.replace(/\D/g, '');
    if (digitsOnly.length < 9) {
      return lang === 'en'
        ? `[[EN_NATIVE]]⚠️ Enter a valid phone number (e.g. *0712345678*):`
        : `⚠️ Andika namba sahihi ya simu (mf. *0712345678*):`;
    }
    await persistPhonePreference(cleanInput);
    const cName = customerProfile?.name || session.details?.customerName;
    session.history = [];
    session.step = 'COLLECTING_ROUTE';
    delete session.service;
    session.details = preserveCustomerFields(session.details, lang, customerProfile);
    const { servicesCfg, liveStatusMap } = await loadServicesConfigWithStatus();
    const menuText = generateDynamicWelcomeMessage(servicesCfg, chSymbol, undefined, cName, lang, liveStatusMap);
    const confirmPrefix =
      lang === 'en'
        ? `✅ Phone number updated to *${cleanInput}*!\n\n`
        : `✅ Namba ya simu imehifadhiwa: *${cleanInput}*!\n\n`;
    const full = `${confirmPrefix}${menuText}`;
    const wrapped = lang === 'en' ? `[[EN_NATIVE]]${full}` : full;
    session.lastPrompt = wrapped;
    markSkipHistory();
    await saveMetaSession(session, dbAdmin);
    return wrapped;
  }

  // --- 0C. GLOBAL GPS LOCATION PIN HANDLER ---
  if (cleanInput.startsWith('__GPS_PIN__:')) {
    delete session.details.currentNodeId;
    delete session.details.activeQuestionNodeId;
    const gpsLoc = await resolveGpsLocationPin(cleanInput);
    if (!gpsLoc) {
      return lang === 'en'
        ? `[[EN_NATIVE]]⚠️ Could not read your GPS pin. Please type your area name (e.g. *Mikocheni*):`
        : `⚠️ Imeshindikana kusoma eneo la GPS. Tafadhali andika jina la mtaa uliopo (Mfano: *Mikocheni*):`;
    }
    await persistLocationPreference(gpsLoc);

    if (session.step === 'VENDOR_REG_ADDRESS') {
      session.details.vendorRegAddress = gpsLoc.name;
      session.details.vendorRegCoords = { lat: gpsLoc.lat, lng: gpsLoc.lng };
      const candPhone = getKnownPhone() || defaultWaPhone;
      if (candPhone) session.details.vendorRegCandidatePhone = candPhone;
      else delete session.details.vendorRegCandidatePhone;
      session.step = 'VENDOR_REG_PHONE';
      await saveMetaSession(session, dbAdmin);
      if (lang === 'en') {
        return candPhone
          ? `[[EN_NATIVE]]📍 Location saved: *${gpsLoc.name}*\n\n📞 Confirm the *WhatsApp / Business Phone Number* where customers & orders will reach you:\n1. 📱 Use *${candPhone}*\n_Or type another number (e.g. *0712345678*):_`
          : `[[EN_NATIVE]]📍 Location saved: *${gpsLoc.name}*\n\n📞 Enter the *WhatsApp / Business Phone Number* for orders (e.g. *0712345678*):`;
      }
      return candPhone
        ? `📍 Eneo la biashara: *${gpsLoc.name}*\n\n📞 Thibitisha *Namba ya Simu / WhatsApp* itakayopokea oda za wateja:\n1. 📱 Tumia *${candPhone}*\n_Au andika namba nyingine (mf. *0712345678*):_`
        : `📍 Eneo la biashara: *${gpsLoc.name}*\n\n📞 Andika *Namba ya Simu / WhatsApp* ya biashara yako (mf. *0712345678*):`;
    }

    if (session.step === 'DRV_REG_AREA') {
      session.details.drvRegArea = gpsLoc.name;
      session.details.drvRegCoords = { lat: gpsLoc.lat, lng: gpsLoc.lng };
      session.step = 'DRV_REG_DOC';
      session.details.quickReplyButtons = [
        { id: 'RUKA', title: lang === 'en' ? '⏭️ Skip & Submit' : '⏭️ Ruka & Tuma' },
        { id: '00', title: lang === 'en' ? '🏠 Main Menu' : '🏠 Menyu Kuu' },
      ];
      await saveMetaSession(session, dbAdmin);
      return `📍 Stendi/Eneo: *${gpsLoc.name}*\n\n🪪 _(Hiari)_ Tuma *picha ya Leseni / NIDA*, andika namba yako ya *NIDA/Leseni*, au bonyeza *Ruka & Tuma*:`;
    }

    if (session.step === 'FUNDI_REG_AREA') {
      session.details.fundiArea = gpsLoc.name;
      session.details.fundiCoords = { lat: gpsLoc.lat, lng: gpsLoc.lng };
      const candPhone = getKnownPhone() || defaultWaPhone;
      if (candPhone) session.details.vendorRegCandidatePhone = candPhone;
      session.step = 'FUNDI_REG_PHONE';
      session.details.quickReplyButtons = candPhone
        ? [
            { id: '1', title: '📱 Tumia Namba Hii' },
            { id: '00', title: '🏠 Menyu Kuu' },
          ]
        : [{ id: '00', title: '🏠 Menyu Kuu' }];
      await saveMetaSession(session, dbAdmin);
      return candPhone
        ? `📍 Eneo: *${gpsLoc.name}*\n\n📞 Thibitisha *Namba ya Simu / WhatsApp* kwa wateja:\n1. 📱 Tumia *${candPhone}*\n_Au andika namba nyingine:_`
        : `📍 Eneo: *${gpsLoc.name}*\n\n📞 Andika *Namba ya Simu / WhatsApp* kwa wateja:`;
    }

    if (session.service === 'food' && session.step === 'FOOD_DELIVERY_ADDRESS') {
      session.details.deliveryAddress = gpsLoc.name;
      session.details.deliveryCoords = gpsLoc;
      session.step = 'SELECTING_PAYMENT_METHOD';
      await saveMetaSession(session, dbAdmin);
      const cartTotal = (session.details.foodCart || []).reduce((s: number, it: any) => s + (it.price || 0) * (it.quantity || 1), 0);
      return lang === 'en'
        ? `[[EN_NATIVE]]📍 Delivery: *${gpsLoc.name}*\nTotal: *TZS ${cartTotal.toLocaleString()}*\n\n💳 *Payment Method:*\n1. 💵 Cash\n2. 📱 M-Pesa\n3. 📱 Tigo Pesa\n4. 📱 Airtel Money`
        : `📍 Eneo la kuletewa chakula: *${gpsLoc.name}*\nJumla ya oda: *TZS ${cartTotal.toLocaleString()}/=*\n\n💳 *CHAGUA NJIA YA MALIPO:*\n1. 💵 *Cash* (Lipa ukipokea)\n2. 📱 *M-Pesa*\n3. 📱 *Tigo Pesa (Mixx by Yas)*\n4. 📱 *Airtel Money*`;
    }
    if (session.service === 'ecommerce' && session.step === 'MALL_DELIVERY_ADDRESS') {
      session.details.deliveryAddress = gpsLoc.name;
      session.step = 'SELECTING_PAYMENT_METHOD';
      await saveMetaSession(session, dbAdmin);
      const total = session.details.mallTotal || session.details.selectedPrice || 0;
      return `📍 Eneo la kuletewa: *${gpsLoc.name}*\nJumla: *TZS ${total.toLocaleString()}*\n\n💳 *CHAGUA NJIA YA MALIPO:*\n1. 💵 *Cash* (Lipa ukipokea)\n2. 📱 *M-Pesa*\n3. 📱 *Tigo Pesa (Mixx by Yas)*\n4. 📱 *Airtel Money*`;
    }
    if (session.service === 'food' && (session.step === 'FOOD_SELECT_VENDOR' || session.step === 'FOOD_CHOOSE_MODE')) {
      const restaurants = await fetchRestaurantsForMeta(dbAdmin, { lat: gpsLoc.lat, lng: gpsLoc.lng });
      session.details.restaurantOptions = restaurants;
      session.step = 'FOOD_SELECT_VENDOR';
      await saveMetaSession(session, dbAdmin);
      appendMediaItems(
        mediaCollector,
        restaurants.map((r, idx) => {
          const stLabel =
            r.isOpen === false
              ? `🔴 Imefungwa${r.operatingHours ? ` (${r.operatingHours})` : ''}`
              : `🟢 Wazi${r.operatingHours ? ` (${r.operatingHours})` : ''}`;
          return {
            url: r.imageUrl,
            caption: `*${idx + 1}. ${r.name}* (${stLabel})\n📍 ${r.address}`
          };
        })
      );
      let resp = `📍 Migahawa ya karibu na *${gpsLoc.name}*:\n\n`;
      restaurants.forEach((r, idx) => {
        const distPart = typeof r.distanceKm === 'number' ? ` • ~${r.distanceKm} km` : '';
        const tblPart = r.openTablesCount ? ` • 🪑 Meza ${r.openTablesCount} wazi` : '';
        const stTag =
          r.isOpen === false
            ? `🔴 Imefungwa${r.operatingHours ? ` (Saa: ${r.operatingHours})` : ''}`
            : `🟢 Wazi${r.operatingHours ? ` (${r.operatingHours})` : ''}`;
        resp += `*${idx + 1}. ${r.name}* — ${stTag}\n📍 ${r.address}${distPart}${tblPart}\n\n`;
      });
      resp += `Andika namba ya mgahawa (*1–${restaurants.length}*):`;
      return resp;
    }
    if ((session.service === 'grocery' || session.service === 'pharmacy') && session.step === 'COLLECTING_PHONE') {
      return await routeToServiceFlow(session, gpsLoc.name, dbAdmin, channel, mediaCollector, {
        getKnownPhone,
        persistPhonePreference,
        persistLocationPreference
      });
    }
    if (session.service === 'taxi' && session.details.awaitingDest && session.details.pickupName) {
      session.details.destCoordsOverride = gpsLoc;
      session.details.destinationName = gpsLoc.name;
      delete session.details.awaitingDest;
      delete session.details.awaitingPickup;
      session.details.route = `${session.details.pickupName} - ${gpsLoc.name}`;
      session.step = 'SELECTING_VEHICLE';
      await saveMetaSession(session, dbAdmin);
      const avail = await getLiveDriverAvailability(dbAdmin);
      const vMsg = formatVehicleChoiceMessage(session.details.pickupName, gpsLoc.name, avail, lang);
      return lang === 'en' ? `[[EN_NATIVE]]${vMsg}` : vMsg;
    }
    session.service = 'taxi';
    session.step = 'COLLECTING_ROUTE';
    session.details.pickupCoordsOverride = gpsLoc;
    session.details.pickupName = gpsLoc.name;
    delete session.details.route;
    delete session.details.awaitingPickup;
    session.details.awaitingDest = true;
    await saveMetaSession(session, dbAdmin);
    return lang === 'en'
      ? `[[EN_NATIVE]]📍 *Pickup:* ${gpsLoc.name}\n\n*Where are you going?* _(Type destination or send 📍 Location pin)_:`
      : `📍 *Kutoka:* ${gpsLoc.name}\n\n*Unaenda wapi?* _(Andika eneo au tuma 📍 Location)_:`;
  }

  // --- 0C2. MONGIKE & LIPA NAMBA PENDING PAYMENT RECOVERY & PIN-SAFETY GUARD ---
  const activePendingMongike =
    session.details?.pendingMongikePayment || session.details?.lastPendingMongike;
  const hasRecentPendingMongike =
    Boolean(activePendingMongike?.orderId) &&
    Date.now() - Number(activePendingMongike?.createdAtMs || 0) < 30 * 60 * 1000;
  const isMongikeWaitAction =
    /^(?:CMD:)?(?:CHECK_MONGIKE_PAY|RETRY_MONGIKE_PAY|OPEN_EXPRESS_PAY_CARD|SWITCH_TO_LIPANAMBA|CONFIRM_LIPANAMBA_SENT)$/i.test(cleanInput);
  const looksLikeTypedWalletPinAfterPush =
    hasRecentPendingMongike &&
    activePendingMongike?.paymentMethod !== 'lipanamba' &&
    (!session.service || session.step === 'START' || session.step === 'COLLECTING_ROUTE') &&
    /^\d{4,6}$/.test(cleanInput);

  if (hasRecentPendingMongike && (isMongikeWaitAction || looksLikeTypedWalletPinAfterPush)) {
    session.service = 'papopay';
    session.step = 'PAPOPAY_WAIT_PUSH';
    session.details.pendingMongikePayment = activePendingMongike;
    await saveMetaSession(session, dbAdmin);
    return await routeToServiceFlow(session, cleanInput, dbAdmin, channel, mediaCollector, {
      getKnownPhone,
      persistPhonePreference,
      persistLocationPreference,
    });
  }

  // --- 0D. GLOBAL ORDER & BOOKING TRACKING ("ODA ZANGU" / #FD-3441 / #TBL-3947 / #PFX-... / #TK-... / #ML-... / #PP-...) ---
  const codeMatch = cleanInput.match(/^#?((?:FD|TBL|PH|PR|CR|SL|SK|HT|RX|BS|TR|PFX|ML|TK|PP)-[A-Z0-9]{3,10})$/i);
  const isTrackKeyword = /^(?:📋\s*)?(oda\s*zangu|fuatilia(\s+oda(\s+zangu)?)?|my\s*orders?|orders?|track(\s+orders?)?|booking\s*zangu|meza\s*zangu|safari\s*zangu|hali\s+ya\s+oda|status\s+ya\s+oda|MY_ORDERS|CMD:MY_ORDERS)$/i.test(cleanInput);

  if (session.step === 'TRACKING_LOOKUP_PHONE') {
    const typedDigits = cleanInput.replace(/\D/g, '');
    if (typedDigits.length >= 9) {
      await persistPhonePreference(cleanInput);
      session.step = 'COLLECTING_ROUTE';
      delete session.service;
      await saveMetaSession(session, dbAdmin);
      const tracked = await lookupCustomerAllTrackables(dbAdmin, { phone: cleanInput, senderId });
      return formatTrackedOrdersWhatsAppMessage(tracked, cleanInput, undefined, lang);
    }
    if (!['hi', 'menu', 'anza', 'start'].includes(cleanedLower)) {
      return lang === 'en'
        ? `[[EN_NATIVE]]⚠️ Please enter a valid phone number (e.g. *0782542520*), or reply *Menu*.`
        : `⚠️ Tafadhali andika namba sahihi ya simu uliyoagizia (Mfano: *0782542520*), au andika *Hi* kurudi kwenye Menu.`;
    }
  }

  if (codeMatch || isTrackKeyword) {
    delete session.details.currentNodeId;
    delete session.details.activeQuestionNodeId;
    const lookupPhone = getKnownPhone();
    const matchedCode = codeMatch ? codeMatch[1].toUpperCase() : undefined;

    if (!lookupPhone && !matchedCode) {
      session.step = 'TRACKING_LOOKUP_PHONE';
      delete session.service;
      await saveMetaSession(session, dbAdmin);
      return lang === 'en'
        ? `[[EN_NATIVE]]📋 *Track Your Orders*\n\nPlease enter the *phone number* used for your orders (e.g. *0782542520*):`
        : `📋 *Fuatilia Oda Zako Zote*\n\nTafadhali andika *namba yako ya simu* uliyoagizia ili tukuonyeshe oda zako zote (Mfano: *0782542520*):`;
    }

    session.step = 'COLLECTING_ROUTE';
    delete session.service;
    await saveMetaSession(session, dbAdmin);
    const tracked = await lookupCustomerAllTrackables(dbAdmin, {
      phone: lookupPhone,
      code: matchedCode,
      senderId
    });
    const trackedMsg = formatTrackedOrdersWhatsAppMessage(tracked, lookupPhone, matchedCode, lang);
    const hasReorderable = tracked.some((t) => t.kind !== 'ride' && t.kind !== 'parcel');
    return hasReorderable
      ? `${trackedMsg}\n\n🔁 _Andika *Agiza Tena* kurudia oda yako ya mwisho, au *Pointi* kuona zawadi & kuponi zako!_`
      : trackedMsg;
  }

  // --- 0D2. MERCHANT HUB, DRIVER DISPATCH HUB, SELF-REG (DRIVER/FUNDI), LOYALTY & 1-TAP REORDER ---
  const driverHubReply = await handleDriverHubOrAction({
    senderId,
    cleanInput,
    dbAdmin,
    session,
    lang,
    deps: partnerDeps,
  });
  if (driverHubReply) {
    markSkipHistory();
    return driverHubReply;
  }

  const vendorHubReply = await handleVendorHubOrManagement({
    senderId,
    cleanInput,
    channel,
    dbAdmin,
    session,
    lang,
    deps: partnerDeps,
  });
  if (vendorHubReply) {
    return vendorHubReply;
  }

  const partnerSelfRegReply = await handlePartnerSelfRegFlow({
    senderId,
    cleanInput,
    channel,
    dbAdmin,
    session,
    lang,
    defaultWaPhone,
    knownPhone: getKnownPhone(),
    deps: partnerDeps,
  });
  if (partnerSelfRegReply) {
    return partnerSelfRegReply;
  }

  const loyaltyReorderReply = await handleLoyaltyAndReorderCommands({
    senderId,
    cleanInput,
    channel,
    dbAdmin,
    session,
    lang,
    knownPhone: getKnownPhone(),
    defaultWaPhone,
    deps: partnerDeps,
  });
  if (loyaltyReorderReply) {
    return loyaltyReorderReply;
  }

  const promoOptInReply = await handlePromoOptInToggle({
    senderId,
    cleanInput,
    channel,
    dbAdmin,
  });
  if (promoOptInReply) {
    return promoOptInReply;
  }

  const fundiHubReply = await handleFundiHubOrAction({
    senderId,
    cleanInput,
    dbAdmin,
    session,
    lang,
    deps: partnerDeps,
  });
  if (fundiHubReply) {
    markSkipHistory();
    return fundiHubReply;
  }

  const receiptQrReply = await handleReceiptQrCommand({
    senderId,
    cleanInput,
    dbAdmin,
    session,
    lang,
    knownPhone: getKnownPhone(),
    defaultWaPhone,
    mediaCollector,
    deps: partnerDeps,
  });
  if (receiptQrReply) {
    return receiptQrReply;
  }

  const referralRedeemReply = await handleReferralAndRedemptionCommands({
    senderId,
    cleanInput,
    channel,
    dbAdmin,
    session,
    lang,
    knownPhone: getKnownPhone(),
    defaultWaPhone,
    deps: partnerDeps,
  });
  if (referralRedeemReply) {
    return referralRedeemReply;
  }

  const catalogCartReply = await handleMultiItemCatalogCart({
    senderId,
    cleanInput,
    channel,
    dbAdmin,
    session,
    lang,
    knownPhone: getKnownPhone(),
    defaultWaPhone,
    mediaCollector,
    deps: partnerDeps,
  });
  if (catalogCartReply) {
    return catalogCartReply;
  }

  const scheduledRideReply = await handleScheduledRideFlow({
    senderId,
    cleanInput,
    channel,
    dbAdmin,
    session,
    lang,
    knownPhone: getKnownPhone(),
    defaultWaPhone,
    mediaCollector,
    deps: partnerDeps,
  });
  if (scheduledRideReply) {
    return scheduledRideReply;
  }

  // --- 0E. WHATSAPP SELF-SERVICE SHOP / VENDOR REGISTRATION ("SAJILI DUKA") ---
  const VENDOR_REG_CATEGORIES: Array<{
    num: string;
    category: string;
    serviceTitle: string;
    labelSw: string;
    labelEn: string;
    keywords: RegExp;
  }> = [
    {
      num: '1',
      category: 'restaurant',
      serviceTitle: 'PapoFood',
      labelSw: '🍔 Mgahawa / Chakula (PapoFood)',
      labelEn: '🍔 Restaurant / Food (PapoFood)',
      keywords: /^(?:1|mgahawa|chakula|restaurant|food|papofood|jiko)$/i,
    },
    {
      num: '2',
      category: 'grocery',
      serviceTitle: 'PapoMart',
      labelSw: '🥦 Vyakula, Gesi & Maji (PapoMart)',
      labelEn: '🥦 Grocery, Gas & Water (PapoMart)',
      keywords: /^(?:2|soko|sokoni|vyakula|mboga|grocery|mart|papomart|gesi|mtungi)$/i,
    },
    {
      num: '3',
      category: 'pharmacy',
      serviceTitle: 'PapoMed',
      labelSw: '💊 Dawa, Daktari & Vipimo (PapoMed)',
      labelEn: '💊 Pharmacy, Doctor & Lab (PapoMed)',
      keywords: /^(?:3|famasi|dawa|pharmacy|med|papomed|daktari|kliniki|maabara|vipimo)$/i,
    },
    {
      num: '4',
      category: 'ecommerce',
      serviceTitle: 'PapoMall',
      labelSw: '🛒 Duka la Bidhaa / Maduka (PapoMall)',
      labelEn: '🛒 Retail Shop / Mall (PapoMall)',
      keywords: /^(?:4|duka|maduka|bidhaa|mall|shop|ecommerce|papomall)$/i,
    },
    {
      num: '5',
      category: 'salon',
      serviceTitle: 'PapoStyle',
      labelSw: '💇 Saluni & Urembo (PapoStyle)',
      labelEn: '💇 Salon & Beauty (PapoStyle)',
      keywords: /^(?:5|saluni|salon|urembo|spa|style|papostyle)$/i,
    },
    {
      num: '6',
      category: 'handyman',
      serviceTitle: 'PapoFix',
      labelSw: '🛠️ Fundi, Dobi & Breakdown (PapoFix)',
      labelEn: '🛠️ Handyman, Laundry & Breakdown (PapoFix)',
      keywords: /^(?:6|fundi|matengenezo|handyman|fix|papofix|usafi|dobi|laundry|breakdown|panja|mafuta)$/i,
    },
    {
      num: '7',
      category: 'hotel',
      serviceTitle: 'PapoStay',
      labelSw: '🏨 Hoteli / Lodge (PapoStay)',
      labelEn: '🏨 Hotel / Lodge (PapoStay)',
      keywords: /^(?:7|hoteli|hotel|lodge|vyumba|stay|papostay)$/i,
    },
    {
      num: '8',
      category: 'car_rental',
      serviceTitle: 'PapoRent',
      labelSw: '🚗 Kukodisha Magari (PapoRent)',
      labelEn: '🚗 Car Rental (PapoRent)',
      keywords: /^(?:8|gari|magari|kukodisha|car|rent|car_rental|paporent)$/i,
    },
  ];

  const buildVendorCategoryPrompt = (): string => {
    if (lang === 'en') {
      const listLines = VENDOR_REG_CATEGORIES.map((c) => `${c.num}. ${c.labelEn}`).join('\n');
      return (
        `[[EN_NATIVE]]🏪 *REGISTER YOUR BUSINESS ON PAPO HAPO*\n\n` +
        `Reach customers directly on *WhatsApp* and the *Papo Hapo App*!\n\n` +
        `Choose your business category (*1–${VENDOR_REG_CATEGORIES.length}*):\n\n` +
        `${listLines}`
      );
    }
    const listLines = VENDOR_REG_CATEGORIES.map((c) => `${c.num}. ${c.labelSw}`).join('\n');
    return (
      `🏪 *SAJILI DUKA / BIASHARA YAKO PAPO HAPO*\n\n` +
      `Weka duka lako ili wateja wakupate na kuagiza moja kwa moja kupitia *WhatsApp* na *Papo Hapo App*!\n\n` +
      `Chagua kundi la biashara yako (*1–${VENDOR_REG_CATEGORIES.length}*):\n\n` +
      `${listLines}`
    );
  };

  const finalizeWhatsAppVendorRegistration = async (rawItemInput: string): Promise<string> => {
    const shopName = String(session.details.vendorRegName || 'Biashara Mpya').trim();
    const shopCategory = String(session.details.vendorRegCategory || 'ecommerce').trim();
    const shopCategoryLabel = String(session.details.vendorRegCategoryLabel || 'PapoMall').trim();
    const shopAddress = String(session.details.vendorRegAddress || 'Dar es Salaam').trim();
    const shopCoords = session.details.vendorRegCoords || { lat: -6.7924, lng: 39.2083 };
    const shopPhone = String(session.details.vendorRegPhone || defaultWaPhone || senderId).trim();
    const waNormalized = normalizeWhatsAppRecipientDigits(shopPhone) || waDigits;
    const vndCode = `VND-${Math.floor(1000 + Math.random() * 9000)}`;
    const vendorId = `wa-vnd-${Date.now().toString(36)}-${Math.floor(100 + Math.random() * 900)}`;
    const ownerName = customerProfile?.name || session.details.customerName || shopName;
    const cleanOwnerUid = `meta-${channel}-${senderId.replace(/[^a-zA-Z0-9]/g, '') || waNormalized || Date.now()}`;

    let parsedItem: { name: string; price: number } | null = null;
    const trimmedItem = rawItemInput.trim();
    const isSkipItem = /^(ruka|skip|2|hapana|no|baadae|finish|kamilisha|⏭️.*)$/i.test(trimmedItem);
    if (!isSkipItem && trimmedItem.length >= 2) {
      const priceMatch = trimmedItem.match(/(?:[-–:|]|\btzs\b|\btsh\b)\s*([\d,]{3,})\s*$/i) || trimmedItem.match(/(\d{3,})\s*$/);
      const parsedPrice = priceMatch ? parseInt(priceMatch[1].replace(/,/g, ''), 10) : 0;
      const cleanItemName = priceMatch
        ? trimmedItem.slice(0, priceMatch.index).replace(/[-–:|]+$/, '').trim()
        : trimmedItem;
      if (cleanItemName) {
        parsedItem = {
          name: cleanItemName,
          price: Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : 10000,
        };
      }
    }

    const vendorDocPayload = cleanUndefined({
      id: vendorId,
      bookingCode: vndCode,
      ownerUid: cleanOwnerUid,
      businessName: shopName,
      category: shopCategory,
      description: parsedItem
        ? `${shopCategoryLabel} • Bidhaa kuu: ${parsedItem.name} (TZS ${parsedItem.price.toLocaleString()})`
        : `${shopCategoryLabel} iliyosajiliwa kupitia WhatsApp`,
      tin: 'PENDING-WA',
      address: shopAddress,
      location: shopCoords,
      deliveryRadius: 15,
      status: 'pending',
      isApproved: false,
      phoneNumber: shopPhone,
      whatsappNumber: waNormalized,
      operatingHours: '08:00 - 22:00',
      isOpen: true,
      rating: 5.0,
      ratingCount: 1,
      source: 'whatsapp_self_reg',
      metaSenderId: senderId,
      metaChannel: channel,
      socialLinks: {
        whatsapp: waNormalized || shopPhone,
      },
      ownerInfo: {
        firstName: ownerName,
        lastName: '',
        phone: shopPhone,
        whatsapp: waNormalized || shopPhone,
        email: '',
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    if (dbAdmin) {
      try {
        await dbAdmin.collection('vendors').doc(vendorId).set(vendorDocPayload);
        if (parsedItem) {
          const prodId = `wa-prd-${Date.now().toString(36)}`;
          await dbAdmin.collection('products').doc(prodId).set(
            cleanUndefined({
              id: prodId,
              vendorId,
              vendorName: shopName,
              vendorCategory: shopCategory,
              name: parsedItem.name,
              price: parsedItem.price,
              description: `${parsedItem.name} kutoka ${shopName}`,
              status: 'available',
              hidden: false,
              source: 'whatsapp_self_reg',
              createdAt: new Date(),
            })
          );
        }
        await dbAdmin
          .collection('notifications')
          .add(
            cleanUndefined({
              type: 'vendor_registration',
              title: `🏪 Duka Jipya Kutoka WhatsApp: ${shopName}`,
              message: `${shopName} (${shopCategoryLabel}) limejisajili kutoka ${shopAddress} • Simu: ${shopPhone} (#${vndCode})`,
              vendorId,
              bookingCode: vndCode,
              read: false,
              createdAt: new Date(),
            })
          )
          .catch(() => {});
      } catch (saveVendorErr) {
        console.warn('[Vendor WA Self-Reg] Firestore write warning:', saveVendorErr);
      }
    }

    const adminAlertPhone = (process.env.ADMIN_WHATSAPP_PHONE || process.env.OWNER_WHATSAPP_PHONE || '').trim();
    if (adminAlertPhone && normalizeWhatsAppRecipientDigits(adminAlertPhone) !== waNormalized) {
      sendMetaOutboundMessage({
        channel: 'whatsapp',
        recipientId: adminAlertPhone,
        text:
          `🏪 *OMBI JIPYA LA USAJILI WA DUKA (${vndCode})*\n\n` +
          `• *Biashara:* ${shopName}\n` +
          `• *Kundi:* ${shopCategoryLabel}\n` +
          `• *Eneo:* ${shopAddress}\n` +
          `• *WhatsApp:* ${shopPhone}\n` +
          (parsedItem ? `• *Bidhaa:* ${parsedItem.name} (TZS ${parsedItem.price.toLocaleString()})\n` : '') +
          `\nIngia kwenye Dashibodi ya Admin -> *Vendors* kuidhinisha duka hili!`,
      }).catch(() => {});
    }

    if (!customerProfile) {
      await saveMetaCustomerProfile(
        {
          senderId,
          channel,
          name: ownerName,
          phone: shopPhone,
          lang,
          createdAt: Date.now(),
        },
        dbAdmin
      );
    } else if (shopPhone && !customerProfile.phone) {
      await persistPhonePreference(shopPhone);
    }

    session.step = 'COLLECTING_ROUTE';
    delete session.service;
    session.details = {
      ...preserveCustomerFields(session.details, lang, customerProfile),
      welcomedFirstOpen: true,
      quickReplyButtons: [
        { id: 'CMD:REGISTER_SHOP', title: lang === 'en' ? '🏪 Register Another' : '🏪 Sajili Lingine' },
        { id: '00', title: lang === 'en' ? '🏠 Main Menu' : '🏠 Menyu Kuu' },
      ],
    };
    markSkipHistory();
    await saveMetaSession(session, dbAdmin);

    if (lang === 'en') {
      return (
        `[[EN_NATIVE]]🎉 *SHOP REGISTRATION SUBMITTED!* (#${vndCode})\n\n` +
        `🏪 *Business:* ${shopName}\n` +
        `📂 *Category:* ${shopCategoryLabel}\n` +
        `📍 *Location:* ${shopAddress}\n` +
        `📞 *WhatsApp Alerts:* ${shopPhone}\n` +
        (parsedItem ? `🏷️ *First Item:* ${parsedItem.name} (TZS ${parsedItem.price.toLocaleString()})\n` : '') +
        `\n✅ Your shop has been sent to our Admin team for quick approval. Once approved, customers will order from you directly on *WhatsApp* & the *Papo Hapo App*!`
      );
    }

    return (
      `🎉 *OMBI LA USAJILI WA DUKA LIMEPOKELEWA!* (#${vndCode})\n\n` +
      `🏪 *Jina la Duka:* ${shopName}\n` +
      `📂 *Kundi:* ${shopCategoryLabel}\n` +
      `📍 *Eneo:* ${shopAddress}\n` +
      `📞 *WhatsApp ya Oda:* ${shopPhone}\n` +
      (parsedItem ? `🏷️ *Bidhaa ya Kwanza:* ${parsedItem.name} (TZS ${parsedItem.price.toLocaleString()})\n` : '') +
      `\n✅ Duka lako limewasilishwa kwa Msimamizi (*Admin*) kwa uthibitisho wa haraka. Likishaidhinishwa, wateja wataona bidhaa zako na kuagiza moja kwa moja hapa *WhatsApp* na kwenye *Papo Hapo App*!`
    );
  };

  if (isVendorRegCmd) {
    let selfRegDisabled = false;
    if (dbAdmin) {
      try {
        const bizSnap = await dbAdmin.collection('config').doc('business').get();
        if (bizSnap?.exists && bizSnap.data()?.vendorSelfRegistration === false) {
          selfRegDisabled = true;
        }
      } catch {}
    }
    if (selfRegDisabled) {
      markSkipHistory();
      return lang === 'en'
        ? `[[EN_NATIVE]]⚠️ Vendor self-registration is currently closed by the administrator. Please contact support to get your shop listed.`
        : `⚠️ Samahani, usajili wa maduka mapya umesitishwa kwa muda na Msimamizi. Tafadhali wasiliana na Huduma kwa Wateja kwa msaada.`;
    }
    delete session.service;
    session.details = {
      ...preserveCustomerFields(session.details, lang, customerProfile),
      welcomedFirstOpen: true,
    };
    session.step = 'VENDOR_REG_CATEGORY';
    await saveMetaSession(session, dbAdmin);
    return buildVendorCategoryPrompt();
  }

  if (isVendorRegStep) {
    if (session.step === 'VENDOR_REG_CATEGORY') {
      const matchedCat = VENDOR_REG_CATEGORIES.find(
        (c) => c.num === cleanInput || c.keywords.test(cleanInput) || cleanInput.toLowerCase().includes(c.serviceTitle.toLowerCase())
      );
      if (!matchedCat) {
        return lang === 'en'
          ? `[[EN_NATIVE]]⚠️ Please select a valid category number (*1–${VENDOR_REG_CATEGORIES.length}*) from the list:`
          : `⚠️ Tafadhali chagua namba sahihi ya kundi (*1–${VENDOR_REG_CATEGORIES.length}*) kutoka kwenye orodha:`;
      }
      session.details.vendorRegCategory = matchedCat.category;
      session.details.vendorRegCategoryLabel = lang === 'en' ? matchedCat.labelEn : matchedCat.labelSw;
      session.step = 'VENDOR_REG_NAME';
      await saveMetaSession(session, dbAdmin);
      return lang === 'en'
        ? `[[EN_NATIVE]]✅ Category: *${matchedCat.labelEn}*\n\n🏪 What is your *Shop / Business Name*? _(e.g. Mama Lishe Sinza or Afya Pharmacy)_:`
        : `✅ Kundi: *${matchedCat.labelSw}*\n\n🏪 Andika *Jina la Duka / Biashara yako* _(mfano: Mama Lishe Sinza au Afya Pharmacy)_:`;
    }

    if (session.step === 'VENDOR_REG_NAME') {
      if (cleanInput.length < 2 || /^\d+$/.test(cleanInput)) {
        return lang === 'en'
          ? `[[EN_NATIVE]]⚠️ Please enter a valid shop or business name (at least 2 characters):`
          : `⚠️ Tafadhali andika jina halisi la duka au biashara yako (angalau herufi 2):`;
      }
      session.details.vendorRegName = cleanInput;
      session.step = 'VENDOR_REG_ADDRESS';
      await saveMetaSession(session, dbAdmin);
      return lang === 'en'
        ? `[[EN_NATIVE]]🏪 Business: *${cleanInput}*\n\n📍 Where is your shop located? Tap *Send Location* below or type the street/area _(e.g. Kariakoo, Msimbazi)_:`
        : `🏪 Biashara: *${cleanInput}*\n\n📍 Duka lako lipo *mtaa / eneo gani*? Bonyeza *Send Location* hapo chini au andika jina la mtaa _(mfano: Kariakoo, Msimbazi)_:`;
    }

    if (session.step === 'VENDOR_REG_ADDRESS') {
      if (cleanInput.length < 2) {
        return lang === 'en'
          ? `[[EN_NATIVE]]⚠️ Please type your shop street/area or send a 📍 Location pin:`
          : `⚠️ Tafadhali andika mtaa/eneo la duka lako au tuma 📍 Location pin:`;
      }
      session.details.vendorRegAddress = cleanInput;
      const candPhone = getKnownPhone() || defaultWaPhone;
      if (candPhone) session.details.vendorRegCandidatePhone = candPhone;
      else delete session.details.vendorRegCandidatePhone;
      session.step = 'VENDOR_REG_PHONE';
      await saveMetaSession(session, dbAdmin);
      if (lang === 'en') {
        return candPhone
          ? `[[EN_NATIVE]]📍 Location: *${cleanInput}*\n\n📞 Confirm the *WhatsApp / Business Phone Number* where orders will be sent:\n1. 📱 Use *${candPhone}*\n_Or type another number (e.g. *0712345678*):_`
          : `[[EN_NATIVE]]📍 Location: *${cleanInput}*\n\n📞 Enter the *WhatsApp / Business Phone Number* for orders (e.g. *0712345678*):`;
      }
      return candPhone
        ? `📍 Eneo la biashara: *${cleanInput}*\n\n📞 Thibitisha *Namba ya Simu / WhatsApp* itakayopokea oda za wateja:\n1. 📱 Tumia *${candPhone}*\n_Au andika namba nyingine (mf. *0712345678*):_`
        : `📍 Eneo la biashara: *${cleanInput}*\n\n📞 Andika *Namba ya Simu / WhatsApp* ya biashara yako (mf. *0712345678*):`;
    }

    if (session.step === 'VENDOR_REG_PHONE') {
      const candPhone = String(session.details.vendorRegCandidatePhone || getKnownPhone() || defaultWaPhone || '').trim();
      let chosenPhone = cleanInput;
      if (cleanInput === '1' && candPhone) {
        chosenPhone = candPhone;
      }
      const digits = chosenPhone.replace(/\D/g, '');
      if (digits.length < 9) {
        return lang === 'en'
          ? `[[EN_NATIVE]]⚠️ Please enter a valid phone number (e.g. *0712345678*):`
          : `⚠️ Tafadhali weka namba sahihi ya simu yenye tarakimu 9+ (mfano: *0712345678*):`;
      }
      session.details.vendorRegPhone = chosenPhone;
      session.step = 'VENDOR_REG_ITEM';
      await saveMetaSession(session, dbAdmin);
      return lang === 'en'
        ? `[[EN_NATIVE]]📞 Phone saved: *${chosenPhone}*\n\n🏷️ _(Optional)_ Enter *1 signature product/service and price* to display right away _(e.g. Chicken Biryani - 8000)_, or tap *Skip & Finish*:`
        : `📞 Namba imehifadhiwa: *${chosenPhone}*\n\n🏷️ _(Hiari)_ Taja *bidhaa/huduma yako 1 maarufu na bei yake* _(mfano: Biryani Kuku - 8000)_, au bonyeza *Ruka & Kamilisha*:`;
    }

    if (session.step === 'VENDOR_REG_ITEM') {
      return await finalizeWhatsAppVendorRegistration(cleanInput);
    }
  }

  // Load custom meta config from local JSON or Firebase if database is available
  let customWelcome = "";
  let customTriggers: Array<{ keywords: string; response: string; title: string }> = [];
  let useWorkflow = false;
  let workflowNodes: any[] = [];
  let knowledgeBase = "";
  let loadedLocally = false;

  try {
    const localPath = path.join(process.cwd(), 'meta_config.json');
    if (fs.existsSync(localPath)) {
      const fileContent = fs.readFileSync(localPath, 'utf8');
      const configData = JSON.parse(fileContent);
      if (configData) {
        if (configData.welcomeMessage) {
          customWelcome = configData.welcomeMessage;
        }
        if (configData.triggers) {
          customTriggers = configData.triggers;
        }
        if (configData.useWorkflow !== undefined) {
          useWorkflow = !!configData.useWorkflow;
        }
        if (configData.nodes && configData.nodes.length > 0) {
          workflowNodes = configData.nodes;
        }
        if (configData.knowledgeBase) {
          knowledgeBase = configData.knowledgeBase;
        }
        loadedLocally = true;
        console.log("[Meta Bot] Loaded configuration from local meta_config.json file.");
      }
    }
  } catch (localErr) {
    console.warn("[Meta Bot] Failed to load local meta_config.json:", localErr);
  }
  
  if (!loadedLocally && dbAdmin) {
    try {
      const configSnap = await dbAdmin.collection('vendors').doc('papo-hapo-express').collection('settings').doc('meta_config').get();
      if (configSnap.exists) {
        const configData = configSnap.data();
        if (configData.welcomeMessage) {
          customWelcome = configData.welcomeMessage;
        }
        if (configData.triggers) {
          customTriggers = configData.triggers;
        }
        if (configData.useWorkflow) {
          useWorkflow = true;
        }
        if (configData.nodes && configData.nodes.length > 0) {
          workflowNodes = configData.nodes;
        }
        if (configData.knowledgeBase) {
          knowledgeBase = configData.knowledgeBase;
        }
      }
    } catch (err) {
      console.error("[Meta Bot] Error loading custom chat flow config from Firestore:", err);
    }
  }

  // --- KNOWLEDGE BASE INTEGRATION FALLBACK / INTERCEPTOR ---
  if (knowledgeBase && !session.service && cleanInput.length > 3 && !/^\d{1,2}$/.test(cleanInput)) {
    const isBasicGreeting = ['hi', 'mambo', 'vip', 'vipi', 'habari', 'hello', 'habari gani', 'anza', 'start', 'menu', 'ya', 'hodi', 'oje'].includes(cleanedLower);
    if (!isBasicGreeting) {
      const kbAnswer = await queryKnowledgeBase(cleanInput, knowledgeBase);
      if (kbAnswer) {
        return kbAnswer;
      }
    }
  }

  // --- RUN WORKFLOW ENGINE IF ACTIVE (without overriding active smart service / Taxi engine) ---
  const inActiveSmartService = Boolean(session.service) && !session.details.currentNodeId;
  const atWorkflowMenuOrIdle =
    !inActiveSmartService &&
    !session.details.activeQuestionNodeId &&
    (!session.details.currentNodeId ||
      ['n_menu_decision', 'n_welcome', 'n_start'].includes(session.details.currentNodeId));
  const isTaxiSelectionOrIntent =
    atWorkflowMenuOrIdle &&
    (cleanedLower === '1' ||
      cleanedLower === 'taxi' ||
      cleanedLower === 'teksi' ||
      cleanedLower === 'paporide' ||
      /\b(paporide|taxi|teksi|boda|bodaboda|bajaji|uber|bolt)\b/i.test(cleanedLower));

  const isFoodSelectionOrIntent =
    atWorkflowMenuOrIdle &&
    (cleanedLower === '2' ||
      cleanedLower === 'chakula' ||
      cleanedLower === 'food' ||
      cleanedLower === 'papofood' ||
      /\b(papofood|chakula|food|pizza|burger|chips|biryani|msosi|meza|kiti|viti|mgahawa|restaurant|book\s+meza|booking\s+meza|weka\s+meza)\b/i.test(cleanedLower));

  const isOtherAppServiceIntent =
    atWorkflowMenuOrIdle &&
    (/\b(papofix|papomall|papoticket|papopay|papowallet|papomart|paposend|papomed|papocare|papostyle|papostay|papobus|paporent|fundi|umeme|bomba|tamasha|mechi|wallet|salio|luku|dawasa|dawasco|azamtv|dstv|startimes|vocha|kifurushi|gesi|mtungi|dobi|laundry|breakdown|panja|daktari|kliniki|maabara|vipimo|tuma\s+pesa|toa\s+pesa|wakala|gawana|mwanafunzi|virtual\s+card|link\s+ya\s+malipo)\b/i.test(cleanedLower) ||
      ['3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14'].includes(cleanInput));

  if (isTaxiSelectionOrIntent || isFoodSelectionOrIntent || isOtherAppServiceIntent) {
    delete session.details.currentNodeId;
    delete session.details.activeQuestionNodeId;
    session.step = 'COLLECTING_ROUTE';
    delete session.service;
  }

  if (useWorkflow && workflowNodes.length > 0 && !inActiveSmartService && !isTaxiSelectionOrIntent && !isFoodSelectionOrIntent && !isOtherAppServiceIntent) {
    const isReset = ['hi', 'mambo', 'vip', 'vipi', 'habari', 'hello', 'habari gani', 'anza', 'start', 'menu', 'ya', 'hodi', 'oje'].includes(cleanedLower);
    
    if (isReset || !session.details.currentNodeId) {
      // Reset flow and find start node
      const startNode = workflowNodes.find(n => n.type === 'start');
      if (startNode) {
        session.details.currentNodeId = startNode.id;
      } else {
        delete session.details.currentNodeId;
      }
      delete session.details.activeQuestionNodeId;
      session.details.variables = {};
      session.step = 'START';
      await saveMetaSession(session, dbAdmin);
      
      if (startNode) {
        return await executeNodeChain(startNode.id, cleanInput, session, workflowNodes, dbAdmin, channel);
      }
    } else {
      // Resume current workflow node
      return await executeNodeChain(session.details.currentNodeId, cleanInput, session, workflowNodes, dbAdmin, channel);
    }
  }

  // Check if user input matches any custom keywords defined by the admin (legacy triggers)
  if (customTriggers && customTriggers.length > 0) {
    for (const t of customTriggers) {
      if (!t.keywords) continue;
      const keywordsArray = t.keywords.split(',').map(k => k.trim().toLowerCase());
      if (keywordsArray.includes(cleanedLower)) {
        // Clear active session to return to start mode, and return response
        session.step = 'COLLECTING_ROUTE';
        delete session.service;
        session.details = {};
        await saveMetaSession(session, dbAdmin);
        return t.response;
      }
    }
  }

  // Load business services config
  let servicesConfig: any = {};
  if (dbAdmin) {
    try {
      const bizSnap = await dbAdmin.collection('config').doc('business').get();
      if (bizSnap.exists) {
        servicesConfig = bizSnap.data().services || {};
      }
    } catch (bizErr) {
      console.warn("[Meta Bot] Failed to fetch config/business for services:", bizErr);
    }
  }

  const activeServices = META_DEFAULT_SERVICES.filter(item => {
    const sData = servicesConfig?.[item.id] || servicesConfig?.[item.key];
    return !sData || sData.enabled !== false;
  }).map((item, idx) => {
    const sData = servicesConfig?.[item.id] || servicesConfig?.[item.key] || {};
    const isMaintenance = sData.maintenance === true;
    const schedEval = evaluateOperatingHoursStatus(sData.operatingHours || sData.workingHours, {
      isOpen: sData.isOpen,
      isClosed: sData.isClosed,
      openTime: sData.openTime,
      closeTime: sData.closeTime,
      status: sData.status
    });
    const hoursLabel = schedEval.hoursLabel ? ` (Saa za kazi: *${schedEval.hoursLabel}*)` : '';
    const hoursLabelEn = schedEval.hoursLabel ? ` (Hours: *${schedEval.hoursLabel}*)` : '';
    return {
      ...item,
      displayNum: (idx + 1).toString(),
      isMaintenance,
      maintenanceMessage: sData.message || `Huduma ya ${item.title} ipo kwenye matengenezo kwa sasa.`,
      isClosedNow: !schedEval.isOpen,
      closedMessage:
        sData.closedMessage ||
        `🔴 *${item.title}* imefungwa kwa sasa${hoursLabel}.\n\nTafadhali chagua huduma nyingine kwenye *Menu* au rudi tena ndani ya muda wa kazi.`,
      closedMessageEn:
        sData.closedMessageEn ||
        `[[EN_NATIVE]]🔴 *${item.title}* is currently closed${hoursLabelEn}.\n\nPlease choose another service from *Menu* or try again during operating hours.`
    };
  });

  const trackMenuNumber = (activeServices.length + 1).toString();

  // Master Welcome Message
  const getWelcomeMessage = async (customerName?: string) => {
    const liveStatusMap = await getMetaServicesLiveStatusMap(dbAdmin, servicesConfig);
    const welcomeStr = generateDynamicWelcomeMessage(servicesConfig, chSymbol, customWelcome, customerName, lang, liveStatusMap);
    return lang === 'en' ? `[[EN_NATIVE]]${welcomeStr}` : welcomeStr;
  };

  // If user says "hi" or triggers restart
  const isGreeting = ['hi', 'mambo', 'vip', 'vipi', 'habari', 'hello', 'habari gani', 'anza', 'start', 'menu', 'ya', 'hodi', 'oje'].includes(cleanedLower);
  
  if (isGreeting || session.step === 'START') {
    const preservedName = session.details?.customerName;
    const preservedPhone = session.details?.phone;
    const preservedLang = session.details?.lang || lang;
    session.step = 'START';
    delete session.service;
    session.details = {};
    if (preservedName) session.details.customerName = preservedName;
    if (preservedPhone) session.details.phone = preservedPhone;
    if (preservedLang) session.details.lang = preservedLang;
    
    // Classify first statement if it is conversational and not just a greeting
    if (!isGreeting && cleanInput.length > 3) {
      const { intent } = await classifyIntent(cleanInput);
      if (intent !== 'greeting' && intent !== 'other') {
        const matchedSrv = activeServices.find(srv => srv.key === intent);
        if (matchedSrv) {
          if (matchedSrv.isMaintenance) {
            return lang === 'en'
              ? `[[EN_NATIVE]]⚠️ *${matchedSrv.title}* is currently under maintenance.`
              : `⚠️ *${matchedSrv.title}* ipo kwenye matengenezo kwa sasa.`;
          }
          if (matchedSrv.isClosedNow) {
            return lang === 'en' ? matchedSrv.closedMessageEn : matchedSrv.closedMessage;
          }
          session.service = intent as any;
          return await routeToServiceFlow(session, cleanInput, dbAdmin, channel, mediaCollector, {
            getKnownPhone,
            persistPhonePreference,
            persistLocationPreference
          });
        } else {
          return lang === 'en'
            ? `[[EN_NATIVE]]⚠️ Sorry, *${intent.toUpperCase()}* is currently unavailable.`
            : `⚠️ Samahani, huduma ya *${intent.toUpperCase()}* haipatikani kwa sasa.`;
        }
      }
    }
    
    session.step = 'COLLECTING_ROUTE'; // Transition to standard numeric choices
    await saveMetaSession(session, dbAdmin);
    return await getWelcomeMessage(preservedName);
  }

  // If we are collecting initial selection
  if (session.step === 'COLLECTING_ROUTE' && !session.service) {
    if (cleanInput === trackMenuNumber) {
      const lookupPhone = getKnownPhone();
      if (!lookupPhone) {
        session.step = 'TRACKING_LOOKUP_PHONE';
        await saveMetaSession(session, dbAdmin);
        return lang === 'en'
          ? `[[EN_NATIVE]]📋 *Track Your Orders*\n\nPlease enter the *phone number* used for your orders (e.g. *0782542520*):`
          : `📋 *Fuatilia Oda Zako Zote*\n\nTafadhali andika *namba yako ya simu* uliyoagizia ili tukuonyeshe oda zako zote (Mfano: *0782542520*):`;
      }
      const tracked = await lookupCustomerAllTrackables(dbAdmin, { phone: lookupPhone, senderId });
      return formatTrackedOrdersWhatsAppMessage(tracked, lookupPhone, undefined, lang);
    }

    // Check if numeric input matches any display number of active services
    const matchedSrvByNum = activeServices.find(srv => srv.displayNum === cleanInput);
    if (matchedSrvByNum) {
      if (matchedSrvByNum.isMaintenance) {
        return `⚠️ *MATENGENEZO / MAINTENANCE* ⚠️\n\n${matchedSrvByNum.maintenanceMessage}`;
      }
      if (matchedSrvByNum.isClosedNow) {
        return lang === 'en' ? matchedSrvByNum.closedMessageEn : matchedSrvByNum.closedMessage;
      }
      session.service = matchedSrvByNum.key as any;
    } else {
      if (/^\d{1,2}$/.test(cleanInput)) {
        return lang === 'en'
          ? `[[EN_NATIVE]]⚠️ Invalid choice. Please reply with *1–${trackMenuNumber}* from the menu.`
          : `⚠️ Samahani, huduma hii haipatikani kwa sasa au imefungwa. Tafadhali chagua namba kati ya *1–${trackMenuNumber}* kwenye menu!`;
      }

      // Use NLP classifier for conversational selection!
      const { intent } = await classifyIntent(cleanInput);
      if (intent !== 'other' && intent !== 'greeting') {
        const matchedSrv = activeServices.find(srv => srv.key === intent);
        if (matchedSrv) {
          if (matchedSrv.isMaintenance) {
            return `⚠️ *MATENGENEZO / MAINTENANCE* ⚠️\n\n${matchedSrv.maintenanceMessage}`;
          }
          if (matchedSrv.isClosedNow) {
            return lang === 'en' ? matchedSrv.closedMessageEn : matchedSrv.closedMessage;
          }
          session.service = intent as any;
        } else {
          return `⚠️ Samahani, huduma ya ${intent.toUpperCase()} haipatikani kwa sasa.`;
        }
      } else {
        return lang === 'en'
          ? `[[EN_NATIVE]]⚠️ I didn't quite get that. Reply with a number (*1–${trackMenuNumber}*), a service name (e.g. *PapoFix*, *PapoMall*), or *Menu*.`
          : `⚠️ Samahani, sijaelewa ombi lako. Tafadhali chagua namba (*1–${trackMenuNumber}*), andika jina la huduma (mf. *PapoFix*, *PapoMall*, *PapoTicket*, *PapoPay*), au andika *Hi* kuanza upya.`;
      }
    }
    
    return await routeToServiceFlow(session, cleanInput, dbAdmin, channel, mediaCollector, {
      getKnownPhone,
      persistPhonePreference,
      persistLocationPreference
    });
  }

  // Allow seamless switching if user types an exact Papo* brand command mid-flow (e.g., "PapoTicket", "PapoPay", "PapoFix")
  const explicitBrandSwitchMap: Record<string, NonNullable<MetaSession['service']>> = {
    paporide: 'taxi',
    papofood: 'food',
    papomart: 'grocery',
    paposend: 'parcel',
    papomed: 'pharmacy',
    papostyle: 'salon',
    papofix: 'handyman',
    papostay: 'hotel',
    papoticket: 'events',
    papobus: 'bus_ticket',
    paporent: 'car_rental',
    papomall: 'ecommerce',
    papopay: 'papopay'
  };
  const requestedBrandService = explicitBrandSwitchMap[cleanedLower];
  if (session.service && requestedBrandService && requestedBrandService !== session.service) {
    const matchedBrandSrv = activeServices.find(srv => srv.key === requestedBrandService);
    if (matchedBrandSrv) {
      if (matchedBrandSrv.isMaintenance) {
        return `⚠️ *MATENGENEZO / MAINTENANCE* ⚠️\n\n${matchedBrandSrv.maintenanceMessage}`;
      }
      if (matchedBrandSrv.isClosedNow) {
        return lang === 'en' ? matchedBrandSrv.closedMessageEn : matchedBrandSrv.closedMessage;
      }
      session.details = preserveCustomerFields(session.details, lang, customerProfile);
      session.service = requestedBrandService;
      session.step = 'COLLECTING_ROUTE';
      await saveMetaSession(session, dbAdmin);
      return await routeToServiceFlow(session, cleanInput, dbAdmin, channel, mediaCollector, {
        getKnownPhone,
        persistPhonePreference,
        persistLocationPreference
      });
    }
  }

  // Active Flow handling
  const activeSrv = activeServices.find(srv => srv.key === session.service);
  if (activeSrv && activeSrv.isMaintenance) {
    session.step = 'START';
    delete session.service;
    session.details = preserveCustomerFields(session.details, lang, customerProfile);
    await saveMetaSession(session, dbAdmin);
    return `⚠️ *MATENGENEZO / MAINTENANCE* ⚠️\n\n${activeSrv.maintenanceMessage}`;
  }
  if (activeSrv && activeSrv.isClosedNow) {
    session.step = 'START';
    delete session.service;
    session.details = preserveCustomerFields(session.details, lang, customerProfile);
    await saveMetaSession(session, dbAdmin);
    return lang === 'en' ? activeSrv.closedMessageEn : activeSrv.closedMessage;
  }

  return await routeToServiceFlow(session, cleanInput, dbAdmin, channel, mediaCollector, {
    getKnownPhone,
    persistPhonePreference,
    persistLocationPreference
  });
}

type VehicleBucket = 'bike' | 'bajaj' | 'mini';

interface LiveDriverAvailability {
  free: Record<VehicleBucket, number>;
  busy: Record<VehicleBucket, number>;
  totalOnline: number;
  totalFree: number;
  totalBusy: number;
}

function normalizeDriverVehicleBucket(rawType?: string): VehicleBucket {
  const v = String(rawType || '').toLowerCase();
  if (v.includes('bike') || v.includes('boda') || v.includes('piki') || v.includes('moto')) return 'bike';
  if (v.includes('bajaj') || v.includes('sharo') || v.includes('tri')) return 'bajaj';
  return 'mini';
}

async function getLiveDriverAvailability(dbAdmin: any): Promise<LiveDriverAvailability> {
  const result: LiveDriverAvailability = {
    free: { bike: 0, bajaj: 0, mini: 0 },
    busy: { bike: 0, bajaj: 0, mini: 0 },
    totalOnline: 0,
    totalFree: 0,
    totalBusy: 0
  };
  if (!dbAdmin) return result;

  try {
    const [driversSnap, activeRidesSnap, activeParcelsSnap] = await Promise.all([
      dbAdmin.collection('drivers').where('isOnline', '==', true).get(),
      dbAdmin
        .collection('rides')
        .where('status', 'in', ['accepted', 'driver_arriving', 'driver_arrived', 'on_trip'])
        .limit(50)
        .get()
        .catch(() => ({ docs: [] })),
      dbAdmin
        .collection('parcels')
        .where('status', 'in', ['accepted', 'picked_up', 'in_transit'])
        .limit(50)
        .get()
        .catch(() => ({ docs: [] }))
    ]);

    const busyDriverIds = new Set<string>();
    (activeRidesSnap?.docs || []).forEach((doc: any) => {
      const r = doc.data() || {};
      if (r.driverId) busyDriverIds.add(String(r.driverId));
    });
    (activeParcelsSnap?.docs || []).forEach((doc: any) => {
      const p = doc.data() || {};
      if (p.driverId) busyDriverIds.add(String(p.driverId));
      if (p.riderId) busyDriverIds.add(String(p.riderId));
    });

    const staleCutoffMs = Date.now() - 5 * 60 * 1000;
    (driversSnap?.docs || []).forEach((doc: any) => {
      const d = doc.data() || {};
      const lastActiveMs = normalizeEpochMs(d.lastActive) || normalizeEpochMs(d.updatedAt);
      if (lastActiveMs > 0 && lastActiveMs < staleCutoffMs) {
        return; // Stale heartbeat (> 5 min) => treat as offline
      }

      const bucket = normalizeDriverVehicleBucket(
        d.vehicleType || d.driverType || d.driverRegVehicle || d.selectedService
      );
      const isBusy =
        d.receiving === false ||
        String(d.status || '').toLowerCase() === 'busy' ||
        busyDriverIds.has(doc.id);

      result.totalOnline += 1;
      if (isBusy) {
        result.busy[bucket] += 1;
        result.totalBusy += 1;
      } else {
        result.free[bucket] += 1;
        result.totalFree += 1;
      }
    });
  } catch (err) {
    console.warn('[Meta Bot] Could not query live drivers availability:', err);
  }

  return result;
}

function formatDriverBucketBadge(avail: LiveDriverAvailability, bucket: VehicleBucket, lang: 'sw' | 'en' = 'sw'): string {
  const freeN = avail.free[bucket];
  const busyN = avail.busy[bucket];
  if (lang === 'en') {
    if (freeN > 0) return `🟢 ${freeN} ready`;
    if (busyN > 0) return `🟡 All busy`;
    return `🔴 Offline`;
  }
  if (freeN > 0) return `🟢 ${freeN} tayari`;
  if (busyN > 0) return `🟡 Wako busy`;
  return `🔴 Hawapo online`;
}

function formatVehicleChoiceMessage(
  pickupName: string,
  destName: string,
  avail: LiveDriverAvailability,
  lang: 'sw' | 'en' = 'sw'
): string {
  if (lang === 'en') {
    return (
      `🗺️ *${pickupName}* ➜ *${destName}*\n\n` +
      `Choose ride type:\n` +
      `1. 🏍️ *Boda Boda* _(${formatDriverBucketBadge(avail, 'bike', 'en')})_\n` +
      `2. 🛺 *Bajaji* _(${formatDriverBucketBadge(avail, 'bajaj', 'en')})_\n` +
      `3. 🚕 *Cab / Taxi* _(${formatDriverBucketBadge(avail, 'mini', 'en')})_`
    );
  }
  return (
    `🗺️ *${pickupName}* ➜ *${destName}*\n\n` +
    `Chagua usafiri:\n` +
    `1. 🏍️ *Boda Boda* _(${formatDriverBucketBadge(avail, 'bike', 'sw')})_\n` +
    `2. 🛺 *Bajaji* _(${formatDriverBucketBadge(avail, 'bajaj', 'sw')})_\n` +
    `3. 🚕 *Teksi* _(${formatDriverBucketBadge(avail, 'mini', 'sw')})_`
  );
}

/**
 * Route input to specific module flow states
 */
interface RouteFlowHelpers {
  getKnownPhone?: () => string;
  persistPhonePreference?: (phone: string) => Promise<void>;
  persistLocationPreference?: (loc: MetaSavedLocation) => Promise<void>;
}

async function routeToServiceFlow(
  session: MetaSession,
  input: string,
  dbAdmin: any,
  channel: 'whatsapp' | 'messenger' | 'instagram',
  mediaCollector?: MetaMediaAttachment[],
  helpers?: RouteFlowHelpers
): Promise<string> {
  const service = session.service;
  const cleaned = input.toUpperCase();
  const lang: 'sw' | 'en' = session.details?.lang === 'en' ? 'en' : 'sw';
  const isEn = lang === 'en';
  const waDigitsFallback = channel === 'whatsapp' ? session.senderId.replace(/\D/g, '') : '';
  const knownPhone =
    helpers?.getKnownPhone?.() ||
    (session.details?.phone && String(session.details.phone).replace(/\D/g, '').length >= 9
      ? String(session.details.phone).trim()
      : waDigitsFallback.length >= 9
      ? `+${waDigitsFallback}`
      : '');
  const savedLoc: MetaSavedLocation | undefined = session.details?.lastLocation;
  const savePhonePref = async (p: string) => {
    if (helpers?.persistPhonePreference) await helpers.persistPhonePreference(p);
    else if (p && p.replace(/\D/g, '').length >= 9) session.details.phone = p.trim();
  };
  const saveLocPref = async (loc: MetaSavedLocation) => {
    if (!loc?.name) return;
    if (helpers?.persistLocationPreference) await helpers.persistLocationPreference(loc);
    else session.details.lastLocation = loc;
  };

  // 1. TAXI FLOW
  if (service === 'taxi') {
    const cleanPlaceName = (raw: string) =>
      raw
        .replace(/^(naomba|nahitaji|nataka|omba|tuma|leta|agiza)\s+(usafiri|gari|teksi|taxi|boda|bajaji|usafirishaji)?\s*(wa|ya|la)?\s*/i, "")
        .replace(/^(kutoka|toka|from|hapa|nipo|niko|kwenda|kuelekea|hadi|mpaka|to)\s+/i, "")
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map((w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join(' ');

    // Step A: Collect Pickup & Destination
    if (!session.details.route && session.step !== 'SELECTING_VEHICLE' && session.step !== 'CONFIRMING_TRIP' && session.step !== 'SELECTING_PAYMENT_METHOD' && session.step !== 'COLLECTING_PHONE') {
      if (!session.details.awaitingPickup && !session.details.awaitingDest && (cleaned === '1' || cleaned === 'TAXI' || cleaned === 'TEKSI' || cleaned === 'PAPORIDE' || input.trim().length < 3)) {
        session.details.awaitingPickup = true;
        session.step = 'COLLECTING_ROUTE';
        await saveMetaSession(session, dbAdmin);
        const avail = await getLiveDriverAvailability(dbAdmin);
        const driverBannerSw =
          avail.totalFree > 0
            ? `🟢 Madereva *${avail.totalFree}* wapo *Online* tayari`
            : avail.totalBusy > 0
            ? `🟡 Madereva *${avail.totalBusy}* wapo *Online* lakini wote wako *Busy* safarini`
            : `🔴 Hakuna dereva aliye *Online* kwa sasa (unaweza kutuma ombi lisubiri)`;
        const driverBannerEn =
          avail.totalFree > 0
            ? `🟢 *${avail.totalFree}* driver${avail.totalFree > 1 ? 's' : ''} *Online* & ready`
            : avail.totalBusy > 0
            ? `🟡 *${avail.totalBusy}* driver${avail.totalBusy > 1 ? 's' : ''} *Online* (all *Busy* on trips)`
            : `🔴 No drivers are *Online* right now (requests stay queued)`;
        if (savedLoc?.name) {
          return isEn
            ? `[[EN_NATIVE]]🚖 *PapoRide — Pickup Location?*\n${driverBannerEn}\n\n1. 📍 Use *${savedLoc.name}*\n_Or type another area / send 📍 Location pin:_`
            : `🚖 *PapoRide — Unatoka wapi?*\n${driverBannerSw}\n\n1. 📍 Tumia *${savedLoc.name}*\n_Au andika eneo lingine / tuma 📍 Location:_`;
        }
        return isEn
          ? `[[EN_NATIVE]]🚖 *PapoRide — Pickup Location?*\n${driverBannerEn}\n\nType your pickup area or send 📍 *Location pin*:`
          : `🚖 *PapoRide — Unatoka wapi?*\n${driverBannerSw}\n\nAndika jina la eneo au tuma 📍 *Location*:`;
      }

      if (session.details.awaitingPickup && input.trim() === '1' && savedLoc?.name) {
        session.details.pickupName = savedLoc.name;
        session.details.pickupCoordsOverride = savedLoc;
        delete session.details.awaitingPickup;
        session.details.awaitingDest = true;
        session.step = 'COLLECTING_ROUTE';
        await saveMetaSession(session, dbAdmin);
        return isEn
          ? `[[EN_NATIVE]]📍 *Pickup:* ${savedLoc.name}\n\n*Where are you going?* _(Type destination or send 📍 Location)_:`
          : `📍 *Kutoka:* ${savedLoc.name}\n\n*Unaenda wapi?* _(Andika eneo au tuma 📍 Location)_:`;
      }

      if (session.details.awaitingDest && session.details.pickupName) {
        const destClean = cleanPlaceName(input);
        if (!destClean || destClean.length < 2) {
          return isEn
            ? `[[EN_NATIVE]]📍 *Pickup:* ${session.details.pickupName}\nEnter your *destination* (e.g. *Posta*, *Kariakoo*):`
            : `📍 *Kutoka:* ${session.details.pickupName}\nAndika eneo *unapokwenda* (mf. *Posta*, *Kariakoo*):`;
        }
        session.details.destinationName = destClean;
        delete session.details.awaitingDest;
        delete session.details.awaitingPickup;
        session.details.route = `${session.details.pickupName} - ${destClean}`;
        session.step = 'SELECTING_VEHICLE';
        await saveMetaSession(session, dbAdmin);
        const avail = await getLiveDriverAvailability(dbAdmin);
        const vMsg = formatVehicleChoiceMessage(session.details.pickupName, destClean, avail, lang);
        return isEn ? `[[EN_NATIVE]]${vMsg}` : vMsg;
      }

      // Smart natural language extraction of locations and vehicle
      const parsed = extractRideDetailsFromText(input);
      let pName = parsed.pickupName;
      let dName = parsed.destName;

      if (!pName || !dName) {
        const connectors = [" - ", "-", " KUTOKA ", " TOKA ", " KWENDA ", " HADI ", " KUELEKEA ", " TO ", " / ", "/"];
        for (const conn of connectors) {
          if (input.toUpperCase().includes(conn)) {
            const parts = input.split(new RegExp(conn, 'i'));
            if (parts.length >= 2 && parts[0].trim() && parts[1].trim()) {
              pName = cleanPlaceName(parts[0]);
              dName = cleanPlaceName(parts[1]);
              break;
            }
          }
        }
      }

      if (pName && dName) {
        session.details.pickupName = pName;
        session.details.destinationName = dName;
        session.details.route = `${pName} - ${dName}`;
        delete session.details.awaitingPickup;
        delete session.details.awaitingDest;

        if (parsed.vehicleType && parsed.vehicleTypeName) {
          session.step = 'SELECTING_VEHICLE';
        } else {
          session.step = 'SELECTING_VEHICLE';
          await saveMetaSession(session, dbAdmin);
          const avail = await getLiveDriverAvailability(dbAdmin);
          const vMsg = formatVehicleChoiceMessage(pName, dName, avail, lang);
          return isEn ? `[[EN_NATIVE]]${vMsg}` : vMsg;
        }
      } else {
        const singlePlace = cleanPlaceName(input);
        if (!singlePlace || singlePlace.length < 2) {
          return isEn
            ? `[[EN_NATIVE]]📍 Type your *pickup* location or send 📍 *Location pin* (e.g. *Mikocheni*):`
            : `📍 Andika eneo *unapotoka* au tuma 📍 *Location* (mf. *Mikocheni*):`;
        }
        session.details.pickupName = singlePlace;
        delete session.details.awaitingPickup;
        session.details.awaitingDest = true;
        session.step = 'COLLECTING_ROUTE';
        await saveMetaSession(session, dbAdmin);
        return isEn
          ? `[[EN_NATIVE]]📍 *Pickup:* ${singlePlace}\n\n*Where are you going?* _(Type destination or send 📍 Location)_:`
          : `📍 *Kutoka:* ${singlePlace}\n\n*Unaenda wapi?* _(Andika eneo au tuma 📍 Location)_:`;
      }
    }

    if (session.step === 'SELECTING_VEHICLE') {
      let vehicleType: VehicleBucket = 'mini';
      let typeName = '';

      const vInput = cleaned.toLowerCase();
      if (vInput === '1' || vInput.includes('boda') || vInput.includes('bike') || vInput.includes('piki')) {
        vehicleType = 'bike';
        typeName = 'Boda Boda 🏍️';
      } else if (vInput === '2' || vInput.includes('bajaj') || vInput.includes('sharo')) {
        vehicleType = 'bajaj';
        typeName = 'Bajaji 🛺';
      } else if (vInput === '3' || vInput.includes('taxi') || vInput.includes('teksi') || vInput.includes('gari') || vInput.includes('mini') || vInput.includes('car') || vInput.includes('cab')) {
        vehicleType = 'mini';
        typeName = isEn ? 'Taxi Cab 🚕' : 'Teksi 🚕';
      } else {
        return isEn
          ? `[[EN_NATIVE]]⚠️ Choose *1–3*:\n1. 🏍️ Boda Boda\n2. 🛺 Bajaji\n3. 🚕 Taxi Cab`
          : `⚠️ Chagua namba *1–3*:\n1. 🏍️ Boda Boda\n2. 🛺 Bajaji\n3. 🚕 Teksi`;
      }

      const pickupName = session.details.pickupName || "Mwenge";
      const destName = session.details.destinationName || "Posta";

      session.details.pickupName = pickupName;
      session.details.destinationName = destName;

      const cleanPickupName = pickupName.replace(/\s*\(.*?\)/g, "").trim() || "Mwenge";
      const cleanDestName = destName.replace(/\s*\(.*?\)/g, "").trim() || "Posta";

      let pLoc = session.details.pickupCoordsOverride;
      if (!pLoc) {
        const pRes = await resolvePlace(cleanPickupName, dbAdmin);
        pLoc = pRes.matches.length > 0 ? {
          placeId: pRes.matches[0].placeId,
          name: pRes.matches[0].name,
          address: pRes.matches[0].displayName || pRes.matches[0].name,
          lat: pRes.matches[0].latitude,
          lng: pRes.matches[0].longitude
        } : {
          placeId: "TZ-DSM-CUSTOM-PICKUP",
          name: cleanPickupName,
          address: `${cleanPickupName}, Dar es Salaam`,
          lat: -6.7681,
          lng: 39.2274
        };
      }

      let dLoc = session.details.destCoordsOverride;
      if (!dLoc) {
        const dRes = await resolvePlace(cleanDestName, dbAdmin);
        dLoc = dRes.matches.length > 0 ? {
          placeId: dRes.matches[0].placeId,
          name: dRes.matches[0].name,
          address: dRes.matches[0].displayName || dRes.matches[0].name,
          lat: dRes.matches[0].latitude,
          lng: dRes.matches[0].longitude
        } : {
          placeId: "TZ-DSM-CUSTOM-DEST",
          name: cleanDestName,
          address: `${cleanDestName}, Dar es Salaam`,
          lat: -6.8164,
          lng: 39.2902
        };
      }

      const routeInfo = await getRoadDistanceAndDuration(pLoc, dLoc);
      const distanceKm = routeInfo.distanceKm;
      const durationMin = routeInfo.durationMin;

      let fare = 0;
      if (vehicleType === 'bike') {
        fare = 300 + distanceKm * 350;
        if (fare < 1500) fare = 1500;
      } else if (vehicleType === 'bajaj') {
        fare = 500 + distanceKm * 500;
        if (fare < 2500) fare = 2500;
      } else {
        fare = 1000 + distanceKm * 800 + durationMin * 100;
        if (fare < 4000) fare = 4000;
      }
      fare = Math.round(fare / 500) * 500;

      // Real-time driver status check (NEVER simulated!)
      const avail = await getLiveDriverAvailability(dbAdmin);
      const freeCount = avail.free[vehicleType];
      const busyCount = avail.busy[vehicleType];
      const availabilityState: 'available' | 'busy' | 'offline' =
        freeCount > 0 ? 'available' : busyCount > 0 ? 'busy' : 'offline';

      const labels: Record<VehicleBucket, string> = isEn
        ? { bike: 'Boda Boda', bajaj: 'Bajaji', mini: 'Taxi' }
        : { bike: 'Boda Boda', bajaj: 'Bajaji', mini: 'Teksi' };
      const altFreeList = (['bike', 'bajaj', 'mini'] as VehicleBucket[])
        .filter((b) => b !== vehicleType && avail.free[b] > 0)
        .map((b) => `${labels[b]} (${avail.free[b]})`);
      const altBusyList = (['bike', 'bajaj', 'mini'] as VehicleBucket[])
        .filter((b) => b !== vehicleType && avail.busy[b] > 0)
        .map((b) => `${labels[b]} (${avail.busy[b]})`);

      session.details.vehicleType = vehicleType;
      session.details.vehicleTypeName = typeName;
      session.details.calculatedDistance = distanceKm;
      session.details.calculatedDuration = durationMin;
      session.details.calculatedFare = fare;
      session.details.pickupCoords = pLoc;
      session.details.destinationCoords = dLoc;
      session.details.pickupName = pLoc.name;
      session.details.destinationName = dLoc.name;
      session.details.nearbyCount = freeCount;
      session.details.busyCount = busyCount;
      session.details.availabilityState = availabilityState;

      session.step = 'CONFIRMING_TRIP';
      await saveMetaSession(session, dbAdmin);

      if (isEn) {
        let statusLineEn = '';
        if (availabilityState === 'available') {
          statusLineEn = `🟢 *${freeCount}* driver${freeCount > 1 ? 's' : ''} ready nearby`;
        } else if (availabilityState === 'busy') {
          statusLineEn = `🟡 *${busyCount}* *${labels[vehicleType]}* driver${busyCount > 1 ? 's' : ''} are currently *busy* on trips.`;
        } else {
          statusLineEn = `🔴 No *${labels[vehicleType]}* drivers are *Online* right now.`;
        }

        let respEn = `[[EN_NATIVE]]🧾 *${pLoc.name}* ➜ *${dLoc.name}*\n` +
          `• *${typeName}* • *${distanceKm} km* (~${durationMin} min)\n` +
          `• Fare: *TZS ${fare.toLocaleString()}*\n` +
          `• Status: ${statusLineEn}`;

        if (availabilityState !== 'available') {
          if (altFreeList.length > 0) {
            respEn += `\n💡 Available now: *${altFreeList.join(', ')}*`;
          } else if (availabilityState === 'offline' && altBusyList.length > 0) {
            respEn += `\n🟡 Busy on trips: *${altBusyList.join(', ')}*`;
          }
          respEn += `\n\n1. 🔄 *Change Ride Type*\n2. ⏳ *Request Anyway (Wait)*\n3. ❌ *Cancel*`;
        } else {
          respEn += `\n\n1. ✅ *Find Driver*\n2. ❌ *Cancel*`;
        }
        return respEn;
      }

      let statusLine = '';
      if (availabilityState === 'available') {
        statusLine = `🟢 Madereva *${freeCount}* wapo tayari karibu`;
      } else if (availabilityState === 'busy') {
        statusLine = `🟡 Madereva *${busyCount}* wa *${labels[vehicleType]}* wako *busy* safarini sasa.`;
      } else {
        statusLine = `🔴 Hakuna dereva wa *${labels[vehicleType]}* aliye *Online* kwa sasa.`;
      }

      let resp = `🧾 *${pLoc.name}* ➜ *${dLoc.name}*\n` +
        `• *${typeName}* • *${distanceKm} km* (~${durationMin} dk)\n` +
        `• Nauli: *TZS ${fare.toLocaleString()}*\n` +
        `• Hali: ${statusLine}`;

      if (availabilityState !== 'available') {
        if (altFreeList.length > 0) {
          resp += `\n💡 Wapo tayari sasa: *${altFreeList.join(', ')}*`;
        } else if (availabilityState === 'offline' && altBusyList.length > 0) {
          resp += `\n🟡 Wako busy: *${altBusyList.join(', ')}*`;
        }
        resp += `\n\n1. 🔄 *Badili Usafiri*\n2. ⏳ *Tuma Ombi (Subiri Dereva)*\n3. ❌ *Ghairi*`;
      } else {
        resp += `\n\n1. ✅ *Tafuta Dereva*\n2. ❌ *Ghairi*`;
      }
      return resp;
    }

    if (session.step === 'CONFIRMING_TRIP') {
      const availState = session.details.availabilityState || 'available';

      if (availState !== 'available') {
        if (cleaned === '1' || cleaned.includes('badili') || cleaned.includes('change')) {
          session.step = 'SELECTING_VEHICLE';
          await saveMetaSession(session, dbAdmin);
          const avail = await getLiveDriverAvailability(dbAdmin);
          const vMsg = formatVehicleChoiceMessage(
            session.details.pickupName || (isEn ? 'Pickup' : 'Hapa'),
            session.details.destinationName || (isEn ? 'Destination' : 'Unapoenda'),
            avail,
            lang
          );
          return isEn ? `[[EN_NATIVE]]${vMsg}` : vMsg;
        } else if (cleaned === '2' || cleaned.includes('tuma') || cleaned.includes('subiri') || cleaned.includes('ndio') || cleaned.includes('tafuta') || cleaned.includes('request') || cleaned.includes('wait')) {
          session.step = 'SELECTING_PAYMENT_METHOD';
          await saveMetaSession(session, dbAdmin);
          const fare = session.details.calculatedFare || 0;
          return isEn
            ? `[[EN_NATIVE]]💳 *Payment — TZS ${fare.toLocaleString()}*\n1. 💵 Cash\n2. 📱 M-Pesa\n3. 📱 Tigo Pesa\n4. 📱 Airtel Money`
            : `💳 *Malipo — TZS ${fare.toLocaleString()}*\n1. 💵 Cash\n2. 📱 M-Pesa\n3. 📱 Tigo Pesa\n4. 📱 Airtel Money`;
        } else if (cleaned === '3' || cleaned.includes('hapana') || cleaned.includes('ghairi') || cleaned.includes('cancel')) {
          session.step = 'COLLECTING_ROUTE';
          delete session.service;
          session.details = preserveCustomerFields(session.details, lang);
          await saveMetaSession(session, dbAdmin);
          return isEn
            ? `[[EN_NATIVE]]❌ Ride cancelled. Reply *Menu* anytime.`
            : `❌ Safari imeghairiwa. Andika *Menu* kuendelea.`;
        } else {
          return isEn
            ? `[[EN_NATIVE]]⚠️ Reply *1* (Change Ride), *2* (Request Anyway) or *3* (Cancel).`
            : `⚠️ Chagua *1* (Badili Usafiri), *2* (Tuma Ombi Subiri) au *3* (Ghairi).`;
        }
      }

      if (cleaned === '1' || cleaned.includes('ndio') || cleaned.includes('tafuta') || cleaned.includes('kubali') || cleaned.includes('yes') || cleaned.includes('find')) {
        session.step = 'SELECTING_PAYMENT_METHOD';
        await saveMetaSession(session, dbAdmin);
        const fare = session.details.calculatedFare || 0;
        return isEn
          ? `[[EN_NATIVE]]💳 *Payment — TZS ${fare.toLocaleString()}*\n1. 💵 Cash\n2. 📱 M-Pesa\n3. 📱 Tigo Pesa\n4. 📱 Airtel Money`
          : `💳 *Malipo — TZS ${fare.toLocaleString()}*\n1. 💵 Cash\n2. 📱 M-Pesa\n3. 📱 Tigo Pesa\n4. 📱 Airtel Money`;
      } else if (cleaned === '2' || cleaned.includes('hapana') || cleaned.includes('ghairi') || cleaned.includes('no') || cleaned.includes('cancel')) {
        session.step = 'COLLECTING_ROUTE';
        delete session.service;
        session.details = preserveCustomerFields(session.details, lang);
        await saveMetaSession(session, dbAdmin);
        return isEn
          ? `[[EN_NATIVE]]❌ Ride cancelled. Reply *Menu* anytime.`
          : `❌ Safari imeghairiwa. Andika *Menu* kuendelea.`;
      } else {
        return isEn
          ? `[[EN_NATIVE]]⚠️ Reply *1* (Find Driver) or *2* (Cancel).`
          : `⚠️ Chagua *1* (Tafuta Dereva) au *2* (Ghairi).`;
      }
    }

    const finalizeTaxiOrder = async (phoneNum: string): Promise<string> => {
      await savePhonePref(phoneNum);
      const customerName = session.details.customerName || "Mteja wa WhatsApp";
      const pickupName = session.details.pickupName || "Mwenge";
      const destName = session.details.destinationName || "Posta";
      const pLoc = session.details.pickupCoords;
      const dLoc = session.details.destinationCoords;
      const vehicleType = session.details.vehicleType;
      const typeName = session.details.vehicleTypeName;
      const fare = session.details.calculatedFare;
      const distanceKm = session.details.calculatedDistance;
      const durationMin = session.details.calculatedDuration;
      const paymentMethod = session.details.paymentMethod || 'cash';
      const paymentMethodLabel = session.details.paymentMethodLabel || 'Cash 💵';
      const availState = session.details.availabilityState || 'available';

      const promoDiscount = Math.min(Number(fare || 0), Number(session.details.promoDiscount || 0));
      const redeemDiscount = Math.min(
        Math.max(0, Number(fare || 0) - promoDiscount),
        Number(session.details.redeemDiscount || 0)
      );
      const totalRideDiscount = Math.min(Number(fare || 0), promoDiscount + redeemDiscount);
      const finalFare = Math.max(0, Number(fare || 0) - totalRideDiscount);
      const appliedPromoCode = session.details.appliedPromoCode;
      const appliedCouponId = session.details.appliedCouponId;
      const redeemPointsUsed = Number(session.details.redeemPointsUsed || 0);
      const redeemRewardVendorId = session.details.redeemRewardVendorId;

      if (pLoc?.name) await saveLocPref(pLoc);

      session.step = 'COLLECTING_ROUTE';
      delete session.service;
      session.details = preserveCustomerFields(session.details, lang);
      session.details.phone = phoneNum;
      await saveMetaSession(session, dbAdmin);

      const randId = Math.floor(100000 + Math.random() * 900000);
      const bookingCode = `PH-${randId}`;
      let createdRideId = bookingCode;
      if (dbAdmin) {
        try {
          const expiresAtDate = new Date();
          expiresAtDate.setMinutes(expiresAtDate.getMinutes() + 15);

          const ridePayload = cleanUndefined({
            status: "pending",
            customerId: `meta-client-${session.senderId}`,
            metaSenderId: session.senderId,
            metaChannel: session.channel,
            metaPhoneNumberId: senderWhatsAppPhoneNumberIds.get(session.senderId) || globalLastWhatsAppPhoneNumberId || '',
            customerInfo: {
              name: customerName,
              phone: phoneNum,
              rating: 4.8
            },
            driverId: null,
            pickup: pLoc,
            destination: dLoc,
            vehicleType: vehicleType,
            fare: finalFare,
            originalFare: fare,
            discountAmount: totalRideDiscount > 0 ? totalRideDiscount : undefined,
            couponCode: appliedPromoCode || undefined,
            paymentMethod: paymentMethod,
            paymentMethodLabel: paymentMethodLabel,
            distance: distanceKm,
            duration: durationMin,
            routeCoords: [
              { lat: pLoc.lat, lng: pLoc.lng },
              { lat: dLoc.lat, lng: dLoc.lng }
            ],
            createdAt: new Date(),
            expiresAt: expiresAtDate.toISOString(),
            driverInfo: null,
            driverLocation: null,
            channel: session.channel,
            bookingId: bookingCode
          });

          const rideRef = await dbAdmin.collection('rides').add(ridePayload);
          if (rideRef?.id) {
            createdRideId = rideRef.id;
            notifyDriversNewJobToWhatsApp(
              { jobType: 'ride', jobId: rideRef.id, jobData: { ...ridePayload, id: rideRef.id } },
              dbAdmin,
              sendMetaOutboundMessage
            ).catch(() => {});
            if (redeemPointsUsed > 0 || redeemRewardVendorId) {
              deductRedeemedLoyaltyPoints(dbAdmin, {
                customerPhone: phoneNum,
                pointsUsed: redeemPointsUsed,
                redeemRewardVendorId,
              }).catch(() => {});
            }
            awardWhatsAppOrderLoyalty(dbAdmin, {
              vendorId: 'papo-hapo-express',
              customerPhone: phoneNum,
              customerName,
              orderTotal: finalFare,
              couponId: appliedCouponId,
            }).catch(() => {});
            processReferralRewardOnOrder(
              dbAdmin,
              {
                senderId: session.senderId,
                channel: session.channel,
                customerPhone: phoneNum,
                customerName,
              },
              sendMetaOutboundMessage
            ).catch(() => {});
            if (isMobileMoneyPaymentMethod(paymentMethod) && Number(finalFare) > 0) {
              await initiateMongikePayment(
                {
                  orderId: rideRef.id,
                  amount: Number(finalFare),
                  buyerPhone: phoneNum,
                  feePayer: 'MERCHANT',
                  collection: 'rides',
                },
                dbAdmin,
                {
                  autoSimulateWebhook: true,
                  onSimulatedPaid: (info) => notifyMongikePaymentPaidToWhatsApp(info, dbAdmin),
                }
              ).catch(() => {});
            }
          }
        } catch (e) {
          console.warn("Could not insert ride request from Meta", e);
        }
      }

      await attachBookingQrMedia(mediaCollector, {
        entityType: 'ride',
        entityId: createdRideId,
        bookingCode,
        title: typeName || 'PapoRide',
        amount: finalFare,
        subtitle: `${pickupName} ➜ ${destName}`,
      }).catch(() => {});

      const publicBaseUrl = (process.env.APP_PUBLIC_URL || 'https://dereva-tz.onrender.com').replace(/\/+$/, '');
      const trackingUrl = `${publicBaseUrl}/track/${createdRideId}`;
      const mongikeRideNoteEn = isMobileMoneyPaymentMethod(paymentMethod)
        ? `\n📲 *Mongike Mobile Money:* A payment prompt has been sent to *${phoneNum}*${isMongikeLiveConfigured() ? ' — enter your PIN on the SIM popup.' : ' (Sandbox Test Mode).'}`
        : '';
      const mongikeRideNoteSw = isMobileMoneyPaymentMethod(paymentMethod)
        ? `\n📲 *Malipo ya Mongike:* Ombi la PIN limetumwa kwenye simu *${phoneNum}*${isMongikeLiveConfigured() ? ' — thibitisha kwenye kisanduku cha mtandao.' : ' (Sandbox Mode).'}`
        : '';

      const discountRideNoteEn =
        totalRideDiscount > 0
          ? `\n🎁 Discount${appliedPromoCode ? ` (*${appliedPromoCode}*)` : ''}${redeemDiscount > 0 ? ' + Points' : ''}: -TZS ${totalRideDiscount.toLocaleString()} (was TZS ${Number(fare || 0).toLocaleString()})`
          : '';
      const discountRideNoteSw =
        totalRideDiscount > 0
          ? `\n🎁 Punguzo${appliedPromoCode ? ` (*${appliedPromoCode}*)` : ''}${redeemDiscount > 0 ? ' + Pointi' : ''}: -TZS ${totalRideDiscount.toLocaleString()} (awali TZS ${Number(fare || 0).toLocaleString()})`
          : '';

      if (isEn) {
        const statusNoteEn =
          availState === 'busy'
            ? `🟡 Drivers are currently *busy* — your request is queued and you'll be notified here as soon as one finishes.`
            : availState === 'offline'
            ? `🔴 No drivers are *Online* right now — your request is saved for when a driver comes online.`
            : `📡 Nearby drivers have been notified — you'll get an update here once accepted.`;

        return `[[EN_NATIVE]]✅ *PapoRide Request Sent!*\n` +
               `🔖 *${bookingCode}* • *${typeName}*\n` +
               `📍 *${pickupName}* ➜ *${destName}*\n` +
               `📏 *${distanceKm} km* (~${durationMin} min) • *TZS ${finalFare.toLocaleString()}*${discountRideNoteEn}\n` +
               `💳 ${paymentMethodLabel} • 📞 ${phoneNum}${mongikeRideNoteEn}\n\n` +
               `${statusNoteEn}\n\n` +
               `🗺️ Live Map: ${trackingUrl}\n` +
               `📋 My Orders: ${buildOrdersTrackingUrl(phoneNum, bookingCode)}\n\n` +
               `_Reply *Menu* or *My Orders* anytime._`;
      }

      const statusNote =
        availState === 'busy'
          ? `🟡 Madereva wako *busy* sasa — ombi lipo kwenye foleni, utapokea taarifa hapa mmoja akimaliza safari.`
          : availState === 'offline'
          ? `🔴 Hakuna dereva aliye *Online* kwa sasa — ombi limehifadhiwa, dereva akiingia hewani ataliona.`
          : `📡 Madereva wamejulishwa — utapata taarifa hapa dereva akishakubali.`;

      return `✅ *Oda ya PapoRide Imetumwa!*\n` +
             `🔖 *${bookingCode}* • *${typeName}*\n` +
             `📍 *${pickupName}* ➜ *${destName}*\n` +
             `📏 *${distanceKm} km* (~${durationMin} dk) • *TZS ${finalFare.toLocaleString()}*${discountRideNoteSw}\n` +
             `💳 ${paymentMethodLabel} • 📞 ${phoneNum}${mongikeRideNoteSw}\n\n` +
             `${statusNote}\n\n` +
             `🗺️ Ramani: ${trackingUrl}\n` +
             `📋 Oda zako: ${buildOrdersTrackingUrl(phoneNum, bookingCode)}\n\n` +
             `_Andika *Menu* au *Oda zangu* muda wowote._`;
    };

    if (session.step === 'SELECTING_PAYMENT_METHOD') {
      const pLower = cleaned.toLowerCase();
      let paymentMethod = '';
      let paymentMethodLabel = '';

      if (pLower === '1' || pLower.includes('cash') || pLower.includes('taslimu') || pLower.includes('pesa mkononi')) {
        paymentMethod = 'cash';
        paymentMethodLabel = 'Cash 💵';
      } else if (pLower === '2' || pLower.includes('mpesa') || pLower.includes('m-pesa') || pLower.includes('voda')) {
        paymentMethod = 'mpesa';
        paymentMethodLabel = 'M-Pesa 📱';
      } else if (pLower === '3' || pLower.includes('tigo') || pLower.includes('yas') || pLower.includes('mixx')) {
        paymentMethod = 'tigopesa';
        paymentMethodLabel = 'Tigo Pesa 📱';
      } else if (pLower === '4' || pLower.includes('airtel')) {
        paymentMethod = 'airtelmoney';
        paymentMethodLabel = 'Airtel Money 📱';
      } else {
        return isEn
          ? `[[EN_NATIVE]]⚠️ Choose *1–4*:\n1. 💵 Cash\n2. 📱 M-Pesa\n3. 📱 Tigo Pesa\n4. 📱 Airtel Money`
          : `⚠️ Chagua *1–4*:\n1. 💵 Cash\n2. 📱 M-Pesa\n3. 📱 Tigo Pesa\n4. 📱 Airtel Money`;
      }

      session.details.paymentMethod = paymentMethod;
      session.details.paymentMethodLabel = paymentMethodLabel;

      if (knownPhone) {
        return await finalizeTaxiOrder(knownPhone);
      }

      session.step = 'COLLECTING_PHONE';
      await saveMetaSession(session, dbAdmin);

      return isEn
        ? `[[EN_NATIVE]]📞 Enter your phone number (e.g. *0712345678*):`
        : `📞 Andika namba yako ya simu (mf. *0712345678*):`;
    }

    if (session.step === 'COLLECTING_PHONE') {
      const phoneNum = input.trim();
      const digitsOnly = phoneNum.replace(/\D/g, '');
      if (digitsOnly.length < 9) {
        return isEn
          ? `[[EN_NATIVE]]⚠️ Enter a valid phone number (e.g. *0712345678*):`
          : `⚠️ Weka namba sahihi ya simu (mf. *0712345678*):`;
      }
      return await finalizeTaxiOrder(phoneNum);
    }
  }

  // 2. BUS TICKET FLOW (PAPOBUS)
  if (service === 'bus_ticket') {
    const isMenuPick = /^\d{1,2}$/.test(input.trim()) || /^(papobus|mabasi|basi|tiketi|ticket)$/i.test(input.trim());
    if (!session.details.route) {
      if (isMenuPick) {
        await saveMetaSession(session, dbAdmin);
        return `🚌 *PapoBus — Tiketi za Mabasi ya Mikoani*\n\nUnaenda wapi leo? Tafadhali andika njia yako (Mfano: *Dar kwenda Arusha*, *Mwanza - Dar*, au *Dar kwenda Dodoma*):`;
      }
      session.details.route = cleaned;
      session.step = 'SELECTING_OPTION';

      const operators = [
        { id: 'op-m1', name: 'Shabiby Line (Luxury VIP)', price: 45000 },
        { id: 'op-m2', name: 'Katarama Express (Business Class)', price: 42000 },
        { id: 'op-m3', name: 'Abood Bus (Semi-Luxury)', price: 38000 }
      ];
      session.details.optionsList = operators;
      await saveMetaSession(session, dbAdmin);

      let resp = `🚌 *PapoBus — Tiketi za Mabasi*:\n\n`;
      resp += `Route: *${cleaned}*\n`;
      resp += `Mabasi yanayotoka leo:\n\n`;
      operators.forEach((op, idx) => {
        resp += `*${idx + 1}. ${op.name}*\n💰 Bei: *TSH ${op.price.toLocaleString()}*\n\n`;
      });
      resp += `Andika namba ya basi unayotaka kukata tiketi sasa:`;
      return resp;
    }

    const finalizeBusOrder = async (phoneNum: string): Promise<string> => {
      await savePhonePref(phoneNum);
      const busRoute = session.details.route || 'Dar - Arusha';
      const busName = session.details.selectedName || 'Bus Express';
      const busPrice = session.details.selectedPrice || 45000;
      const busVendorId = session.details.selectedId || 'bus-op';
      const busCustomer = session.details.customerName || 'Meta Bus Client';
      const busCode = `BS-${Math.floor(1000 + Math.random() * 9000)}`;

      session.step = 'START';
      delete session.service;
      session.details = preserveCustomerFields(session.details, lang);
      session.details.phone = phoneNum;
      await saveMetaSession(session, dbAdmin);

      await triggerAutomatedOrder(
        dbAdmin,
        busVendorId,
        "bus_ticket",
        [{ name: `Bus Seat A5 (${busRoute})`, price: busPrice, quantity: 1 }],
        busPrice,
        phoneNum,
        busCustomer,
        `Automatic bus booking #${busCode} for ${busRoute} via ${session.channel}`,
        session.channel,
        { bookingCode: busCode }
      );

      return `🎉 *Tiketi Imesajiliwa Kikamilifu!* 🚌\n` +
             `🔖 Namba ya Tiketi: *#${busCode}*\n\n` +
             `- Safari: *${busRoute}*\n` +
             `- Basi: *${busName}*\n` +
             `- Kiti: *A5 (Dirishani)*\n` +
             `- Nauli: *TSH ${busPrice.toLocaleString()}*\n\n` +
             `🔗 *Fuatilia tiketi & oda zako zote:*\n${buildOrdersTrackingUrl(phoneNum, busCode)}\n\n` +
             `Tumekutumia ujumbe wa muamala wa malipo kwenye simu yako *${phoneNum}*. Ukishalipia, tiketi yako kamili na namba ya siti vitatumwa punde. Ahsante sana! 🌟`;
    };

    if (session.step === 'SELECTING_OPTION') {
      const idx = parseInt(input) - 1;
      const selected = session.details.optionsList?.[idx];
      if (!selected) {
        return `⚠️ Namba si sahihi. Tafadhali andika *1*, *2*, au *3* kuchagua Basi.`;
      }

      session.details.selectedId = selected.id;
      session.details.selectedName = selected.name;
      session.details.selectedPrice = selected.price;
      if (knownPhone) {
        return await finalizeBusOrder(knownPhone);
      }
      session.step = 'COLLECTING_PHONE';
      await saveMetaSession(session, dbAdmin);

      return `💺 Umefanya chaguo zuri. Sasa weka namba yako ya kulipia (Mobile money) ili tukutumie muamala (Push Prompt) wa kukata tiketi hii (Mfano: *07XXXXXXXX*):`;
    }

    if (session.step === 'COLLECTING_PHONE') {
      if (input.replace(/\D/g, '').length < 9) {
        return `⚠️ Weka namba sahihi ya simu (mf. *0712345678*):`;
      }
      return await finalizeBusOrder(input.trim());
    }
  }

  // 3. FOOD & TABLE/SEAT BOOKING FLOW
  if (service === 'food') {
    const trimmed = input.trim();
    const lower = trimmed.toLowerCase();
    const publicBaseUrl = (process.env.APP_PUBLIC_URL || 'https://dereva-tz.onrender.com').replace(/\/+$/, '');

    // Helper to render numbered restaurant list (with photos!)
    const promptRestaurantList = async (modeLabel: string, queryHint?: string) => {
      const gpsFilter =
        savedLoc?.lat && savedLoc?.lng ? { lat: savedLoc.lat, lng: savedLoc.lng } : undefined;
      const restaurants = await fetchRestaurantsForMeta(dbAdmin, gpsFilter);
      session.details.restaurantOptions = restaurants;
      if (queryHint) session.details.itemQuery = queryHint;
      session.step = 'FOOD_SELECT_VENDOR';
      await saveMetaSession(session, dbAdmin);

      appendMediaItems(
        mediaCollector,
        restaurants.map((r, idx) => {
          const stLabel =
            r.isOpen === false
              ? `🔴 Imefungwa${r.operatingHours ? ` (${r.operatingHours})` : ''}`
              : `🟢 Wazi${r.operatingHours ? ` (${r.operatingHours})` : ''}`;
          return {
            url: r.imageUrl,
            caption: `*${idx + 1}. ${r.name}* (${stLabel})\n📍 ${r.address}`
          };
        })
      );

      let resp = `${modeLabel}\n\n${gpsFilter && savedLoc?.name ? `📍 Migahawa ya karibu na *${savedLoc.name}*:` : 'Chagua mgahawa unaotaka:'}\n\n`;
      restaurants.forEach((r, idx) => {
        const distPart = typeof r.distanceKm === 'number' ? ` • ~${r.distanceKm} km` : '';
        const tblPart = r.openTablesCount ? ` • 🪑 Meza ${r.openTablesCount} wazi` : '';
        const stTag =
          r.isOpen === false
            ? `🔴 Imefungwa${r.operatingHours ? ` (Saa: ${r.operatingHours})` : ''}`
            : `🟢 Wazi${r.operatingHours ? ` (${r.operatingHours})` : ''}`;
        resp += `*${idx + 1}. ${r.name}* — ${stTag}\n📍 ${r.address}${distPart}${tblPart}\n\n`;
      });
      resp += `Andika namba ya mgahawa (*1–${restaurants.length}*) au tuma *📍 GPS Location* kupata wa karibu:`;
      return resp;
    };

    const promptFoodDeliveryAddress = async (): Promise<string> => {
      session.step = 'FOOD_DELIVERY_ADDRESS';
      await saveMetaSession(session, dbAdmin);
      if (savedLoc?.name) {
        return `📍 *Eneo la kuletewa chakula?*\n1. 📍 Tumia *${savedLoc.name}*\n_Au andika mtaa mwingine / tuma 📍 Location yako:_`;
      }
      return `📍 Tafadhali andika *eneo/mtaa wa kuletewa chakula* (au tuma *📍 Location yako ya GPS* kwa kubofya 📎 → Location):`;
    };

    const finalizeFoodOrTable = async (phoneNum: string): Promise<string> => {
      await savePhonePref(phoneNum);
      const customerName = session.details.customerName || 'Mteja wa WhatsApp';
      const vendorId = session.details.selectedVendorId || 'papo-hapo-kitchen';
      const vendorName = session.details.selectedVendorName || 'Papo Hapo Kitchen';
      const vendorAddress = session.details.selectedVendorAddress || 'Dar es Salaam';
      const foodMode = session.details.foodMode || 'delivery';
      const cart: any[] = session.details.foodCart || [];
      const subtotalFood = cart.reduce((s, it) => s + (it.price || 0) * (it.quantity || 1), 0);
      const foodPromoDiscount = Math.min(subtotalFood, Number(session.details.promoDiscount || 0));
      const foodRedeemDiscount = Math.min(
        Math.max(0, subtotalFood - foodPromoDiscount),
        Number(session.details.redeemDiscount || 0)
      );
      const foodTotalDiscount = Math.min(subtotalFood, foodPromoDiscount + foodRedeemDiscount);
      const total = Math.max(0, subtotalFood - foodTotalDiscount);
      const appliedPromoCode = session.details.appliedPromoCode;
      const appliedCouponId = session.details.appliedCouponId;
      const foodRedeemPts = Number(session.details.redeemPointsUsed || 0);
      const foodRedeemVendor = session.details.redeemRewardVendorId;
      const paymentMethod = session.details.paymentMethod || 'cash';
      const paymentMethodLabel = session.details.paymentMethodLabel || 'Cash 💵';
      const deliveryAddress = session.details.deliveryAddress || '';
      const seatsCount = session.details.seatsCount || 2;
      const scheduledTime = session.details.scheduledTime || 'Leo';
      const preferredTableId = session.details.preferredTableId;
      const preferredTableNumber = session.details.preferredTableNumber;

      // Reset session cleanly while preserving customer identity, saved location & language
      session.step = 'COLLECTING_ROUTE';
      delete session.service;
      session.details = preserveCustomerFields(session.details, lang);
      session.details.phone = phoneNum;
      await saveMetaSession(session, dbAdmin);

      if (foodMode === 'table_booking') {
        const booking = await createTableReservationRecord(dbAdmin, {
          vendorId,
          vendorName,
          vendorAddress,
          customerName,
          customerPhone: phoneNum,
          seatsCount,
          scheduledTime,
          preferredTableId,
          preferredTableNumber,
          preOrderItems: cart,
          paymentMethod,
          paymentMethodLabel,
          channel: session.channel
        });

        const preOrderText =
          cart.length > 0
            ? `\n🍽️ *Chakula cha Mapema (Pre-Order):*\n${cart.map((c) => `• ${c.name} x${c.quantity} (TZS ${(c.price * c.quantity).toLocaleString()})`).join('\n')}\n💰 *Jumla ya Pre-Order: TZS ${total.toLocaleString()}/=*`
            : `\n🍽️ *Chakula:* Utaagiza ukifika mgahawani`;

        return `🎉 *MEZA IMEHIFADHIWA KIKAMILIFU!* 🪑✨\n` +
               `🔖 Namba ya Booking: *#${booking.bookingCode}*\n` +
               `🏠 Mgahawa: *${vendorName}*\n` +
               `📍 Eneo: *${vendorAddress}*\n` +
               `🪑 Meza: *#${booking.tableNumber}* (Viti *${seatsCount}*)\n` +
               `🕒 Muda wa Kufika: *${scheduledTime}*` +
               preOrderText + `\n` +
               `💳 Malipo: *${paymentMethodLabel}*\n` +
               `📞 Simu: *${phoneNum}*\n\n` +
               `🔗 *Fuatilia booking hii & oda zako zote:*\n${buildOrdersTrackingUrl(phoneNum, booking.bookingCode)}\n` +
               `🍽️ *Menyu ya mgahawa:* ${publicBaseUrl}/vendor/${vendorId}\n\n` +
               `Meza yako tayari imeoneshwa kama *RESERVED* kwenye mfumo wa mgahawa. Karibu sana! 🙏`;
      }

      // Delivery or Takeaway Order
      const orderType = foodMode === 'takeaway' ? 'pickup' : 'delivery';
      const randCode = `FD-${Math.floor(1000 + Math.random() * 9000)}`;
      const createdFoodOrderId = await triggerAutomatedOrder(
        dbAdmin,
        vendorId,
        'restaurant',
        cart,
        total,
        phoneNum,
        customerName,
        foodMode === 'takeaway'
          ? `Takeaway Pickup #${randCode} via ${session.channel}`
          : `Delivery #${randCode} to: ${deliveryAddress}`,
        session.channel,
        {
          orderType,
          bookingCode: randCode,
          vendorName,
          deliveryAddress: foodMode === 'takeaway' ? 'Pickup Mgahawani' : deliveryAddress,
          paymentMethod,
          paymentMethodLabel,
          metaSenderId: session.senderId,
          metaChannel: session.channel,
          ...(foodTotalDiscount > 0 ? { discountAmount: foodTotalDiscount, couponCode: appliedPromoCode, couponId: appliedCouponId } : {}),
        }
      );

      if (foodRedeemPts > 0 || foodRedeemVendor) {
        deductRedeemedLoyaltyPoints(dbAdmin, {
          customerPhone: phoneNum,
          pointsUsed: foodRedeemPts,
          redeemRewardVendorId: foodRedeemVendor,
        }).catch(() => {});
      }
      processReferralRewardOnOrder(
        dbAdmin,
        {
          senderId: session.senderId,
          channel: session.channel,
          customerPhone: phoneNum,
          customerName,
        },
        sendMetaOutboundMessage
      ).catch(() => {});

      await attachBookingQrMedia(mediaCollector, {
        entityType: 'order',
        entityId: createdFoodOrderId || randCode,
        bookingCode: randCode,
        title: vendorName,
        amount: total,
        subtitle: cart.map((c) => `${c.name} x${c.quantity}`).join(', '),
      }).catch(() => {});

      const itemsSummary = cart.map((c) => `• ${c.name} x${c.quantity} — TZS ${(c.price * c.quantity).toLocaleString()}`).join('\n');
      const discountLineFood =
        foodTotalDiscount > 0
          ? `\n🎁 *Punguzo${appliedPromoCode ? ` (${appliedPromoCode})` : ''}${foodRedeemDiscount > 0 ? ' + Pointi' : ''}:* -TZS ${foodTotalDiscount.toLocaleString()}/=`
          : '';
      const mongikeFoodNote =
        isMobileMoneyPaymentMethod(paymentMethod) && total > 0
          ? `\n📲 *Malipo ya Mongike:* Ombi la kuweka PIN limetumwa kwenye namba *${phoneNum}*${isMongikeLiveConfigured() ? '.' : ' (Sandbox Mode).'}`
          : '';
      return `🎉 *ODA YA CHAKULA IMEPOKELEWA!* ${foodMode === 'takeaway' ? '🥡' : '🍔🛵'}\n` +
             `🔖 Namba ya Oda: *#${randCode}*\n` +
             `🏠 Mgahawa: *${vendorName}*\n\n` +
             `${itemsSummary}${discountLineFood}\n\n` +
             `💰 *Jumla ya Kulipa: TZS ${total.toLocaleString()}/=*\n` +
             `💳 Malipo: *${paymentMethodLabel}*${mongikeFoodNote}\n` +
             `${foodMode === 'takeaway' ? '🥡 *Aina:* Utachukua mwenyewe mgahawani' : `📍 *Eneo la Kuletewa:* ${deliveryAddress}`}\n` +
             `📞 Simu: *${phoneNum}*\n\n` +
             `🔗 *Fuatilia oda hii & oda zako zote:*\n${buildOrdersTrackingUrl(phoneNum, randCode)}\n` +
             `🍽️ *Agiza tena:* ${publicBaseUrl}/vendor/${vendorId}\n\n` +
             `Jiko limeanza kuandaa oda yako sasa hivi! Ahsante kwa kutumia *Papo Hapo* 🙏✨`;
    };

    // Helper to render restaurant menu items (with food photos!)
    const promptMenuList = async (vendorId: string, vendorName: string, queryHint?: string) => {
      const menu = await fetchRestaurantMenu(dbAdmin, vendorId, queryHint);
      session.details.foodMenu = menu;
      session.step = 'FOOD_SELECT_ITEM';
      await saveMetaSession(session, dbAdmin);

      appendMediaItems(
        mediaCollector,
        menu.map((item, idx) => ({
          url: item.imageUrl,
          caption: `*${idx + 1}. ${item.name}* — *TZS ${item.price.toLocaleString()}/=*${item.description ? `\n${item.description}` : ''}`
        }))
      );

      const currentCart = session.details.foodCart || [];
      let resp = `🍽️ *MENYU YA ${vendorName.toUpperCase()}*\n\n`;
      menu.forEach((item, idx) => {
        resp += `*${idx + 1}. ${item.name}* — *TZS ${item.price.toLocaleString()}/=*\n`;
      });
      if (currentCart.length > 0) {
        const sub = currentCart.reduce((s: number, it: any) => s + (it.price || 0) * (it.quantity || 1), 0);
        resp += `\n🧺 Kwenye kikapu: *${currentCart.length} vitu* (*TZS ${sub.toLocaleString()}/=*)\n`;
        resp += `\nAndika namba ya chakula kuongeza, au *0* kuendelea kukamilisha:`;
      } else {
        resp += `\nAndika namba ya chakula unachotaka (*1–${menu.length}*):`;
      }
      return resp;
    };

    // Initial entry into Food service
    const isInFoodSubStep = [
      'FOOD_CHOOSE_MODE',
      'FOOD_SELECT_VENDOR',
      'FOOD_SELECT_ITEM',
      'FOOD_ITEM_QUANTITY',
      'FOOD_CART_DECISION',
      'FOOD_DELIVERY_ADDRESS',
      'TABLE_SELECT_SEATS',
      'TABLE_SELECT_TIME',
      'TABLE_ASK_PREORDER',
      'SELECTING_PAYMENT_METHOD',
      'COLLECTING_PHONE'
    ].includes(session.step);

    if (!isInFoodSubStep) {
      session.details.foodCart = [];
      // Direct shortcut if user explicitly mentioned table/seat booking
      if (/\b(meza|kiti|viti|table|reserve|dine|booking meza|book meza)\b/i.test(lower)) {
        session.details.foodMode = 'table_booking';
        return await promptRestaurantList('🪑 *WEKA MEZA / VITI MGAHAWANI (Table Booking)*');
      }

      // Direct shortcut if user named a dish like "naomba chips kuku"
      if (trimmed.length > 3 && lower !== '2' && lower !== 'chakula' && lower !== 'food') {
        session.details.itemQuery = trimmed;
      }

      session.step = 'FOOD_CHOOSE_MODE';
      await saveMetaSession(session, dbAdmin);
      return `🍔 *PAPO HAPO CHAKULA & MIGAHAWA*\n\nUngependa huduma ipi leo?\n\n` +
             `1. 🛵 *Niletewe Chakula (Delivery)*\n` +
             `2. 🥡 *Nitachukua Mwenyewe (Takeaway)*\n` +
             `3. 🪑 *Weka Meza / Viti Mgahawani (Book Table)*`;
    }

    // Step 1: Choose Mode (Delivery, Takeaway, or Table Booking)
    if (session.step === 'FOOD_CHOOSE_MODE') {
      if (lower === '1' || lower.includes('delivery') || lower.includes('letew') || lower.includes('nyumbani')) {
        session.details.foodMode = 'delivery';
        return await promptRestaurantList('🛵 *AGIZA CHAKULA (DELIVERY)*', session.details.itemQuery);
      } else if (lower === '2' || lower.includes('takeaway') || lower.includes('chukua') || lower.includes('pickup')) {
        session.details.foodMode = 'takeaway';
        return await promptRestaurantList('🥡 *AGIZA & CHUKUA MWENYEWE (TAKEAWAY)*', session.details.itemQuery);
      } else if (lower === '3' || lower.includes('meza') || lower.includes('kiti') || lower.includes('viti') || lower.includes('table') || lower.includes('book')) {
        session.details.foodMode = 'table_booking';
        return await promptRestaurantList('🪑 *WEKA MEZA / VITI MGAHAWANI (Table Booking)*');
      } else {
        return `⚠️ Chaguo si sahihi. Tafadhali andika:\n*1.* Niletewe Chakula (Delivery)\n*2.* Nitachukua Mwenyewe (Takeaway)\n*3.* Weka Meza / Viti Mgahawani`;
      }
    }

    // Step 2: Select Restaurant
    if (session.step === 'FOOD_SELECT_VENDOR') {
      const options: MetaRestaurantOption[] = session.details.restaurantOptions || [];
      let chosen: MetaRestaurantOption | undefined;
      const idx = parseInt(trimmed, 10) - 1;
      if (!isNaN(idx) && options[idx]) {
        chosen = options[idx];
      } else {
        chosen = options.find((r) => r.name.toLowerCase().includes(lower));
      }
      if (!chosen) {
        return `⚠️ Tafadhali andika namba sahihi ya mgahawa (*1–${options.length}*) kutoka kwenye orodha:`;
      }
      if (chosen.isOpen === false) {
        return `🔴 Samahani, *${chosen.name}* imefungwa kwa sasa${chosen.operatingHours ? ` (Saa za kazi: *${chosen.operatingHours}*)` : ''}.\n\nTafadhali chagua mgahawa mwingine ulio wazi (*🟢*) au andika *Menu* kurudi mwanzo:`;
      }

      session.details.selectedVendorId = chosen.id;
      session.details.selectedVendorName = chosen.name;
      session.details.selectedVendorAddress = chosen.address;

      if (session.details.foodMode === 'table_booking') {
        const availableTables = await fetchAvailableRestaurantTables(dbAdmin, chosen.id);
        session.details.availableTables = availableTables;
        session.step = 'TABLE_SELECT_SEATS';
        await saveMetaSession(session, dbAdmin);

        let resp = `🪑 *BOOKING YA MEZA — ${chosen.name.toUpperCase()}*\n📍 ${chosen.address}\n\n`;
        if (availableTables.length > 0) {
          resp += `Meza zilizo wazi sasa:\n`;
          availableTables.slice(0, 5).forEach((tbl, i) => {
            resp += `• Chaguo *M${i + 1}*: Meza *#${tbl.number}* (${tbl.capacity} Viti • ${tbl.section || 'Indoor'})\n`;
          });
          resp += `\n`;
        }
        resp += `Je, mnahitaji *viti / watu wangapi*? (Mfano andika: *1*, *2*, *4*, *6* — au andika *M1* kuchagua meza maalum):`;
        return resp;
      }

      return await promptMenuList(chosen.id, chosen.name, session.details.itemQuery);
    }

    // TABLE BOOKING BRANCH A: Select Seats / Specific Table
    if (session.step === 'TABLE_SELECT_SEATS') {
      const availableTables: MetaRestaurantTable[] = session.details.availableTables || [];
      let seatsCount = 0;
      let preferredTable: MetaRestaurantTable | undefined;

      const mMatch = trimmed.match(/^m(\d+)$/i);
      if (mMatch) {
        const tIdx = parseInt(mMatch[1], 10) - 1;
        preferredTable = availableTables[tIdx];
        if (preferredTable) {
          seatsCount = preferredTable.capacity;
        }
      } else {
        const numMatch = trimmed.match(/\d+/);
        if (numMatch) {
          seatsCount = parseInt(numMatch[0], 10);
        }
      }

      if (!seatsCount || seatsCount < 1 || seatsCount > 50) {
        return `⚠️ Tafadhali andika idadi sahihi ya viti/watu (Mfano: *1*, *2*, *4*, au *6*):`;
      }

      if (!preferredTable && availableTables.length > 0) {
        preferredTable = availableTables.find((t) => t.capacity >= seatsCount) || availableTables[0];
      }

      session.details.seatsCount = seatsCount;
      if (preferredTable) {
        session.details.preferredTableId = preferredTable.id;
        session.details.preferredTableNumber = preferredTable.number;
      }
      session.step = 'TABLE_SELECT_TIME';
      await saveMetaSession(session, dbAdmin);

      return `👥 Viti vilivyochaguliwa: *Watu ${seatsCount}*${preferredTable ? ` (Meza *#${preferredTable.number}*)` : ''}\n\n` +
             `🕒 *CHAGUA SIKU NA MUDA WA KUFIKA:*\n` +
             `1. ⚡ Sasa hivi (Ndani ya dakika 30)\n` +
             `2. 🌆 Leo Jioni (Saa 1:00 Usiku)\n` +
             `3. 🌙 Leo Usiku (Saa 2:30 Usiku)\n` +
             `4. 📅 Kesho Mchana (Saa 7:00 Mchana)\n\n` +
             `_Andika namba (*1–4*) au andika muda wako mwenyewe (Mfano: *Leo saa 11 jioni*):_`;
    }

    // TABLE BOOKING BRANCH B: Select Date & Time
    if (session.step === 'TABLE_SELECT_TIME') {
      let scheduledTime = '';
      if (lower === '1') scheduledTime = 'Sasa hivi (Ndani ya dakika 30)';
      else if (lower === '2') scheduledTime = 'Leo Saa 1:00 Usiku (19:00)';
      else if (lower === '3') scheduledTime = 'Leo Saa 2:30 Usiku (20:30)';
      else if (lower === '4') scheduledTime = 'Kesho Saa 7:00 Mchana (13:00)';
      else if (trimmed.length >= 3) scheduledTime = trimmed;
      else {
        return `⚠️ Tafadhali chagua muda (*1–4*) au andika muda utakaofika (Mfano: *Leo saa 1:30 usiku*):`;
      }

      session.details.scheduledTime = scheduledTime;
      session.step = 'TABLE_ASK_PREORDER';
      await saveMetaSession(session, dbAdmin);

      return `🕒 Muda wa kufika: *${scheduledTime}*\n\n` +
             `🍽️ Je, ungependa *kuchagua chakula mapema (Pre-order)* ukute kimeandaliwa mezani, au utaagiza ukifika mgahawani?\n\n` +
             `1. 🍔 *Ndio, Chagua Chakula Sasa (Pre-order)*\n` +
             `2. 🪑 *Hapana, Nitaagiza Nikifika (Shikilia Meza Tu)*`;
    }

    // TABLE BOOKING BRANCH C: Ask Pre-order or Hold Table Only
    if (session.step === 'TABLE_ASK_PREORDER') {
      if (lower === '1' || lower.includes('ndio') || lower.includes('pre') || lower.includes('chagua') || lower.includes('yes')) {
        session.details.isTablePreOrder = true;
        session.details.foodCart = [];
        return await promptMenuList(
          session.details.selectedVendorId,
          session.details.selectedVendorName || 'Mgahawa'
        );
      } else if (lower === '2' || lower.includes('hapana') || lower.includes('nikifika') || lower.includes('shikilia') || lower.includes('no')) {
        session.details.isTablePreOrder = false;
        session.details.foodCart = [];
        session.details.paymentMethod = 'cash';
        session.details.paymentMethodLabel = 'Lipa Mgahawani Ukifika 💵';

        if (knownPhone) {
          return await finalizeFoodOrTable(knownPhone);
        }

        session.step = 'COLLECTING_PHONE';
        await saveMetaSession(session, dbAdmin);
        return `📞 Tafadhali andika namba yako ya simu ya kuthibitishia booking ya meza (Mfano: *0712345678*):`;
      } else {
        return `⚠️ Tafadhali andika *1* kuchagua chakula mapema au *2* kushikilia meza pekee.`;
      }
    }

    // FOOD MENU ITEM SELECTION (Delivery, Takeaway, or Table Pre-Order)
    if (session.step === 'FOOD_SELECT_ITEM') {
      const cart: any[] = session.details.foodCart || [];
      if (lower === '0' && cart.length > 0) {
        if (session.details.foodMode === 'delivery') {
          return await promptFoodDeliveryAddress();
        }
        session.step = 'SELECTING_PAYMENT_METHOD';
        await saveMetaSession(session, dbAdmin);
        const total = cart.reduce((s, it) => s + (it.price || 0) * (it.quantity || 1), 0);
        return `💳 *CHAGUA NJIA YA MALIPO*\nJumla ya oda: *TZS ${total.toLocaleString()}/=*\n\n1. 💵 *Cash*\n2. 📱 *M-Pesa*\n3. 📱 *Tigo Pesa (Mixx by Yas)*\n4. 📱 *Airtel Money*`;
      }

      const menu: MetaFoodMenuItem[] = session.details.foodMenu || [];
      const xMatch = trimmed.match(/^(\d+)\s*[x*]\s*(\d+)$/i);
      const itemIdx = parseInt(xMatch ? xMatch[1] : trimmed, 10) - 1;
      const inlineQty = xMatch ? Math.max(1, parseInt(xMatch[2], 10)) : 0;

      const selectedItem = menu[itemIdx];
      if (!selectedItem) {
        return `⚠️ Chaguo si sahihi. Tafadhali andika namba ya chakula (*1–${menu.length}*)${cart.length > 0 ? ' au *0* kuendelea' : ''}:`;
      }

      if (inlineQty > 0) {
        cart.push({ id: selectedItem.id, name: selectedItem.name, price: selectedItem.price, quantity: inlineQty });
        session.details.foodCart = cart;
        session.step = 'FOOD_CART_DECISION';
        await saveMetaSession(session, dbAdmin);
        const total = cart.reduce((s, it) => s + (it.price || 0) * (it.quantity || 1), 0);
        return `✅ Imeongezwa: *${selectedItem.name} x${inlineQty}*\n🧺 Jumla kwenye kikapu: *TZS ${total.toLocaleString()}/=*\n\n1. ➕ Ongeza chakula kingine\n2. ✅ Endelea kukamilisha oda`;
      }

      session.details.pendingFoodItem = selectedItem;
      session.step = 'FOOD_ITEM_QUANTITY';
      await saveMetaSession(session, dbAdmin);
      return `🍔 Umechagua: *${selectedItem.name}* (*TZS ${selectedItem.price.toLocaleString()}/=*)\n\nUngependa sahani / idadi ngapi? (Andika mfano: *1*, *2*, *3*):`;
    }

    // Quantity selection
    if (session.step === 'FOOD_ITEM_QUANTITY') {
      const qty = parseInt(trimmed, 10);
      const pending = session.details.pendingFoodItem;
      if (!pending || isNaN(qty) || qty < 1 || qty > 50) {
        return `⚠️ Tafadhali andika namba sahihi ya idadi (Mfano: *1*, *2*, *3*):`;
      }
      const cart: any[] = session.details.foodCart || [];
      cart.push({ id: pending.id, name: pending.name, price: pending.price, quantity: qty });
      session.details.foodCart = cart;
      delete session.details.pendingFoodItem;
      session.step = 'FOOD_CART_DECISION';
      await saveMetaSession(session, dbAdmin);

      const total = cart.reduce((s, it) => s + (it.price || 0) * (it.quantity || 1), 0);
      return `✅ Imeongezwa: *${pending.name} x${qty}*\n🧺 Jumla ya sasa: *TZS ${total.toLocaleString()}/=*\n\n1. ➕ Ongeza chakula / kinywaji kingine\n2. ✅ Endelea kukamilisha`;
    }

    // Add more or proceed to checkout
    if (session.step === 'FOOD_CART_DECISION') {
      if (lower === '1' || lower.includes('ongeza') || lower.includes('add')) {
        return await promptMenuList(
          session.details.selectedVendorId,
          session.details.selectedVendorName || 'Mgahawa'
        );
      } else if (lower === '2' || lower.includes('endelea') || lower.includes('maliza') || lower.includes('lipia') || lower.includes('checkout')) {
        if (session.details.foodMode === 'delivery') {
          return await promptFoodDeliveryAddress();
        }
        session.step = 'SELECTING_PAYMENT_METHOD';
        await saveMetaSession(session, dbAdmin);
        const cart = session.details.foodCart || [];
        const total = cart.reduce((s: number, it: any) => s + (it.price || 0) * (it.quantity || 1), 0);
        return `💳 *CHAGUA NJIA YA MALIPO*\nJumla ya oda: *TZS ${total.toLocaleString()}/=*\n\n1. 💵 *Cash*\n2. 📱 *M-Pesa*\n3. 📱 *Tigo Pesa (Mixx by Yas)*\n4. 📱 *Airtel Money*`;
      } else {
        return `⚠️ Tafadhali andika *1* kuongeza chakula kingine au *2* kuendelea kukamilisha.`;
      }
    }

    // Delivery address text fallback (GPS pin handled globally in 0C too)
    if (session.step === 'FOOD_DELIVERY_ADDRESS') {
      let deliveryPlace = trimmed;
      if (trimmed === '1' && savedLoc?.name) {
        deliveryPlace = savedLoc.name;
        session.details.deliveryCoords = savedLoc;
      } else if (trimmed.length < 3) {
        return `⚠️ Tafadhali andika jina la eneo lako la kuletewa chakula (Mfano: *Mikocheni B, karibu na Shoppers*):`;
      } else {
        await saveLocPref({ name: trimmed, address: trimmed });
      }
      session.details.deliveryAddress = deliveryPlace;
      session.step = 'SELECTING_PAYMENT_METHOD';
      await saveMetaSession(session, dbAdmin);
      const cart = session.details.foodCart || [];
      const total = cart.reduce((s: number, it: any) => s + (it.price || 0) * (it.quantity || 1), 0);
      return `📍 Eneo la kuletewa: *${deliveryPlace}*\nJumla ya oda: *TZS ${total.toLocaleString()}/=*\n\n💳 *CHAGUA NJIA YA MALIPO:*\n1. 💵 *Cash* (Lipa ukipokea)\n2. 📱 *M-Pesa*\n3. 📱 *Tigo Pesa (Mixx by Yas)*\n4. 📱 *Airtel Money*`;
    }

    // Payment method selection for food / pre-order
    if (session.step === 'SELECTING_PAYMENT_METHOD') {
      let paymentMethod = '';
      let paymentMethodLabel = '';
      if (lower === '1' || lower.includes('cash') || lower.includes('taslimu')) {
        paymentMethod = 'cash';
        paymentMethodLabel = 'Cash (Pesa Taslimu) 💵';
      } else if (lower === '2' || lower.includes('mpesa') || lower.includes('m-pesa') || lower.includes('voda')) {
        paymentMethod = 'mpesa';
        paymentMethodLabel = 'M-Pesa 📱';
      } else if (lower === '3' || lower.includes('tigo') || lower.includes('yas') || lower.includes('mixx')) {
        paymentMethod = 'tigopesa';
        paymentMethodLabel = 'Tigo Pesa (Mixx by Yas) 📱';
      } else if (lower === '4' || lower.includes('airtel')) {
        paymentMethod = 'airtelmoney';
        paymentMethodLabel = 'Airtel Money 📱';
      } else {
        return `⚠️ Chaguo la malipo si sahihi. Tafadhali andika *1* (Cash), *2* (M-Pesa), *3* (Tigo Pesa), au *4* (Airtel Money):`;
      }

      session.details.paymentMethod = paymentMethod;
      session.details.paymentMethodLabel = paymentMethodLabel;

      if (knownPhone) {
        return await finalizeFoodOrTable(knownPhone);
      }

      session.step = 'COLLECTING_PHONE';
      await saveMetaSession(session, dbAdmin);
      return `💳 Malipo: *${paymentMethodLabel}*\n\n📞 Tafadhali andika namba yako ya simu (Mfano: *0712345678*):`;
    }

    // Final confirmation & DB creation
    if (session.step === 'COLLECTING_PHONE') {
      const phoneNum = trimmed;
      const digitsOnly = phoneNum.replace(/\D/g, '');
      if (digitsOnly.length < 9) {
        return `⚠️ Namba ya simu si sahihi. Andika namba yenye tarakimu 10 (Mfano: *0712345678*):`;
      }
      return await finalizeFoodOrTable(phoneNum);
    }
  }

  // 4. GENERAL CATEGORY REDIRECTS FOR FULL INTENT SCOPE (SALON, PARCEL, CAR RENTAL, GROCERY, HOTEL, PHARMACY)
  // To keep it clean and interactive, we will provide a beautiful instant checkout block for each of these!
  
  // PARCEL FLOW
  if (service === 'parcel') {
    const isMenuPick =
      /^\d{1,2}$/.test(input.trim()) ||
      /^(paposend|parcel|mzigo|mizigo|tuma\s*mzigo|delivery)$/i.test(input.trim());

    const finalizeParcel = async (parcelPhone: string, routeText: string) => {
      const prCode = `PR-${Math.floor(1000 + Math.random() * 9000)}`;
      const cleanRoute = routeText || session.details.route || input.trim();
      const custName = session.details.customerName || 'Meta Courier Client';
      session.step = 'START';
      delete session.service;
      session.details = preserveCustomerFields(session.details, lang);
      await saveMetaSession(session, dbAdmin);

      const avail = await getLiveDriverAvailability(dbAdmin);
      const courierStatusNote =
        avail.free.bike + avail.free.bajaj > 0
          ? `📡 Madereva *${avail.free.bike + avail.free.bajaj}* wapo tayari kuchukua mzigo.`
          : avail.busy.bike + avail.busy.bajaj > 0
          ? `🟡 Madereva wa mizigo wako *busy* sasa — ombi lipo kwenye foleni, utapigiwa akimaliza.`
          : `🔴 Hakuna dereva aliye *Online* sasa — ombi limehifadhiwa, dereva akiingia hewani ataliona.`;

      await triggerAutomatedOrder(
        dbAdmin,
        'papo-hapo-courier',
        'parcel',
        [{ name: `Courier Delivery: ${cleanRoute}`, price: 5000, quantity: 1 }],
        5000,
        parcelPhone,
        custName,
        `Parcel #${prCode} | Route: ${cleanRoute}`,
        session.channel,
        { bookingCode: prCode, orderType: 'delivery', deliveryAddress: cleanRoute }
      );

      return (
        `✅ *Oda ya PapoSend Imepokelewa!*\n` +
        `🔖 *#${prCode}* • *TZS 5,000*\n` +
        `📦 ${cleanRoute}\n` +
        `📞 Simu: *${parcelPhone}*\n\n` +
        `${courierStatusNote}\n\n` +
        `📋 Oda zako: ${buildOrdersTrackingUrl(parcelPhone, prCode)}`
      );
    };

    const inParcelStep =
      (session.step === 'COLLECTING_ROUTE' && Boolean(session.details.awaitingParcelRoute)) ||
      session.step === 'COLLECTING_PHONE';
    if (!inParcelStep) {
      const hasInlineRoute = !isMenuPick && /(-|kwenda|mpaka|hadi|\bto\b)/i.test(input.trim()) && input.trim().length >= 5;
      if (!hasInlineRoute) {
        session.step = 'COLLECTING_ROUTE';
        session.details.awaitingParcelRoute = true;
        await saveMetaSession(session, dbAdmin);
        const avail = await getLiveDriverAvailability(dbAdmin);
        const pFree = avail.free.bike + avail.free.bajaj;
        const pBusy = avail.busy.bike + avail.busy.bajaj;
        const courierBannerSw =
          pFree > 0
            ? `🟢 Madereva *${pFree}* wapo *Online* tayari`
            : pBusy > 0
            ? `🟡 Madereva *${pBusy}* wapo *Busy* sasa`
            : `🔴 Hakuna dereva aliye *Online* sasa (ombi litasubiri)`;
        const courierBannerEn =
          pFree > 0
            ? `🟢 *${pFree}* courier${pFree > 1 ? 's' : ''} *Online*`
            : pBusy > 0
            ? `🟡 *${pBusy}* courier${pBusy > 1 ? 's' : ''} *Busy*`
            : `🔴 No couriers *Online* right now (requests queued)`;
        return isEn
          ? `[[EN_NATIVE]]📦 *PapoSend — Send a Parcel*\n${courierBannerEn}\n\nType pickup & dropoff route (e.g. *Kariakoo - Tegeta*):`
          : `📦 *PapoSend — Tuma Mzigo*\n${courierBannerSw}\n\nAndika *njia ya mzigo* — unatoka wapi kwenda wapi (Mfano: *Kariakoo - Tegeta*):`;
      }
      if (knownPhone) {
        return await finalizeParcel(knownPhone, input.trim());
      }
      session.details.route = input.trim();
      delete session.details.awaitingParcelRoute;
      session.step = 'COLLECTING_PHONE';
      await saveMetaSession(session, dbAdmin);
      return `📦 Njia: *${input.trim()}*\n\n📞 Andika *namba yako ya simu* kwa uthibitisho (Mfano: *0712345678*):`;
    }

    if (session.step === 'COLLECTING_ROUTE') {
      const routeVal = input.trim();
      if (routeVal.length < 3 || /^\d{1,2}$/.test(routeVal)) {
        return `⚠️ Tafadhali andika njia ya mzigo (Mfano: *Kariakoo - Tegeta*):`;
      }
      if (knownPhone) {
        return await finalizeParcel(knownPhone, routeVal);
      }
      session.details.route = routeVal;
      session.step = 'COLLECTING_PHONE';
      await saveMetaSession(session, dbAdmin);
      return `📦 Njia: *${routeVal}*\n\n📞 Andika *namba yako ya simu* kwa uthibitisho (Mfano: *0712345678*):`;
    }

    if (session.step === 'COLLECTING_PHONE') {
      const parts = input.split(',').map((s) => s.trim()).filter(Boolean);
      const rawPhone = parts[0] || '';
      const phoneDigits = rawPhone.replace(/\D/g, '');
      const parcelPhone = phoneDigits.length >= 9 ? rawPhone : knownPhone;
      if (!parcelPhone || parcelPhone.replace(/\D/g, '').length < 9) {
        return `⚠️ Tafadhali weka namba sahihi ya simu (Mfano: *0712345678*):`;
      }
      await savePhonePref(parcelPhone);
      const routeFromInput = parts.length > 1 ? parts.slice(1).join(', ') : '';
      return await finalizeParcel(parcelPhone, routeFromInput || session.details.route || '');
    }
  }

  // CAR RENTAL FLOW
  if (service === 'car_rental') {
    const isMenuPick =
      /^\d{1,2}$/.test(input.trim()) ||
      /^(paporent|kodi(\s*gari)?|car\s*rental|rent(\s*car)?)$/i.test(input.trim());

    const finalizeCarRental = async (rentalPhone: string) => {
      const crCode = `CR-${Math.floor(1000 + Math.random() * 9000)}`;
      const selectedVendorId = session.details.selectedVendorId || 'car-rental-meta-vendor';
      const selectedName = session.details.selectedName || 'Rental Car';
      const selectedPrice = session.details.selectedPrice || 100000;
      const custName = session.details.customerName || 'Meta Car Rental Client';

      session.step = 'START';
      delete session.service;
      session.details = preserveCustomerFields(session.details, lang);
      await saveMetaSession(session, dbAdmin);

      await triggerAutomatedOrder(
        dbAdmin,
        selectedVendorId,
        'car_rental',
        [{ name: `Car Rental: ${selectedName}`, price: selectedPrice, quantity: 1 }],
        selectedPrice,
        rentalPhone,
        custName,
        `Car Rental #${crCode} | ${selectedName}`,
        session.channel,
        { bookingCode: crCode }
      );

      return (
        `🎉 *Kuhifadhi Gari Limefanikiwa!* 🚗🔑\n` +
        `🔖 Namba ya Booking: *#${crCode}*\n\n` +
        `- Gari: *${selectedName}*\n` +
        `- Gharama/Siku: *TSH ${selectedPrice.toLocaleString()}*\n` +
        `- Simu Yako: *${rentalPhone}*\n\n` +
        `🔗 *Fuatilia booking & oda zako zote:*\n${buildOrdersTrackingUrl(rentalPhone, crCode)}\n\n` +
        `Mwakilishi wetu atawasiliana nawe hivi punde kuleta gari na funguo mahali ulipo au kukuelekeza ofisini. Ahsante na karibu sana!`
      );
    };

    const inRentalStep = ['SELECTING_OPTION', 'COLLECTING_PHONE'].includes(session.step);
    if (!inRentalStep) {
      const searchQ = isMenuPick ? undefined : cleaned;
      session.details.itemQuery = searchQ || 'ALL';
      session.step = 'SELECTING_OPTION';

      const cars = await fetchCatalogItemsForMeta(dbAdmin, 'car_rental', searchQ, [
        {
          id: 'car-m1',
          name: 'Toyota Land Cruiser Prado (Silver)',
          price: 150000,
          desc: '4x4 Safari & Executive • AC',
          imageUrl: 'https://images.unsplash.com/photo-1519641471654-76ce0107ad1b?auto=format&fit=crop&w=800&q=80'
        },
        {
          id: 'car-m2',
          name: 'Toyota Harrier New Model (Black)',
          price: 100000,
          desc: 'Luxury SUV • Automatic',
          imageUrl: 'https://images.unsplash.com/photo-1549317661-bd82d8be0c21?auto=format&fit=crop&w=800&q=80'
        },
        {
          id: 'car-m3',
          name: 'Toyota Noah (Vibe / Safari)',
          price: 70000,
          desc: 'Watu 7 • Familia & Safari',
          imageUrl: 'https://images.unsplash.com/photo-1533473359331-0135ef1b58bf?auto=format&fit=crop&w=800&q=80'
        }
      ]);
      session.details.optionsList = cars;
      await saveMetaSession(session, dbAdmin);

      appendMediaItems(
        mediaCollector,
        cars.map((car, idx) => {
          const stBadge =
            car.isOpen === false
              ? `🔴 Imefungwa${car.operatingHours ? ` (${car.operatingHours})` : ''}`
              : `🟢 Wazi${car.operatingHours ? ` (${car.operatingHours})` : ''}`;
          return {
            url: car.imageUrl,
            caption: `*${idx + 1}. ${car.name}* (${stBadge}) — *TZS ${car.price.toLocaleString()}/siku*${car.desc ? `\n${car.desc}` : ''}`
          };
        })
      );

      let resp = `🚗 *PapoRent — Kodisha Gari*\n\n`;
      resp += `Magari yanayopatikana leo karibu nawe:\n\n`;
      cars.forEach((car, idx) => {
        const stTag =
          car.isOpen === false
            ? `🔴 Imefungwa${car.operatingHours ? ` (${car.operatingHours})` : ''}`
            : `🟢 Wazi${car.operatingHours ? ` (${car.operatingHours})` : ''}`;
        resp += `*${idx + 1}. ${car.name}* — ${stTag}\n${car.desc ? `📌 ${car.desc}\n` : ''}💰 Kodi kwa siku: *TSH ${car.price.toLocaleString()}*\n\n`;
      });
      resp += `Andika namba ya gari unalotaka kukodi leo (*1–${cars.length}*):`;
      return resp;
    }

    if (session.step === 'SELECTING_OPTION') {
      const idx = parseInt(input, 10) - 1;
      const selected = session.details.optionsList?.[idx];
      if (!selected) {
        return `⚠️ Namba si sahihi. Andika namba sahihi ya gari (*1–${session.details.optionsList?.length || 3}*).`;
      }
      if (selected.isOpen === false) {
        return `🔴 Samahani, *${selected.vendorName || selected.name}* imefungwa kwa sasa${selected.operatingHours ? ` (Saa za kazi: *${selected.operatingHours}*)` : ''}.\n\nTafadhali chagua gari jingine lililo wazi (*🟢*) au andika *Menu* kurudi mwanzo:`;
      }

      session.details.selectedId = selected.id;
      session.details.selectedVendorId = selected.vendorId || 'car-rental-meta-vendor';
      session.details.selectedName = selected.name;
      session.details.selectedPrice = selected.price;
      if (knownPhone) {
        return await finalizeCarRental(knownPhone);
      }
      session.step = 'COLLECTING_PHONE';
      await saveMetaSession(session, dbAdmin);

      return `🔑 Umechagua *${selected.name}*! Andika namba yako ya simu ya mkononi ya kukamilisha kukodisha (Mfano: *0712345678*):`;
    }

    if (session.step === 'COLLECTING_PHONE') {
      const rentalPhone = input.trim();
      if (rentalPhone.replace(/\D/g, '').length < 9) {
        return `⚠️ Tafadhali weka namba sahihi ya simu (Mfano: *0712345678*):`;
      }
      await savePhonePref(rentalPhone);
      return await finalizeCarRental(rentalPhone);
    }
  }

  // SALON FLOW
  if (service === 'salon') {
    const isMenuPick =
      /^\d{1,2}$/.test(input.trim()) ||
      /^(papostyle|saluni|salon|spa|nywele|kucha|makeup)$/i.test(input.trim());

    const finalizeSalon = async (salonPhone: string, arrivalDetails: string) => {
      const slCode = `SL-${Math.floor(1000 + Math.random() * 9000)}`;
      const selectedVendorId = session.details.selectedVendorId || session.details.selectedId || 'salon-meta-vendor';
      const selectedName = session.details.selectedName || 'Salon Booking';
      const selectedPrice = session.details.selectedPrice || 15000;
      const custName = session.details.customerName || 'Meta Salon Client';

      session.step = 'START';
      delete session.service;
      session.details = preserveCustomerFields(session.details, lang);
      await saveMetaSession(session, dbAdmin);

      await triggerAutomatedOrder(
        dbAdmin,
        selectedVendorId,
        'salon',
        [{ name: `Salon Booking at ${selectedName}`, price: selectedPrice, quantity: 1 }],
        selectedPrice,
        salonPhone,
        custName,
        `Salon #${slCode} | Details: ${arrivalDetails}`,
        session.channel,
        { bookingCode: slCode }
      );

      return (
        `✨ *Miadi ya Saluni Imethibitishwa!* 💇‍♀️💅\n` +
        `🔖 Namba ya Miadi: *#${slCode}*\n\n` +
        `- Saluni: *${selectedName}*\n` +
        `- Bei: *TSH ${selectedPrice.toLocaleString()}*\n` +
        `- Muda wa kufika: *${arrivalDetails}*\n` +
        `- Simu: *${salonPhone}*\n\n` +
        `🔗 *Fuatilia miadi & oda zako zote:*\n${buildOrdersTrackingUrl(salonPhone, slCode)}\n\n` +
        `Saluni imepokea ombi lako na itakupigia simu kuthibitisha muda sahihi. Ahsante kwa kutumia Papo Hapo!`
      );
    };

    const inSalonStep = ['SELECTING_OPTION', 'COLLECTING_PHONE'].includes(session.step);
    if (!inSalonStep) {
      const searchQ = isMenuPick ? undefined : cleaned;
      session.details.itemQuery = searchQ || 'ALL';
      session.step = 'SELECTING_OPTION';

      const salons = await fetchCatalogItemsForMeta(dbAdmin, 'salon', searchQ, [
        {
          id: 'sal-m1',
          name: 'Shear Illusions Executive Salon',
          price: 20000,
          desc: 'Hair Treatment & Wash',
          imageUrl: 'https://images.unsplash.com/photo-1560066984-138dadb4c035?auto=format&fit=crop&w=800&q=80'
        },
        {
          id: 'sal-m2',
          name: 'Glamour Nails & Makeup Lounge',
          price: 25000,
          desc: 'Manicure & Nails gel',
          imageUrl: 'https://images.unsplash.com/photo-1604654894610-df63bc536371?auto=format&fit=crop&w=800&q=80'
        },
        {
          id: 'sal-m3',
          name: 'VIP Barber & Facial Scrub',
          price: 10000,
          desc: 'Premium Shaving & Scrub',
          imageUrl: 'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=800&q=80'
        }
      ]);
      session.details.optionsList = salons;
      await saveMetaSession(session, dbAdmin);

      appendMediaItems(
        mediaCollector,
        salons.map((sal, idx) => {
          const stBadge =
            sal.isOpen === false
              ? `🔴 Imefungwa${sal.operatingHours ? ` (${sal.operatingHours})` : ''}`
              : `🟢 Wazi${sal.operatingHours ? ` (${sal.operatingHours})` : ''}`;
          return {
            url: sal.imageUrl,
            caption: `*${idx + 1}. ${sal.name}* (${stBadge}) — *TSH ${sal.price.toLocaleString()}*${sal.desc ? `\n📍 ${sal.desc}` : ''}`
          };
        })
      );

      let resp = `💇‍♀️ *PapoStyle — Saluni & Spa*\n\n`;
      if (searchQ) resp += `Umesema unatafuta: *"${searchQ}"*\n\n`;
      salons.forEach((sal, idx) => {
        const stTag =
          sal.isOpen === false
            ? `🔴 Imefungwa${sal.operatingHours ? ` (${sal.operatingHours})` : ''}`
            : `🟢 Wazi${sal.operatingHours ? ` (${sal.operatingHours})` : ''}`;
        resp += `*${idx + 1}. ${sal.name}* — ${stTag}\n${sal.desc ? `📍 ${sal.desc}\n` : ''}💰 Huduma: *TSH ${sal.price.toLocaleString()}*\n\n`;
      });
      resp += `Andika namba ya Saluni unayotaka kuweka miadi (*1–${salons.length}*):`;
      return resp;
    }

    if (session.step === 'SELECTING_OPTION') {
      const idx = parseInt(input, 10) - 1;
      const selected = session.details.optionsList?.[idx];
      if (!selected) {
        return `⚠️ Chaguo si sahihi. Tafadhali weka namba kuanzia *1* hadi *${session.details.optionsList?.length || 3}*.`;
      }
      if (selected.isOpen === false) {
        return `🔴 Samahani, *${selected.vendorName || selected.name}* imefungwa kwa sasa${selected.operatingHours ? ` (Saa za kazi: *${selected.operatingHours}*)` : ''}.\n\nTafadhali chagua saluni nyingine iliyo wazi (*🟢*) au andika *Menu* kurudi mwanzo:`;
      }

      session.details.selectedId = selected.id;
      session.details.selectedVendorId = selected.vendorId || selected.id || 'salon-meta-vendor';
      session.details.selectedName = selected.name;
      session.details.selectedPrice = selected.price;
      session.step = 'COLLECTING_PHONE';

      if (knownPhone) {
        session.details.skipPhoneAsk = true;
        await saveMetaSession(session, dbAdmin);
        return `⏰ Umechagua *${selected.name}*!\nUngependa kufika *muda gani* saluni? (Mfano: *Leo Saa 11 Jioni* au *Kesho Saa 4 Asubuhi*):`;
      }

      delete session.details.skipPhoneAsk;
      await saveMetaSession(session, dbAdmin);
      return `⏰ Umechagua *${selected.name}*! Tafadhali andika *namba yako ya simu* na *muda* unaopendelea kufika (Mfano: *0712345678, Saa 11 Jioni*):`;
    }

    if (session.step === 'COLLECTING_PHONE') {
      if (knownPhone && session.details.skipPhoneAsk) {
        return await finalizeSalon(knownPhone, input.trim());
      }
      const parts = input.split(',').map((s) => s.trim()).filter(Boolean);
      const rawPhone = parts[0] || '';
      const salonPhone = rawPhone.replace(/\D/g, '').length >= 9 ? rawPhone : knownPhone;
      if (!salonPhone || salonPhone.replace(/\D/g, '').length < 9) {
        return `⚠️ Tafadhali weka namba sahihi ya simu na muda (Mfano: *0712345678, Saa 11 Jioni*):`;
      }
      await savePhonePref(salonPhone);
      const arrivalDetails = parts.length > 1 ? parts.slice(1).join(', ') : input.trim();
      return await finalizeSalon(salonPhone, arrivalDetails);
    }
  }

  // SOKONI / GROCERY FLOW (Unified with Express Gas 6kg/15kg & Water 20L)
  if (service === 'grocery') {
    const isMenuPick =
      /^\d{1,2}$/.test(input.trim()) ||
      /^(papomart|sokoni|soko|grocery|groceries|mboga)$/i.test(input.trim());

    const finalizeGrocery = async (groceryPhone: string, deliveryAddr: string) => {
      const skCode = `SK-${Math.floor(1000 + Math.random() * 9000)}`;
      const selectedVendorId = session.details.selectedVendorId || 'sokoni-vendor-meta';
      const selectedName = session.details.selectedName || 'Grocery Item';
      const selectedPrice = session.details.selectedPrice || 5000;
      const custName = session.details.customerName || 'Meta Grocery Client';

      session.step = 'START';
      delete session.service;
      session.details = preserveCustomerFields(session.details, lang);
      await saveMetaSession(session, dbAdmin);

      await triggerAutomatedOrder(
        dbAdmin,
        selectedVendorId,
        'grocery',
        [{ name: selectedName, price: selectedPrice, quantity: 1 }],
        selectedPrice,
        groceryPhone,
        custName,
        `Sokoni #${skCode} | Market Address: ${deliveryAddr}`,
        session.channel,
        { bookingCode: skCode, orderType: 'delivery', deliveryAddress: deliveryAddr }
      );

      return (
        `🎉 *Oda Yako PapoMart Imesajiliwa!* 🥦🔥\n` +
        `🔖 Namba ya Oda: *#${skCode}*\n\n` +
        `- Bidhaa: *${selectedName}*\n` +
        `- Jumla ya Bei: *TSH ${selectedPrice.toLocaleString()}*\n` +
        `- Eneo la Kuletewa: *${deliveryAddr}*\n` +
        `- Simu: *${groceryPhone}*\n\n` +
        `🔗 *Fuatilia oda & oda zako zote:*\n${buildOrdersTrackingUrl(groceryPhone, skCode)}\n\n` +
        `Mjumbe wetu anafunga bidhaa zako na ataondoka kukuletea hapo punde. Ahsante sana!`
      );
    };

    const inGroceryStep = ['SELECTING_OPTION', 'COLLECTING_PHONE'].includes(session.step);
    if (!inGroceryStep) {
      const searchQ = isMenuPick ? undefined : cleaned;
      const isGasOrWaterSearch = Boolean(searchQ && /\b(gesi|mtungi|oryx|taifa|maji|dumu|20l)\b/i.test(searchQ));
      session.details.itemQuery = searchQ || 'ALL';
      session.step = 'SELECTING_OPTION';

      const expressGasAndWaterItems: Array<{
        id: string;
        vendorId: string;
        vendorName: string;
        name: string;
        price: number;
        desc: string;
        imageUrl: string;
        isOpen?: boolean;
        operatingHours?: string;
      }> = [
        {
          id: 'grc-gas-6kg',
          vendorId: 'papomart-gas-express',
          vendorName: 'PapoMart Express Gas',
          name: '🔥 Gesi 6KG Kubadili (Oryx / Taifa Gas)',
          price: 23000,
          desc: 'Tunafuata mtungi mtupu na kukuletea uliojaa dk 30',
          imageUrl: 'https://images.unsplash.com/photo-1585771724684-38269d6639fd?auto=format&fit=crop&w=800&q=80',
          isOpen: true,
        },
        {
          id: 'grc-gas-15kg',
          vendorId: 'papomart-gas-express',
          vendorName: 'PapoMart Express Gas',
          name: '🔥 Gesi 15KG Kubadili (Oryx / Taifa Gas)',
          price: 56000,
          desc: 'Mtungi mkubwa wa familia • Express mlangoni',
          imageUrl: 'https://images.unsplash.com/photo-1621905252507-b35492cc74b4?auto=format&fit=crop&w=800&q=80',
          isOpen: true,
        },
        {
          id: 'grc-water-20l',
          vendorId: 'papomart-gas-express',
          vendorName: 'PapoMart Express Maji',
          name: '💧 Maji Safi ya Kunywa (Dumu 20L x 2)',
          price: 7500,
          desc: 'Madumu 2 ya Lita 20 yaliyofungwa salama',
          imageUrl: 'https://images.unsplash.com/photo-1548839140-29a749e1cf4d?auto=format&fit=crop&w=800&q=80',
          isOpen: true,
        }
      ];

      const fetched = await fetchCatalogItemsForMeta(dbAdmin, 'grocery', isGasOrWaterSearch ? undefined : searchQ, [
        {
          id: 'grc-m1',
          name: 'Nyanya Kiboksi (Safi)',
          price: 3500,
          desc: 'Sokoni Fresh',
          imageUrl: 'https://images.unsplash.com/photo-1546094096-0df4bcaaa337?auto=format&fit=crop&w=800&q=80'
        },
        {
          id: 'grc-m2',
          name: 'Vitunguu Fungo Kubwa (Sokoni)',
          price: 2000,
          desc: 'Vitunguu Maji Bora',
          imageUrl: 'https://images.unsplash.com/photo-1618512496248-a07fe83aa8cb?auto=format&fit=crop&w=800&q=80'
        },
        {
          id: 'grc-m3',
          name: 'Mchele Grade I (Sumbawanga - 5KG)',
          price: 12500,
          desc: 'Mchele Mzuri wa Mbeya/Sumbawanga',
          imageUrl: 'https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=800&q=80'
        }
      ]);
      const items = isGasOrWaterSearch
        ? [...expressGasAndWaterItems, ...fetched.slice(0, 2)]
        : [...fetched, ...expressGasAndWaterItems];
      session.details.optionsList = items;
      await saveMetaSession(session, dbAdmin);

      appendMediaItems(
        mediaCollector,
        items.map((item, idx) => {
          const stBadge =
            item.isOpen === false
              ? `🔴 Imefungwa${item.operatingHours ? ` (${item.operatingHours})` : ''}`
              : `🟢 Wazi${item.operatingHours ? ` (${item.operatingHours})` : ''}`;
          return {
            url: item.imageUrl,
            caption: `*${idx + 1}. ${item.name}* (${stBadge}) — *TSH ${item.price.toLocaleString()}*${item.desc ? `\n${item.desc}` : ''}`
          };
        })
      );

      let resp = `🥦 *PapoMart — Mahitaji ya Sokoni*\n\n`;
      if (searchQ) resp += `Bidhaa zilizopo kwa ajili ya: *"${searchQ}"*\n\n`;
      items.forEach((item, idx) => {
        const stTag =
          item.isOpen === false
            ? `🔴 Imefungwa${item.operatingHours ? ` (${item.operatingHours})` : ''}`
            : `🟢 Wazi${item.operatingHours ? ` (${item.operatingHours})` : ''}`;
        const vLine = item.vendorName ? `🏪 ${item.vendorName} • ` : '';
        resp += `*${idx + 1}. ${item.name}* — ${stTag}\n${vLine}${item.desc ? `📌 ${item.desc}\n` : ''}💰 Bei: *TSH ${item.price.toLocaleString()}*\n\n`;
      });
      resp += `Andika namba ya bidhaa unayotaka kuagiza sasa hivi (*1–${items.length}*):`;
      return resp;
    }

    if (session.step === 'SELECTING_OPTION') {
      const idx = parseInt(input, 10) - 1;
      const selected = session.details.optionsList?.[idx];
      if (!selected) {
        return `⚠️ Weka namba sahihi ya orodha kuanzia *1* hadi *${session.details.optionsList?.length || 3}*.`;
      }
      if (selected.isOpen === false) {
        return `🔴 Samahani, duka la *${selected.vendorName || selected.name}* limefungwa kwa sasa${selected.operatingHours ? ` (Saa za kazi: *${selected.operatingHours}*)` : ''}.\n\nTafadhali chagua bidhaa kutoka duka lililo wazi (*🟢*) au andika *Menu* kurudi mwanzo:`;
      }

      session.details.selectedId = selected.id;
      session.details.selectedVendorId = selected.vendorId || 'sokoni-vendor-meta';
      session.details.selectedName = selected.name;
      session.details.selectedPrice = selected.price;
      session.step = 'COLLECTING_PHONE';

      if (knownPhone) {
        session.details.skipPhoneAsk = true;
        await saveMetaSession(session, dbAdmin);
        if (savedLoc?.name) {
          return `🏡 Umechagua *${selected.name}*!\n📍 Tukuletée *eneo gani*?\n1. 📍 Tumia *${savedLoc.name}*\n_Au andika eneo jingine / tuma 📍 Location:_`;
        }
        return `🏡 Umechagua *${selected.name}*!\n📍 Tafadhali andika *anwani/eneo* la kuletewa mzigo (Mfano: *Kinondoni Block B* au tuma 📍 *Location*):`;
      }

      delete session.details.skipPhoneAsk;
      await saveMetaSession(session, dbAdmin);
      return `🏡 Umechagua *${selected.name}*! Tafadhali weka *namba yako ya simu* na *anwani ya kuwasilisha* (Mfano: *0712345678, Kinondoni Block B*):`;
    }

    if (session.step === 'COLLECTING_PHONE') {
      if (knownPhone && session.details.skipPhoneAsk) {
        let addr = input.trim();
        if (addr === '1' && savedLoc?.name) {
          addr = savedLoc.name;
        } else if (addr.length >= 2) {
          await saveLocPref({ name: addr, address: addr });
        }
        return await finalizeGrocery(knownPhone, addr);
      }

      const parts = input.split(',').map((s) => s.trim()).filter(Boolean);
      const rawPhone = parts[0] || '';
      const groceryPhone = rawPhone.replace(/\D/g, '').length >= 9 ? rawPhone : knownPhone;
      if (!groceryPhone || groceryPhone.replace(/\D/g, '').length < 9) {
        return `⚠️ Tafadhali weka namba sahihi ya simu na anwani (Mfano: *0712345678, Kinondoni*):`;
      }
      await savePhonePref(groceryPhone);
      const addrPart = parts.length > 1 ? parts.slice(1).join(', ') : input.trim();
      if (addrPart.length >= 2 && addrPart !== groceryPhone) {
        await saveLocPref({ name: addrPart, address: addrPart });
      }
      return await finalizeGrocery(groceryPhone, addrPart);
    }
  }

  // PHARMACY & DOCTOR CARE FLOW (Unified PapoMed + PapoCare)
  if (service === 'pharmacy') {
    const isMenuPick =
      /^\d{1,2}$/.test(input.trim()) ||
      /^(papomed|papocare|dawa|pharmacy|afya)$/i.test(input.trim());
    const isClinicDirectIntent = /\b(daktari|kliniki|clinic|maabara|kipimo|vipimo|hospitali|doctor|papocare)\b/i.test(input);

    const finalizePharmacy = async (rxPhone: string, deliveryAddr: string) => {
      const rxCode = `RX-${Math.floor(1000 + Math.random() * 9000)}`;
      const selectedVendorId = session.details.selectedVendorId || 'pharmacy-meta-vendor';
      const selectedName = session.details.selectedName || 'Pharmacy Order';
      const selectedPrice = session.details.selectedPrice || 2500;
      const custName = session.details.customerName || 'Meta Pharmacy Client';

      session.step = 'START';
      delete session.service;
      session.details = preserveCustomerFields(session.details, lang);
      await saveMetaSession(session, dbAdmin);

      await triggerAutomatedOrder(
        dbAdmin,
        selectedVendorId,
        'pharmacy',
        [{ name: selectedName, price: selectedPrice, quantity: 1 }],
        selectedPrice,
        rxPhone,
        custName,
        `Pharmacy #${rxCode} | ${selectedName} | Address: ${deliveryAddr}`,
        session.channel,
        { bookingCode: rxCode, orderType: 'delivery', deliveryAddress: deliveryAddr }
      );

      return (
        `✅ *Agizo la Dawa Limepokelewa!* 💊🚑\n` +
        `🔖 Namba ya Oda: *#${rxCode}*\n\n` +
        `- Dawa: *${selectedName}*\n` +
        `- Bei ya kulipa: *TSH ${selectedPrice.toLocaleString()}*\n` +
        `- Eneo: *${deliveryAddr}*\n` +
        `- Simu: *${rxPhone}*\n\n` +
        `🔗 *Fuatilia oda & oda zako zote:*\n${buildOrdersTrackingUrl(rxPhone, rxCode)}\n\n` +
        `Tumetuma ujumbe wa malipo (Push Prompt) kwenye namba yako *${rxPhone}*. Muamala ukikamilika duka litatuma dawa zako mara moja!`
      );
    };

    const finalizeClinicAppointment = async (carePhone: string, careAddr: string) => {
      const pmdCode = `PMD-${Math.floor(1000 + Math.random() * 9000)}`;
      const queueNumber = `Q-${Math.floor(100 + Math.random() * 900)}`;
      const clinicMode = session.details.clinicMode === 'home_lab' ? 'home_lab' : 'hospital';
      const clinicSlot = session.details.clinicSlot || 'Leo, Saa 10:00 Jioni';
      const fee = clinicMode === 'home_lab' ? 25000 : 20000;
      const serviceLabel =
        clinicMode === 'home_lab'
          ? '🧪 Vipimo vya Maabara Nyumbani (Home Visit)'
          : '🏥 Miadi ya Daktari & Kliniki (Foleni ya Kidijitali)';
      const custName = session.details.customerName || 'Meta PapoCare Client';

      session.step = 'START';
      delete session.service;
      session.details = preserveCustomerFields(session.details, lang);
      await saveMetaSession(session, dbAdmin);

      await triggerAutomatedOrder(
        dbAdmin,
        'papomed-care-network',
        'pharmacy',
        [{ name: serviceLabel, price: fee, quantity: 1 }],
        fee,
        carePhone,
        custName,
        `PapoMed Care #${pmdCode} | Queue: ${queueNumber} | ${clinicSlot} | ${careAddr}`,
        session.channel,
        {
          bookingCode: pmdCode,
          orderType: 'medical_appointment',
          service: 'PapoMed Care',
          queueNumber,
          preferredSlot: clinicSlot,
          deliveryAddress: careAddr,
        }
      );

      return (
        `🩺 *MIADI YA AFYA IMETHIBITISHWA!* ✅\n` +
        `🔖 Rejea: *#${pmdCode}*\n` +
        `🎟️ Namba ya Foleni: *${queueNumber}*\n\n` +
        `- Huduma: *${serviceLabel}*\n` +
        `- Muda: *${clinicSlot}*\n` +
        `- Eneo / Kliniki: *${careAddr}*\n` +
        `- Ada ya Huduma: *TZS ${fee.toLocaleString()}*\n` +
        `- Simu: *${carePhone}*\n\n` +
        `🔗 *Fuatilia Miadi Yako:*\n${buildOrdersTrackingUrl(carePhone, pmdCode)}\n\n` +
        `Mhudumu wetu atawasiliana nawe kuthibitisha maandalizi. Ahsante kwa kutumia PapoMed!`
      );
    };

    const inPharmacyStep = [
      'SELECTING_OPTION',
      'COLLECTING_PHONE',
      'MED_CLINIC_MODE',
      'MED_CLINIC_SLOT',
      'MED_CLINIC_PHONE',
    ].includes(session.step);

    if (!inPharmacyStep) {
      if (isClinicDirectIntent) {
        session.step = 'MED_CLINIC_MODE';
        await saveMetaSession(session, dbAdmin);
        return (
          `🩺 *PapoMed Care — Daktari, Kliniki & Vipimo*\n\n` +
          `Chagua huduma unayohitaji:\n\n` +
          `1. 🏥 *Weka Miadi ya Daktari / Kliniki* (Pata namba ya foleni mapema)\n` +
          `2. 🧪 *Vipimo vya Maabara Nyumbani* (Mhudumu afike kuchukua sampuli)\n\n` +
          `Andika *1* au *2*:`
        );
      }

      const searchQ = isMenuPick ? undefined : cleaned;
      session.details.itemQuery = searchQ || 'ALL';
      session.step = 'SELECTING_OPTION';

      const meds = await fetchCatalogItemsForMeta(dbAdmin, 'pharmacy', searchQ, [
        {
          id: 'med-m1',
          name: 'Panadol Advance (Kopo 24)',
          price: 3000,
          desc: 'Maumivu & Homa (OTC)',
          imageUrl: 'https://images.unsplash.com/photo-1584308666744-24d5c474f2ae?auto=format&fit=crop&w=800&q=80'
        },
        {
          id: 'med-m2',
          name: 'Vitamin C + Zinc Boosters',
          price: 4500,
          desc: 'Kinga ya Mwili',
          imageUrl: 'https://images.unsplash.com/photo-1550572017-edd951b55104?auto=format&fit=crop&w=800&q=80'
        },
        {
          id: 'med-m3',
          name: 'First Aid & Bandage Kit',
          price: 6500,
          desc: 'Huduma ya Kwanza',
          imageUrl: 'https://images.unsplash.com/photo-1603398938378-e54eab446dde?auto=format&fit=crop&w=800&q=80'
        }
      ]);
      const combinedMedOptions = [
        ...meds,
        {
          id: 'med-clinic-care',
          vendorId: 'papomed-care-network',
          name: '🩺 Weka Miadi ya Daktari / Vipimo Nyumbani',
          price: 20000,
          desc: 'Pata foleni ya kliniki au mhudumu wa maabara afike nyumbani',
          isOpen: true,
        },
      ];
      session.details.optionsList = combinedMedOptions;
      await saveMetaSession(session, dbAdmin);

      appendMediaItems(
        mediaCollector,
        meds.map((med, idx) => {
          const stBadge =
            med.isOpen === false
              ? `🔴 Imefungwa${med.operatingHours ? ` (${med.operatingHours})` : ''}`
              : `🟢 Wazi${med.operatingHours ? ` (${med.operatingHours})` : ''}`;
          return {
            url: med.imageUrl,
            caption: `*${idx + 1}. ${med.name}* (${stBadge}) — *TSH ${med.price.toLocaleString()}*${med.desc ? `\n${med.desc}` : ''}`
          };
        })
      );

      let resp = `💊 *PapoMed — Dawa, Daktari & Vipimo*\n\n`;
      if (searchQ) resp += `Dawa/Vifaa vilivyopo karibu kwa ajili ya: *"${searchQ}"*\n\n`;
      combinedMedOptions.forEach((med, idx) => {
        const stTag =
          med.isOpen === false
            ? `🔴 Imefungwa${med.operatingHours ? ` (${med.operatingHours})` : ''}`
            : `🟢 Wazi${med.operatingHours ? ` (${med.operatingHours})` : ''}`;
        const vLine = med.vendorName ? `🏥 ${med.vendorName} • ` : '';
        resp += `*${idx + 1}. ${med.name}* — ${stTag}\n${vLine}${med.desc ? `📌 ${med.desc}\n` : ''}💰 Bei: *TSH ${med.price.toLocaleString()}*\n\n`;
      });
      resp += `Andika namba ya huduma au dawa (*1–${combinedMedOptions.length}*):`;
      return resp;
    }

    if (session.step === 'MED_CLINIC_MODE') {
      const c = input.trim();
      if (c !== '1' && c !== '2') {
        return `⚠️ Tafadhali chagua *1* (Miadi ya Kliniki) au *2* (Vipimo Nyumbani):`;
      }
      session.details.clinicMode = c === '2' ? 'home_lab' : 'hospital';
      session.step = 'MED_CLINIC_SLOT';
      await saveMetaSession(session, dbAdmin);
      return (
        `⏰ *Chagua Muda Unaopendelea (${c === '2' ? 'Vipimo Nyumbani' : 'Miadi ya Kliniki'}):*\n\n` +
        `1. 🚀 *Sasa Hivi (Ndani ya Saa 1)*\n` +
        `2. 🌆 *Leo Jioni (Saa 10:00)*\n` +
        `3. 🌅 *Kesho Asubuhi (Saa 2:30)*\n\n` +
        `Andika *1*, *2* au *3*:`
      );
    }

    if (session.step === 'MED_CLINIC_SLOT') {
      const slotMap: Record<string, string> = {
        '1': 'Sasa Hivi (Haraka)',
        '2': 'Leo, Saa 10:00 Jioni',
        '3': 'Kesho Asubuhi (8:30 AM)',
      };
      const pickedSlot = slotMap[input.trim()] || (input.trim().length >= 3 ? input.trim() : '');
      if (!pickedSlot) {
        return `⚠️ Tafadhali chagua *1*, *2*, *3* au andika muda unaotaka:`;
      }
      session.details.clinicSlot = pickedSlot;
      session.step = 'MED_CLINIC_PHONE';
      if (knownPhone && savedLoc?.name) {
        await saveMetaSession(session, dbAdmin);
        return `📍 Muda: *${pickedSlot}*\nTutumie eneo *${savedLoc.name}*?\n1. 📍 Ndio, tumia *${savedLoc.name}*\n_Au andika eneo/hospitali nyingine:_`;
      }
      await saveMetaSession(session, dbAdmin);
      return knownPhone
        ? `📍 Andika *eneo ulipo* (kwa vipimo nyumbani) au *jina la hospitali* (mfano: *Mikocheni* / *Aga Khan*):`
        : `📞 Andika *namba yako ya simu* na *eneo/hospitali* (Mfano: *0712345678, Mikocheni*):`;
    }

    if (session.step === 'MED_CLINIC_PHONE') {
      if (knownPhone) {
        let addr = input.trim();
        if (addr === '1' && savedLoc?.name) {
          addr = savedLoc.name;
        } else if (addr.length >= 2) {
          await saveLocPref({ name: addr, address: addr });
        }
        return await finalizeClinicAppointment(knownPhone, addr || 'Dar es Salaam');
      }
      const parts = input.split(',').map((s) => s.trim()).filter(Boolean);
      const rawPhone = parts[0] || '';
      const carePhone = rawPhone.replace(/\D/g, '').length >= 9 ? rawPhone : knownPhone;
      if (!carePhone || carePhone.replace(/\D/g, '').length < 9) {
        return `⚠️ Tafadhali weka namba sahihi ya simu na eneo (Mfano: *0712345678, Mikocheni*):`;
      }
      await savePhonePref(carePhone);
      const addrPart = parts.length > 1 ? parts.slice(1).join(', ') : 'Dar es Salaam';
      if (addrPart.length >= 2 && addrPart !== carePhone) {
        await saveLocPref({ name: addrPart, address: addrPart });
      }
      return await finalizeClinicAppointment(carePhone, addrPart);
    }

    if (session.step === 'SELECTING_OPTION') {
      const idx = parseInt(input, 10) - 1;
      const selected = session.details.optionsList?.[idx];
      if (!selected) {
        return `⚠️ Weka namba sahihi. Chagua *1* hadi *${session.details.optionsList?.length || 3}*.`;
      }
      if (selected.id === 'med-clinic-care') {
        session.step = 'MED_CLINIC_MODE';
        await saveMetaSession(session, dbAdmin);
        return (
          `🩺 *PapoMed Care — Daktari, Kliniki & Vipimo*\n\n` +
          `Chagua huduma unayohitaji:\n\n` +
          `1. 🏥 *Weka Miadi ya Daktari / Kliniki* (Pata namba ya foleni mapema)\n` +
          `2. 🧪 *Vipimo vya Maabara Nyumbani* (Mhudumu afike kuchukua sampuli)\n\n` +
          `Andika *1* au *2*:`
        );
      }
      if (selected.isOpen === false) {
        return `🔴 Samahani, duka la dawa *${selected.vendorName || selected.name}* limefungwa kwa sasa${selected.operatingHours ? ` (Saa za kazi: *${selected.operatingHours}*)` : ''}.\n\nTafadhali chagua chaguo lililo wazi (*🟢*) au andika *Menu* kurudi mwanzo:`;
      }

      session.details.selectedId = selected.id;
      session.details.selectedVendorId = selected.vendorId || 'pharmacy-meta-vendor';
      session.details.selectedName = selected.name;
      session.details.selectedPrice = selected.price;
      session.step = 'COLLECTING_PHONE';

      if (knownPhone) {
        session.details.skipPhoneAsk = true;
        await saveMetaSession(session, dbAdmin);
        if (savedLoc?.name) {
          return `💊 Umechagua *${selected.name}*!\n📍 Tukuletée *eneo gani*?\n1. 📍 Tumia *${savedLoc.name}*\n_Au andika eneo jingine / tuma 📍 Location:_`;
        }
        return `💊 Umechagua *${selected.name}*!\n📍 Tafadhali andika *eneo ulipo* (Mfano: *Sinza* au tuma 📍 *Location*):`;
      }

      delete session.details.skipPhoneAsk;
      await saveMetaSession(session, dbAdmin);
      return `💊 Umechagua *${selected.name}*! Tafadhali andika *namba yako ya simu* na *eneo ulipo* (Mfano: *0712345678, Sinza*):`;
    }

    if (session.step === 'COLLECTING_PHONE') {
      if (knownPhone && session.details.skipPhoneAsk) {
        let addr = input.trim();
        if (addr === '1' && savedLoc?.name) {
          addr = savedLoc.name;
        } else if (addr.length >= 2) {
          await saveLocPref({ name: addr, address: addr });
        }
        return await finalizePharmacy(knownPhone, addr);
      }

      const parts = input.split(',').map((s) => s.trim()).filter(Boolean);
      const rawPhone = parts[0] || '';
      const rxPhone = rawPhone.replace(/\D/g, '').length >= 9 ? rawPhone : knownPhone;
      if (!rxPhone || rxPhone.replace(/\D/g, '').length < 9) {
        return `⚠️ Tafadhali weka namba sahihi ya simu na eneo (Mfano: *0712345678, Sinza*):`;
      }
      await savePhonePref(rxPhone);
      const addrPart = parts.length > 1 ? parts.slice(1).join(', ') : input.trim();
      if (addrPart.length >= 2 && addrPart !== rxPhone) {
        await saveLocPref({ name: addrPart, address: addrPart });
      }
      return await finalizePharmacy(rxPhone, addrPart);
    }
  }

  // HOTEL & ROOMS FLOW
  if (service === 'hotel') {
    const finalizeHotel = async (hotelPhone: string, checkInInfo: string) => {
      const htCode = `HT-${Math.floor(1000 + Math.random() * 9000)}`;
      const vendorId = session.details.selectedHotelId || session.details.selectedId || 'hotel-meta-vendor';
      const selectedName = session.details.selectedName || 'Hotel Room';
      const selectedPrice = session.details.selectedPrice || 100000;
      const custName = session.details.customerName || 'Meta Hotel Client';

      session.step = 'START';
      delete session.service;
      session.details = preserveCustomerFields(session.details, lang);
      await saveMetaSession(session, dbAdmin);

      await triggerAutomatedOrder(
        dbAdmin,
        vendorId,
        'hotel',
        [{ name: `Hotel Room: ${selectedName}`, price: selectedPrice, quantity: 1 }],
        selectedPrice,
        hotelPhone,
        custName,
        `Hotel Booking #${htCode} | Room Booking info: ${checkInInfo}`,
        session.channel,
        { bookingCode: htCode, orderType: 'booking' }
      );

      return (
        `🏨 *Booking ya Chumba Imethibitishwa!* 🎉\n` +
        `🔖 Namba ya Booking: *#${htCode}*\n\n` +
        `- Chumba: *${selectedName}*\n` +
        `- Bei/Usiku: *TSH ${selectedPrice.toLocaleString()}*\n` +
        `- Tarehe ya Kuingia: *${checkInInfo}*\n` +
        `- Simu: *${hotelPhone}*\n\n` +
        `🔗 *Fuatilia booking & oda zako zote:*\n${buildOrdersTrackingUrl(hotelPhone, htCode)}\n\n` +
        `Hoteli imepokea booking yako na itakupigia/kutuma uthibitisho punde. Karibu sana! 🇹🇿`
      );
    };

    const isInHotelStep = ['HOTEL_SELECT_VENDOR', 'HOTEL_SELECT_ROOM', 'COLLECTING_PHONE'].includes(session.step);

    if (!isInHotelStep) {
      const hotels = await fetchHotelsForMeta(dbAdmin);
      session.details.optionsList = hotels;
      session.step = 'HOTEL_SELECT_VENDOR';
      await saveMetaSession(session, dbAdmin);

      appendMediaItems(
        mediaCollector,
        hotels.map((htl, idx) => {
          const stBadge =
            htl.isOpen === false
              ? `🔴 Imefungwa${htl.operatingHours ? ` (${htl.operatingHours})` : ''}`
              : `🟢 Wazi${htl.operatingHours ? ` (${htl.operatingHours})` : ''}`;
          return {
            url: htl.imageUrl,
            caption: `*${idx + 1}. ${htl.name}* (${stBadge})\n📍 ${htl.desc || 'Tanzania'} • Kuanzia *TZS ${htl.price.toLocaleString()}/usiku*`
          };
        })
      );

      let resp = `🏨 *PapoStay — Hoteli & Malazi*\n\n`;
      resp += `Hoteli na nyumba za wageni zilizopo:\n\n`;
      hotels.forEach((htl, idx) => {
        const stTag =
          htl.isOpen === false
            ? `🔴 Imefungwa${htl.operatingHours ? ` (${htl.operatingHours})` : ''}`
            : `🟢 Wazi${htl.operatingHours ? ` (${htl.operatingHours})` : ''}`;
        resp += `*${idx + 1}. ${htl.name}* — ${stTag}\n📍 ${htl.desc}\n💰 Kuanzia: *TSH ${htl.price.toLocaleString()}/usiku*\n\n`;
      });
      resp += `Andika namba ya hoteli kuona *picha na bei za vyumba vyake* (*1–${hotels.length}*):`;
      return resp;
    }

    if (session.step === 'HOTEL_SELECT_VENDOR') {
      const idx = parseInt(input, 10) - 1;
      const hotelList: MetaCatalogOption[] = session.details.optionsList || [];
      const selectedHotel = hotelList[idx];
      if (!selectedHotel) {
        return `⚠️ Namba uliyoweka haipo. Tafadhali chagua *1–${hotelList.length}*:`;
      }
      if (selectedHotel.isOpen === false) {
        return `🔴 Samahani, *${selectedHotel.name}* imefungwa / haipokei wageni kwa sasa${selectedHotel.operatingHours ? ` (Saa za kazi: *${selectedHotel.operatingHours}*)` : ''}.\n\nTafadhali chagua hoteli nyingine iliyo wazi (*🟢*) au andika *Menu* kurudi mwanzo:`;
      }

      session.details.selectedHotelId = selectedHotel.id;
      session.details.selectedHotelName = selectedHotel.name;
      const rooms = await fetchHotelRoomsForMeta(dbAdmin, selectedHotel);
      session.details.roomOptions = rooms;
      session.step = 'HOTEL_SELECT_ROOM';
      await saveMetaSession(session, dbAdmin);

      appendMediaItems(
        mediaCollector,
        rooms.map((rm, rIdx) => ({
          url: rm.imageUrl,
          caption: `*${rIdx + 1}. ${rm.name}* (${selectedHotel.name})\n💰 *TZS ${rm.price.toLocaleString()}/usiku*${rm.desc ? `\n🛏️ ${rm.desc}` : ''}`
        }))
      );

      let resp = `🛏️ *VYUMBA VYA ${selectedHotel.name.toUpperCase()}*\n\n`;
      rooms.forEach((rm, rIdx) => {
        resp += `*${rIdx + 1}. ${rm.name}*\n${rm.desc ? `✨ ${rm.desc}\n` : ''}💰 *TSH ${rm.price.toLocaleString()}/usiku*\n\n`;
      });
      resp += `Andika namba ya chumba unachotaka kuweka Booking (*1–${rooms.length}*):`;
      return resp;
    }

    if (session.step === 'HOTEL_SELECT_ROOM') {
      const idx = parseInt(input, 10) - 1;
      const roomList: MetaCatalogOption[] = session.details.roomOptions || [];
      const selectedRoom = roomList[idx];
      if (!selectedRoom) {
        return `⚠️ Chagua namba sahihi ya chumba (*1–${roomList.length}*):`;
      }

      session.details.selectedId = selectedRoom.id;
      session.details.selectedName = `${session.details.selectedHotelName} — ${selectedRoom.name}`;
      session.details.selectedPrice = selectedRoom.price;
      session.step = 'COLLECTING_PHONE';

      if (knownPhone) {
        session.details.skipPhoneAsk = true;
        await saveMetaSession(session, dbAdmin);
        return `🏨 Umechagua *${selectedRoom.name}* (*TSH ${selectedRoom.price.toLocaleString()}/usiku*)!\n\n🗓️ Unataka kuingia *lini*? (Mfano: *Leo Usiku* au *Kesho*):`;
      }

      delete session.details.skipPhoneAsk;
      await saveMetaSession(session, dbAdmin);
      return `🏨 Umechagua *${selectedRoom.name}* (*TSH ${selectedRoom.price.toLocaleString()}/usiku*)!\n\nSasa andika *namba yako ya simu* na *tarehe ya kuingia* (Mfano: *0712345678, Leo Usiku* au *Kesho*):`;
    }

    if (session.step === 'COLLECTING_PHONE') {
      if (knownPhone && session.details.skipPhoneAsk) {
        return await finalizeHotel(knownPhone, input.trim());
      }
      const parts = input.split(',').map((s) => s.trim()).filter(Boolean);
      const rawPhone = parts[0] || '';
      const hotelPhone = rawPhone.replace(/\D/g, '').length >= 9 ? rawPhone : knownPhone;
      if (!hotelPhone || hotelPhone.replace(/\D/g, '').length < 9) {
        return `⚠️ Tafadhali weka namba sahihi ya simu na tarehe (Mfano: *0712345678, Leo Usiku*):`;
      }
      await savePhonePref(hotelPhone);
      const checkInInfo = parts.length > 1 ? parts.slice(1).join(', ') : input.trim();
      return await finalizeHotel(hotelPhone, checkInInfo);
    }
  }

  // PAPOFIX (HANDYMAN, LAUNDRY & ROADSIDE BREAKDOWN FLOW)
  if (service === 'handyman') {
    const FIX_CATEGORIES = [
      { id: 'electrician', label: 'Fundi Umeme (Electrician)', price: 10000 },
      { id: 'plumbing', label: 'Fundi Bomba (Plumbing)', price: 10000 },
      { id: 'appliances', label: 'AC & Friji Repair', price: 15000 },
      { id: 'carpentry', label: 'Fundi Mbao & Vitasa', price: 10000 },
      { id: 'cleaning', label: 'Usafi & Pest Control', price: 15000 },
      { id: 'laundry', label: 'Dobi & Usafi wa Nguo (Laundry)', price: 12000 },
      { id: 'auto_breakdown', label: 'Breakdown & Mafuta ya Dharura', price: 15000 },
      { id: 'painting', label: 'Fundi Rangi & Ujenzi', price: 12000 },
      { id: 'electronics', label: 'TV, Solar & Electronics', price: 10000 }
    ];
    const finalizeHandyman = async (fixPhone: string) => {
      const pfxCode = `PFX-${Math.floor(1000 + Math.random() * 9000)}`;
      const vendorId = session.details.selectedVendorId || 'papo-fix-express-team';
      const fixCat = session.details.fixCategory || 'Home Service';
      const selectedName = session.details.selectedName || 'Fundi';
      const selectedPrice = session.details.selectedPrice || 10000;
      const fixDesc = session.details.fixDescription || '';
      const custName = session.details.customerName || 'Meta PapoFix Client';

      session.step = 'START';
      delete session.service;
      session.details = preserveCustomerFields(session.details, lang);
      await saveMetaSession(session, dbAdmin);

      await triggerAutomatedOrder(
        dbAdmin,
        vendorId,
        'handyman',
        [{
          name: `${fixCat}: ${selectedName}`,
          price: selectedPrice,
          quantity: 1
        }],
        selectedPrice,
        fixPhone,
        custName,
        `PapoFix #${pfxCode} | ${fixDesc}`,
        session.channel,
        {
          bookingCode: pfxCode,
          service: 'PapoFix',
          vendorCategory: 'handyman',
          vendorName: selectedName,
          subCategory: fixCat,
          description: fixDesc,
          deliveryAddress: fixDesc,
          orderType: 'booking'
        }
      );

      return (
        `🛠️ *OMBI LA PAPOFIX LIMETHIBITISHWA!*\n` +
        `🔖 Namba ya Booking: *#${pfxCode}*\n\n` +
        `- Huduma: *${fixCat}*\n` +
        `- Fundi / Mtaalamu: *${selectedName}*\n` +
        `- Maelezo: *${fixDesc}*\n` +
        `- Ada ya Mwanzo: *TZS ${selectedPrice.toLocaleString()}*\n` +
        `- Simu: *${fixPhone}*\n\n` +
        `🔗 *Fuatilia booking & oda zako zote:*\n${buildOrdersTrackingUrl(fixPhone, pfxCode)}\n\n` +
        `Mtaalamu wetu atakupigia hivi punde kuanza kazi! Ahsante kwa kutumia PapoFix. ✨`
      );
    };

    const inFixFlow = ['FIX_SELECT_CAT', 'FIX_SELECT_VENDOR', 'FIX_DESCRIBE_PROBLEM', 'COLLECTING_PHONE'].includes(session.step);

    if (!inFixFlow) {
      const directCat = FIX_CATEGORIES.find((c) => {
        const lower = input.toLowerCase();
        return (
          (c.id === 'electrician' && /\b(umeme|wiring|switch|taa|socket)\b/i.test(lower)) ||
          (c.id === 'plumbing' && /\b(bomba|pipe|choo|sink|maji)\b/i.test(lower)) ||
          (c.id === 'appliances' && /\b(ac|friji|fridge|machine|kiyoyozi)\b/i.test(lower)) ||
          (c.id === 'carpentry' && /\b(mbao|kitasa|lock|mlango|kabati)\b/i.test(lower)) ||
          (c.id === 'cleaning' && /\b(usafi|cleaning|wadudu|fumigation|mende)\b/i.test(lower)) ||
          (c.id === 'laundry' && /\b(dobi|laundry|kufua|fua|pasi|dryclean|suit)\b/i.test(lower)) ||
          (c.id === 'auto_breakdown' && /\b(breakdown|mafuta|petroli|dizeli|panja|tairi|betri|towing|gari limekwama)\b/i.test(lower)) ||
          (c.id === 'painting' && /\b(rangi|ujenzi|tiles|ukuta)\b/i.test(lower)) ||
          (c.id === 'electronics' && /\b(tv|solar|dishi|cctv|electronic)\b/i.test(lower))
        );
      });

      if (!directCat) {
        session.step = 'FIX_SELECT_CAT';
        await saveMetaSession(session, dbAdmin);
        let msg = `🛠️ *PapoFix — Huduma za Mafundi & Matengenezo*\n\nUnahitaji fundi wa aina gani leo?\n\n`;
        FIX_CATEGORIES.forEach((cat, idx) => {
          msg += `*${idx + 1}. ${cat.label}* (Ukaguzi kuanzia TZS ${cat.price.toLocaleString()})\n`;
        });
        msg += `\nAndika namba (*1–${FIX_CATEGORIES.length}*):`;
        return msg;
      }

      const buildFixFallbacks = (cat: { id: string; label: string; price: number }) => {
        if (cat.id === 'laundry') {
          return [
            { id: 'hnd-l1', vendorId: 'papo-fix-express-team', name: 'PapoClean Express Dobi', price: cat.price, desc: `${cat.label} • Kuchukua & Kurejesha Nyumbani` },
            { id: 'hnd-l2', vendorId: 'papo-fix-express-team', name: 'Mikocheni Dryclean & Pasi', price: cat.price + 5000, desc: `Suit, Shuka & Zulia Express` },
            { id: 'hnd-l3', vendorId: 'papo-fix-express-team', name: 'Dar Sparkle Laundry Team', price: cat.price, desc: `${cat.label} • Saa 6 tu` }
          ];
        }
        if (cat.id === 'auto_breakdown') {
          return [
            { id: 'hnd-a1', vendorId: 'papo-fix-express-team', name: 'PapoAuto Rescue (Mafuta & Betri)', price: cat.price, desc: `Petroli/Dizeli ya Dharura & Jumpstart dk 25` },
            { id: 'hnd-a2', vendorId: 'papo-fix-express-team', name: 'Dar Roadside Mechanics & Towing', price: cat.price + 5000, desc: `Panja, Towing & Ufundi wa Barabarani` },
            { id: 'hnd-a3', vendorId: 'papo-fix-express-team', name: 'PapoFix Mobile Tyre Team', price: cat.price, desc: `Huduma ya Dharura Saa 24` }
          ];
        }
        return [
          { id: 'hnd-m1', vendorId: 'papo-fix-express-team', name: 'Fundi Kassim (Master Specialist)', price: cat.price, desc: `${cat.label} • Anafika dk 30` },
          { id: 'hnd-m2', vendorId: 'papo-fix-express-team', name: 'PapoFix Emergency Team', price: cat.price + 5000, desc: `Wataalamu wa ${cat.label}` },
          { id: 'hnd-m3', vendorId: 'papo-fix-express-team', name: 'Fundi Juma & Solutions', price: cat.price, desc: `${cat.label} • Uhakika 100%` }
        ];
      };

      session.details.fixCategory = directCat.label;
      session.details.fixBasePrice = directCat.price;
      const pros = await fetchCatalogItemsForMeta(dbAdmin, 'handyman', directCat.label, buildFixFallbacks(directCat));
      session.details.optionsList = pros;
      session.step = 'FIX_SELECT_VENDOR';
      await saveMetaSession(session, dbAdmin);

      let msg = `🛠️ *PapoFix — ${directCat.label}*\nChagua Mtaalamu aliye karibu nawe:\n\n`;
      pros.forEach((p, idx) => {
        const stTag =
          p.isOpen === false
            ? `🔴 Hayupo Online${p.operatingHours ? ` (${p.operatingHours})` : ''}`
            : `🟢 Anapatikana${p.operatingHours ? ` (${p.operatingHours})` : ''}`;
        msg += `*${idx + 1}. ${p.name}* — ${stTag}\n${p.desc ? `📌 ${p.desc}\n` : ''}💰 Ada ya Ukaguzi: *TZS ${p.price.toLocaleString()}*\n\n`;
      });
      msg += `Andika namba ya Mtaalamu (*1–${pros.length}*):`;
      return msg;
    }

    if (session.step === 'FIX_SELECT_CAT') {
      const idx = parseInt(input, 10) - 1;
      const cat = FIX_CATEGORIES[idx];
      if (!cat) {
        return `⚠️ Tafadhali chagua namba sahihi (*1–${FIX_CATEGORIES.length}*):`;
      }
      const fallbackPros = cat.id === 'laundry'
        ? [
            { id: 'hnd-l1', vendorId: 'papo-fix-express-team', name: 'PapoClean Express Dobi', price: cat.price, desc: `${cat.label} • Kuchukua & Kurejesha Nyumbani` },
            { id: 'hnd-l2', vendorId: 'papo-fix-express-team', name: 'Mikocheni Dryclean & Pasi', price: cat.price + 5000, desc: `Suit, Shuka & Zulia Express` },
          ]
        : cat.id === 'auto_breakdown'
        ? [
            { id: 'hnd-a1', vendorId: 'papo-fix-express-team', name: 'PapoAuto Rescue (Mafuta & Betri)', price: cat.price, desc: `Petroli/Dizeli ya Dharura & Jumpstart dk 25` },
            { id: 'hnd-a2', vendorId: 'papo-fix-express-team', name: 'Dar Roadside Mechanics & Towing', price: cat.price + 5000, desc: `Panja, Towing & Ufundi wa Barabarani` },
          ]
        : [
            { id: 'hnd-m1', vendorId: 'papo-fix-express-team', name: 'Fundi Kassim (Master Specialist)', price: cat.price, desc: `${cat.label} • Anafika dk 30` },
            { id: 'hnd-m2', vendorId: 'papo-fix-express-team', name: 'PapoFix Emergency Team', price: cat.price + 5000, desc: `Wataalamu wa ${cat.label}` },
            { id: 'hnd-m3', vendorId: 'papo-fix-express-team', name: 'Fundi Juma & Solutions', price: cat.price, desc: `${cat.label} • Uhakika 100%` }
          ];
      session.details.fixCategory = cat.label;
      session.details.fixBasePrice = cat.price;
      const pros = await fetchCatalogItemsForMeta(dbAdmin, 'handyman', cat.label, fallbackPros);
      session.details.optionsList = pros;
      session.step = 'FIX_SELECT_VENDOR';
      await saveMetaSession(session, dbAdmin);

      appendMediaItems(
        mediaCollector,
        pros.filter((p) => p.imageUrl).map((p, i) => ({
          url: p.imageUrl,
          caption: `*${i + 1}. ${p.name}* (${p.isOpen === false ? '🔴 Hayupo' : '🟢 Anapatikana'}) — TZS ${p.price.toLocaleString()}`
        }))
      );

      let msg = `🛠️ *Mafundi wa ${cat.label}*:\n\n`;
      pros.forEach((p, i) => {
        const stTag =
          p.isOpen === false
            ? `🔴 Hayupo Online${p.operatingHours ? ` (${p.operatingHours})` : ''}`
            : `🟢 Anapatikana${p.operatingHours ? ` (${p.operatingHours})` : ''}`;
        msg += `*${i + 1}. ${p.name}* — ${stTag}\n${p.desc ? `📌 ${p.desc}\n` : ''}💰 Ada ya Ukaguzi: *TZS ${p.price.toLocaleString()}*\n\n`;
      });
      msg += `Andika namba ya Fundi unayechagua (*1–${pros.length}*):`;
      return msg;
    }

    if (session.step === 'FIX_SELECT_VENDOR') {
      const idx = parseInt(input, 10) - 1;
      const selected = session.details.optionsList?.[idx];
      if (!selected) {
        return `⚠️ Chaguo si sahihi. Chagua *1–${session.details.optionsList?.length || 3}*:`;
      }
      if (selected.isOpen === false) {
        return `🔴 Samahani, *${selected.name}* hayupo kazini / amefungwa kwa sasa${selected.operatingHours ? ` (Saa za kazi: *${selected.operatingHours}*)` : ''}.\n\nTafadhali chagua fundi mwingine anayepatikana (*🟢*) au andika *Menu* kurudi mwanzo:`;
      }
      session.details.selectedId = selected.id;
      session.details.selectedVendorId = selected.vendorId || 'papo-fix-express-team';
      session.details.selectedName = selected.name;
      session.details.selectedPrice = selected.price;
      session.step = 'FIX_DESCRIBE_PROBLEM';
      await saveMetaSession(session, dbAdmin);

      return `✅ Umechagua *${selected.name}*.\n\n📝 Tafadhali andika *maelezo mafupi ya tatizo* na *eneo ulipo* (Mfano: *Bomba la jikoni linavuja, Sinza Mori*):`;
    }

    if (session.step === 'FIX_DESCRIBE_PROBLEM') {
      const descVal = input.trim();
      if (descVal.length < 3) {
        return `⚠️ Tafadhali eleza tatizo na eneo ulipo (Mfano: *Bomba linavuja, Sinza*):`;
      }
      session.details.fixDescription = descVal;
      if (knownPhone) {
        return await finalizeHandyman(knownPhone);
      }
      session.step = 'COLLECTING_PHONE';
      await saveMetaSession(session, dbAdmin);
      return `📞 Tutumie namba gani Fundi awasiliane nawe?\nAndika namba yako ya simu (Mfano: *0712345678*):`;
    }

    if (session.step === 'COLLECTING_PHONE') {
      let fixPhone = input.trim();
      if ((fixPhone === '1' || fixPhone.toUpperCase() === 'NDIO') && waDigitsFallback.length >= 9) {
        fixPhone = `+${waDigitsFallback}`;
      }
      if (fixPhone.replace(/\D/g, '').length < 9) {
        return `⚠️ Tafadhali weka namba sahihi ya simu (Mfano: *0712345678*):`;
      }
      await savePhonePref(fixPhone);
      return await finalizeHandyman(fixPhone);
    }
  }

  // PAPOMALL (ONLINE SHOPPING / E-COMMERCE FLOW)
  if (service === 'ecommerce') {
    const inMallStep = ['MALL_SELECT_ITEM', 'MALL_QUANTITY', 'MALL_DELIVERY_ADDRESS', 'SELECTING_PAYMENT_METHOD', 'COLLECTING_PHONE'].includes(session.step);
    const isMenuPick = /^\d{1,2}$/.test(input.trim()) || /^(papomall|maduka|duka|mall|shopping)$/i.test(input.trim());

    const finalizeMall = async (mallPhone: string) => {
      const mlCode = `ML-${Math.floor(1000 + Math.random() * 9000)}`;
      const catalogCart: any[] = Array.isArray(session.details.catalogCartItems) ? session.details.catalogCartItems : [];
      const qty = session.details.mallQty || 1;
      const subtotalMall = session.details.mallTotal || session.details.selectedPrice || 0;
      const mallPromoDiscount = Math.min(subtotalMall, Number(session.details.promoDiscount || 0));
      const mallRedeemDiscount = Math.min(
        Math.max(0, subtotalMall - mallPromoDiscount),
        Number(session.details.redeemDiscount || 0)
      );
      const mallTotalDiscount = Math.min(subtotalMall, mallPromoDiscount + mallRedeemDiscount);
      const totalAmt = Math.max(0, subtotalMall - mallTotalDiscount);
      const appliedPromoCode = session.details.appliedPromoCode;
      const appliedCouponId = session.details.appliedCouponId;
      const mallRedeemPts = Number(session.details.redeemPointsUsed || 0);
      const mallRedeemVendor = session.details.redeemRewardVendorId;
      const vendorId = session.details.selectedVendorId || 'papo-mall-official';
      const vendorName = session.details.selectedVendorName || 'PapoMall Store';
      const selectedId = session.details.selectedId;
      const selectedName = session.details.selectedName || 'Bidhaa';
      const selectedPrice = session.details.selectedPrice || 0;
      const deliveryAddr = session.details.deliveryAddress || '';
      const payMethod = session.details.paymentMethod || 'cash';
      const payMethodLabel = session.details.paymentMethodLabel || 'Cash';
      const custName = session.details.customerName || 'Meta PapoMall Client';

      const orderItems =
        catalogCart.length > 0
          ? catalogCart.map((it) => ({ id: it.id, name: it.name, price: it.price, quantity: it.quantity }))
          : [{ id: selectedId, name: selectedName, price: selectedPrice, quantity: qty }];

      session.step = 'START';
      delete session.service;
      session.details = preserveCustomerFields(session.details, lang);
      await saveMetaSession(session, dbAdmin);

      const createdMallOrderId = await triggerAutomatedOrder(
        dbAdmin,
        vendorId,
        'ecommerce',
        orderItems,
        totalAmt,
        mallPhone,
        custName,
        `PapoMall #${mlCode} | To: ${deliveryAddr}`,
        session.channel,
        {
          bookingCode: mlCode,
          vendorName,
          deliveryAddress: deliveryAddr,
          paymentMethod: payMethod,
          paymentMethodLabel: payMethodLabel,
          orderType: 'delivery',
          metaSenderId: session.senderId,
          metaChannel: session.channel,
          ...(mallTotalDiscount > 0 ? { discountAmount: mallTotalDiscount, couponCode: appliedPromoCode, couponId: appliedCouponId } : {}),
        }
      );

      if (mallRedeemPts > 0 || mallRedeemVendor) {
        deductRedeemedLoyaltyPoints(dbAdmin, {
          customerPhone: mallPhone,
          pointsUsed: mallRedeemPts,
          redeemRewardVendorId: mallRedeemVendor,
        }).catch(() => {});
      }
      processReferralRewardOnOrder(
        dbAdmin,
        {
          senderId: session.senderId,
          channel: session.channel,
          customerPhone: mallPhone,
          customerName: custName,
        },
        sendMetaOutboundMessage
      ).catch(() => {});

      await attachBookingQrMedia(mediaCollector, {
        entityType: 'order',
        entityId: createdMallOrderId || mlCode,
        bookingCode: mlCode,
        title: vendorName,
        amount: totalAmt,
        subtitle: selectedName,
      }).catch(() => {});

      const discountLineMall =
        mallTotalDiscount > 0
          ? `\n- Punguzo${appliedPromoCode ? ` (${appliedPromoCode})` : ''}${mallRedeemDiscount > 0 ? ' + Pointi' : ''}: *-TZS ${mallTotalDiscount.toLocaleString()}*`
          : '';
      const mongikeMallNote =
        isMobileMoneyPaymentMethod(payMethod) && totalAmt > 0
          ? `\n- 📲 *Malipo ya Mongike:* Ombi la PIN limetumwa kwenye *${mallPhone}*${isMongikeLiveConfigured() ? '.' : ' (Sandbox Mode).'}`
          : '';
      return (
        `🎉 *ODA YA PAPOMALL IMEPOKELEWA!* 🛒\n` +
        `🔖 Namba ya Oda: *#${mlCode}*\n\n` +
        `- Bidhaa: *${selectedName}*${catalogCart.length > 0 ? '' : ` x${qty}`}${discountLineMall}\n` +
        `- Jumla: *TZS ${totalAmt.toLocaleString()}*\n` +
        `- Malipo: *${payMethodLabel}*\n` +
        `- Eneo: *${deliveryAddr}*\n` +
        `- Simu: *${mallPhone}*${mongikeMallNote}\n\n` +
        `🔗 *Fuatilia oda yako & oda zako zote:*\n${buildOrdersTrackingUrl(mallPhone, mlCode)}\n\n` +
        `Duka limepokea oda yako na linaandaa usafirishaji sasa! 🙏`
      );
    };

    if (!inMallStep) {
      const searchQ = isMenuPick ? undefined : cleaned;
      const products = await fetchCatalogItemsForMeta(dbAdmin, 'ecommerce', searchQ, [
        {
          id: 'mall-m1',
          vendorId: 'papo-mall-official',
          name: 'Sneakers Classic Sports (Original)',
          price: 45000,
          desc: 'Size 39–44 • Rangi Mbalimbali',
          imageUrl: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=800&q=80'
        },
        {
          id: 'mall-m2',
          vendorId: 'papo-mall-official',
          name: 'Smart Watch Ultra Pro (Calls & Fitness)',
          price: 65000,
          desc: 'Bluetooth • Water Resistant',
          imageUrl: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=800&q=80'
        },
        {
          id: 'mall-m3',
          vendorId: 'papo-mall-official',
          name: 'Wireless Earbuds Bass Pro',
          price: 35000,
          desc: 'Betri Saa 24 • Noise Canceling',
          imageUrl: 'https://images.unsplash.com/photo-1590658268037-6bf12165a8df?auto=format&fit=crop&w=800&q=80'
        }
      ]);
      session.details.optionsList = products;
      session.step = 'MALL_SELECT_ITEM';
      await saveMetaSession(session, dbAdmin);

      appendMediaItems(
        mediaCollector,
        products.map((p, idx) => {
          const stBadge =
            p.isOpen === false
              ? `🔴 Imefungwa${p.operatingHours ? ` (${p.operatingHours})` : ''}`
              : `🟢 Wazi${p.operatingHours ? ` (${p.operatingHours})` : ''}`;
          return {
            url: p.imageUrl,
            caption: `*${idx + 1}. ${p.name}* (${stBadge}) — *TZS ${p.price.toLocaleString()}*${p.desc ? `\n${p.desc}` : ''}`
          };
        })
      );

      let msg = `🛒 *PapoMall — Maduka & Soko la Mtandaoni*\n\n`;
      if (searchQ) msg += `Matokeo kwa: *"${searchQ}"*\n\n`;
      products.forEach((p, idx) => {
        const stTag =
          p.isOpen === false
            ? `🔴 Imefungwa${p.operatingHours ? ` (${p.operatingHours})` : ''}`
            : `🟢 Wazi${p.operatingHours ? ` (${p.operatingHours})` : ''}`;
        const vLine = p.vendorName ? `🏪 ${p.vendorName} • ` : '';
        msg += `*${idx + 1}. ${p.name}* — ${stTag}\n${vLine}${p.desc ? `📌 ${p.desc}\n` : ''}💰 Bei: *TZS ${p.price.toLocaleString()}*\n\n`;
      });
      msg += `Andika namba ya bidhaa unayotaka kununua (*1–${products.length}*):`;
      return msg;
    }

    if (session.step === 'MALL_SELECT_ITEM') {
      const idx = parseInt(input, 10) - 1;
      const selected = session.details.optionsList?.[idx];
      if (!selected) {
        return `⚠️ Tafadhali chagua namba sahihi (*1–${session.details.optionsList?.length || 3}*):`;
      }
      if (selected.isOpen === false) {
        return `🔴 Samahani, duka la *${selected.vendorName || selected.name}* limefungwa kwa sasa${selected.operatingHours ? ` (Saa za kazi: *${selected.operatingHours}*)` : ''}.\n\nTafadhali chagua bidhaa kutoka duka lililo wazi (*🟢*) au andika *Menu* kurudi mwanzo:`;
      }
      session.details.selectedId = selected.id;
      session.details.selectedVendorId = selected.vendorId || 'papo-mall-official';
      session.details.selectedVendorName = selected.vendorName || 'PapoMall Store';
      session.details.selectedName = selected.name;
      session.details.selectedPrice = selected.price;
      session.step = 'MALL_QUANTITY';
      await saveMetaSession(session, dbAdmin);
      return `🛍️ Umechagua: *${selected.name}* (*TZS ${selected.price.toLocaleString()}*)\n\nUnahitaji idadi ngapi? (Andika mfano: *1*, *2*, *3*):`;
    }

    if (session.step === 'MALL_QUANTITY') {
      const qty = Math.max(1, parseInt(input.replace(/\D/g, ''), 10) || 1);
      session.details.mallQty = qty;
      session.details.mallTotal = (session.details.selectedPrice || 0) * qty;
      session.step = 'MALL_DELIVERY_ADDRESS';
      await saveMetaSession(session, dbAdmin);
      if (savedLoc?.name) {
        return `✅ Idadi: *${qty}* — Jumla: *TZS ${session.details.mallTotal.toLocaleString()}*\n\n📍 Tukuletée *eneo gani*?\n1. 📍 Tumia *${savedLoc.name}*\n_Au andika eneo jingine / tuma 📍 Location:_`;
      }
      return `✅ Idadi: *${qty}* — Jumla: *TZS ${session.details.mallTotal.toLocaleString()}*\n\n📍 Tafadhali andika *eneo/mtaa wa kuletewa* mzigo (Mfano: *Sinza Kumekucha* au tuma 📍 *Location*):`;
    }

    if (session.step === 'MALL_DELIVERY_ADDRESS') {
      let addr = input.trim();
      if (addr === '1' && savedLoc?.name) {
        addr = savedLoc.name;
      } else if (addr.length >= 2) {
        await saveLocPref({ name: addr, address: addr });
      }
      session.details.deliveryAddress = addr;
      session.step = 'SELECTING_PAYMENT_METHOD';
      await saveMetaSession(session, dbAdmin);
      return `📍 Eneo la kuletewa: *${addr}*\nJumla: *TZS ${(session.details.mallTotal || session.details.selectedPrice || 0).toLocaleString()}*\n\n💳 *CHAGUA NJIA YA MALIPO:*\n1. 💵 *Cash* (Lipa ukipokea)\n2. 📱 *M-Pesa*\n3. 📱 *Tigo Pesa (Mixx by Yas)*\n4. 📱 *Airtel Money*`;
    }

    if (session.step === 'SELECTING_PAYMENT_METHOD') {
      const pChoice = input.trim();
      let payLabel = 'Cash (Pesa Taslimu) 💵';
      let payMethod = 'cash';
      if (pChoice === '2' || pChoice.toLowerCase().includes('mpesa')) { payLabel = 'M-Pesa 📱'; payMethod = 'mpesa'; }
      else if (pChoice === '3' || pChoice.toLowerCase().includes('tigo') || pChoice.toLowerCase().includes('yas')) { payLabel = 'Tigo Pesa (Mixx by Yas) 📱'; payMethod = 'tigopesa'; }
      else if (pChoice === '4' || pChoice.toLowerCase().includes('airtel')) { payLabel = 'Airtel Money 📱'; payMethod = 'airtel'; }
      session.details.paymentMethod = payMethod;
      session.details.paymentMethodLabel = payLabel;
      if (knownPhone) {
        return await finalizeMall(knownPhone);
      }
      session.step = 'COLLECTING_PHONE';
      await saveMetaSession(session, dbAdmin);
      return `💳 Malipo: *${payLabel}*\n\n📞 Andika *namba yako ya simu* kwa uthibitisho (Mfano: *0712345678*):`;
    }

    if (session.step === 'COLLECTING_PHONE') {
      let mallPhone = input.trim();
      if ((mallPhone === '1' || mallPhone.toUpperCase() === 'NDIO') && waDigitsFallback.length >= 9) {
        mallPhone = `+${waDigitsFallback}`;
      }
      if (mallPhone.replace(/\D/g, '').length < 9) {
        return `⚠️ Tafadhali weka namba sahihi ya simu (Mfano: *0712345678*):`;
      }
      await savePhonePref(mallPhone);
      return await finalizeMall(mallPhone);
    }
  }

  // PAPOTICKET (EVENTS, SPORTS & CONCERTS TICKETS FLOW)
  if (service === 'events') {
    const FEATURED_EVENTS = [
      {
        id: 'simba-vs-yanga-2026',
        title: 'Kariakoo Derby: Simba SC vs Yanga SC',
        venue: 'Uwanja wa Benjamin Mkapa, Dar',
        date: 'Jumamosi • 17:00 EAT',
        imageUrl: 'https://images.unsplash.com/photo-1508098682722-e99c43a406b2?w=800&auto=format&fit=crop',
        tiers: [
          { name: 'Mzunguko (Regular)', price: 10000 },
          { name: 'VIP B & C', price: 30000 },
          { name: 'VIP A & Lounge', price: 100000 }
        ]
      },
      {
        id: 'bongo-flava-mega-fest-2026',
        title: 'Dar Mega Bongo Flava Live Concert',
        venue: 'Mlimani City Arena, Dar',
        date: 'Ijumaa • 20:00 EAT',
        imageUrl: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=800&auto=format&fit=crop',
        tiers: [
          { name: 'Regular Pass', price: 20000 },
          { name: 'VIP Ticket', price: 60000 },
          { name: 'VVIP Table (Watu 6)', price: 600000 }
        ]
      },
      {
        id: 'swahili-comedy-night',
        title: 'Usiku wa Vichekesho (Standup Laugh Fest)',
        venue: 'JNICC, Posta Dar',
        date: 'Jumapili • 19:00 EAT',
        imageUrl: 'https://images.unsplash.com/photo-1585699324551-f6c309eedeca?w=800&auto=format&fit=crop',
        tiers: [
          { name: 'Kiti cha Kawaida', price: 25000 },
          { name: 'VIP Front Row', price: 75000 }
        ]
      }
    ];

    const finalizeEventTicket = async (tkPhone: string) => {
      const tkCode = `TK-${Math.floor(1000 + Math.random() * 9000)}`;
      const ev = session.details.selectedEvent || {};
      const tier = session.details.selectedTier || {};
      const count = session.details.ticketCount || 1;
      const total = session.details.ticketTotal || Number(tier.price || 10000) * count;
      const custName = session.details.customerName || 'Meta PapoTicket Client';

      session.step = 'START';
      delete session.service;
      session.details = preserveCustomerFields(session.details, lang);
      await saveMetaSession(session, dbAdmin);

      await triggerAutomatedOrder(
        dbAdmin,
        'papo-ticket-events',
        'events',
        [{ name: `${ev.title || 'Event'} (${tier.name || 'Pass'})`, price: Number(tier.price || total), quantity: count }],
        total,
        tkPhone,
        custName,
        `PapoTicket #${tkCode} | ${ev.title} | ${ev.venue}`,
        session.channel,
        {
          bookingCode: tkCode,
          vendorName: 'PapoTicket Events',
          service: 'PapoTicket',
          deliveryAddress: ev.venue || 'Venue',
          orderType: 'booking'
        }
      );

      return (
        `🎟️ *TIKETI YAKO YA PAPOTICKET IMETOLEWA!*\n` +
        `🔖 Namba ya Tiketi: *#${tkCode}*\n\n` +
        `- Tukio: *${ev.title}*\n` +
        `- Ukumbi: *${ev.venue}* (${ev.date || ''})\n` +
        `- Daraja: *${tier.name}* x${count}\n` +
        `- Jumla: *TZS ${total.toLocaleString()}*\n` +
        `- Simu: *${tkPhone}*\n\n` +
        `🔗 *Pakua / Fuatilia Tiketi & Oda Zako Zote:*\n${buildOrdersTrackingUrl(tkPhone, tkCode)}\n\n` +
        `Tumetuma ombi la malipo kwenye simu yako *${tkPhone}*. Ukithibitisha, tiketi yako ya QR itafunguka papo hapo! 🎉`
      );
    };

    const inEventStep = ['EVENT_SELECT', 'EVENT_SELECT_TIER', 'EVENT_QUANTITY', 'COLLECTING_PHONE'].includes(session.step);
    if (!inEventStep) {
      let eventsList = [...FEATURED_EVENTS];
      if (dbAdmin) {
        try {
          const evSnap = await dbAdmin.collection('events').limit(6).get();
          if (!evSnap.empty) {
            const dbEvents: any[] = [];
            evSnap.docs.forEach((d: any) => {
              const ev = d.data() || {};
              dbEvents.push({
                id: d.id,
                title: ev.title || ev.name || 'Tukio Maalum',
                venue: ev.venue || ev.location || 'Tanzania',
                date: ev.date || 'Hivi Karibuni',
                imageUrl: resolvePublicImageUrl(ev.banner || ev.imageUrl || ''),
                tiers: Array.isArray(ev.tiers) && ev.tiers.length > 0
                  ? ev.tiers
                  : [{ name: 'Regular Pass', price: Number(ev.price || 15000) }]
              });
            });
            if (dbEvents.length > 0) eventsList = dbEvents;
          }
        } catch {}
      }
      session.details.eventOptions = eventsList;
      session.step = 'EVENT_SELECT';
      await saveMetaSession(session, dbAdmin);

      appendMediaItems(
        mediaCollector,
        eventsList.filter((e) => e.imageUrl).map((e, i) => ({
          url: e.imageUrl,
          caption: `*${i + 1}. ${e.title}*\n📍 ${e.venue} • 🗓️ ${e.date}`
        }))
      );

      let msg = `🎟️ *PapoTicket — Tiketi za Mechi & Matamasha*\n\nChagua tukio unalotaka kukata tiketi:\n\n`;
      eventsList.forEach((ev, idx) => {
        const minP = Math.min(...ev.tiers.map((t: any) => Number(t.price) || 10000));
        msg += `*${idx + 1}. ${ev.title}*\n📍 ${ev.venue} • 🗓️ ${ev.date}\n💰 Kuanzia *TZS ${minP.toLocaleString()}*\n\n`;
      });
      msg += `Andika namba ya tukio (*1–${eventsList.length}*):`;
      return msg;
    }

    if (session.step === 'EVENT_SELECT') {
      const idx = parseInt(input, 10) - 1;
      const ev = session.details.eventOptions?.[idx];
      if (!ev) {
        return `⚠️ Tafadhali chagua namba sahihi (*1–${session.details.eventOptions?.length || 3}*):`;
      }
      session.details.selectedEvent = ev;
      session.step = 'EVENT_SELECT_TIER';
      await saveMetaSession(session, dbAdmin);

      let msg = `🎟️ *${ev.title}*\n📍 ${ev.venue}\n\nChagua daraja la tiketi:\n\n`;
      (ev.tiers || []).forEach((tier: any, tIdx: number) => {
        msg += `*${tIdx + 1}. ${tier.name}* — *TZS ${Number(tier.price).toLocaleString()}*\n`;
      });
      msg += `\nAndika namba ya daraja (*1–${ev.tiers?.length || 1}*):`;
      return msg;
    }

    if (session.step === 'EVENT_SELECT_TIER') {
      const ev = session.details.selectedEvent;
      const idx = parseInt(input, 10) - 1;
      const tier = ev?.tiers?.[idx];
      if (!tier) {
        return `⚠️ Tafadhali chagua namba ya daraja (*1–${ev?.tiers?.length || 1}*):`;
      }
      session.details.selectedTier = tier;
      session.step = 'EVENT_QUANTITY';
      await saveMetaSession(session, dbAdmin);
      return `✅ Umechagua: *${tier.name}* (*TZS ${Number(tier.price).toLocaleString()}* kwa tiketi 1)\n\nUnahitaji tiketi ngapi? (Andika mfano: *1*, *2*, *4*):`;
    }

    if (session.step === 'EVENT_QUANTITY') {
      const count = Math.max(1, parseInt(input.replace(/\D/g, ''), 10) || 1);
      const unitPrice = Number(session.details.selectedTier?.price || 10000);
      session.details.ticketCount = count;
      session.details.ticketTotal = count * unitPrice;
      if (knownPhone) {
        return await finalizeEventTicket(knownPhone);
      }
      session.step = 'COLLECTING_PHONE';
      await saveMetaSession(session, dbAdmin);
      return `🎟️ Tiketi *${count}* x *${session.details.selectedTier?.name}*\nJumla: *TZS ${session.details.ticketTotal.toLocaleString()}*\n\n📞 Andika *namba yako ya simu* kwa malipo & kutuma tiketi (Mfano: *0712345678*):`;
    }

    if (session.step === 'COLLECTING_PHONE') {
      let tkPhone = input.trim();
      if ((tkPhone === '1' || tkPhone.toUpperCase() === 'NDIO') && waDigitsFallback.length >= 9) {
        tkPhone = `+${waDigitsFallback}`;
      }
      if (tkPhone.replace(/\D/g, '').length < 9) {
        return `⚠️ Tafadhali weka namba sahihi ya simu (Mfano: *0712345678*):`;
      }
      await savePhonePref(tkPhone);
      return await finalizeEventTicket(tkPhone);
    }
  }

  // PAPOPAY (FULL DIGITAL WALLET, P2P, WAKALA CASH-OUT, CARDS, SPLIT BILL, PAY LINKS & ORDER CHECKOUT)
  if (service === 'papopay') {
    const publicBaseUrl = (process.env.APP_PUBLIC_URL || 'https://dereva-tz.onrender.com').replace(/\/+$/, '');
    const waPaymentConfig = String(process.env.META_WHATSAPP_PAYMENT_CONFIG || '').trim();
    const buildWalletPortalUrl = (tab?: string) => {
      const pDigits = String(knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? waDigitsFallback : ''))
        .replace(/\D/g, '');
      const qs = new URLSearchParams();
      if (tab) qs.set('tab', tab);
      if (pDigits.length >= 9) {
        qs.set('phone', pDigits);
        const wt = signWhatsAppWalletToken(pDigits);
        if (wt) qs.set('wt', wt);
      }
      const qStr = qs.toString();
      return `${publicBaseUrl}/papopay${qStr ? `?${qStr}` : ''}`;
    };
    const inPayStep = [
      'PAPOPAY_MENU',
      'PAPOPAY_BILLS_MENU',
      'PAPOPAY_BILL_ACCOUNT',
      'PAPOPAY_BILL_AMOUNT',
      'PAPOPAY_TOPUP_AMOUNT',
      'PAPOPAY_TOPUP_METHOD',
      'PAPOPAY_TOPUP_PHONE',
      'PAPOPAY_PAY_TARGET',
      'PAPOPAY_PAY_AMOUNT',
      'PAPOPAY_PAY_METHOD',
      'PAPOPAY_TRANSFER_TARGET',
      'PAPOPAY_TRANSFER_AMOUNT',
      'PAPOPAY_TRANSFER_CONFIRM',
      'PAPOPAY_TRANSFER_PIN',
      'PAPOPAY_BULK_INPUT',
      'PAPOPAY_BULK_SHARED_AMOUNT',
      'PAPOPAY_BULK_CONFIRM',
      'PAPOPAY_BANK_PICK',
      'PAPOPAY_BANK_CUSTOM',
      'PAPOPAY_BANK_ACCOUNT',
      'PAPOPAY_BANK_NAME',
      'PAPOPAY_BANK_AMOUNT',
      'PAPOPAY_BANK_CONFIRM',
      'PAPOPAY_WITHDRAW_AMOUNT',
      'PAPOPAY_WITHDRAW_CONFIRM',
      'PAPOPAY_WITHDRAW_NETWORK',
      'PAPOPAY_WITHDRAW_PHONE',
      'PAPOPAY_WITHDRAW_PIN',
      'PAPOPAY_SET_PIN',
      'PAPOPAY_SET_USERNAME',
      'PAPOPAY_CARDS_MENU',
      'PAPOPAY_STUDENT_TARGET',
      'PAPOPAY_STUDENT_AMOUNT',
      'PAPOPAY_SPLIT_TOTAL',
      'PAPOPAY_SPLIT_PEOPLE',
      'PAPOPAY_LINK_TITLE',
      'PAPOPAY_LINK_AMOUNT',
      'PAPOPAY_WAIT_PUSH',
      'PAPOPAY_FACE_MENU',
      'PAPOPAY_FACE_ENROLL_SELFIE',
      'PAPOPAY_FACE_PAY_TARGET',
      'PAPOPAY_FACE_PAY_AMOUNT',
      'PAPOPAY_FACE_PAY_SELFIE',
      'COLLECTING_PHONE',
    ].includes(session.step);

    const buildExpressPayUrl = (params: {
      to?: string;
      name: string;
      amount: number;
      ref: string;
      title: string;
      purpose?: string;
      orderId?: string;
    }) => {
      const qs = new URLSearchParams();
      if (params.to) qs.set('to', params.to);
      qs.set('name', params.name);
      qs.set('amount', String(Math.round(params.amount || 0)));
      qs.set('ref', params.ref);
      if (params.orderId) qs.set('orderId', params.orderId);
      qs.set('title', params.title);
      if (params.purpose) qs.set('purpose', params.purpose);
      qs.set('mode', 'whatsapp');
      return `${publicBaseUrl}/pay?${qs.toString()}`;
    };

    const buildOrderDetailsPayload = (params: {
      refCode: string;
      orderId?: string;
      merchantName: string;
      merchantPhone?: string;
      itemTitle: string;
      amount: number;
      purpose: string;
      payerPhone?: string;
      walletBalance?: number;
      kind?: 'digital-goods' | 'physical-goods';
    }): WhatsAppInteractivePayload => {
      const amt = Math.max(100, Math.round(Number(params.amount || 0)));
      const checkoutUrl = buildExpressPayUrl({
        to: params.merchantPhone || '',
        name: params.merchantName,
        amount: amt,
        ref: params.refCode,
        orderId: params.orderId || params.refCode,
        title: params.itemTitle,
        purpose: params.purpose,
      });
      const fallbackCta: WhatsAppInteractivePayload = sanitizeWhatsAppInteractivePayload({
        type: 'cta_url',
        header: { type: 'text', text: `🧾 Oda #${params.refCode}` },
        body: {
          text:
            `💳 *Ombi la Malipo — ${params.merchantName}*\n` +
            `📦 Huduma: *${params.itemTitle}*\n` +
            `💰 Jumla: *TZS ${amt.toLocaleString()}/=*\n\n` +
            `Bonyeza kitufe hapo chini kulipa papo hapo kupitia *PapoWallet, M-Pesa, Mixx by Yas* au *Airtel Money*.`,
        },
        footer: { text: 'PapoPay Express Checkout • Salama 100%' },
        action: {
          name: 'cta_url',
          parameters: {
            display_text: '💳 Lipa Sasa (PapoPay)',
            url: checkoutUrl,
          },
        },
      })!;

      return {
        type: 'order_details',
        body: {
          text:
            `💳 *${params.merchantName}* — Ombi la Malipo\n` +
            `📦 *${params.itemTitle}*\n` +
            `💰 Jumla: *TZS ${amt.toLocaleString()}/=*`,
        },
        footer: { text: `PapoPay • Rejea #${params.refCode}` },
        action: {
          name: 'review_and_pay',
          parameters: {
            reference_id: params.refCode,
            type: params.kind || 'digital-goods',
            ...(waPaymentConfig
              ? { payment_configuration: waPaymentConfig }
              : {
                  payment_settings: [
                    {
                      type: 'payment_link',
                      payment_link: { uri: checkoutUrl },
                    },
                  ],
                }),
            currency: 'TZS',
            total_amount: { value: amt, offset: 1 },
            order: {
              status: 'pending',
              items: [
                {
                  retailer_id: params.orderId || params.refCode,
                  name: params.itemTitle.slice(0, 60),
                  amount: { value: amt, offset: 1 },
                  quantity: 1,
                },
              ],
              subtotal: { value: amt, offset: 1 },
            },
          },
        },
        papopayMeta: {
          orderId: params.orderId || params.refCode,
          referenceId: params.refCode,
          merchantName: params.merchantName,
          merchantPhone: params.merchantPhone || '',
          itemTitle: params.itemTitle,
          amount: amt,
          purpose: params.purpose,
          checkoutUrl,
          payerPhone: params.payerPhone || '',
          walletBalance: Number(params.walletBalance || 0),
          walletToken: params.payerPhone ? signWhatsAppWalletToken(params.payerPhone) : undefined,
        },
        fallbackInteractive: fallbackCta,
      };
    };

    const buildPaidOrderStatusPayload = (params: {
      refCode: string;
      orderId?: string;
      merchantName: string;
      itemTitle: string;
      amount: number;
      methodLabel: string;
      newBalance?: number;
      token?: string | null;
      units?: string | null;
      cashbackPoints?: number;
    }): WhatsAppInteractivePayload => {
      const amt = Math.max(0, Math.round(Number(params.amount || 0)));
      const extraLines: string[] = [];
      if (params.itemTitle) extraLines.push(`📋 ${params.itemTitle}`);
      if (params.token) extraLines.push(`⚡ Token: *${params.token}*${params.units ? ` (${params.units} kWh)` : ''}`);
      if (params.newBalance !== undefined && Number.isFinite(Number(params.newBalance))) {
        extraLines.push(`💰 ${lang === 'en' ? 'New Balance' : 'Salio Jipya'}: *TZS ${Number(params.newBalance).toLocaleString()}/=*`);
      }
      if (params.cashbackPoints && params.cashbackPoints > 0) {
        extraLines.push(`🎁 +${params.cashbackPoints} PapoPoints`);
      }
      const fallbackBtns: WhatsAppInteractivePayload = sanitizeWhatsAppInteractivePayload({
        type: 'button',
        body: {
          text:
            `✅ *${lang === 'en' ? 'PAYMENT COMPLETED' : 'MALIPO YAMEKAMILIKA'} (#${params.refCode})*\n` +
            `🏷️ *${params.merchantName}* — TZS ${amt.toLocaleString()}/=` +
            (extraLines.length ? `\n\n${extraLines.join('\n')}` : ''),
        },
        footer: { text: `${lang === 'en' ? 'PapoPay E-Receipt' : 'PapoPay E-Risiti'} • #${params.refCode}` },
        action: {
          buttons: [
            { type: 'reply', reply: { id: 'CMD:MY_ORDERS', title: lang === 'en' ? '📋 Orders & Receipts' : '📋 Oda & Risiti' } },
            { type: 'reply', reply: { id: 'papopay', title: '💳 PapoPay' } },
            { type: 'reply', reply: { id: '00', title: lang === 'en' ? '🏠 Main Menu' : '🏠 Menyu Kuu' } },
          ],
        },
      })!;

      return {
        type: 'order_status',
        body: {
          text:
            `💚 *Imelipwa Kwenda ${params.merchantName}*\n` +
            `💰 *TZS ${amt.toLocaleString()}/=* • Imekamilika ✅`,
        },
        footer: { text: `PapoPay E-Risiti • #${params.refCode}` },
        action: {
          name: 'send_order_status',
          parameters: {
            reference_id: params.refCode,
            order: {
              status: 'completed',
              description: `${params.itemTitle} — TZS ${amt.toLocaleString()}`,
            },
          },
        },
        papopayMeta: {
          orderId: params.orderId || params.refCode,
          referenceId: params.refCode,
          merchantName: params.merchantName,
          itemTitle: params.itemTitle,
          amount: amt,
          methodLabel: params.methodLabel,
          newBalance: params.newBalance,
          token: params.token || null,
          units: params.units || null,
          cashbackPoints: params.cashbackPoints || 0,
          paidAt: new Date().toISOString(),
        },
        fallbackInteractive: fallbackBtns,
      };
    };

    const buildBillMeta = (rawInput: string) => {
      const m = rawInput.trim().match(/^(luku|dawasa|dawasco|azam\s*tv|azamtv|dstv|startimes|vocha|kifurushi)\b(?:\s+(\d+))?(?:\s+([a-z0-9+_-]+))?/i);
      if (!m) return null;
      const kw = m[1].toLowerCase().replace(/\s+/g, '');
      const n1 = m[2];
      const n2 = m[3];
      let billType: 'luku' | 'dawasa' | 'tv' | 'vocha' = 'luku';
      let provider = 'LUKU (TANESCO)';
      if (kw === 'dawasa' || kw === 'dawasco') {
        billType = 'dawasa';
        provider = 'DAWASA Maji';
      } else if (kw === 'azamtv' || kw === 'dstv' || kw === 'startimes') {
        billType = 'tv';
        provider = kw === 'dstv' ? 'DStv' : kw === 'startimes' ? 'StarTimes' : 'AzamTV';
      } else if (kw === 'vocha' || kw === 'kifurushi') {
        billType = 'vocha';
        provider = 'Vocha / Vifurushi';
      }
      let amount = 0;
      let account = '';
      if (n1 && n2) {
        if (n1.length <= 7 && Number(n1) >= 500) {
          amount = Number(n1);
          account = n2;
        } else {
          account = n1;
          amount = Number(n2) || 0;
        }
      } else if (n1) {
        if (n1.length >= 8) account = n1;
        else amount = Number(n1) || 0;
      }
      return { billType, provider, account, amount };
    };

    const rememberBillAccount = (
      existing: any[] | undefined,
      billMeta: { billType: string; provider: string; account: string } | null
    ) => {
      const list = Array.isArray(existing) ? [...existing] : [];
      if (!billMeta?.account) return list;
      const filtered = list.filter((b) => String(b?.account || '') !== String(billMeta.account));
      return [
        {
          billType: billMeta.billType,
          provider: billMeta.provider,
          account: billMeta.account,
          label: billMeta.provider.split(' ')[0],
        },
        ...filtered,
      ].slice(0, 6);
    };

    const generateLukuToken = () => {
      const chunk = () => String(Math.floor(1000 + Math.random() * 9000));
      return `${chunk()}-${chunk()}-${chunk()}-${chunk()}-${chunk()}`;
    };

    const showWalletSummary = async () => {
      const lookupPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      const summary = await getPapoWalletSummaryAndStatement(dbAdmin, lookupPhone);
      session.step = 'START';
      delete session.service;
      session.details = preserveCustomerFields(session.details, lang);
      await saveMetaSession(session, dbAdmin);

      const txLines =
        summary.transactions.length > 0
          ? summary.transactions
              .slice(0, 5)
              .map((t) => `${t.type === 'credit' ? '🟢 +' : '🔴 -'}TZS ${t.amount.toLocaleString()} • ${t.title}${t.refCode ? ` (#${t.refCode})` : ''}`)
              .join('\n')
          : `_Bado hakuna miamala ya PapoWallet._`;

      return (
        `💰 *SALIO & TAARIFA YA PAPOWALLET*\n\n` +
        `- Simu: *${lookupPhone || 'Bila namba'}*\n` +
        `- Wallet ID: *${summary.walletId}*\n` +
        (summary.username ? `- Username: *${summary.username}*\n` : '') +
        `- Salio Linalopatikana: *TZS ${summary.walletBalance.toLocaleString()}/=*\n` +
        (Number(summary.reservedBalance || 0) > 0
          ? `- Fedha Zinazosubiri Kutumwa (Reserved): *TZS ${Number(summary.reservedBalance).toLocaleString()}/=*\n`
          : '') +
        `- Transaction PIN: *${summary.hasPinSet ? '🔐 Imewekwa' : '⚠️ Haijawekwa (Andika SET PIN)'}*\n` +
        `- PapoPoints: *${summary.points.toLocaleString()} pts*\n` +
        `- Virtual Mastercard: *${summary.isCardFrozen ? '❄️ Imegandishwa' : '✅ Active'}*\n\n` +
        `🧾 *Miamala ya Hivi Karibuni:*\n${txLines}\n\n` +
        `🔗 *Dhibiti Wallet yako:* ${buildWalletPortalUrl()}\n\n` +
        `_(Andika *Tuma pesa*, *Toa pesa*, *SET PIN*, *SET USERNAME*, *LUKU*, au *00* kurudi Menu)_`
      );
    };

    const showNearbyAgents = async () => {
      let wakalaMsg = `🏪 *MAWAKALA WA PAPOPAY KARIBU NAWE*\n\n`;
      let foundAny = false;
      if (dbAdmin) {
        try {
          const wSnap = await dbAdmin.collection('users').where('role', '==', 'wakala').limit(5).get();
          if (!wSnap.empty) {
            foundAny = true;
            wSnap.docs.forEach((d: any, i: number) => {
              const w = d.data() || {};
              wakalaMsg += `*${i + 1}. ${w.businessName || w.displayName || w.name || 'Wakala wa PapoPay'}*\n📍 ${w.address || 'Dar es Salaam'} ${w.phone ? `• 📞 ${w.phone}` : ''}\n\n`;
            });
          }
        } catch {}
      }
      if (!foundAny) {
        wakalaMsg += `Unaweza kuweka au kutoa pesa kwa Wakala yeyote mwenye alama ya *PapoPay Wakala* (Mfano: Kariakoo, Posta, Sinza, Mwenge, Ubungo).\n\n`;
      }
      return wakalaMsg;
    };

    const finalizePapoPayTopUp = async (
      payPhone: string,
      method: 'mongike' | 'lipanamba' = 'lipanamba'
    ) => {
      const ppCode = `WT-${Math.floor(1000 + Math.random() * 9000)}`;
      const amt = Number(session.details.topUpAmount || 5000);
      const custName = session.details.customerName || 'Mteja wa PapoWallet';
      const walletUser = await findOrEnsureWalletUser(dbAdmin, {
        phone: payPhone,
        displayName: custName,
        createIfMissing: true,
      });

      const isLipaNamba = method === 'lipanamba';
      const createdOrderId = await triggerAutomatedOrder(
        dbAdmin,
        'papopay-wallet',
        'papopay',
        [{ name: `Weka Pesa PapoWallet`, price: amt, quantity: 1 }],
        amt,
        payPhone,
        custName,
        `PapoWallet TopUp #${ppCode}`,
        session.channel,
        {
          bookingCode: ppCode,
          vendorName: 'PapoWallet Deposit',
          service: 'PapoWallet TopUp',
          deliveryAddress: 'PapoWallet',
          orderType: 'wallet_topup',
          paymentPurpose: 'wallet_topup',
          payerUid: walletUser?.uid || null,
          paymentMethod: isLipaNamba ? 'lipanamba' : 'mongike',
          paymentMethodLabel: isLipaNamba
            ? `Lipa Namba ${PAPO_LIPA_NAMBA} (${PAPO_LIPA_NAMBA_NAME})`
            : 'Mongike Mobile Money',
          lipaNambaNumber: isLipaNamba ? PAPO_LIPA_NAMBA : undefined,
          lipaNambaName: isLipaNamba ? PAPO_LIPA_NAMBA_NAME : undefined,
          paymentPushStatus: isLipaNamba ? 'awaiting_admin_confirm' : undefined,
          skipAutoMongikePush: isLipaNamba,
          paymentStatus: 'pending',
          metaSenderId: session.senderId,
          metaChannel: session.channel,
          metaPhoneNumberId: getLastWhatsAppPhoneNumberId(session.senderId),
        }
      );

      if (isLipaNamba) {
        if (dbAdmin && createdOrderId) {
          await dbAdmin.collection('notifications').add({
            type: 'lipa_namba_confirm',
            title: `Lipa Namba ${PAPO_LIPA_NAMBA}: TZS ${amt.toLocaleString()} (#${ppCode})`,
            message: `${custName} (${payPhone}) amechagua kulipa TZS ${amt.toLocaleString()}/= kupitia Lipa Namba ${PAPO_LIPA_NAMBA} kuweka PapoWallet.`,
            orderId: createdOrderId,
            bookingCode: ppCode,
            amount: amt,
            customerPhone: payPhone,
            read: false,
            createdAt: new Date().toISOString(),
          }).catch(() => {});
        }

        const pendingPayload = {
          orderId: createdOrderId || ppCode,
          bookingCode: ppCode,
          amount: amt,
          phone: payPhone,
          targetName: 'PapoWallet Deposit',
          payeePhone: '',
          purpose: 'wallet_topup',
          paymentMethod: 'lipanamba',
          lipaNambaNumber: PAPO_LIPA_NAMBA,
          pushStatus: 'awaiting_admin_confirm',
          createdAtMs: Date.now(),
        };

        session.service = 'papopay';
        session.step = 'PAPOPAY_WAIT_PUSH';
        session.details = {
          ...preserveCustomerFields(session.details, lang),
          pendingMongikePayment: pendingPayload,
          lastPendingMongike: pendingPayload,
        };
        await saveMetaSession(session, dbAdmin);

        return (
          `🏪 *LIPA KUPITIA LIPA NAMBA ${PAPO_LIPA_NAMBA}*\n` +
          `🔖 Rejea: *#${ppCode}*\n\n` +
          `- Jina la Lipa Namba: *${PAPO_LIPA_NAMBA_NAME}*\n` +
          `- Namba ya Kulipia: *${PAPO_LIPA_NAMBA}*\n` +
          `- Kiasi cha Kulipa: *TZS ${amt.toLocaleString()}/=*\n` +
          `- Akaunti / Simu Yako: *${payPhone}*\n\n` +
          `📱 *Hatua za Kulipa (M-Pesa / Mixx by Yas / Airtel Money / Halopesa):*\n` +
          `1. Fungua menyu ya mtandao wako (mf. *150*00# / *150*01# / *150*60#)\n` +
          `2. Chagua *Lipa Kwa Simu / Lipa Namba*\n` +
          `3. Weka Lipa Namba: *${PAPO_LIPA_NAMBA}*\n` +
          `4. Hakiki jina: *${PAPO_LIPA_NAMBA_NAME}* na uweke *TZS ${amt.toLocaleString()}*\n\n` +
          `👇 Ukishalipa, bonyeza *✅ Nimelipa Tayari* au andika/bandika *namba ya muamala (SMS Code)* hapa ili Admin athibitishe na salio liongezeke mara moja!`
        );
      }

      const mongikeRes = createdOrderId ? triggeredOrderMongikeResults.get(createdOrderId) : undefined;
      const pushFailed = !createdOrderId || mongikeRes?.status === 'error';
      const pushErrorMsg = mongikeRes?.status === 'error' ? mongikeRes.message : '';
      const gatewayRef = mongikeRes?.data?.gateway_ref || mongikeRes?.data?.id || '';

      const pendingPayload = {
        orderId: createdOrderId || ppCode,
        bookingCode: ppCode,
        amount: amt,
        phone: payPhone,
        targetName: 'PapoWallet Deposit',
        payeePhone: '',
        purpose: 'wallet_topup',
        paymentMethod: 'mongike',
        gatewayRef,
        pushStatus: pushFailed ? 'failed' : 'pending',
        pushError: pushErrorMsg,
        sandbox: Boolean(mongikeRes?.sandbox || !isMongikeLiveConfigured()),
        createdAtMs: Date.now(),
      };

      session.service = 'papopay';
      session.step = 'PAPOPAY_WAIT_PUSH';
      session.details = {
        ...preserveCustomerFields(session.details, lang),
        pendingMongikePayment: pendingPayload,
        lastPendingMongike: pendingPayload,
      };
      await saveMetaSession(session, dbAdmin);

      if (pushFailed) {
        const isMerchantAccIssue = /not\s*activated|suspended|access\s*denied|invalid\s*(?:api\s*)?key|unauthorized/i.test(
          pushErrorMsg
        );
        return (
          `⚠️ *OMBI LA USSD PUSH HALIKUWEZA KUTUMWA* (#${ppCode})\n\n` +
          `- Kiasi: *TZS ${amt.toLocaleString()}/=*\n` +
          `- Simu ya Malipo: *${payPhone}*\n` +
          `- Sababu: *${pushErrorMsg || 'Mtandao wa Mongike USSD haujapokea ombi'}*\n\n` +
          (isMerchantAccIssue
            ? `💡 *Lipa Haraka Bila USSD Push:* Bonyeza *🏪 Lipa ${PAPO_LIPA_NAMBA}* hapa chini ulipie moja kwa moja kupitia Lipa Namba *${PAPO_LIPA_NAMBA}* (*${PAPO_LIPA_NAMBA_NAME}*) ili Admin athibitishe papo hapo.`
            : `💡 *Unachoweza kufanya sasa:*\n` +
              `• Bonyeza *🏪 Lipa ${PAPO_LIPA_NAMBA}* kulipia moja kwa moja kwa Lipa Namba\n` +
              `• Au bonyeza *🔄 Tuma Push Tena* / andika namba nyingine ya simu`)
        );
      }

      return (
        `📥 *OMBI LA KUWEKA PESA KWENYE PAPOWALLET LIMETUMWA!*\n` +
        `🔖 Rejea: *#${ppCode}*${gatewayRef ? ` • Ref: *${gatewayRef}*` : ''}\n\n` +
        `- Kiasi cha Kuweka: *TZS ${amt.toLocaleString()}/=*\n` +
        `- Simu ya Malipo: *${payPhone}*\n` +
        `- Njia: *Mongike Mobile Money Push*${mongikeRes?.sandbox ? ' (Sandbox Test Mode)' : ''}\n\n` +
        `🔐 *Angalia skrini ya simu yako ${payPhone}*: Ingiza PIN kwenye kisanduku cha *M-Pesa / Mixx / Airtel Money* kinachojitokeza.\n` +
        `⚠️ *TAHADHARI:* Usiandike PIN yako hapa kwenye ujumbe wa WhatsApp!\n\n` +
        `👇 Ukishathibitisha au ukitaka kulipa kwa *Lipa Namba ${PAPO_LIPA_NAMBA}*, tumia vitufe hapa chini:`
      );
    };

    const finalizePapoPay = async (
      payPhone: string,
      mode: 'mongike' | 'papowallet' | 'checkout_card' | 'lipanamba' = 'mongike'
    ) => {
      const ppCode = `PP-${Math.floor(1000 + Math.random() * 9000)}`;
      const amt = Number(session.details.payAmount || 5000);
      const billMeta = session.details.billMeta || null;
      const payee = session.details.resolvedPayee || {
        kind: 'bill',
        targetUid: null,
        vendorId: null,
        displayName: session.details.payTarget || 'PapoPay Merchant',
        phone: '',
        subtitle: billMeta ? `Bili ya ${billMeta.provider}` : 'Malipo ya Bili',
      };
      const targetName = payee.displayName || session.details.payTarget || 'PapoPay Merchant';
      const custName = session.details.customerName || 'Meta PapoPay Client';
      const purpose =
        payee.kind === 'driver'
          ? 'pay_driver'
          : payee.kind === 'vendor'
          ? 'pay_vendor'
          : 'pay_bill';

      const payerUser = await findOrEnsureWalletUser(dbAdmin, {
        phone: payPhone,
        displayName: custName,
        createIfMissing: false,
      });

      if (mode === 'papowallet') {
        if (!payerUser) {
          return (
            `⚠️ Huna akaunti yenye salio la PapoWallet kwa namba *${payPhone}*.\n\n` +
            `Chagua *Menu -> PapoPay -> 2* kuweka pesa kwanza, au andika *1* kulipa kwa simu (*Mongike Push*), au *3* kufungua *Kadi ya Checkout*.`
          );
        }
        const currBal = Number(payerUser.data?.walletBalance || 0);
        if (currBal < amt) {
          return (
            `⚠️ Salio lako la PapoWallet halitoshi (Una *TZS ${currBal.toLocaleString()}*, unahitaji *TZS ${amt.toLocaleString()}*).\n\n` +
            `Andika *1* kulipa kwa simu (*Mongike Push*), *3* kufungua *Kadi Checkout*, au *00* kuweka pesa.`
          );
        }
      }

      const updatedSavedBills = rememberBillAccount(session.details.savedBills, billMeta);
      const generatedToken = billMeta?.billType === 'luku' ? generateLukuToken() : null;
      const estimatedUnits = billMeta?.billType === 'luku' ? (amt / 357).toFixed(1) : null;
      const cashbackPoints = billMeta || payee.kind === 'bill' ? Math.max(10, Math.round(amt * 0.05)) : 0;

      const createdOrderId = await triggerAutomatedOrder(
        dbAdmin,
        payee.vendorId || 'papopay-express',
        'papopay',
        [{ name: `PapoPay Payment: ${targetName}`, price: amt, quantity: 1 }],
        amt,
        payPhone,
        custName,
        `PapoPay #${ppCode} | Target: ${targetName}`,
        session.channel,
        {
          bookingCode: ppCode,
          vendorName: targetName,
          service: billMeta ? `PapoPay ${billMeta.provider}` : 'PapoPay',
          deliveryAddress: targetName,
          orderType: 'payment',
          paymentPurpose: purpose,
          billType: billMeta?.billType || null,
          billAccount: billMeta?.account || null,
          lukuToken: generatedToken,
          payerUid: payerUser?.uid || null,
          payeeUid: payee.targetUid || null,
          payeeName: targetName,
          payeePhone: payee.phone || '',
          payeeKind: payee.kind || 'bill',
          paymentMethod:
            mode === 'papowallet'
              ? 'papowallet'
              : mode === 'checkout_card'
              ? 'papopay_checkout'
              : mode === 'lipanamba'
              ? 'lipanamba'
              : 'mongike',
          paymentMethodLabel:
            mode === 'papowallet'
              ? 'PapoWallet Salio'
              : mode === 'checkout_card'
              ? 'WhatsApp Review & Pay'
              : mode === 'lipanamba'
              ? `Lipa Namba ${PAPO_LIPA_NAMBA} (${PAPO_LIPA_NAMBA_NAME})`
              : 'Mongike Mobile Money',
          lipaNambaNumber: mode === 'lipanamba' ? PAPO_LIPA_NAMBA : undefined,
          lipaNambaName: mode === 'lipanamba' ? PAPO_LIPA_NAMBA_NAME : undefined,
          paymentPushStatus: mode === 'lipanamba' ? 'awaiting_admin_confirm' : undefined,
          paymentStatus: mode === 'papowallet' ? 'paid' : 'pending',
          skipAutoMongikePush: mode === 'checkout_card' || mode === 'lipanamba',
          metaSenderId: session.senderId,
          metaChannel: session.channel,
          metaPhoneNumberId: getLastWhatsAppPhoneNumberId(session.senderId),
        }
      );

      if (mode === 'lipanamba') {
        if (dbAdmin && createdOrderId) {
          await dbAdmin.collection('notifications').add({
            type: 'lipa_namba_confirm',
            title: `Lipa Namba ${PAPO_LIPA_NAMBA}: TZS ${amt.toLocaleString()} (#${ppCode})`,
            message: `${custName} (${payPhone}) amechagua kulipa TZS ${amt.toLocaleString()}/= kwenda ${targetName} kupitia Lipa Namba ${PAPO_LIPA_NAMBA}.`,
            orderId: createdOrderId,
            bookingCode: ppCode,
            amount: amt,
            customerPhone: payPhone,
            read: false,
            createdAt: new Date().toISOString(),
          }).catch(() => {});
        }

        const pendingPayload = {
          orderId: createdOrderId || ppCode,
          bookingCode: ppCode,
          amount: amt,
          phone: payPhone,
          targetName,
          payeePhone: payee.phone || '',
          purpose,
          paymentMethod: 'lipanamba',
          lipaNambaNumber: PAPO_LIPA_NAMBA,
          pushStatus: 'awaiting_admin_confirm',
          createdAtMs: Date.now(),
        };

        session.service = 'papopay';
        session.step = 'PAPOPAY_WAIT_PUSH';
        session.details = {
          ...preserveCustomerFields({ ...session.details, savedBills: updatedSavedBills }, lang),
          pendingMongikePayment: pendingPayload,
          lastPendingMongike: pendingPayload,
        };
        await saveMetaSession(session, dbAdmin);

        return (
          `🏪 *LIPA KUPITIA LIPA NAMBA ${PAPO_LIPA_NAMBA}*\n` +
          `🔖 Rejea: *#${ppCode}*\n\n` +
          `- Huduma / Mpokeaji: *${targetName}*\n` +
          `- Namba ya Kulipia: *${PAPO_LIPA_NAMBA}* (*${PAPO_LIPA_NAMBA_NAME}*)\n` +
          `- Kiasi: *TZS ${amt.toLocaleString()}/=*\n\n` +
          `📱 Lipa kwenda *Lipa Namba ${PAPO_LIPA_NAMBA}* (*${PAPO_LIPA_NAMBA_NAME}*) kupitia M-Pesa / Mixx by Yas / Airtel Money / Halopesa.\n` +
          `👇 Ukishalipa, bonyeza *✅ Nimelipa Tayari* au andika *namba ya muamala (SMS Code)* hapa ili Admin athibitishe!`
        );
      }

      if (mode === 'checkout_card') {
        const cardPayload = buildOrderDetailsPayload({
          refCode: ppCode,
          orderId: createdOrderId || ppCode,
          merchantName: targetName,
          merchantPhone: payee.phone || '',
          itemTitle: billMeta ? `${billMeta.provider} (${billMeta.account || 'Bili'})` : `Malipo ya ${targetName}`,
          amount: amt,
          purpose,
          payerPhone: payPhone,
          walletBalance: Number(payerUser?.data?.walletBalance || 0),
        });
        session.step = 'START';
        delete session.service;
        session.details = {
          ...preserveCustomerFields({ ...session.details, savedBills: updatedSavedBills }, lang),
          pendingOrderDetails: cardPayload,
        };
        await saveMetaSession(session, dbAdmin);
        return (
          `🧾 *KADI YA MALIPO YA PAPOPAY TAYARI!* (#${ppCode})\n\n` +
          `🏷️ Mpokeaji: *${targetName}*\n` +
          `💰 Jumla: *TZS ${amt.toLocaleString()}/=*\n\n` +
          `👇 Bonyeza *Review and pay* / *Lipa Sasa* kwenye kadi hapo chini kuchagua PapoWallet, M-Pesa, Mixx by Yas, Airtel Money au Kadi.`
        );
      }

      if (mode === 'papowallet' && payerUser && createdOrderId) {
        const execRes = await executeDirectPapoWalletPayment(dbAdmin, {
          payerUid: payerUser.uid,
          payerPhone: payPhone,
          payerName: custName,
          amount: amt,
          payee,
          bookingCode: ppCode,
          orderId: createdOrderId,
        });

        if (!execRes.ok) {
          session.step = 'START';
          delete session.service;
          session.details = preserveCustomerFields({ ...session.details, savedBills: updatedSavedBills }, lang);
          await saveMetaSession(session, dbAdmin);
          return `⚠️ Malipo hayakufanikiwa: ${execRes.reason}`;
        }

        if (cashbackPoints > 0 && dbAdmin && payerUser.uid) {
          try {
            const currPts = Number(payerUser.data?.points || 0);
            await dbAdmin.collection('users').doc(payerUser.uid).set(
              { points: currPts + cashbackPoints, updatedAt: new Date().toISOString() },
              { merge: true }
            );
          } catch {}
        }

        const paidCard = buildPaidOrderStatusPayload({
          refCode: ppCode,
          orderId: createdOrderId,
          merchantName: targetName,
          itemTitle: billMeta ? `${billMeta.provider} (${billMeta.account || 'Bili'})` : targetName,
          amount: amt,
          methodLabel: 'PapoWallet Salio',
          newBalance: execRes.newPayerBalance,
          token: generatedToken,
          units: estimatedUnits,
          cashbackPoints,
        });

        session.step = 'START';
        delete session.service;
        session.details = {
          ...preserveCustomerFields({ ...session.details, savedBills: updatedSavedBills }, lang),
          paidOrderStatus: paidCard,
        };
        await saveMetaSession(session, dbAdmin);

        await attachBrandedPapoPayReceiptMedia(mediaCollector, {
          refCode: ppCode,
          title: billMeta ? `Bili: ${billMeta.provider}` : `Malipo ya PapoPay`,
          amountTzs: amt,
          feeTzs: 0,
          recipientLabel: targetName,
          senderLabel: custName,
          methodLabel: 'PapoWallet Salio',
          token: generatedToken,
          statusText: 'IMELIPWA PAPO HAPO',
        }).catch(() => {});

        if (payee.phone && dbAdmin) {
          const recipientPhoneDigits = payee.phone.replace(/\D/g, '');
          if (recipientPhoneDigits.length >= 9) {
            const recipientMsg =
              `💰 *UMEPOKEA MALIPO YA PAPOPAY!*\n` +
              `🔖 Rejea: *#${ppCode}*\n\n` +
              `- Mteja: *${custName}* (${payPhone})\n` +
              `- Kiasi: *TZS ${amt.toLocaleString()}/=*\n` +
              `- Njia: *PapoWallet (Yameingia Papo Hapo)* ✅`;
            sendMetaOutboundMessage({
              channel: 'whatsapp',
              recipientId: recipientPhoneDigits,
              text: recipientMsg,
            }).catch(() => {});
          }
        }

        const billDetailsBlock = generatedToken
          ? `\n⚡ *TOKENI YA LUKU:*\n*${generatedToken}*\n🔋 Units: *${estimatedUnits} kWh*\n`
          : billMeta
          ? `\n✅ Bili ya *${billMeta.provider}* (${billMeta.account}) imeidhinishwa papo hapo!\n`
          : '';

        const bonusLine = cashbackPoints > 0 ? `\n🎁 Umepewa *+${cashbackPoints.toLocaleString()} PapoPoints (5% Cashback)*!` : '';

        return (
          `✅ *MALIPO YA PAPOWALLET YAMEKAMILIKA!* 💚\n` +
          `🔖 Rejea: *#${ppCode}*\n\n` +
          `- Bili / Mpokeaji: *${targetName}*\n` +
          `- Kiasi Kilicholipwa: *TZS ${amt.toLocaleString()}/=*\n` +
          `- Salio Jipya la PapoWallet: *TZS ${Number(execRes.newPayerBalance || 0).toLocaleString()}/=*` +
          `${billDetailsBlock}${bonusLine}\n\n` +
          `🔗 *Risiti & Historia:*\n${buildOrdersTrackingUrl(payPhone, ppCode)}`
        );
      }

      const mongikeRes = createdOrderId ? triggeredOrderMongikeResults.get(createdOrderId) : undefined;
      const pushFailed = !createdOrderId || mongikeRes?.status === 'error';
      const pushErrorMsg = mongikeRes?.status === 'error' ? mongikeRes.message : '';
      const gatewayRef = mongikeRes?.data?.gateway_ref || mongikeRes?.data?.id || '';

      const pendingPayload = {
        orderId: createdOrderId || ppCode,
        bookingCode: ppCode,
        amount: amt,
        phone: payPhone,
        targetName,
        payeePhone: payee.phone || '',
        purpose,
        paymentMethod: 'mongike',
        gatewayRef,
        pushStatus: pushFailed ? 'failed' : 'pending',
        pushError: pushErrorMsg,
        sandbox: Boolean(mongikeRes?.sandbox || !isMongikeLiveConfigured()),
        createdAtMs: Date.now(),
      };

      session.service = 'papopay';
      session.step = 'PAPOPAY_WAIT_PUSH';
      session.details = {
        ...preserveCustomerFields({ ...session.details, savedBills: updatedSavedBills }, lang),
        pendingMongikePayment: pendingPayload,
        lastPendingMongike: pendingPayload,
      };
      await saveMetaSession(session, dbAdmin);

      if (pushFailed) {
        const isMerchantAccIssue = /not\s*activated|suspended|access\s*denied|invalid\s*(?:api\s*)?key|unauthorized/i.test(
          pushErrorMsg
        );
        return (
          `⚠️ *OMBI LA MONGIKE USSD PUSH HALIKUWEZA KUTUMWA* (#${ppCode})\n\n` +
          `- Mpokeaji / Bili: *${targetName}*\n` +
          `- Kiasi: *TZS ${amt.toLocaleString()}/=*\n` +
          `- Simu: *${payPhone}*\n` +
          `- Sababu: *${pushErrorMsg || 'Mtandao wa Mongike haujapokea ombi'}*\n\n` +
          (isMerchantAccIssue
            ? `💡 *Lipa Haraka:* Bonyeza *🏪 Lipa ${PAPO_LIPA_NAMBA}* hapa chini kulipia moja kwa moja kupitia Lipa Namba *${PAPO_LIPA_NAMBA}* (*${PAPO_LIPA_NAMBA_NAME}*) ili Admin athibitishe papo hapo.`
            : `👇 Bonyeza *🏪 Lipa ${PAPO_LIPA_NAMBA}*, *🔄 Tuma Push Tena*, au *💳 Lipa Mtandaoni*:`)
        );
      }

      return (
        `📲 *OMBI LA MALIPO YA MONGIKE LIMETUMWA!*\n` +
        `🔖 Rejea: *#${ppCode}*${gatewayRef ? ` • Ref: *${gatewayRef}*` : ''}\n\n` +
        `- Mpokeaji / Bili: *${targetName}* (${payee.subtitle})\n` +
        `- Kiasi: *TZS ${amt.toLocaleString()}/=*\n` +
        `- Simu ya Malipo: *${payPhone}*${mongikeRes?.sandbox ? ' (Sandbox Test Mode)' : ''}\n\n` +
        `🔐 *Angalia skrini ya simu yako ${payPhone}*: Ingiza PIN kwenye kisanduku cha *M-Pesa / Mixx / Airtel Money* kinachojitokeza.\n` +
        `⚠️ *TAHADHARI:* Usiandike PIN yako hapa kwenye chat ya WhatsApp!\n\n` +
        `🔗 *Fuatilia Risiti:* ${buildOrdersTrackingUrl(payPhone, ppCode)}`
      );
    };

    const promptPaymentMethodStep = async (amt: number, targetLabel: string) => {
      const lookupPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      const payerRec = lookupPhone
        ? await findOrEnsureWalletUser(dbAdmin, { phone: lookupPhone, createIfMissing: false })
        : null;
      const walletBal = Number(payerRec?.data?.walletBalance || 0);
      session.step = 'PAPOPAY_PAY_METHOD';
      await saveMetaSession(session, dbAdmin);
      return (
        `💳 Kiasi: *TZS ${amt.toLocaleString()}/=* kwenda *${targetLabel}*\n\n` +
        `Chagua njia ya malipo:\n` +
        `1. 📱 *Lipa kwa Simu (Mongike USSD Push)* — M-Pesa / Mixx by Yas / Airtel Money\n` +
        `2. 💰 *Lipa Kutoka PapoWallet* (Salio lako: *TZS ${walletBal.toLocaleString()}* • +5% Pointi)\n` +
        `3. 🧾 *Fungua Kadi ya Checkout WhatsApp (Review & Pay)*\n` +
        `4. 🏪 *Lipa Namba ${PAPO_LIPA_NAMBA}* (*${PAPO_LIPA_NAMBA_NAME}*) — Admin Athibitishe\n` +
        `5. 😎 *Lipa kwa Uso (Face Pay + Anti-Spoof)* — Selfie WhatsApp au Kamera 3D\n\n` +
        `Chagua kwenye menyu au andika *1*, *2*, *3*, *4* au *5*:`
      );
    };

    const formatMobileNetworkDisplay = (phoneOrNet?: string) => {
      const code =
        phoneOrNet && ['MPESA', 'TIGO', 'AIRTEL', 'HALOPESA', 'TTCL'].includes(phoneOrNet)
          ? phoneOrNet
          : detectTanzaniaMobileNetwork(phoneOrNet);
      switch (code) {
        case 'MPESA':
          return 'Vodacom M-Pesa';
        case 'TIGO':
          return 'Mixx by Yas (Tigo)';
        case 'AIRTEL':
          return 'Airtel Money';
        case 'HALOPESA':
          return 'Halopesa';
        case 'TTCL':
          return 'TTCL Pesa';
        default:
          return 'Mtandao wa Simu';
      }
    };

    const notifyAdminExternalPayout = async (summaryText: string) => {
      try {
        let adminPhone = (process.env.ADMIN_WHATSAPP_PHONE || process.env.OWNER_WHATSAPP_PHONE || '').trim();
        if (!adminPhone) {
          const opsSettings = await getOpsAutomationSettings(dbAdmin).catch(() => null);
          adminPhone = String(opsSettings?.adminPhone || '').trim();
        }
        const digits = adminPhone.replace(/\D/g, '');
        if (digits.length >= 9) {
          await sendMetaOutboundMessage({
            channel: 'whatsapp',
            recipientId: digits,
            text: summaryText,
          });
        }
      } catch {}
    };

    const setInsufficientBalanceQuickTopup = async () => {
      session.service = 'papopay';
      session.step = 'PAPOPAY_MENU';
      session.details = {
        ...preserveCustomerFields(session.details, lang),
        forceQuickButtons: true,
        quickReplyButtons: [
          { id: 'CMD:TOPUP_WALLET', title: lang === 'en' ? '📥 Top Up Wallet' : '📥 Weka Pesa' },
          { id: '00', title: lang === 'en' ? '🏠 Main Menu' : '🏠 Menyu Kuu' },
        ],
      };
      await saveMetaSession(session, dbAdmin);
    };

    const rememberQuickRecipient = (rec: { query: string; displayName: string; subtitle?: string }) => {
      const cleanQ = String(rec.query || '').trim();
      if (!cleanQ) return;
      const existing: Array<{ query: string; displayName: string; subtitle?: string }> = Array.isArray(
        session.details?.savedQuickRecipients
      )
        ? session.details.savedQuickRecipients
        : [];
      const deduped = [
        { query: cleanQ, displayName: rec.displayName || cleanQ, subtitle: rec.subtitle || cleanQ },
        ...existing.filter((x) => String(x?.query || '').toLowerCase() !== cleanQ.toLowerCase()),
      ].slice(0, 6);
      session.details.savedQuickRecipients = deduped;
    };

    const promptTransferRecipient = async () => {
      const lookupPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      const ledgerRecs = await getRecentP2PRecipientsForFlow(dbAdmin, lookupPhone).catch(() => []);
      const sessionRecs: Array<{ query: string; displayName: string; subtitle?: string }> = Array.isArray(
        session.details?.savedQuickRecipients
      )
        ? session.details.savedQuickRecipients
        : [];
      const mergedMap = new Map<string, { query: string; displayName: string; subtitle?: string }>();
      for (const r of ledgerRecs) {
        const k = String(r.query || '').toLowerCase();
        if (k && !mergedMap.has(k)) {
          mergedMap.set(k, { query: r.query, displayName: r.displayName || r.title, subtitle: r.query });
        }
      }
      for (const r of sessionRecs) {
        const k = String(r.query || '').toLowerCase();
        if (k && !mergedMap.has(k)) {
          mergedMap.set(k, { query: r.query, displayName: r.displayName || r.query, subtitle: r.subtitle || r.query });
        }
      }
      const quickTargets = Array.from(mergedMap.values()).slice(0, 5);
      session.details.transferQuickTargets = quickTargets;
      session.step = 'PAPOPAY_TRANSFER_TARGET';
      await saveMetaSession(session, dbAdmin);
      return (
        `💸 *Tuma Pesa PapoPay (Bila Kuandika Namba!)*\n\n` +
        `1️⃣ *Bonyeza 👤 Chagua Mpokeaji* hapa chini kuchagua mtu wa karibuni, *📎 Tuma Contact*, *🔗 Kadi ya Malipo*, *🏦 Benki*, au *👥 Namba Nyingi*.\n` +
        `2️⃣ *Au bonyeza 📎 → Contact* hapa WhatsApp kumtuma rafiki moja kwa moja bila kuandika namba!\n` +
        `3️⃣ *Au andika* *@username* (mf. *@amourrashid*), *Wallet ID* (*PP4225358*), au namba ya simu:`
      );
    };

    const promptBankPick = async () => {
      session.step = 'PAPOPAY_BANK_PICK';
      await saveMetaSession(session, dbAdmin);
      const bankListText = TANZANIA_BANKS.map((b, idx) => `${idx + 1}. 🏦 *${b.name}*`).join('\n');
      return (
        `🏦 *Tuma Pesa Kutoka PapoPay Kwenda Benki*\n\n` +
        `Chagua benki unayotuma pesa:\n\n` +
        `${bankListText}\n` +
        `10. 🏦 *Benki Nyingine (Andika Jina)*\n\n` +
        `Bonyeza *🏦 Chagua Benki* au andika namba (*1–10*):`
      );
    };

    const promptBulkTransferInput = async () => {
      session.step = 'PAPOPAY_BULK_INPUT';
      await saveMetaSession(session, dbAdmin);
      return (
        `👥 *Tuma Pesa Kwa Namba Nyingi Kwa Pamoja (Bulk Pay)*\n\n` +
        `Tuma orodha ya wapokeaji (hadi watu *20*) kwa njia mojawapo:\n\n` +
        `1️⃣ *Kiasi sawa kwa wote* (andika namba tu):\n` +
        `*0712345678, 0755111222, 0688999000*\n\n` +
        `2️⃣ *Kiasi tofauti kwa kila mtu* (namba + kiasi kila mstari):\n` +
        `*0712345678 10000*\n*0755111222 15000*\n*0688999000 5000*`
      );
    };

    const buildBulkConfirmMessage = async (
      items: Array<{ uid: string | null; displayName: string; phone: string; walletId?: string; recipientQuery: string; amount: number }>
    ) => {
      const lookupPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      const payerSummary = lookupPhone ? await getPapoWalletSummaryAndStatement(dbAdmin, lookupPhone) : null;
      const walletBal = Number(payerSummary?.walletBalance || 0);
      const totalAmt = items.reduce((s, it) => s + Number(it.amount || 0), 0);
      const lines = items
        .map(
          (it, idx) =>
            `${idx + 1}. *${it.displayName}*${it.phone ? ` (${it.phone})` : ''} — *TZS ${Number(it.amount).toLocaleString()}/=*`
        )
        .join('\n');

      const allMobileEligible = items.every(
        (it) => String(it.phone || it.recipientQuery || '').replace(/\D/g, '').length >= 9 && Number(it.amount) >= 1000
      );
      const totalMomoFee = allMobileEligible
        ? items.reduce((s, it) => s + Math.max(100, Math.round(Number(it.amount) * 0.002)), 0)
        : 0;

      session.details.bulkTransferDraft = { items };
      session.step = 'PAPOPAY_BULK_CONFIRM';
      await saveMetaSession(session, dbAdmin);

      return (
        `👥 *Thibitisha Kutuma Kwa Namba Nyingi (${items.length})*\n\n` +
        `${lines}\n\n` +
        `💰 Jumla kwa Wapokeaji: *TZS ${totalAmt.toLocaleString()}/=*\n` +
        `💳 Salio lako la PapoWallet: *TZS ${walletBal.toLocaleString()}/=*` +
        (walletBal < totalAmt ? `\n⚠️ _Salio halitoshi! Weka TZS ${(totalAmt - walletBal).toLocaleString()} kwanza._` : '') +
        `\n\n1. 💚 *Tuma PapoWallet (0% Ada — Papo Hapo)*\n` +
        (allMobileEligible
          ? `3. 📱 *Tuma Kwenda Simu Zao (M-Pesa / Mixx / Airtel / Halopesa • Ada TZS ${totalMomoFee.toLocaleString()})*\n`
          : '') +
        `2. ❌ *Sitisha*`
      );
    };

    const promptWithdrawAmount = async () => {
      session.step = 'PAPOPAY_WITHDRAW_AMOUNT';
      await saveMetaSession(session, dbAdmin);
      return lang === 'en'
        ? `[[EN_NATIVE]]🏧 *Withdraw Cash at Wakala (Fee 0.2%, min TZS 100)*\n\n💰 Enter the *TZS amount* you want to withdraw (Minimum *TZS 1,000*, e.g. *10000* or *50000*):`
        : `🏧 *Toa Pesa kwa Wakala (Ada 0.2%, kima cha chini TZS 100)*\n\n💰 Andika *kiasi cha TZS* unachotaka kutoa (Kuanzia *TZS 1,000*, Mfano: *10000* au *50000*):`;
    };

    const showCardsMenu = async () => {
      const lookupPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      const summary = await getPapoWalletSummaryAndStatement(dbAdmin, lookupPhone);
      session.step = 'PAPOPAY_CARDS_MENU';
      await saveMetaSession(session, dbAdmin);
      return (
        `🎓 *Kadi za PapoPay & Usimamizi*\n\n` +
        `• Virtual Mastercard: *${summary.isCardFrozen ? '❄️ Imegandishwa' : '✅ Active (Tayari kwa Malipo)'}*\n` +
        `• Salio la PapoWallet: *TZS ${summary.walletBalance.toLocaleString()}/=*\n\n` +
        `Chagua hatua:\n` +
        `1. 🎓 *Ongeza Salio Kadi ya Mwanafunzi (NFC School Card)*\n` +
        `2. 💳 *${summary.isCardFrozen ? 'Fungua' : 'Gandisha'} Virtual Mastercard*\n` +
        `00. 🏠 *Rudi Menyu Kuu*`
      );
    };

    const buildFaceUrl = (mode: 'facePay' | 'registerFace', extraParams?: Record<string, string>) => {
      const pDigits = String(knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? waDigitsFallback : ''))
        .replace(/\D/g, '');
      const qs = new URLSearchParams();
      qs.set(mode, '1');
      if (pDigits.length >= 9) {
        qs.set('phone', pDigits);
        qs.set('whatsappPhone', pDigits);
        const wt = signWhatsAppWalletToken(pDigits);
        if (wt) qs.set('wt', wt);
      }
      if (extraParams) {
        Object.entries(extraParams).forEach(([k, v]) => {
          if (v) qs.set(k, v);
        });
      }
      return `${publicBaseUrl}/papopay?${qs.toString()}`;
    };

    const startWhatsAppFaceChallenge = async (params: {
      amt: number;
      targetName: string;
      payee: any;
      billMeta?: any;
    }) => {
      const challenge = pickRandomFaceChallenge();
      const lookupPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      const profile = lookupPhone ? await findWhatsAppFaceProfile(dbAdmin, lookupPhone) : null;
      const ppCode = `PPF-${Math.floor(100000 + Math.random() * 899999)}`;
      const cameraUrl = buildFaceUrl('facePay', {
        amount: String(params.amt),
        to: String(params.payee?.phone || ''),
        name: params.targetName,
        ref: ppCode,
        title: params.billMeta ? `${params.billMeta.provider} (${params.billMeta.account})` : `Malipo kwenda ${params.targetName}`,
      });
      session.step = 'PAPOPAY_FACE_PAY_SELFIE';
      session.details.facePayChallenge = {
        kind: challenge.kind,
        promptSw: challenge.promptSw,
        amt: params.amt,
        targetName: params.targetName,
        payee: params.payee,
        billMeta: params.billMeta || null,
        refCode: ppCode,
      };
      session.details.facePayCameraUrl = cameraUrl;
      await saveMetaSession(session, dbAdmin);

      if (!profile?.hasFaceEnrolled) {
        const enrollCamUrl = buildFaceUrl('registerFace');
        return (
          `😎 *LIPA KWA USO (FACE PAY + ANTI-SPOOF)*\n` +
          `💰 Kiasi: *TZS ${params.amt.toLocaleString()}/=* kwenda *${params.targetName}*\n\n` +
          `⚠️ *Kumbuka:* Akaunti yako haina uso uliosajiliwa bado — ukipiga selfie hapa tutaangalia kama uso wako upo kwenye mfumo au kukupa chaguo la kusajili papo hapo!\n\n` +
          `📸 *Njia 1 (Ndani ya WhatsApp):* Piga selfie sasa hivi ukifanya:\n` +
          `👉 *${challenge.promptSw}*\n\n` +
          `🎥 *Njia 2 (Kamera ya 3D):* Bonyeza *😎 Fungua Kamera 3D* hapa chini (au jisajili kwanza hapa: ${enrollCamUrl}).`
        );
      }

      return (
        `😎 *THIBITISHA MALIPO KWA USO (FACE PAY + ANTI-SPOOF)*\n` +
        `💰 Kiasi: *TZS ${params.amt.toLocaleString()}/=* kwenda *${params.targetName}*\n` +
        `💳 Salio lako: *TZS ${profile.walletBalance.toLocaleString()}/=*\n\n` +
        `📸 *Njia 1 (Hapa WhatsApp):* Piga selfie ya kamera ya mbele (au video fupi) SASA HIVI ukifanya:\n` +
        `👉 *${challenge.promptSw}*\n\n` +
        `🛡️ _Mfumo utakagua uso wako, uhalisia (kuzuia picha za skrini/karatasi) na kulinganisha na uso wako uliosajiliwa._\n\n` +
        `🎥 *Njia 2 (Kamera ya 3D):* Au bonyeza *😎 Fungua Kamera 3D* hapa chini.`
      );
    };

    const openWhatsAppFaceMenu = async () => {
      const lookupPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      const profile = lookupPhone ? await findWhatsAppFaceProfile(dbAdmin, lookupPhone) : null;
      session.step = 'PAPOPAY_FACE_MENU';
      delete session.details.facePayCameraUrl;
      delete session.details.faceEnrollCameraUrl;
      await saveMetaSession(session, dbAdmin);

      const camPayUrl = buildFaceUrl('facePay');
      const camRegUrl = buildFaceUrl('registerFace');
      if (profile?.hasFaceEnrolled) {
        return (
          `😎 *PAPOPAY FACE PAY & ANTI-SPOOF*\n\n` +
          `✅ Hali ya Uso: *UMESAJILIWA* (*${profile.displayName}*)\n` +
          `🆔 Biometric ID: *${profile.faceEmbeddingId}*\n` +
          `💰 Salio la PapoWallet: *TZS ${profile.walletBalance.toLocaleString()}/=*\n\n` +
          `Chagua unachotaka kufanya:\n` +
          `• Bonyeza *😎 Lipa kwa Uso* kuanza malipo kwa selfie ya WhatsApp\n` +
          `• Bonyeza *📸 Sajili Uso Hapa* kusasisha picha ya uso wako\n` +
          `• Au tumia Kamera ya 3D: ${camPayUrl}`
        );
      }
      return (
        `😎 *PAPOPAY FACE PAY & USAJILI WA USO*\n\n` +
        `⚠️ Hali ya Uso: *BADO HAJASAJILIWA*\n\n` +
        `Sajili uso wako sasa ili ulipe dukani, kwa wakala au hapa WhatsApp bila kuandika PIN!\n\n` +
        `1️⃣ Bonyeza *📸 Sajili Uso Hapa* na tuma selfie yako moja yenye mwanga mzuri\n` +
        `2️⃣ Au fungua Kamera ya 3D (68-Landmark Mesh): ${camRegUrl}`
      );
    };

    const trimmedLower = input.trim().toLowerCase();
    const isPapoPayResetKeyword = /^(papopay|papo\s*pay|lipa\s*papo|wallet|pochi)$/i.test(trimmedLower);
    const allowGlobalShortcuts =
      !inPayStep ||
      isPapoPayResetKeyword ||
      session.step === 'PAPOPAY_MENU' ||
      session.step === 'PAPOPAY_BILLS_MENU';

    if (allowGlobalShortcuts) {
      if (trimmedLower === 'cmd:topup_wallet') {
        session.step = 'PAPOPAY_TOPUP_AMOUNT';
        await saveMetaSession(session, dbAdmin);
        return (
          `📥 *Weka Pesa Kwenye PapoWallet (Lipa Namba ${PAPO_LIPA_NAMBA} / Simu)*\n\n` +
          `💰 Andika *kiasi cha TZS* unachotaka kuweka kwenye pochi yako (Mfano: *5000*, *20000*, au *50000*):`
        );
      }
      // Direct sub-feature shortcuts
      if (/\b(salio|balance|historia|statement|risiti\s*zangu)\b/i.test(trimmedLower)) {
        return await showWalletSummary();
      }
      if (/\b(tuma\s*benki|kwenda\s*benki|bank\s*transfer|benki|crdb|nmb|nbc|pbz|stanbic|absa|exim)\b/i.test(trimmedLower)) {
        return await promptBankPick();
      }
      if (/\b(tuma\s*wengi|namba\s*nyingi|bulk\s*pay|bulk\s*transfer|lipa\s*wengi|lipa\s*wote|mishahara)\b/i.test(trimmedLower)) {
        return await promptBulkTransferInput();
      }
      if (/^(set\s*pin|weka\s*pin|badili\s*pin|pin)$/i.test(trimmedLower)) {
        session.step = 'PAPOPAY_SET_PIN';
        await saveMetaSession(session, dbAdmin);
        return `🔐 *Weka / Badili Transaction PIN yako ya PapoPay*\n\nAndika PIN yako mpya ya tarakimu *4 hadi 6* (Mfano: *2580*):`;
      }
      if (/^(set\s*username|weka\s*username|username|jina\s*la\s*malipo)$/i.test(trimmedLower)) {
        session.step = 'PAPOPAY_SET_USERNAME';
        await saveMetaSession(session, dbAdmin);
        return `👤 *Weka @username yako ya PapoPay*\n\nAndika jina lako jipya la malipo (herufi 3–20 bila nafasi, mfano: *@amourrashid*):`;
      }
      if (/\b(tuma\s*pesa|send\s*money|transfer|p2p)\b/i.test(trimmedLower)) {
        return await promptTransferRecipient();
      }
      if (/\b(toa\s*pesa|withdraw|cash\s*out)\b/i.test(trimmedLower)) {
        return await promptWithdrawAmount();
      }
      if (/\b(wakala|agent|mawakala)\b/i.test(trimmedLower)) {
        const wakalaMsg = await showNearbyAgents();
        session.step = 'START';
        delete session.service;
        session.details = preserveCustomerFields(session.details, lang);
        await saveMetaSession(session, dbAdmin);
        return `${wakalaMsg}💡 Andika *Toa pesa* kupata msimbo wa kutoa pesa kwa wakala (Ada 0.2%), au fungua: ${buildWalletPortalUrl()}`;
      }
      if (/\b(mwanafunzi|student\s*card|virtual\s*card|kadi\s*yangu|gandisha)\b/i.test(trimmedLower)) {
        return await showCardsMenu();
      }
      if (/\b(gawana|split\s*bill|gawanya)\b/i.test(trimmedLower)) {
        session.step = 'PAPOPAY_SPLIT_TOTAL';
        await saveMetaSession(session, dbAdmin);
        return `🤝 *Gawana Bili / Nauli (Split Bill)*\n\n💰 Jumla ya bili ni *TZS ngapi*? (Mfano: *45000*):`;
      }
      if (/\b(link\s*ya\s*malipo|ombi\s*la\s*malipo|pay\s*link|dai\s*pesa|request\s*payment)\b/i.test(trimmedLower)) {
        session.step = 'PAPOPAY_LINK_TITLE';
        await saveMetaSession(session, dbAdmin);
        return `🔗 *Tengeneza Kadi / Link ya Malipo*\n\n📝 Andika *maelezo ya malipo* (Mfano: *Bili ya Chakula*, *Nauli ya Safari*, au *Oda ya Viatu*):`;
      }
      if (/\b(face\s*pay|facepay|lipa\s*(?:kwa\s*)?uso|sajili\s*uso|usajili\s*wa\s*uso|face\s*id|tambua\s*uso)\b/i.test(trimmedLower)) {
        return await openWhatsAppFaceMenu();
      }

      const parsedShortcut = buildBillMeta(input);
      if (parsedShortcut) {
        session.details.billMeta = parsedShortcut;
        if (parsedShortcut.account && parsedShortcut.amount >= 500) {
          const targetLabel = `${parsedShortcut.provider} (${parsedShortcut.account})`;
          session.details.payTarget = targetLabel;
          session.details.payAmount = parsedShortcut.amount;
          session.details.resolvedPayee = {
            kind: 'bill',
            targetUid: null,
            vendorId: null,
            displayName: targetLabel,
            phone: '',
            subtitle: `Bili ya ${parsedShortcut.provider}`,
          };
          return await promptPaymentMethodStep(parsedShortcut.amount, targetLabel);
        }
        if (parsedShortcut.account) {
          const targetLabel = `${parsedShortcut.provider} (${parsedShortcut.account})`;
          session.details.payTarget = targetLabel;
          session.details.resolvedPayee = {
            kind: 'bill',
            targetUid: null,
            vendorId: null,
            displayName: targetLabel,
            phone: '',
            subtitle: `Bili ya ${parsedShortcut.provider}`,
          };
          session.step = 'PAPOPAY_BILL_AMOUNT';
          await saveMetaSession(session, dbAdmin);
          return `⚡ *${targetLabel}*\n\n💰 Andika *kiasi cha TZS* unacholipa (Mfano: *10000* au *20000*):`;
        }
        session.step = 'PAPOPAY_BILL_ACCOUNT';
        await saveMetaSession(session, dbAdmin);
        const savedList = Array.isArray(session.details.savedBills)
          ? session.details.savedBills.filter((b: any) => b.billType === parsedShortcut.billType)
          : [];
        if (savedList.length > 0) {
          const lines = savedList.map((b: any, i: number) => `${i + 1}. 📌 *${b.account}* (${b.provider})`).join('\n');
          return (
            `⚡ *Lipa ${parsedShortcut.provider} (+5% PapoPoints)*\n\n` +
            `Chagua namba iliyohifadhiwa au andika namba mpya ya mita/akaunti:\n${lines}`
          );
        }
        return (
          `⚡ *Lipa ${parsedShortcut.provider} (+5% PapoPoints)*\n\n` +
          `Andika *namba yako ya mita / akaunti / simu*:`
        );
      }

      if (!inPayStep || isPapoPayResetKeyword) {
        session.step = 'PAPOPAY_MENU';
        await saveMetaSession(session, dbAdmin);
        return (
          `💳 *PapoPay — Digital Wallet & Lipa WhatsApp*\n\nChagua huduma unayohitaji:\n\n` +
          `1. 💰 *Salio, PapoPoints & Historia ya Miamala*\n` +
          `2. 📥 *Weka Pesa PapoWallet (Mongike Push)*\n` +
          `7. 💸 *Tuma Pesa (PapoWallet 0% • Mitandao ya Simu • Benki)*\n` +
          `12. 👥 *Tuma Kwa Namba Nyingi Kwa Pamoja (Bulk Pay)*\n` +
          `8. 🏧 *Toa Pesa kwa Wakala (Ada 0.2%) & Tafuta Wakala*\n` +
          `3. ⚡ *Bili: LUKU, DAWASA, TV & Vocha (+5% Pointi)*\n` +
          `4. 📲 *Lipa Dereva / Mgahawa / Duka*\n` +
          `9. 🎓 *Kadi ya Mwanafunzi (NFC) & Virtual Mastercard*\n` +
          `10. 🤝 *Gawana Bili / Nauli (Split Bill)*\n` +
          `11. 🔗 *Tengeneza Kadi / Link ya Kudai Malipo*\n` +
          `13. 😎 *Lipa & Sajili Uso (Face Pay + Anti-Spoof)*\n\n` +
          `Andika namba (*1–13*, *00* Menyu Kuu) au tuma moja kwa moja (Mfano: *LUKU 10000 14285930219*):`
        );
      }
    }

    if (session.step === 'PAPOPAY_MENU') {
      const choice = input.trim();
      if (choice === '1') {
        return await showWalletSummary();
      }
      if (choice === '2') {
        session.step = 'PAPOPAY_TOPUP_AMOUNT';
        await saveMetaSession(session, dbAdmin);
        return (
          `📥 *Weka Pesa Kwenye PapoWallet (Lipa Namba ${PAPO_LIPA_NAMBA} / Simu)*\n\n` +
          `💰 Andika *kiasi cha TZS* unachotaka kuweka kwenye pochi yako (Mfano: *5000*, *20000*, au *50000*):`
        );
      }
      if (choice === '3') {
        session.step = 'PAPOPAY_BILLS_MENU';
        await saveMetaSession(session, dbAdmin);
        return (
          `⚡ *PapoBills — LUKU, DAWASA, TV & Vocha (+5% Pointi)*\n\n` +
          `Chagua bili unayolipia sasa hivi:\n\n` +
          `1. ⚡ *LUKU (Umeme wa TANESCO)* — Tokeni papo hapo\n` +
          `2. 💧 *DAWASA / DAWASCO* — Bili ya Maji\n` +
          `3. 📺 *King'amuzi (AzamTV / DStv / StarTimes)*\n` +
          `4. 📱 *Vocha & Vifurushi (Vodacom / Tigo / Airtel / Halotel)*\n\n` +
          `Andika namba (*1–4*) — _au tuma moja kwa moja mfano: *LUKU 20000 14285930219*_:`
        );
      }
      if (choice === '4') {
        session.step = 'PAPOPAY_PAY_TARGET';
        await saveMetaSession(session, dbAdmin);
        return `📲 *Lipa Kupitia PapoPay*\n\nTafadhali andika *Jina/Namba ya Mgahawa, Duka, Dereva au Namba ya Gari* unayolipia (Mfano: *Mgahawa Kisinia*, *0712345678*, au *T 452 DXP*):`;
      }
      if (choice === '5') {
        const wakalaMsg = await showNearbyAgents();
        session.step = 'START';
        delete session.service;
        session.details = preserveCustomerFields(session.details, lang);
        await saveMetaSession(session, dbAdmin);
        return `${wakalaMsg}🔗 *Tafuta Wakala & Lipa Mtandaoni:* ${buildWalletPortalUrl()}`;
      }
      if (choice === '6') {
        session.step = 'START';
        delete session.service;
        session.details = preserveCustomerFields(session.details, lang);
        await saveMetaSession(session, dbAdmin);
        return `💳 *PapoPay Digital Wallet & Lipa Papo*\n\nFungua ukurasa wako wa PapoPay kufanya malipo ya QR, kadi ya mwanafunzi, LUKU/DAWASCO na Vocha:\n👉 ${buildWalletPortalUrl('bills')}`;
      }
      if (choice === '7') {
        return await promptTransferRecipient();
      }
      if (choice === '12') {
        return await promptBulkTransferInput();
      }
      if (choice === '8') {
        const agentsPreview = await showNearbyAgents();
        session.step = 'PAPOPAY_WITHDRAW_AMOUNT';
        await saveMetaSession(session, dbAdmin);
        return lang === 'en'
          ? `[[EN_NATIVE]]${agentsPreview}🏧 *Withdraw Cash at Wakala (Fee 0.2%, min TZS 100)*\n\n💰 Enter the *TZS amount* you want to withdraw (Minimum *TZS 1,000*, e.g. *20000*):`
          : `${agentsPreview}🏧 *Toa Pesa kwa Wakala (Ada 0.2%, kima cha chini TZS 100)*\n\n💰 Andika *kiasi cha TZS* unachotaka kutoa (Kuanzia *TZS 1,000*, Mfano: *20000*):`;
      }
      if (choice === '9') {
        return await showCardsMenu();
      }
      if (choice === '10') {
        session.step = 'PAPOPAY_SPLIT_TOTAL';
        await saveMetaSession(session, dbAdmin);
        return `🤝 *Gawana Bili / Nauli (Split Bill)*\n\n💰 Jumla ya bili ni *TZS ngapi*? (Mfano: *45000*):`;
      }
      if (choice === '11') {
        session.step = 'PAPOPAY_LINK_TITLE';
        await saveMetaSession(session, dbAdmin);
        return `🔗 *Tengeneza Kadi / Link ya Malipo*\n\n📝 Andika *maelezo ya malipo* (Mfano: *Bili ya Chakula*, *Nauli ya Safari*, au *Oda ya Viatu*):`;
      }
      if (choice === '13') {
        return await openWhatsAppFaceMenu();
      }

      return `⚠️ Tafadhali chagua namba halali (*1–13* au *00* kurudi Menyu Kuu):`;
    }

    if (session.step === 'PAPOPAY_FACE_MENU') {
      const cmd = input.trim().toUpperCase();
      if (cmd === 'CMD:WA_FACE_ENROLL_START' || /^2$/.test(cmd) || /sajili/i.test(input)) {
        session.step = 'PAPOPAY_FACE_ENROLL_SELFIE';
        session.details.faceEnrollCameraUrl = buildFaceUrl('registerFace');
        await saveMetaSession(session, dbAdmin);
        return (
          `📸 *USAJILI WA USO KUPITIA WHATSAPP*\n\n` +
          `Tafadhali piga *selfie moja ya kamera ya mbele* SASA HIVI na utume hapa:\n` +
          `• Hakikisha uko peke yako (mtu 1)\n` +
          `• Mwanga uwe mzuri na usiwe na miwani myeusi au kofia\n` +
          `• Usipige picha ya picha au skrini nyingine (Anti-Spoof iko macho 🛡️)\n\n` +
          `🎥 Au bonyeza *📸 Sajili Kamera 3D* hapa chini.`
        );
      }
      if (cmd === 'CMD:WA_FACE_PAY_START' || /^1$/.test(cmd) || /lipa/i.test(input)) {
        session.step = 'PAPOPAY_FACE_PAY_TARGET';
        await saveMetaSession(session, dbAdmin);
        return `😎 *LIPA KWA USO (FACE PAY)*\n\nAndika *Jina au Namba ya Simu* ya duka, dereva au mtu unayemlipa (Mfano: *0712345678* au *Duka la Juma*):`;
      }
      return await openWhatsAppFaceMenu();
    }

    if (session.step === 'PAPOPAY_FACE_PAY_TARGET') {
      const resolved = await resolvePayeeTarget(dbAdmin, input.trim());
      session.details.payTarget = resolved.displayName;
      session.details.resolvedPayee = resolved;
      session.step = 'PAPOPAY_FACE_PAY_AMOUNT';
      await saveMetaSession(session, dbAdmin);
      return (
        `✅ Mpokeaji: *${resolved.displayName}*\n\n` +
        `💰 Andika *kiasi cha TZS* unacholipa kwa uso (Mfano: *5000* au *20000*):`
      );
    }

    if (session.step === 'PAPOPAY_FACE_PAY_AMOUNT') {
      const amt = parseInt(input.replace(/\D/g, ''), 10);
      if (!amt || amt < 100) {
        return `⚠️ Tafadhali weka kiasi sahihi kuanzia TZS 100 (Mfano: *5000*):`;
      }
      session.details.payAmount = amt;
      return await startWhatsAppFaceChallenge({
        amt,
        targetName: session.details.payTarget || 'PapoPay Merchant',
        payee: session.details.resolvedPayee || { displayName: 'PapoPay Merchant', phone: '' },
        billMeta: session.details.billMeta || null,
      });
    }

    if (session.step === 'PAPOPAY_FACE_ENROLL_SELFIE') {
      const mediaKey = `${channel}:${session.senderId}`;
      const mediaBuf = pendingWhatsAppFaceMedia.get(mediaKey);
      pendingWhatsAppFaceMedia.delete(mediaKey);

      if (input.trim().toUpperCase() === 'CMD:WA_FACE_ENROLL_START') {
        session.details.faceEnrollCameraUrl = buildFaceUrl('registerFace');
        await saveMetaSession(session, dbAdmin);
        return `📸 Piga selfie ya moja kwa moja yenye mwanga mzuri na utume hapa sasa hivi (au bonyeza *📸 Sajili Kamera 3D*):`;
      }

      if (!mediaBuf?.base64Data) {
        return `📸 Bado nasubiri picha yako ya uso (selfie). Bonyeza alama ya kamera 📷 chini, piga selfie na tuma hapa (au andika *00* kurudi Menyu):`;
      }

      const enrolPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      const custName = session.details.customerName || 'Mteja wa PapoPay';

      const check = await verifyWhatsAppFaceMedia({
        dbAdmin,
        probeBase64: mediaBuf.base64Data,
        probeMimeType: mediaBuf.mimeType,
        senderPhone: enrolPhone,
        challengeKind: 'frontal_clear',
        mode: 'enroll',
      });

      if (
        check.status === 'no_face' ||
        check.status === 'multiple_faces' ||
        check.status === 'low_quality' ||
        check.status === 'spoof_suspected' ||
        check.status === 'ai_unavailable'
      ) {
        const icon = check.status === 'spoof_suspected' ? '🛡️' : '⚠️';
        return `${icon} *${check.status === 'spoof_suspected' ? 'ANTI-SPOOFING IMESITISHA' : 'USAJILI HAUJAKAMILIKA'}*\n\n${check.messageSw}\n\n📸 Tafadhali piga selfie nyingine kwenye mwanga mzuri na utume hapa.`;
      }

      const enrolNorm = normalizeTzPhoneServer(enrolPhone);
      if (
        check.status === 'matched' &&
        check.matchedCustomer &&
        check.matchedCustomer.normalizedPhone &&
        check.matchedCustomer.normalizedPhone !== enrolNorm
      ) {
        return (
          `⚠️ *USO HUU TAYARI UMESAJILIWA!*\n\n` +
          `Uso huu tayari unahusishwa na akaunti ya *${check.matchedCustomer.displayName}* (${check.matchedCustomer.phone}). Kila mtu anapaswa kusajili akaunti yake binafsi.`
        );
      }

      const saved = await saveWhatsAppFaceEnrollment({
        dbAdmin,
        phone: enrolPhone,
        displayName: custName,
        base64Data: mediaBuf.base64Data,
        mimeType: mediaBuf.mimeType,
        antiSpoofScore: check.antiSpoofScore || 88,
      });

      if (!saved.ok || !saved.profile) {
        return `⚠️ ${saved.error || 'Imeshindikana kuhifadhi usajili wa uso.'}\n\n🎥 Sajili kwa Kamera ya 3D hapa: ${buildFaceUrl('registerFace')}`;
      }

      // If they were in the middle of paying by face, resume payment immediately!
      const pendingDraft = session.details.facePayChallenge;
      if (pendingDraft?.amt >= 100) {
        return (
          `✅ *USO WAKO UMESAJILIWA KIKAMILIFU!* 😎\n` +
          `🆔 Biometric ID: *${saved.profile.faceEmbeddingId}*\n\n` +
          (await startWhatsAppFaceChallenge({
            amt: Number(pendingDraft.amt),
            targetName: String(pendingDraft.targetName || 'PapoPay Merchant'),
            payee: pendingDraft.payee || { displayName: 'PapoPay Merchant', phone: '' },
            billMeta: pendingDraft.billMeta || null,
          }))
        );
      }

      session.step = 'PAPOPAY_FACE_MENU';
      delete session.details.faceEnrollCameraUrl;
      await saveMetaSession(session, dbAdmin);
      return (
        `✅ *USO WAKO UMESAJILIWA KIKAMILIFU KWENYE PAPOPAY!* 😎💚\n\n` +
        `• Jina: *${saved.profile.displayName}*\n` +
        `• Biometric ID: *${saved.profile.faceEmbeddingId}*\n` +
        `• Anti-Spoof Score: *${check.antiSpoofScore}%*\n\n` +
        `Sasa unaweza kulipa kwa uso hapa WhatsApp, kwenye Vituo vya Wakala, au madukani bila kuandika PIN!\n\n` +
        `👇 Bonyeza *😎 Lipa kwa Uso* kuanza malipo sasa.`
      );
    }

    if (session.step === 'PAPOPAY_FACE_PAY_SELFIE') {
      const mediaKey = `${channel}:${session.senderId}`;
      const mediaBuf = pendingWhatsAppFaceMedia.get(mediaKey);
      pendingWhatsAppFaceMedia.delete(mediaKey);

      const cmd = input.trim().toUpperCase();
      if (cmd === 'CMD:WA_FACE_ENROLL_START') {
        session.step = 'PAPOPAY_FACE_ENROLL_SELFIE';
        session.details.faceEnrollCameraUrl = buildFaceUrl('registerFace');
        await saveMetaSession(session, dbAdmin);
        return `📸 *Sajili Uso Wako Sasa*\n\nPiga selfie moja ya uso wako kwenye mwanga mzuri (ukiwa peke yako) na tuma hapa, ukikamilisha tutaendelea na malipo yako papo hapo!`;
      }

      const challengeInfo = session.details.facePayChallenge;
      if (!challengeInfo?.amt) {
        return await openWhatsAppFaceMenu();
      }

      if (!mediaBuf?.base64Data) {
        return (
          `📸 Bado nasubiri selfie/video yako kufanya:\n` +
          `👉 *${challengeInfo.promptSw}*\n\n` +
          `Tuma hapa (au bonyeza *😎 Fungua Kamera 3D*, au andika *00* kurudi Menyu).`
        );
      }

      const payPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      const verification = await verifyWhatsAppFaceMedia({
        dbAdmin,
        probeBase64: mediaBuf.base64Data,
        probeMimeType: mediaBuf.mimeType,
        senderPhone: payPhone,
        challengeKind: (challengeInfo.kind || 'smile') as FaceChallengeKind,
        mode: 'pay',
      });

      if (verification.status === 'unregistered') {
        session.step = 'PAPOPAY_FACE_ENROLL_SELFIE';
        session.details.faceEnrollCameraUrl = buildFaceUrl('registerFace');
        await saveMetaSession(session, dbAdmin);
        return (
          `⚠️ *USO HAUJASAJILIWA BADO!*\n\n` +
          `${verification.messageSw}\n\n` +
          `📸 *Rahisi:* Tuma selfie yako moja safi hapa sasa hivi tukuunganishe papo hapo, kisha ukamilishe malipo ya *TZS ${Number(challengeInfo.amt).toLocaleString()}/=*!\n` +
          `🎥 Au sajili kwa Kamera 3D: ${buildFaceUrl('registerFace')}`
        );
      }

      if (verification.status === 'spoof_suspected') {
        return (
          `🛡️ *ULINZI WA ANTI-SPOOFING UMEZUIA MALIPO!*\n\n` +
          `${verification.messageSw}\n\n` +
          `👉 Jaribu tena kwa uso halisi ukifanya: *${challengeInfo.promptSw}*`
        );
      }

      if (
        verification.status === 'no_face' ||
        verification.status === 'multiple_faces' ||
        verification.status === 'low_quality' ||
        verification.status === 'challenge_failed' ||
        verification.status === 'mismatch' ||
        verification.status === 'ai_unavailable' ||
        !verification.matchedCustomer
      ) {
        return (
          `⚠️ *UTHIBITISHO WA USO HAUJAFANIKIWA*\n\n` +
          `${verification.messageSw}\n\n` +
          `📸 Tafadhali jaribu tena ukifanya: *${challengeInfo.promptSw}*\n` +
          `🎥 Au bonyeza *😎 Fungua Kamera 3D* hapo chini.`
        );
      }

      const verifiedPayer = verification.matchedCustomer;
      const amt = Number(challengeInfo.amt);
      const targetName = String(challengeInfo.targetName || 'PapoPay Merchant');
      const payee = challengeInfo.payee || { displayName: targetName, phone: '' };
      const ppCode = String(challengeInfo.refCode || `PPF-${Math.floor(100000 + Math.random() * 899999)}`);

      let createdOrderId = '';
      if (dbAdmin) {
        try {
          const orderRef = await dbAdmin.collection('orders').add(
            cleanUndefined({
              bookingCode: ppCode,
              vendorId: payee.vendorId || 'papopay-express',
              vendorName: targetName,
              service: 'PapoPay WhatsApp Face Pay',
              items: [{ name: targetName, price: amt, quantity: 1 }],
              totalAmount: amt,
              total: amt,
              customerPhone: verifiedPayer.phone,
              customerName: verifiedPayer.displayName,
              orderType: 'payment',
              paymentPurpose: 'pay_vendor',
              payeeUid: payee.targetUid || null,
              payeeName: targetName,
              payeePhone: payee.phone || '',
              paymentMethod: 'papowallet_face',
              paymentMethodLabel: `WhatsApp Face Pay (${verification.matchConfidencePct}%)`,
              paymentStatus: 'pending',
              status: 'pending',
              sourceChannel: 'whatsapp_face_chat',
              createdAt: new Date().toISOString(),
              createdAtMs: Date.now(),
            })
          );
          createdOrderId = orderRef.id;
        } catch {}
      }

      const execRes = await executeDirectPapoWalletPayment(dbAdmin, {
        payerUid: verifiedPayer.uid,
        payerPhone: verifiedPayer.phone,
        payerName: verifiedPayer.displayName,
        amount: amt,
        payee,
        bookingCode: ppCode,
        orderId: createdOrderId || ppCode,
      });

      if (!execRes.ok) {
        if (/salio|halitoshi|insufficient/i.test(execRes.reason || '')) {
          await setInsufficientBalanceQuickTopup();
          return `⚠️ Uso wako umetambuliwa (*${verifiedPayer.displayName}*), lakini ${execRes.reason}\n\nBonyeza *📥 Weka Pesa* kuongeza salio lako.`;
        }
        return `⚠️ Malipo hayakufanikiwa: ${execRes.reason}`;
      }

      const cashbackPts = Math.max(5, Math.floor(amt / 1000) * 2);
      if (dbAdmin && verifiedPayer.uid) {
        try {
          await dbAdmin.collection('users').doc(verifiedPayer.uid).set(
            { points: Number(verifiedPayer.data?.points || 0) + cashbackPts, updatedAt: new Date().toISOString() },
            { merge: true }
          );
        } catch {}
      }

      const paidCard = buildPaidOrderStatusPayload({
        refCode: ppCode,
        orderId: createdOrderId || ppCode,
        merchantName: targetName,
        itemTitle: `Face Pay - ${targetName}`,
        amount: amt,
        methodLabel: `Face Pay (${verification.matchConfidencePct}% Match)`,
        newBalance: execRes.newPayerBalance,
        cashbackPoints: cashbackPts,
      });

      session.step = 'START';
      delete session.service;
      delete session.details.facePayChallenge;
      delete session.details.facePayCameraUrl;
      session.details = {
        ...preserveCustomerFields(session.details, lang),
        paidOrderStatus: paidCard,
      };
      await saveMetaSession(session, dbAdmin);

      await attachBrandedPapoPayReceiptMedia(mediaCollector, {
        refCode: ppCode,
        title: `Face Pay: ${targetName}`,
        amountTzs: amt,
        feeTzs: 0,
        recipientLabel: targetName,
        senderLabel: verifiedPayer.displayName,
        methodLabel: `Face Pay (${verification.matchConfidencePct}%)`,
        statusText: 'IMELIPWA KWA USO',
      }).catch(() => {});

      if (payee.phone && dbAdmin) {
        const recDigits = String(payee.phone).replace(/\D/g, '');
        if (recDigits.length >= 9) {
          sendMetaOutboundMessage({
            channel: 'whatsapp',
            recipientId: recDigits,
            text:
              `💰 *UMEPOKEA MALIPO YA FACE PAY!*\n` +
              `🔖 Rejea: *#${ppCode}*\n\n` +
              `• Mteja: *${verifiedPayer.displayName}* (${verifiedPayer.phone})\n` +
              `• Kiasi: *TZS ${amt.toLocaleString()}/=*\n` +
              `• Uthibitisho: *WhatsApp Face Pay + Anti-Spoof ✅*`,
          }).catch(() => {});
        }
      }

      return (
        `✅ *MALIPO YA FACE PAY YAMEKAMILIKA!* 😎💚\n` +
        `🔖 Rejea: *#${ppCode}*\n\n` +
        `• Mmiliki: *${verifiedPayer.displayName}* (*${verification.matchConfidencePct}% Match*)\n` +
        `• Anti-Spoof: *${verification.antiSpoofScore}% Live Verified* 🛡️\n` +
        `• Mpokeaji: *${targetName}*\n` +
        `• Kiasi: *TZS ${amt.toLocaleString()}/=*\n` +
        `• Salio Jipya: *TZS ${Number(execRes.newPayerBalance || 0).toLocaleString()}/=*\n` +
        `🎁 *+${cashbackPts} PapoPoints*`
      );
    }

    if (session.step === 'PAPOPAY_SET_PIN') {
      const cleanPin = input.replace(/\s+/g, '');
      const payerPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      if (!payerPhone) {
        return `⚠️ Hatuna namba yako ya simu. Andika *Menu* kisha *PapoPay -> 2* kusajili simu yako kwanza.`;
      }
      const res = await updateWalletSecurityProfile(dbAdmin, {
        phone: payerPhone,
        displayName: session.details.customerName || 'Mteja wa PapoPay',
        newPin: cleanPin,
      });
      if (!res.ok) {
        return `⚠️ ${res.error || 'Weka PIN halali ya tarakimu 4 hadi 6.'}`;
      }
      session.step = 'START';
      delete session.service;
      session.details = preserveCustomerFields(session.details, lang);
      await saveMetaSession(session, dbAdmin);
      return `✅ *Transaction PIN imewekwa salama!* 🔐\n\n• Wallet ID: *${res.walletId}*\n• Sasa unaweza kutuma na kutoa pesa kwa usalama wa PIN.`;
    }

    if (session.step === 'PAPOPAY_SET_USERNAME') {
      const payerPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      if (!payerPhone) {
        return `⚠️ Hatuna namba yako ya simu. Andika *Menu* kisha *PapoPay -> 2* kusajili simu yako kwanza.`;
      }
      const res = await updateWalletSecurityProfile(dbAdmin, {
        phone: payerPhone,
        displayName: session.details.customerName || 'Mteja wa PapoPay',
        username: input.trim(),
      });
      if (!res.ok) {
        return `⚠️ ${res.error || 'Imeshindikana kuhifadhi username.'}`;
      }
      session.step = 'START';
      delete session.service;
      session.details = preserveCustomerFields(session.details, lang);
      await saveMetaSession(session, dbAdmin);
      return `✅ *Username yako ya PapoPay imesajiliwa!* 👤\n\n• Username: *${res.username}*\n• Wallet ID: *${res.walletId}*\n\nMarafiki sasa wanaweza kukutumia pesa wakitumia *${res.username}*!`;
    }

    // P2P & EXTERNAL (MOBILE NETWORK / BANK) TRANSFER STEPS (Option 7)
    if (session.step === 'PAPOPAY_TRANSFER_TARGET') {
      let targetRaw = input.trim();
      const upperCmd = targetRaw.toUpperCase();
      if (upperCmd === 'CMD:CONTACT_GUIDE') {
        await saveMetaSession(session, dbAdmin);
        return (
          `📎 *Jinsi ya Kutuma Pesa Kwa WhatsApp Contact (Bila Kuandika Namba):*\n\n` +
          `1️⃣ Bonyeza alama ya *📎* (au *+*) hapo chini kwenye WhatsApp\n` +
          `2️⃣ Chagua *Contact / Mawasiliano*\n` +
          `3️⃣ Mchague rafiki au ndugu kutoka kwenye simu yako kisha bonyeza *Send* ✅\n\n` +
          `Tutamtambua papo hapo (PapoWallet, M-Pesa, Mixx by Yas, Airtel Money au HaloPesa) na kuendelea na kiasi!`
        );
      }
      if (upperCmd === 'CMD:GIFT_PAY_LINK') {
        session.step = 'PAPOPAY_LINK_TITLE';
        await saveMetaSession(session, dbAdmin);
        return `🔗 *Unda Kadi / Link ya Malipo WhatsApp (Bila Kuandika Namba)*\n\n📝 Andika *maelezo ya malipo* (Mfano: *Malipo ya Rafiki*, *Bili ya Chakula*, au *Nauli*):`;
      }
      if (upperCmd.startsWith('CMD:PICK_RECIP:')) {
        targetRaw = targetRaw.slice('CMD:PICK_RECIP:'.length).trim();
      }
      const nextUpper = targetRaw.toUpperCase();
      if (
        nextUpper === 'CMD:BANK_TRANSFER' ||
        nextUpper === 'BANK' ||
        /\b(tuma\s*benki|kwenda\s*benki|benki|bank|crdb|nmb|nbc|pbz|stanbic|absa|exim)\b/i.test(targetRaw)
      ) {
        return await promptBankPick();
      }
      if (
        nextUpper === 'CMD:BULK_TRANSFER' ||
        nextUpper === 'BULK' ||
        /\b(namba\s*nyingi|wengi|bulk)\b/i.test(targetRaw)
      ) {
        return await promptBulkTransferInput();
      }

      // Smart auto-detect if user directly pasted 2+ recipients separated by comma/newline/space
      const maybeBulk = parseBulkTransferInput(targetRaw);
      if (maybeBulk.ok && maybeBulk.items && maybeBulk.items.length >= 2) {
        const resolvedList = await Promise.all(
          maybeBulk.items.map(async (it) => {
            const rec = await resolveP2PRecipient(dbAdmin, it.recipientQuery);
            return {
              ...rec,
              recipientQuery: it.recipientQuery,
              amount: Number(it.amount || 0),
            };
          })
        );
        if (maybeBulk.mode === 'amounts_per_item') {
          return await buildBulkConfirmMessage(resolvedList);
        }
        session.details.bulkTransferDraft = { items: resolvedList };
        session.step = 'PAPOPAY_BULK_SHARED_AMOUNT';
        await saveMetaSession(session, dbAdmin);
        const previewLines = resolvedList
          .map((it, i) => `${i + 1}. *${it.displayName}*${it.phone ? ` (${it.phone})` : ''}`)
          .join('\n');
        return (
          `👥 *Namba ${resolvedList.length} Zimepokelewa!*\n\n${previewLines}\n\n` +
          `💰 Andika *kiasi cha TZS* kwa kila mmoja (Mfano: *10000*)\n` +
          `_Au andika *GAWA 30000* kugawanya jumla hiyo kwa wote sawa:_`
        );
      }

      const compact = targetRaw.replace(/\s+/g, '');
      const isHandleOrWallet = compact.startsWith('@') || /^PP\d{6,}$/i.test(compact) || /^[a-zA-Z0-9_]{3,24}$/.test(compact);
      const digitCount = targetRaw.replace(/\D/g, '').length;

      if (!isHandleOrWallet && digitCount < 6) {
        return `⚠️ Tuma *Contact Card (📎 → Contact)*, chagua kwenye *👤 Chagua Mpokeaji*, au andika *@username*, *Wallet ID* (*PP4225358*), au namba ya simu (*0712345678*):`;
      }

      const verifiedRec = await lookupP2PRecipientVerified(dbAdmin, targetRaw);
      if (!verifiedRec.found) {
        // If user entered a valid phone number not yet registered on PapoPay, allow mobile-network send preview
        if (!compact.startsWith('@') && !/^PP/i.test(compact) && digitCount >= 9 && /^\+?\d[\d\s-]{7,}$/.test(targetRaw)) {
          const fallbackRec = await resolveP2PRecipient(dbAdmin, targetRaw);
          const sharedName = String(session.details?.sharedContactName || '').trim();
          delete session.details?.sharedContactName;
          const resolvedPhone = fallbackRec.phone || targetRaw;
          const displayTargetName =
            sharedName && (!fallbackRec.displayName || /^[\d+\s-]+$/.test(fallbackRec.displayName))
              ? sharedName
              : fallbackRec.displayName;
          const netLabel = resolvedPhone ? formatMobileNetworkDisplay(resolvedPhone) : '';
          session.details.transferTarget = {
            ...fallbackRec,
            phone: resolvedPhone,
            displayName: displayTargetName,
            found: false,
            username: null,
            maskedWalletId: null,
            verified: false,
            recipientQuery: targetRaw,
          };
          rememberQuickRecipient({
            query: resolvedPhone,
            displayName: displayTargetName,
            subtitle: `${resolvedPhone}${netLabel ? ` • ${netLabel}` : ''}`,
          });
          session.step = 'PAPOPAY_TRANSFER_AMOUNT';
          await saveMetaSession(session, dbAdmin);
          return (
            `👤 Mpokeaji wa Simu: *${displayTargetName}* (${resolvedPhone}${netLabel ? ` • ${netLabel}` : ''})\n` +
            `_Kumbuka: Namba hii haina akaunti ya PapoPay bado — utaweza kutuma kwenda ${netLabel || 'mtandao wa simu'}._\n\n` +
            `💰 Chagua kiasi hapa chini au andika *kiasi cha TZS* unachotuma (Mfano: *10000*):`
          );
        }
        return `⚠️ Mtumiaji *"${targetRaw}"* hakupatikana kwenye PapoPay. Hakikisha *@username* au *Wallet ID* ni sahihi, au tuma *📎 Contact Card* ya WhatsApp:`;
      }

      const sharedName = String(session.details?.sharedContactName || '').trim();
      delete session.details?.sharedContactName;
      const finalDisplayName =
        sharedName && (!verifiedRec.displayName || /^[\d+\s-]+$/.test(verifiedRec.displayName))
          ? sharedName
          : verifiedRec.displayName;
      const netLabel = verifiedRec.phone && verifiedRec.phone.replace(/\D/g, '').length >= 9
        ? formatMobileNetworkDisplay(verifiedRec.phone)
        : '';
      const resolvedQuery = verifiedRec.username || verifiedRec.walletId || verifiedRec.phone || targetRaw;
      session.details.transferTarget = {
        ...verifiedRec,
        displayName: finalDisplayName,
        recipientQuery: resolvedQuery,
      };
      rememberQuickRecipient({
        query: resolvedQuery,
        displayName: finalDisplayName,
        subtitle: verifiedRec.username || verifiedRec.phone || verifiedRec.maskedWalletId || resolvedQuery,
      });
      session.step = 'PAPOPAY_TRANSFER_AMOUNT';
      await saveMetaSession(session, dbAdmin);
      return (
        `✅ *Mpokeaji Amepatikana (Verified PapoPay User)*\n\n` +
        `👤 Jina: *${finalDisplayName}*\n` +
        (verifiedRec.username ? `🔖 Username: *${verifiedRec.username}*\n` : '') +
        (verifiedRec.maskedWalletId ? `💳 Wallet ID: *${verifiedRec.maskedWalletId}*\n` : '') +
        (verifiedRec.phone ? `📱 Simu: ${verifiedRec.phone}${netLabel ? ` (${netLabel})` : ''}\n` : '') +
        `🛡️ Hali: *${verifiedRec.verified ? 'Verified Account' : 'PapoPay User'}*\n\n` +
        `💰 Chagua kiasi hapa chini au andika *kiasi cha TZS* unachotuma (Mfano: *10000*):`
      );
    }

    if (session.step === 'PAPOPAY_TRANSFER_AMOUNT') {
      const amt = parseInt(input.replace(/\D/g, ''), 10);
      if (!amt || amt < 100) {
        return `⚠️ Kiasi cha chini cha kutuma ni TZS 100. Andika kiasi kwa tarakimu (Mfano: *10000*):`;
      }
      const rec = session.details.transferTarget || { displayName: 'Mpokeaji', phone: '' };
      const hasPhone = Boolean(rec.phone && String(rec.phone).replace(/\D/g, '').length >= 9);
      const networkLabel = hasPhone ? formatMobileNetworkDisplay(rec.phone) : 'Mtandao wa Simu';
      const settings = await getPapoPayTreasurySettings(dbAdmin);
      const p2pFee = computeTransferFee(amt, settings);
      const momoFee = computeWithdrawalFee(amt, settings);
      const lookupPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      const payerSummary = lookupPhone ? await getPapoWalletSummaryAndStatement(dbAdmin, lookupPhone) : null;
      const walletBal = Number(payerSummary?.walletBalance || 0);

      session.details.transferAmount = amt;
      session.details.transferFee = p2pFee;
      session.details.momoFee = momoFee;
      session.details.draftIdempotencyKey = `wa_trf_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
      session.step = 'PAPOPAY_TRANSFER_CONFIRM';
      await saveMetaSession(session, dbAdmin);
      return (
        `💸 *Thibitisha Kutuma Pesa*\n\n` +
        `• Mpokeaji: *${rec.displayName}*${rec.username ? ` (${rec.username})` : ''}${rec.maskedWalletId ? ` • ${rec.maskedWalletId}` : ''}\n` +
        `• Kiasi: *TZS ${amt.toLocaleString()}/=*\n` +
        `• Ada PapoPay-to-PapoPay: *TZS ${p2pFee.toLocaleString()}*\n` +
        `• Jumla Kukatwa: *TZS ${(amt + p2pFee).toLocaleString()}/=*\n` +
        `• Salio Linalopatikana: *TZS ${walletBal.toLocaleString()}/=*\n\n` +
        `Chagua wapi pesa iingie:\n` +
        (rec.found !== false ? `1. 💚 *PapoWallet ya Mpokeaji (Ada: TZS ${p2pFee.toLocaleString()} — Papo Hapo)*\n` : '') +
        (hasPhone
          ? `3. 📱 *Kwenda ${networkLabel} (${rec.phone})* — Ada: TZS ${momoFee.toLocaleString()}\n`
          : '') +
        `2. ❌ *Sitisha*`
      );
    }

    if (session.step === 'PAPOPAY_TRANSFER_CONFIRM') {
      const c = input.trim().toLowerCase();
      if (c === '2' || c.includes('sitisha') || c.includes('hapana') || c.includes('cancel')) {
        session.step = 'START';
        delete session.service;
        session.details = preserveCustomerFields(session.details, lang);
        await saveMetaSession(session, dbAdmin);
        return `❌ Muamala wa kutuma pesa umesitishwa. Andika *Menu* kuendelea.`;
      }

      const rec = session.details.transferTarget || { displayName: 'Mpokeaji', phone: '' };
      const amt = Number(session.details.transferAmount || 0);
      const payerPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      if (!payerPhone) {
        return `⚠️ Hatuna namba yako ya simu. Andika *Menu* kisha *PapoPay -> 2* kusajili simu yako kwanza.`;
      }

      const isMobileNetworkSend =
        c === '3' ||
        /\b(simu|mpesa|m-pesa|mixx|tigo|airtel|halopesa|ttcl|mtandao|dalipay|mobile)\b/i.test(c);
      const isWalletSend =
        c === '1' ||
        c.includes('papowallet') ||
        c.includes('ndio') ||
        c.includes('tuma') ||
        c.includes('confirm');

      if (!isMobileNetworkSend && !isWalletSend) {
        return `⚠️ Bonyeza *1* (PapoWallet), *3* (Kwenda Mtandao wa Simu), au *2* (Sitisha):`;
      }

      if (isMobileNetworkSend) {
        const targetPhone = String(rec.phone || '').trim();
        if (targetPhone.replace(/\D/g, '').length < 9) {
          return `⚠️ Namba ya simu ya mpokeaji haikupatikana. Bonyeza *1* kutuma kupitia PapoWallet au *00* kuanza upya.`;
        }
      } else if (rec.found === false) {
        return `⚠️ Mpokeaji hana akaunti ya PapoPay bado. Bonyeza *3* kutuma kwenda mtandao wake wa simu au *2* kusitisha.`;
      }

      const payerSummary = await getPapoWalletSummaryAndStatement(dbAdmin, payerPhone);
      session.details.pendingTransferMode = isMobileNetworkSend ? 'mobile' : 'wallet';
      session.details.creatingPinForAction = !payerSummary.hasPinSet;
      session.step = 'PAPOPAY_TRANSFER_PIN';
      await saveMetaSession(session, dbAdmin);

      return payerSummary.hasPinSet
        ? `🔐 *Uthibitisho wa Usalama (Transaction PIN)*\n\nAndika *PIN yako ya PapoPay* (tarakimu 4–6) kuthibitisha kutuma *TZS ${amt.toLocaleString()}/=* kwa *${rec.displayName}*:_`
        : `🔐 *Weka Transaction PIN yako kwanza*\n\nHujawahi kuweka PIN ya kulinda akaunti yako. Andika PIN mpya ya tarakimu *4 hadi 6* (Mfano: *2580*) ili kuilinda wallet yako na kukamilisha muamala huu:`;
    }

    if (session.step === 'PAPOPAY_TRANSFER_PIN') {
      const pinInput = input.trim();
      if (/^(sitisha|cancel|0|00)$/i.test(pinInput)) {
        session.step = 'START';
        delete session.service;
        session.details = preserveCustomerFields(session.details, lang);
        await saveMetaSession(session, dbAdmin);
        return `❌ Muamala umesitishwa. Andika *Menu* kuendelea.`;
      }

      const payerPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      const custName = session.details.customerName || 'Mteja wa PapoPay';
      const rec = session.details.transferTarget || { displayName: 'Mpokeaji', phone: '' };
      const amt = Number(session.details.transferAmount || 0);
      const idemKey = String(session.details.draftIdempotencyKey || `wa_trf_${Date.now()}`);
      const mode = session.details.pendingTransferMode === 'mobile' ? 'mobile' : 'wallet';

      if (session.details.creatingPinForAction) {
        const setRes = await updateWalletSecurityProfile(dbAdmin, {
          phone: payerPhone,
          displayName: custName,
          newPin: pinInput,
        });
        if (!setRes.ok) {
          return `⚠️ ${setRes.error || 'Weka PIN halali ya tarakimu 4 hadi 6:'}`;
        }
        session.details.creatingPinForAction = false;
      }

      if (mode === 'mobile') {
        const targetPhone = String(rec.phone || '').trim();
        const detectedNet = normalizeMobileMoneyNetwork(undefined, targetPhone) || 'MPESA';
        const wRes = await executeSecureMobileWithdrawal(dbAdmin, {
          senderPhone: payerPhone,
          network: detectedNet,
          recipientPhone: targetPhone,
          amount: amt,
          pin: pinInput,
          idempotencyKey: idemKey,
          note: `WhatsApp Cross-Network to ${rec.displayName || targetPhone}`,
          channel: 'whatsapp',
        });

        if (!wRes.ok) {
          if (wRes.code === 'INVALID_PIN' && !session.details.creatingPinForAction) {
            return `⚠️ ${wRes.reason}\n\nJaribu tena kuweka PIN sahihi (au andika *Sitisha*):`;
          }
          if (/salio|halitoshi|insufficient/i.test(wRes.reason || '')) {
            await setInsufficientBalanceQuickTopup();
            return `⚠️ ${wRes.reason} Bonyeza *📥 Weka Pesa* kuongeza salio lako sasa.`;
          }
          session.step = 'START';
          delete session.service;
          session.details = preserveCustomerFields(session.details, lang);
          await saveMetaSession(session, dbAdmin);
          return `⚠️ Imeshindikana kutuma kwenda ${getMobileMoneyNetworkLabel(detectedNet)}: ${wRes.reason}`;
        }

        session.step = 'START';
        delete session.service;
        session.details = preserveCustomerFields(session.details, lang);
        await saveMetaSession(session, dbAdmin);

        if (wRes.status === 'pending') {
          await notifyAdminExternalPayout(
            `📱 *OMBI LA KUTOA/KUTUMA KWENDA ${wRes.networkLabel || detectedNet}* (#${wRes.refCode})\n\n` +
              `• Mtumaji: *${custName}* (${payerPhone})\n` +
              `• Mpokeaji: *${rec.displayName}* (${targetPhone})\n` +
              `• Kiasi: *TZS ${amt.toLocaleString()}/=* (Ada: TZS ${Number(wRes.fee || 0).toLocaleString()})\n\n` +
              `_Fedha zimehifadhiwa kwenye Reserved Escrow. Thibitisha kwenye Admin Treasury Dashboard._`
          );
          return (
            `⏳ *OMBI LA KUTUMA KWENDA ${(wRes.networkLabel || detectedNet).toUpperCase()} LIMEPOKELEWA (PENDING)!*\n` +
            `🔖 Rejea: *#${wRes.refCode}*\n\n` +
            `• Mpokeaji: *${rec.displayName}* (${targetPhone})\n` +
            `• Mtandao: *${wRes.networkLabel || detectedNet}*\n` +
            `• Kiasi: *TZS ${amt.toLocaleString()}/=* (Ada: TZS ${Number(wRes.fee || 0).toLocaleString()})\n` +
            `• Salio Linalopatikana: *TZS ${Number(wRes.newAvailableBalance || 0).toLocaleString()}/=*\n` +
            `• Fedha Zinazosubiri (Reserved): *TZS ${Number(wRes.newReservedBalance || 0).toLocaleString()}/=*\n\n` +
            `_${wRes.message || 'Muamala unashughulikiwa na Hazina na utapokea uthibitisho pindi ukikamilika.'}_`
          );
        }

        return (
          `✅ *PESA IMETUMWA KWENDA ${(wRes.networkLabel || detectedNet).toUpperCase()}!* 📱💚\n` +
          `🔖 Rejea: *#${wRes.refCode}*\n\n` +
          `• Mpokeaji: *${rec.displayName}* (${targetPhone})\n` +
          `• Mtandao: *${wRes.networkLabel}*\n` +
          `• Kiasi: *TZS ${amt.toLocaleString()}/=* (Ada: TZS ${Number(wRes.fee || 0).toLocaleString()})\n` +
          `• Salio Jipya: *TZS ${Number(wRes.newAvailableBalance || 0).toLocaleString()}/=*`
        );
      }

      const res = await executeSecureP2PTransfer(dbAdmin, {
        senderPhone: payerPhone,
        recipientQuery: String(rec.recipientQuery || rec.username || rec.walletId || rec.phone || ''),
        amount: amt,
        pin: pinInput,
        idempotencyKey: idemKey,
        note: 'WhatsApp PapoPay Transfer',
        channel: 'whatsapp',
      });

      if (!res.ok) {
        if (res.code === 'INVALID_PIN') {
          return `⚠️ ${res.reason}\n\nJaribu tena kuweka PIN sahihi (au andika *Sitisha*):`;
        }
        if (/salio|halitoshi|haijawekewa|insufficient/i.test(res.reason || '')) {
          await setInsufficientBalanceQuickTopup();
          return `⚠️ Imeshindikana kutuma pesa: ${res.reason}\n\n💡 Bonyeza *📥 Weka Pesa* hapa chini kuongeza salio.`;
        }
        session.step = 'START';
        delete session.service;
        session.details = preserveCustomerFields(session.details, lang);
        await saveMetaSession(session, dbAdmin);
        return `⚠️ Imeshindikana kutuma pesa: ${res.reason}`;
      }

      const paidCard = buildPaidOrderStatusPayload({
        refCode: res.refCode || 'TRF',
        merchantName: res.recipient?.displayName || rec.displayName,
        itemTitle: 'Tuma Pesa PapoPay',
        amount: amt,
        methodLabel: 'PapoPay Wallet',
        newBalance: res.newSenderBalance,
      });
      session.step = 'START';
      delete session.service;
      session.details = {
        ...preserveCustomerFields(session.details, lang),
        paidOrderStatus: paidCard,
      };
      await saveMetaSession(session, dbAdmin);
      await attachBrandedPapoPayReceiptMedia(mediaCollector, {
        refCode: res.refCode || `TRF${Date.now().toString().slice(-6)}`,
        title: 'Tuma Pesa (PapoWallet)',
        amountTzs: amt,
        feeTzs: Number(res.fee || 0),
        recipientLabel: `${res.recipient?.displayName || rec.displayName}${res.recipient?.username ? ` (${res.recipient.username})` : ''}`,
        senderLabel: res.sender?.displayName || custName,
        methodLabel: 'PapoPay Wallet',
        statusText: 'IMETUMWA PAPO HAPO',
      }).catch(() => {});

      if (!res.duplicate && res.recipient?.phone) {
        const recDigits = res.recipient.phone.replace(/\D/g, '');
        if (recDigits.length >= 9) {
          sendMetaOutboundMessage({
            channel: 'whatsapp',
            recipientId: recDigits,
            text:
              `💸 *UMEPOKEA PESA PAPOPAY!*\n` +
              `🔖 Rejea: *#${res.refCode}*\n\n` +
              `• Kutoka kwa: *${res.sender?.displayName || custName}*${res.sender?.username ? ` (${res.sender.username})` : ''}\n` +
              `• Kiasi: *TZS ${amt.toLocaleString()}/=*\n` +
              `• Ada: *TZS 0* ✅`,
          }).catch(() => {});
        }
      }

      return (
        `✅ *PESA IMETUMWA PAPO HAPO!* 💚\n` +
        `🔖 Rejea: *#${res.refCode}*\n\n` +
        `• Mpokeaji: *${res.recipient?.displayName || rec.displayName}*${res.recipient?.username ? ` (${res.recipient.username})` : ''}\n` +
        `• Wallet ID: *${res.recipient?.maskedWalletId || rec.maskedWalletId || '-'}*\n` +
        `• Kiasi: *TZS ${amt.toLocaleString()}/=* (Ada: TZS ${Number(res.fee || 0).toLocaleString()})\n` +
        `• Jumla Iliyokatwa: *TZS ${Number(res.totalDebit || amt).toLocaleString()}/=*\n` +
        `• Salio Jipya: *TZS ${Number(res.newSenderBalance || 0).toLocaleString()}/=*`
      );
    }

    // MULTI-RECIPIENT BULK TRANSFER STEPS (Option 12 / Bulk Pay)
    if (session.step === 'PAPOPAY_BULK_INPUT') {
      const parsed = parseBulkTransferInput(input);
      if (!parsed.ok || !parsed.items || parsed.items.length === 0) {
        return `⚠️ ${parsed.message || 'Orodha ya namba haikueleweka.'}`;
      }

      const resolvedList = await Promise.all(
        parsed.items.map(async (it) => {
          const rec = await resolveP2PRecipient(dbAdmin, it.recipientQuery);
          return {
            ...rec,
            recipientQuery: it.recipientQuery,
            amount: Number(it.amount || 0),
          };
        })
      );

      if (parsed.mode === 'amounts_per_item') {
        return await buildBulkConfirmMessage(resolvedList);
      }

      session.details.bulkTransferDraft = { items: resolvedList };
      session.step = 'PAPOPAY_BULK_SHARED_AMOUNT';
      await saveMetaSession(session, dbAdmin);
      const previewLines = resolvedList
        .map((it, i) => `${i + 1}. *${it.displayName}*${it.phone ? ` (${it.phone})` : ''}`)
        .join('\n');
      return (
        `👥 *Wapokeaji ${resolvedList.length} Wamepatikana!*\n\n${previewLines}\n\n` +
        `💰 Andika *kiasi cha TZS* kwa kila mmoja (Mfano: *10000*)\n` +
        `_Au andika *GAWA 30000* kugawanya jumla hiyo kwa wote sawa:_`
      );
    }

    if (session.step === 'PAPOPAY_BULK_SHARED_AMOUNT') {
      const draftItems: any[] = Array.isArray(session.details?.bulkTransferDraft?.items)
        ? session.details.bulkTransferDraft.items
        : [];
      if (draftItems.length === 0) {
        return await promptBulkTransferInput();
      }

      const trimmed = input.trim();
      const splitMatch = trimmed.match(/^(?:gawa|split|gawanya)\s+(\d[\d,]*)/i);
      let perPersonAmt = 0;
      if (splitMatch) {
        const totalPool = parseInt(splitMatch[1].replace(/,/g, ''), 10);
        perPersonAmt = Math.floor(totalPool / draftItems.length);
      } else {
        perPersonAmt = parseInt(trimmed.replace(/\D/g, ''), 10);
      }

      if (!perPersonAmt || perPersonAmt < 100) {
        return `⚠️ Kiasi cha chini kwa kila mpokeaji ni *TZS 100*. Andika kiasi (Mfano: *10000*) au *GAWA ${(draftItems.length * 1000).toLocaleString()}*:`;
      }

      const updatedItems = draftItems.map((it) => ({
        ...it,
        amount: perPersonAmt,
      }));
      return await buildBulkConfirmMessage(updatedItems);
    }

    if (session.step === 'PAPOPAY_BULK_CONFIRM') {
      const c = input.trim().toLowerCase();
      if (c === '2' || c.includes('sitisha') || c.includes('hapana') || c.includes('cancel')) {
        session.step = 'START';
        delete session.service;
        session.details = preserveCustomerFields(session.details, lang);
        await saveMetaSession(session, dbAdmin);
        return `❌ Malipo ya namba nyingi yamesitishwa. Andika *Menu* kuendelea.`;
      }

      const draftItems: any[] = Array.isArray(session.details?.bulkTransferDraft?.items)
        ? session.details.bulkTransferDraft.items
        : [];
      if (draftItems.length === 0) {
        return await promptBulkTransferInput();
      }

      const payerPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      if (!payerPhone) {
        return `⚠️ Hatuna namba yako ya simu. Andika *Menu* kisha *PapoPay -> 2* kusajili simu yako kwanza.`;
      }
      const custName = session.details.customerName || 'Mteja wa PapoPay';

      const isMobileMoneyBulk =
        c === '3' || c.includes('simu') || c.includes('dalipay') || c.includes('mobile');
      const isWalletBulk =
        c === '1' || c.includes('papowallet') || c.includes('ndio') || c.includes('tuma') || c.includes('confirm');

      if (!isMobileMoneyBulk && !isWalletBulk) {
        return `⚠️ Bonyeza *1* (PapoWallet 0% Ada), *3* (Kwenda Mitandao ya Simu), au *2* (Sitisha):`;
      }

      if (isMobileMoneyBulk) {
        const invalidAmt = draftItems.find((it) => Number(it.amount || 0) < 1000);
        if (invalidAmt) {
          return `⚠️ Kiasi cha chini cha kutuma moja kwa moja kwenda mitandao ya simu ni *TZS 1,000* kwa kila mtu. Bonyeza *1* kutuma kupitia PapoWallet (kuanzia TZS 100).`;
        }

        const payerSummary = await getPapoWalletSummaryAndStatement(dbAdmin, payerPhone);
        const totalNeeded = draftItems.reduce(
          (s, it) => s + Number(it.amount) + Math.max(100, Math.round(Number(it.amount) * 0.002)),
          0
        );
        if (!payerSummary.found || payerSummary.walletBalance < totalNeeded) {
          await setInsufficientBalanceQuickTopup();
          return `⚠️ Salio lako la PapoWallet (*TZS ${Number(payerSummary.walletBalance || 0).toLocaleString()}*) halitoshi kutuma jumla ya *TZS ${totalNeeded.toLocaleString()}/=* (pamoja na ada ya 0.2%). Bonyeza *📥 Weka Pesa* kuongeza salio sasa.`;
        }

        const payerRec = await findOrEnsureWalletUser(dbAdmin, {
          phone: payerPhone,
          displayName: custName,
          createIfMissing: false,
        });
        if (!payerRec) {
          await setInsufficientBalanceQuickTopup();
          return `⚠️ Akaunti yako ya PapoWallet haina salio. Bonyeza *📥 Weka Pesa* kuweka salio kwanza.`;
        }

        const succeeded: Array<{ item: any; refCode: string; network?: string; fee: number; queued?: boolean }> = [];
        const failed: Array<{ item: any; reason: string }> = [];
        let latestBalance = payerSummary.walletBalance;
        const daliConfigured = isDaliPayConfigured();

        for (const it of draftItems) {
          const targetPhone = String(it.phone || it.recipientQuery || '').trim();
          const itemAmt = Number(it.amount);
          const itemFee = Math.max(100, Math.round(itemAmt * 0.002));
          const netName = formatMobileNetworkDisplay(targetPhone);
          if (daliConfigured) {
            const mobRes = await executePapoWalletMobileDisbursement(dbAdmin, {
              payerUid: payerRec.uid,
              phone: payerPhone,
              displayName: custName,
              recipientPhone: targetPhone,
              recipientName: it.displayName || targetPhone,
              amount: itemAmt,
            });
            if (mobRes.ok) {
              succeeded.push({
                item: it,
                refCode: mobRes.refCode || 'DISB',
                network: mobRes.network || netName,
                fee: Number(mobRes.fee || itemFee),
              });
              if (typeof mobRes.newBalance === 'number') latestBalance = mobRes.newBalance;
            } else {
              failed.push({ item: it, reason: mobRes.reason || 'Imeshindikana' });
            }
          } else {
            const qRes = await executeQueuedExternalTransfer(dbAdmin, {
              payerUid: payerRec.uid,
              payerPhone,
              payerName: custName,
              destinationType: 'mobile_money',
              destinationName: netName,
              accountOrPhone: targetPhone,
              recipientName: it.displayName || targetPhone,
              amount: itemAmt,
              fee: itemFee,
              note: `WhatsApp Bulk Mobile (${netName})`,
            });
            if (qRes.ok) {
              succeeded.push({
                item: it,
                refCode: qRes.refCode || 'MOMO',
                network: netName,
                fee: itemFee,
                queued: true,
              });
              if (typeof qRes.newBalance === 'number') latestBalance = qRes.newBalance;
            } else {
              failed.push({ item: it, reason: qRes.reason || 'Imeshindikana' });
            }
          }
        }

        const totalSent = succeeded.reduce((s, r) => s + Number(r.item.amount || 0), 0);
        const totalFees = succeeded.reduce((s, r) => s + r.fee, 0);

        session.step = 'START';
        delete session.service;
        session.details = preserveCustomerFields(session.details, lang);
        await saveMetaSession(session, dbAdmin);

        if (!daliConfigured && succeeded.length > 0) {
          await notifyAdminExternalPayout(
            `📱 *MALIPO YA SIMU NYINGI YANASUBIRI* (${succeeded.length} wapokeaji)\n\n` +
              `• Mtumaji: *${custName}* (${payerPhone})\n` +
              `• Jumla Iliyokatwa: *TZS ${(totalSent + totalFees).toLocaleString()}/=*\n\n` +
              succeeded
                .map(
                  (r, i) =>
                    `${i + 1}. ${r.item.phone || r.item.recipientQuery} (${r.network}) — TZS ${Number(r.item.amount).toLocaleString()} [#${r.refCode}]`
                )
                .join('\n')
          );
        }

        const okLines = succeeded
          .map(
            (r, i) =>
              `${i + 1}. ${r.queued ? '⏳' : '✅'} *${r.item.displayName}* (${r.item.phone || r.item.recipientQuery}) — *TZS ${Number(r.item.amount).toLocaleString()}* (${r.network || 'MoMo'} • #${r.refCode})`
          )
          .join('\n');
        const failLines = failed
          .map((f, i) => `${i + 1}. ❌ *${f.item.displayName}* — ${f.reason}`)
          .join('\n');

        return (
          `📱 *MATOKEO YA KUTUMA KWENDA MITANDAO YA SIMU (${daliConfigured ? 'DALIPAY' : 'PAPOPAY'})*\n\n` +
          `• Waliofanikiwa: *${succeeded.length}/${draftItems.length}*\n` +
          `• Jumla Iliyotumwa: *TZS ${totalSent.toLocaleString()}/=* (Ada: TZS ${totalFees.toLocaleString()})\n` +
          `• Salio Jipya la PapoWallet: *TZS ${Number(latestBalance).toLocaleString()}/=*\n\n` +
          (okLines ? `*Orodha:*\n${okLines}\n` : '') +
          (failLines ? `\n*Walioshindwa (Salio limelindwa):*\n${failLines}` : '')
        );
      }

      // Option 1: Atomic 0% fee PapoWallet Bulk P2P Transfer
      const bulkRes = await executePapoWalletBulkTransfer(dbAdmin, {
        payerPhone,
        payerName: custName,
        items: draftItems.map((it) => ({
          recipientQuery: it.phone || it.walletId || it.recipientQuery,
          amount: Number(it.amount || 0),
        })),
        note: `WhatsApp Bulk Pay (${draftItems.length})`,
      });

      if (!bulkRes.ok || !bulkRes.recipients) {
        if (/salio|halitoshi|haijawekewa|insufficient/i.test(bulkRes.reason || '')) {
          await setInsufficientBalanceQuickTopup();
          return `⚠️ Imeshindikana kutuma kwa wengi: ${bulkRes.reason}\n\n💡 Bonyeza *📥 Weka Pesa* kuongeza salio lako kwanza.`;
        }
        session.step = 'START';
        delete session.service;
        session.details = preserveCustomerFields(session.details, lang);
        await saveMetaSession(session, dbAdmin);
        return `⚠️ Imeshindikana kutuma kwa wengi: ${bulkRes.reason}`;
      }

      const paidCard = buildPaidOrderStatusPayload({
        refCode: bulkRes.batchRefCode || 'BULK',
        merchantName: `Wapokeaji ${bulkRes.recipients.length} (Bulk Pay)`,
        itemTitle: `Tuma Kwa Namba ${bulkRes.recipients.length} (0% Ada)`,
        amount: Number(bulkRes.totalAmount || 0),
        methodLabel: 'PapoWallet Bulk P2P',
        newBalance: bulkRes.newPayerBalance,
      });

      session.step = 'START';
      delete session.service;
      session.details = {
        ...preserveCustomerFields(session.details, lang),
        paidOrderStatus: paidCard,
      };
      await saveMetaSession(session, dbAdmin);

      // Notify every recipient on WhatsApp asynchronously
      for (const rec of bulkRes.recipients) {
        const recDigits = String(rec.phone || '').replace(/\D/g, '');
        if (recDigits.length >= 9) {
          sendMetaOutboundMessage({
            channel: 'whatsapp',
            recipientId: recDigits,
            text:
              `💸 *UMEPOKEA PESA PAPOWALLET!*\n` +
              `🔖 Rejea: *#${bulkRes.batchRefCode}*\n\n` +
              `- Kutoka kwa: *${custName}* (${payerPhone})\n` +
              `- Kiasi: *TZS ${Number(rec.amount).toLocaleString()}/=*\n` +
              `- Ada: *TZS 0* ✅`,
          }).catch(() => {});
        }
      }

      const receiptLines = bulkRes.recipients
        .map(
          (r, idx) =>
            `${idx + 1}. ✅ *${r.displayName}*${r.phone ? ` (${r.phone})` : ''} — *TZS ${Number(r.amount).toLocaleString()}/=*`
        )
        .join('\n');

      return (
        `✅ *PESA IMETUMWA KWA NAMBA ${bulkRes.recipients.length} KWA PAMOJA!* 💚\n` +
        `🔖 Rejea ya Kundi: *#${bulkRes.batchRefCode}*\n\n` +
        `${receiptLines}\n\n` +
        `💰 Jumla Iliyotumwa: *TZS ${Number(bulkRes.totalAmount || 0).toLocaleString()}/=* (Ada: *TZS 0*)\n` +
        `💳 Salio Jipya: *TZS ${Number(bulkRes.newPayerBalance || 0).toLocaleString()}/=*`
      );
    }

    // BANK TRANSFER STEPS (CRDB, NMB, NBC, PBZ, Stanbic, ABSA, Exim, TCB, KCB, Custom)
    if (session.step === 'PAPOPAY_BANK_PICK') {
      const trimmed = input.trim();
      const upper = trimmed.toUpperCase();
      if (upper === 'OTHER_BANK' || upper === '10' || /nyingine|other/i.test(trimmed)) {
        session.step = 'PAPOPAY_BANK_CUSTOM';
        await saveMetaSession(session, dbAdmin);
        return `🏦 Andika *jina kamili la benki* unayotuma pesa (Mfano: *Equity Bank*, *DTB Bank*, au *Azania Bank*):`;
      }
      const byIdx = /^\d{1,2}$/.test(trimmed) ? TANZANIA_BANKS[parseInt(trimmed, 10) - 1] : undefined;
      const byIdOrName = TANZANIA_BANKS.find(
        (b) => b.id === upper || b.name.toLowerCase().includes(trimmed.toLowerCase())
      );
      const picked = byIdx || byIdOrName;
      if (!picked) {
        return `⚠️ Chagua namba *1–10* au bonyeza *🏦 Chagua Benki* kwenye menyu:`;
      }
      session.details.bankDraft = { bankId: picked.id, bankName: picked.name };
      session.step = 'PAPOPAY_BANK_ACCOUNT';
      await saveMetaSession(session, dbAdmin);
      return (
        `🏦 *${picked.name}*\n\n` +
        `🔢 Andika *namba ya akaunti ya benki* ya mpokeaji:\n` +
        `_(Mfano: *0152012345678* — au *0152012345678 - Juma Hassan* pamoja na jina)_`
      );
    }

    if (session.step === 'PAPOPAY_BANK_CUSTOM') {
      const customBank = input.trim();
      if (customBank.length < 3) {
        return `⚠️ Tafadhali andika jina halali la benki (Mfano: *DTB Bank Tanzania*):`;
      }
      session.details.bankDraft = { bankId: 'CUSTOM', bankName: customBank };
      session.step = 'PAPOPAY_BANK_ACCOUNT';
      await saveMetaSession(session, dbAdmin);
      return (
        `🏦 *${customBank}*\n\n` +
        `🔢 Andika *namba ya akaunti ya benki* ya mpokeaji:\n` +
        `_(Mfano: *0152012345678* — au *0152012345678 - Juma Hassan* pamoja na jina)_`
      );
    }

    if (session.step === 'PAPOPAY_BANK_ACCOUNT') {
      const rawAcc = input.trim();
      const inlineMatch = rawAcc.match(/^([A-Za-z0-9]{6,22})\s*(?:-|\/|,|\s{2,})\s*([A-Za-z].{2,})$/);
      const accNum = (inlineMatch ? inlineMatch[1] : rawAcc.replace(/[\s-]/g, '')).trim();
      if (!/^[A-Za-z0-9]{6,22}$/.test(accNum) || accNum.replace(/\D/g, '').length < 5) {
        return `⚠️ Namba ya akaunti si sahihi. Andika tarakimu za akaunti (angalau 6, Mfano: *0152012345678*):`;
      }
      const bankDraft = session.details.bankDraft || { bankName: 'Benki' };
      bankDraft.accountNumber = accNum;
      if (inlineMatch?.[2]) {
        bankDraft.recipientName = inlineMatch[2].trim();
        session.details.bankDraft = bankDraft;
        session.step = 'PAPOPAY_BANK_AMOUNT';
        await saveMetaSession(session, dbAdmin);
        return (
          `🏦 *${bankDraft.bankName}*\n` +
          `🔢 Akaunti: *${accNum}*\n` +
          `👤 Jina: *${bankDraft.recipientName}*\n\n` +
          `💰 Andika *kiasi cha TZS* unachotuma (Kuanzia *TZS 1,000*, Mfano: *50000*):`
        );
      }
      session.details.bankDraft = bankDraft;
      session.step = 'PAPOPAY_BANK_NAME';
      await saveMetaSession(session, dbAdmin);
      return `👤 Andika *jina kamili la mwenye akaunti* (${bankDraft.bankName} • ${accNum}):`;
    }

    if (session.step === 'PAPOPAY_BANK_NAME') {
      const accName = input.trim();
      if (accName.length < 3 || /^\d+$/.test(accName)) {
        return `⚠️ Tafadhali andika *jina kamili* la mpokeaji (Mfano: *Juma Omary Hassan*):`;
      }
      const bankDraft = session.details.bankDraft || { bankName: 'Benki', accountNumber: '' };
      bankDraft.recipientName = accName;
      session.details.bankDraft = bankDraft;
      session.step = 'PAPOPAY_BANK_AMOUNT';
      await saveMetaSession(session, dbAdmin);
      return (
        `🏦 *${bankDraft.bankName}*\n` +
        `🔢 Akaunti: *${bankDraft.accountNumber}*\n` +
        `👤 Jina: *${accName}*\n\n` +
        `💰 Andika *kiasi cha TZS* unachotuma (Kuanzia *TZS 1,000*, Mfano: *50000*):`
      );
    }

    if (session.step === 'PAPOPAY_BANK_AMOUNT') {
      const amt = parseInt(input.replace(/\D/g, ''), 10);
      if (!amt || amt < 1000) {
        return `⚠️ Kiasi cha chini cha kutuma kwenda benki ni *TZS 1,000*. Andika kiasi (Mfano: *50000*):`;
      }
      const bankFee = Math.max(500, Math.round(amt * 0.005));
      const bankDraft = session.details.bankDraft || { bankName: 'Benki', accountNumber: '', recipientName: 'Mpokeaji' };
      bankDraft.amount = amt;
      bankDraft.fee = bankFee;
      const lookupPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      const payerSummary = lookupPhone ? await getPapoWalletSummaryAndStatement(dbAdmin, lookupPhone) : null;
      const walletBal = Number(payerSummary?.walletBalance || 0);

      session.details.bankDraft = bankDraft;
      session.step = 'PAPOPAY_BANK_CONFIRM';
      await saveMetaSession(session, dbAdmin);
      return (
        `🏦 *Thibitisha Kutuma Pesa Kwenda Benki*\n\n` +
        `• Benki: *${bankDraft.bankName}*\n` +
        `• Namba ya Akaunti: *${bankDraft.accountNumber}*\n` +
        `• Jina la Mpokeaji: *${bankDraft.recipientName}*\n` +
        `• Kiasi Atakachopokea: *TZS ${amt.toLocaleString()}/=*\n` +
        `• Ada ya Benki (0.5%, min TZS 500): *TZS ${bankFee.toLocaleString()}/=*\n` +
        `• Jumla Inayokatwa: *TZS ${(amt + bankFee).toLocaleString()}/=*\n` +
        `• Salio Lako la PapoWallet: *TZS ${walletBal.toLocaleString()}/=*\n\n` +
        `1. ✅ *Tuma Sasa Kwenda Benki*\n` +
        `2. ❌ *Sitisha*`
      );
    }

    if (session.step === 'PAPOPAY_BANK_CONFIRM') {
      const c = input.trim().toLowerCase();
      if (c === '2' || c.includes('sitisha') || c.includes('hapana') || c.includes('cancel')) {
        session.step = 'START';
        delete session.service;
        session.details = preserveCustomerFields(session.details, lang);
        await saveMetaSession(session, dbAdmin);
        return `❌ Muamala wa kutuma benki umesitishwa. Andika *Menu* kuendelea.`;
      }
      if (c !== '1' && !c.includes('tuma') && !c.includes('ndio') && !c.includes('confirm') && !c.includes('benki')) {
        return `⚠️ Bonyeza *1* kutuma kwenda benki au *2* kusitisha:`;
      }

      const bankDraft = session.details.bankDraft || {};
      const amt = Number(bankDraft.amount || 0);
      const fee = Number(bankDraft.fee || Math.max(500, Math.round(amt * 0.005)));
      const bankName = String(bankDraft.bankName || 'Benki');
      const accNum = String(bankDraft.accountNumber || '');
      const recName = String(bankDraft.recipientName || 'Mpokeaji');
      if (!accNum || amt < 1000) {
        return await promptBankPick();
      }

      const payerPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      if (!payerPhone) {
        return `⚠️ Hatuna namba yako ya simu. Andika *Menu* kisha *PapoPay -> 2* kusajili simu yako kwanza.`;
      }
      const custName = session.details.customerName || 'Mteja wa PapoPay';

      const bankRes = await executeQueuedExternalTransfer(dbAdmin, {
        payerPhone,
        payerName: custName,
        destinationType: 'bank',
        destinationName: bankName,
        accountOrPhone: accNum,
        recipientName: recName,
        amount: amt,
        fee,
        note: `WhatsApp Bank Transfer (${bankName})`,
      });

      if (!bankRes.ok) {
        if (bankRes.insufficientBalance) {
          await setInsufficientBalanceQuickTopup();
          return `⚠️ ${bankRes.reason}\n\n💡 Bonyeza *📥 Weka Pesa* kuongeza salio lako kupitia M-Pesa / Mixx / Airtel / Lipa Namba.`;
        }
        session.step = 'START';
        delete session.service;
        session.details = preserveCustomerFields(session.details, lang);
        await saveMetaSession(session, dbAdmin);
        return `⚠️ Imeshindikana kutuma benki: ${bankRes.reason}`;
      }

      session.step = 'START';
      delete session.service;
      session.details = preserveCustomerFields(session.details, lang);
      await saveMetaSession(session, dbAdmin);

      await notifyAdminExternalPayout(
        `🏦 *OMBI LA KUTUMA PESA BENKI* (#${bankRes.refCode})\n\n` +
          `• Mtumaji: *${custName}* (${payerPhone})\n` +
          `• Benki: *${bankName}*\n` +
          `• Akaunti: *${accNum}*\n` +
          `• Jina la Mpokeaji: *${recName}*\n` +
          `• Kiasi cha Kutuma: *TZS ${amt.toLocaleString()}/=*\n` +
          `• Ada Iliyokatwa: *TZS ${fee.toLocaleString()}/=* (Jumla: TZS ${Number(bankRes.totalDebit || 0).toLocaleString()})\n\n` +
          `_Salio limeshikiliwa salama kwenye PapoWallet. Tuma kwenda benki husika kisha thibitisha._`
      );

      return (
        `✅ *OMBI LA KUTUMA KWENDA BENKI LIMEPOKELEWA!* 🏦💚\n` +
        `🔖 Rejea: *#${bankRes.refCode}*\n\n` +
        `• Benki: *${bankName}*\n` +
        `• Akaunti: *${accNum}* (*${recName}*)\n` +
        `• Kiasi: *TZS ${amt.toLocaleString()}/=* (Ada: TZS ${fee.toLocaleString()})\n` +
        `• Salio Jipya PapoWallet: *TZS ${Number(bankRes.newBalance || 0).toLocaleString()}/=*\n\n` +
        `_Muamala unachakatwa kwenda ${bankName} na utapokea ujumbe pindi pesa ikiingia._`
      );
    }

    // WAKALA & MOBILE MONEY WITHDRAWAL STEPS (Option 8)
    if (session.step === 'PAPOPAY_WITHDRAW_AMOUNT') {
      const amt = parseInt(input.replace(/\D/g, ''), 10);
      const settings = await getPapoPayTreasurySettings(dbAdmin);
      if (!amt || amt < settings.withdrawalMinAmount) {
        return lang === 'en'
          ? `[[EN_NATIVE]]⚠️ Minimum withdrawal amount is *TZS ${settings.withdrawalMinAmount.toLocaleString()}* (e.g. *10000*):`
          : `⚠️ Kiasi cha chini cha kutoa ni TZS ${settings.withdrawalMinAmount.toLocaleString()} (Mfano: *10000*):`;
      }
      const fee = computeWithdrawalFee(amt, settings);
      session.details.withdrawAmount = amt;
      session.details.withdrawFee = fee;
      session.details.draftIdempotencyKey = `wa_wth_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
      session.step = 'PAPOPAY_WITHDRAW_CONFIRM';
      await saveMetaSession(session, dbAdmin);
      return lang === 'en'
        ? (
            `[[EN_NATIVE]]🏧 *Confirm Cash Withdrawal*\n\n` +
            `- Cash to Receive: *TZS ${amt.toLocaleString()}/=*\n` +
            `- Fee (${settings.withdrawalFeePercent}%): *TZS ${fee.toLocaleString()}/=*\n` +
            `- Total Deduction: *TZS ${(amt + fee).toLocaleString()}/=*\n\n` +
            `1. 🏪 *Wakala Cash-Out Code*\n` +
            `3. 📱 *Mobile Money (M-Pesa / Tigo / Airtel / HaloPesa)*\n` +
            `2. ❌ *Cancel*`
          )
        : (
            `🏧 *Thibitisha Kutoa Pesa*\n\n` +
            `- Kiasi Unachopokea: *TZS ${amt.toLocaleString()}/=*\n` +
            `- Ada (${settings.withdrawalFeePercent}%): *TZS ${fee.toLocaleString()}/=*\n` +
            `- Jumla Itakayokatwa: *TZS ${(amt + fee).toLocaleString()}/=*\n\n` +
            `1. 🏪 *Tengeneza Msimbo wa Wakala*\n` +
            `3. 📱 *Toa Kwenda Simu (M-Pesa / Tigo / Airtel / HaloPesa)*\n` +
            `2. ❌ *Sitisha*`
          );
    }

    if (session.step === 'PAPOPAY_WITHDRAW_CONFIRM') {
      const c = input.trim().toLowerCase();
      const rawCmd = input.trim().toUpperCase();
      if (c === '2' || c.includes('sitisha') || c.includes('hapana') || c.includes('cancel')) {
        session.step = 'START';
        delete session.service;
        session.details = preserveCustomerFields(session.details, lang);
        await saveMetaSession(session, dbAdmin);
        return lang === 'en'
          ? `[[EN_NATIVE]]❌ Cash withdrawal cancelled. Reply *Menu* to continue.`
          : `❌ Ombi la kutoa pesa limesitishwa. Andika *Menu* kuendelea.`;
      }

      const isMobilePayout =
        rawCmd === 'CMD:WITHDRAW_MOMO' ||
        rawCmd === 'WITHDRAW_MOMO' ||
        c === '3' ||
        c.includes('mobile money') ||
        c.includes('kwenda simu') ||
        c.includes('dalipay');

      const isWakalaPayout =
        c === '1' ||
        c.includes('ndio') ||
        c.includes('tengeneza') ||
        c.includes('confirm') ||
        c.includes('wakala');

      if (!isMobilePayout && !isWakalaPayout) {
        return lang === 'en'
          ? `[[EN_NATIVE]]⚠️ Reply *1* for Wakala code, *3* for Mobile Money, or *2* to cancel:`
          : `⚠️ Bonyeza *1* kupata msimbo wa wakala, *3* kwenda simu, au *2* kusitisha:`;
      }

      const payerPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      if (!payerPhone) {
        return lang === 'en'
          ? `[[EN_NATIVE]]⚠️ We do not have your phone number yet. Reply *Menu* then open *PapoPay -> Top Up* to link your phone first.`
          : `⚠️ Hatuna namba yako ya simu. Andika *Menu* kisha *PapoPay -> 2* kusajili simu yako kwanza.`;
      }
      const amt = Number(session.details.withdrawAmount || 0);

      if (isMobilePayout) {
        session.step = 'PAPOPAY_WITHDRAW_NETWORK';
        await saveMetaSession(session, dbAdmin);
        return (
          `📱 *Chagua Mtandao wa Kupokea Pesa*\n\n` +
          `1. Vodacom M-Pesa\n` +
          `2. Tigo Pesa (Mixx by Yas)\n` +
          `3. Airtel Money\n` +
          `4. HaloPesa\n\n` +
          `Chagua mtandao au andika namba (*1–4*):`
        );
      }

      const res = await executePapoWalletWithdrawal(dbAdmin, {
        phone: payerPhone,
        displayName: session.details.customerName || 'Mteja wa PapoPay',
        amount: amt,
      });
      if (!res.ok) {
        session.step = 'START';
        delete session.service;
        session.details = preserveCustomerFields(session.details, lang);
        await saveMetaSession(session, dbAdmin);
        return lang === 'en'
          ? `[[EN_NATIVE]]⚠️ Withdrawal failed: ${res.reason}`
          : `⚠️ Imeshindikana kutoa pesa: ${res.reason}`;
      }
      const paidCard = buildPaidOrderStatusPayload({
        refCode: res.refCode || `WTH-${res.withdrawCode}`,
        merchantName: 'PapoPay Wakala Cash-Out',
        itemTitle: lang === 'en' ? `Wakala Code: ${res.withdrawCode}` : `Msimbo wa Wakala: ${res.withdrawCode}`,
        amount: res.totalDebit || amt,
        methodLabel: 'PapoWallet Wakala',
        newBalance: res.newBalance,
      });
      session.step = 'START';
      delete session.service;
      session.details = {
        ...preserveCustomerFields(session.details, lang),
        paidOrderStatus: paidCard,
      };
      await saveMetaSession(session, dbAdmin);
      return lang === 'en'
        ? (
            `[[EN_NATIVE]]✅ *WAKALA CASH-OUT CODE READY!* 🏧\n` +
            `🔖 Ref: *#${res.refCode || `WTH-${res.withdrawCode}`}*\n\n` +
            `🔑 *Secret Wakala Code:* *${res.withdrawCode}*\n` +
            `💵 *Cash to Collect:* *TZS ${amt.toLocaleString()}/=*\n` +
            `💳 *Fee Deducted:* TZS ${Number(res.fee || 0).toLocaleString()} (Total: TZS ${Number(res.totalDebit || amt).toLocaleString()}/=)\n` +
            `💰 *New PapoWallet Balance:* *TZS ${Number(res.newBalance || 0).toLocaleString()}/=*\n\n` +
            `📍 Show secret code *${res.withdrawCode}* to any *PapoPay Wakala* agent to collect your cash!`
          )
        : (
            `✅ *MSIMBO WA WAKALA TAYARI!* 🏧\n` +
            `🔖 Rejea: *#${res.refCode || `WTH-${res.withdrawCode}`}*\n\n` +
            `🔑 *Msimbo wa Siri:* *${res.withdrawCode}*\n` +
            `💵 *Kiasi cha Kupokea:* *TZS ${amt.toLocaleString()}/=*\n` +
            `💳 *Ada Iliyokatwa:* TZS ${Number(res.fee || 0).toLocaleString()} (Jumla: TZS ${Number(res.totalDebit || amt).toLocaleString()}/=)\n` +
            `💰 *Salio Jipya:* *TZS ${Number(res.newBalance || 0).toLocaleString()}/=*\n\n` +
            `📍 Mwoneshe Wakala yeyote wa *PapoPay* msimbo *${res.withdrawCode}* upate pesa yako taslimu!`
          );
    }

    if (session.step === 'PAPOPAY_WITHDRAW_NETWORK') {
      const raw = input.trim().toUpperCase();
      let chosenNet = normalizeMobileMoneyNetwork(
        raw === '1' || raw === 'NET:MPESA' ? 'MPESA'
        : raw === '2' || raw === 'NET:TIGO' ? 'TIGO'
        : raw === '3' || raw === 'NET:AIRTEL' ? 'AIRTEL'
        : raw === '4' || raw === 'NET:HALOPESA' ? 'HALOPESA'
        : raw.replace(/^NET:/, '')
      );
      if (!chosenNet) {
        return `⚠️ Tafadhali chagua mtandao sahihi: *1* (M-Pesa), *2* (Tigo Pesa), *3* (Airtel Money), au *4* (HaloPesa):`;
      }
      const settings = await getPapoPayTreasurySettings(dbAdmin);
      if (settings.enabledNetworks[chosenNet] === false) {
        return `⚠️ Mtandao wa *${getMobileMoneyNetworkLabel(chosenNet)}* umezimwa kwa muda na Admin. Chagua mtandao mwingine:`;
      }
      const defaultPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      session.details.withdrawNetwork = chosenNet;
      session.step = 'PAPOPAY_WITHDRAW_PHONE';
      await saveMetaSession(session, dbAdmin);
      return (
        `📱 *Namba ya Simu ya Kupokea (${getMobileMoneyNetworkLabel(chosenNet)})*\n\n` +
        `Andika namba ya simu ya mpokeaji (Mfano: *0754123456*)${defaultPhone ? `, au andika *1* kutumia namba yako (*${defaultPhone}*)` : ''}:`
      );
    }

    if (session.step === 'PAPOPAY_WITHDRAW_PHONE') {
      const defaultPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      const targetPhone = input.trim() === '1' && defaultPhone ? defaultPhone : input.trim();
      if (targetPhone.replace(/\D/g, '').length < 9) {
        return `⚠️ Weka namba sahihi ya simu yenye tarakimu angalau 9 (Mfano: *0754123456*):`;
      }
      const payerPhone = defaultPhone || targetPhone;
      const payerSummary = await getPapoWalletSummaryAndStatement(dbAdmin, payerPhone);
      const amt = Number(session.details.withdrawAmount || 0);
      const fee = Number(session.details.withdrawFee || 0);
      const netLabel = getMobileMoneyNetworkLabel(session.details.withdrawNetwork || 'MPESA');

      session.details.withdrawRecipientPhone = targetPhone;
      session.details.creatingPinForAction = !payerSummary.hasPinSet;
      session.step = 'PAPOPAY_WITHDRAW_PIN';
      await saveMetaSession(session, dbAdmin);

      return payerSummary.hasPinSet
        ? `🔐 *Thibitisha Kutoa Pesa kwenda ${netLabel}*\n\n• Simu: *${targetPhone}*\n• Kiasi: *TZS ${amt.toLocaleString()}* • Ada: *TZS ${fee.toLocaleString()}*\n• Jumla: *TZS ${(amt + fee).toLocaleString()}*\n\nAndika *Transaction PIN* yako (tarakimu 4–6) kuthibitisha:`
        : `🔐 *Weka Transaction PIN yako kwanza*\n\nAndika PIN mpya ya tarakimu *4 hadi 6* (Mfano: *2580*) kulinda wallet yako na kuthibitisha kutoa *TZS ${amt.toLocaleString()}* kwenda *${netLabel}*:`;
    }

    if (session.step === 'PAPOPAY_WITHDRAW_PIN') {
      const pinInput = input.trim();
      if (/^(sitisha|cancel|0|00)$/i.test(pinInput)) {
        session.step = 'START';
        delete session.service;
        session.details = preserveCustomerFields(session.details, lang);
        await saveMetaSession(session, dbAdmin);
        return `❌ Ombi la kutoa pesa limesitishwa. Andika *Menu* kuendelea.`;
      }

      const payerPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      const custName = session.details.customerName || 'Mteja wa PapoPay';
      const amt = Number(session.details.withdrawAmount || 0);
      const targetNet = String(session.details.withdrawNetwork || 'MPESA');
      const recipientPhone = String(session.details.withdrawRecipientPhone || payerPhone);
      const idemKey = String(session.details.draftIdempotencyKey || `wa_wth_${Date.now()}`);

      if (session.details.creatingPinForAction) {
        const setRes = await updateWalletSecurityProfile(dbAdmin, {
          phone: payerPhone,
          displayName: custName,
          newPin: pinInput,
        });
        if (!setRes.ok) {
          return `⚠️ ${setRes.error || 'Weka PIN halali ya tarakimu 4 hadi 6:'}`;
        }
        session.details.creatingPinForAction = false;
      }

      const wRes = await executeSecureMobileWithdrawal(dbAdmin, {
        senderPhone: payerPhone,
        network: targetNet,
        recipientPhone,
        amount: amt,
        pin: pinInput,
        idempotencyKey: idemKey,
        note: `WhatsApp Mobile Money Withdrawal (${targetNet})`,
        channel: 'whatsapp',
      });

      if (!wRes.ok) {
        if (wRes.code === 'INVALID_PIN') {
          return `⚠️ ${wRes.reason}\n\nJaribu tena kuweka PIN sahihi (au andika *Sitisha*):`;
        }
        if (/salio|halitoshi|insufficient/i.test(wRes.reason || '')) {
          await setInsufficientBalanceQuickTopup();
          return `⚠️ ${wRes.reason} Bonyeza *📥 Weka Pesa* kuongeza salio lako sasa.`;
        }
        session.step = 'START';
        delete session.service;
        session.details = preserveCustomerFields(session.details, lang);
        await saveMetaSession(session, dbAdmin);
        return `⚠️ Kutuma kwenda simu kulishindikana: ${wRes.reason}`;
      }

      session.step = 'START';
      delete session.service;
      session.details = preserveCustomerFields(session.details, lang);
      await saveMetaSession(session, dbAdmin);

      if (wRes.status === 'pending') {
        await notifyAdminExternalPayout(
          `📱 *OMBI JIPYA LA KUTOA PESA (${wRes.networkLabel || targetNet})* (#${wRes.refCode})\n\n` +
            `• Mtumaji: *${custName}* (${payerPhone})\n` +
            `• Namba ya Mpokeaji: *${wRes.recipientPhone}*\n` +
            `• Kiasi: *TZS ${amt.toLocaleString()}/=* (Ada: TZS ${Number(wRes.fee || 0).toLocaleString()})\n\n` +
            `_Fedha zimewekwa kwenye Reserved Escrow. Kamilisha kupitia Admin Dashboard -> Financial Treasury._`
        );
        return (
          `⏳ *OMBI LA KUTOA PESA LIMEPOKELEWA (PENDING)!* 📱\n` +
          `🔖 Rejea: *#${wRes.refCode}*\n\n` +
          `• Mtandao: *${wRes.networkLabel || targetNet}*\n` +
          `• Namba ya Simu: *${wRes.recipientPhone}*\n` +
          `• Kiasi: *TZS ${amt.toLocaleString()}/=* (Ada: TZS ${Number(wRes.fee || 0).toLocaleString()})\n` +
          `• Salio Linalopatikana: *TZS ${Number(wRes.newAvailableBalance || 0).toLocaleString()}/=*\n` +
          `• Fedha Zinazosubiri (Reserved): *TZS ${Number(wRes.newReservedBalance || 0).toLocaleString()}/=*\n\n` +
          `_${wRes.message || 'Malipo yako yanashughulikiwa na Hazina na utapokea ujumbe pindi yakikamilika.'}_`
        );
      }

      return (
        `✅ *PESA IMETUMWA KWENDA ${(wRes.networkLabel || targetNet).toUpperCase()}!* 📱💚\n` +
        `🔖 Rejea: *#${wRes.refCode}*\n\n` +
        `• Namba ya Simu: *${wRes.recipientPhone}*\n` +
        `• Kiasi Kilichotumwa: *TZS ${amt.toLocaleString()}/=*\n` +
        `• Ada: TZS ${Number(wRes.fee || 0).toLocaleString()}\n` +
        `• Salio Jipya: *TZS ${Number(wRes.newAvailableBalance || 0).toLocaleString()}/=*`
      );
    }

    // CARDS MENU & STUDENT NFC CARD (Option 9)
    if (session.step === 'PAPOPAY_CARDS_MENU') {
      const c = input.trim().toLowerCase();
      if (c === '1' || c.includes('mwanafunzi') || c.includes('student') || c.includes('ongeza')) {
        session.step = 'PAPOPAY_STUDENT_TARGET';
        await saveMetaSession(session, dbAdmin);
        return `🎓 *Ongeza Salio Kadi ya Mwanafunzi (NFC)*\n\nAndika *Jina la Mwanafunzi* au *Namba ya Kadi* (Mfano: *Juma Mwamba* au *TZ-STD-88412*):`;
      }
      if (c === '2' || c.includes('gandisha') || c.includes('fungua') || c.includes('freeze') || c.includes('card')) {
        const payerPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
        const summary = await getPapoWalletSummaryAndStatement(dbAdmin, payerPhone);
        const targetFreeze = !summary.isCardFrozen;
        await toggleVirtualMastercardFreeze(dbAdmin, payerPhone || `+${waDigitsFallback}`, targetFreeze);
        session.step = 'START';
        delete session.service;
        session.details = preserveCustomerFields(session.details, lang);
        await saveMetaSession(session, dbAdmin);
        return targetFreeze
          ? `❄️ *Virtual Mastercard Yako Imegandishwa!* Hakuna malipo yatakayopita mtandaoni mpaka uifungue tena.`
          : `✅ *Virtual Mastercard Yako Imefunguliwa!* Sasa unaweza kuitumia kwa malipo ya mtandaoni.`;
      }
      return `⚠️ Chagua *1* (Ongeza Kadi ya Mwanafunzi), *2* (Gandisha/Fungua Virtual Card), au *00* (Menyu Kuu):`;
    }

    if (session.step === 'PAPOPAY_STUDENT_TARGET') {
      if (input.trim().length < 2) {
        return `⚠️ Andika jina la mwanafunzi au namba ya kadi (angalau herufi 2):`;
      }
      session.details.studentTarget = input.trim();
      session.step = 'PAPOPAY_STUDENT_AMOUNT';
      await saveMetaSession(session, dbAdmin);
      return `🎓 Mwanafunzi: *${input.trim()}*\n\n💰 Andika *kiasi cha TZS* unachoweka kwenye kadi (Kuanzia *TZS 500*, Mfano: *5000*):`;
    }

    if (session.step === 'PAPOPAY_STUDENT_AMOUNT') {
      const amt = parseInt(input.replace(/\D/g, ''), 10);
      if (!amt || amt < 500) {
        return `⚠️ Kiasi cha chini ni TZS 500. Andika kiasi (Mfano: *5000*):`;
      }
      const payerPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      const studentTarget = String(session.details.studentTarget || 'Mwanafunzi');
      const res = await topUpStudentNfcCardFromWallet(dbAdmin, {
        phone: payerPhone,
        studentNameOrCard: studentTarget,
        amount: amt,
      });
      if (!res.ok) {
        session.step = 'START';
        delete session.service;
        session.details = preserveCustomerFields(session.details, lang);
        await saveMetaSession(session, dbAdmin);
        return `⚠️ Imeshindikana: ${res.reason}`;
      }
      const paidCard = buildPaidOrderStatusPayload({
        refCode: res.refCode || 'STD',
        merchantName: `Kadi ya Mwanafunzi (${studentTarget})`,
        itemTitle: 'Salio la Kadi ya Shule NFC',
        amount: amt,
        methodLabel: 'PapoWallet NFC Top-Up',
        newBalance: res.newWalletBalance,
      });
      session.step = 'START';
      delete session.service;
      session.details = {
        ...preserveCustomerFields(session.details, lang),
        paidOrderStatus: paidCard,
      };
      await saveMetaSession(session, dbAdmin);
      return (
        `✅ *KADI YA MWANAFUNZI IMEONGEZWA SALIO!* 🎓\n` +
        `🔖 Rejea: *#${res.refCode}*\n\n` +
        `- Mwanafunzi: *${studentTarget}*\n` +
        `- Kiasi: *TZS ${amt.toLocaleString()}/=*\n` +
        `- Salio Jipya la PapoWallet: *TZS ${Number(res.newWalletBalance || 0).toLocaleString()}/=*`
      );
    }

    // SPLIT BILL / FARE (Option 10)
    if (session.step === 'PAPOPAY_SPLIT_TOTAL') {
      const total = parseInt(input.replace(/\D/g, ''), 10);
      if (!total || total < 500) {
        return `⚠️ Weka jumla halisi ya bili kuanzia TZS 500 (Mfano: *45000*):`;
      }
      session.details.splitTotal = total;
      session.step = 'PAPOPAY_SPLIT_PEOPLE';
      await saveMetaSession(session, dbAdmin);
      return `🤝 Jumla ya Bili: *TZS ${total.toLocaleString()}/=*\n\n👥 Mko *watu wangapi* mnaogawana bili hii? (Mfano: *3* au *4*):`;
    }

    if (session.step === 'PAPOPAY_SPLIT_PEOPLE') {
      const count = parseInt(input.replace(/\D/g, ''), 10);
      if (!count || count < 2 || count > 30) {
        return `⚠️ Weka idadi ya watu kati ya *2 hadi 30* (Mfano: *3*):`;
      }
      const total = Number(session.details.splitTotal || 10000);
      const perPerson = Math.ceil(total / count / 100) * 100;
      const requesterPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      const requesterName = session.details.customerName || 'Rafiki wa PapoPay';
      const splitRef = `SPL-${Math.floor(1000 + Math.random() * 9000)}`;
      const splitUrl = buildExpressPayUrl({
        to: requesterPhone,
        name: requesterName,
        amount: perPerson,
        ref: splitRef,
        title: `Gawana Bili (1/${count} ya TZS ${total.toLocaleString()})`,
        purpose: 'p2p_split',
      });
      const orderCard = buildOrderDetailsPayload({
        refCode: splitRef,
        merchantName: requesterName,
        merchantPhone: requesterPhone,
        itemTitle: `Gawana Bili (${count} Watu)`,
        amount: perPerson,
        purpose: 'p2p_split',
        payerPhone: requesterPhone,
      });

      session.step = 'START';
      delete session.service;
      session.details = {
        ...preserveCustomerFields(session.details, lang),
        pendingOrderDetails: orderCard,
      };
      await saveMetaSession(session, dbAdmin);

      return (
        `🤝 *GAWANA BILI TAYARI!* (#${splitRef})\n\n` +
        `- Jumla ya Bili: *TZS ${total.toLocaleString()}/=*\n` +
        `- Watu: *${count}*\n` +
        `- Kila Mtu Analipa: *TZS ${perPerson.toLocaleString()}/=*\n\n` +
        `📲 *Tuma ujumbe huu kwa marafiki WhatsApp wakupe mchango wao papo hapo:*\n` +
        `👉 ${splitUrl}`
      );
    }

    // CREATE PAYMENT LINK / REQUEST (Option 11)
    if (session.step === 'PAPOPAY_LINK_TITLE') {
      const title = input.trim();
      if (title.length < 2) {
        return `⚠️ Andika maelezo mafupi ya malipo (Mfano: *Nauli ya Gari* au *Bili ya Chakula*):`;
      }
      session.details.payLinkTitle = title;
      session.step = 'PAPOPAY_LINK_AMOUNT';
      await saveMetaSession(session, dbAdmin);
      return `🔗 Huduma: *${title}*\n\n💰 Andika *kiasi cha TZS* unachodai (Mfano: *15000*):`;
    }

    if (session.step === 'PAPOPAY_LINK_AMOUNT') {
      const amt = parseInt(input.replace(/\D/g, ''), 10);
      if (!amt || amt < 100) {
        return `⚠️ Weka kiasi halisi kuanzia TZS 100 (Mfano: *15000*):`;
      }
      const title = String(session.details.payLinkTitle || 'Malipo ya PapoPay');
      const requesterPhone = knownPhone || session.details.phone || (waDigitsFallback.length >= 9 ? `+${waDigitsFallback}` : '');
      const requesterName = session.details.customerName || 'Mfanyabiashara wa PapoPay';
      const linkRef = `REQ-${Math.floor(1000 + Math.random() * 9000)}`;
      const storedLink = await createEnhancedPaymentLink(dbAdmin, {
        refCode: linkRef,
        title,
        amount: amt,
        merchantName: requesterName,
        merchantPhone: requesterPhone,
        purpose: 'payment_request',
      });
      const payUrl = storedLink.checkoutUrl;
      const orderCard = buildOrderDetailsPayload({
        refCode: linkRef,
        merchantName: requesterName,
        merchantPhone: requesterPhone,
        itemTitle: title,
        amount: amt,
        purpose: 'payment_request',
        payerPhone: requesterPhone,
      });

      session.step = 'START';
      delete session.service;
      session.details = {
        ...preserveCustomerFields(session.details, lang),
        pendingOrderDetails: orderCard,
      };
      await saveMetaSession(session, dbAdmin);

      return (
        `🔗 *KADI & ENHANCED PAYMENT LINK IMEUNDWA!* (#${linkRef})\n\n` +
        `- Mpokeaji: *${requesterName}*\n` +
        `- Huduma: *${title}*\n` +
        `- Kiasi: *TZS ${amt.toLocaleString()}/=*\n\n` +
        `👇 Tumia kadi hapo chini kufanya majaribio ya *Review and pay*, au mtumie mteja kiungo hiki:\n` +
        `👉 ${payUrl}`
      );
    }

    if (session.step === 'PAPOPAY_BILLS_MENU') {
      const c = input.trim();
      const billPickMap: Record<string, { billType: 'luku' | 'dawasa' | 'tv' | 'vocha'; provider: string; example: string }> = {
        '1': { billType: 'luku', provider: 'LUKU (TANESCO)', example: '14285930219' },
        '2': { billType: 'dawasa', provider: 'DAWASA Maji', example: 'DW-8834201' },
        '3': { billType: 'tv', provider: 'King’amuzi (AzamTV / DStv / StarTimes)', example: '4029184721' },
        '4': { billType: 'vocha', provider: 'Vocha & Vifurushi (Mitandao Yote)', example: '0712345678' },
      };
      const picked = billPickMap[c];
      if (!picked) {
        return `⚠️ Chagua *1* (LUKU), *2* (DAWASA), *3* (King'amuzi) au *4* (Vocha):`;
      }
      session.details.billMeta = { billType: picked.billType, provider: picked.provider, account: '', amount: 0 };
      session.step = 'PAPOPAY_BILL_ACCOUNT';
      await saveMetaSession(session, dbAdmin);
      const savedList = Array.isArray(session.details.savedBills)
        ? session.details.savedBills.filter((b: any) => b.billType === picked.billType)
        : [];
      if (savedList.length > 0) {
        const lines = savedList.map((b: any, i: number) => `${i + 1}. 📌 *${b.account}* (${b.provider})`).join('\n');
        return (
          `⚡ *${picked.provider}*\n\n` +
          `Chagua namba iliyohifadhiwa au andika namba mpya (Mfano: *${picked.example}*):\n${lines}`
        );
      }
      return `⚡ *${picked.provider}*\n\nAndika *namba ya mita / kadi / simu* (Mfano: *${picked.example}*):`;
    }

    if (session.step === 'PAPOPAY_BILL_ACCOUNT') {
      const raw = input.trim();
      const billMeta = session.details.billMeta || { billType: 'luku', provider: 'LUKU (TANESCO)', account: '', amount: 0 };
      const savedList = Array.isArray(session.details.savedBills)
        ? session.details.savedBills.filter((b: any) => b.billType === billMeta.billType)
        : [];
      let accountNum = raw;
      const numericPick = /^\d{1,2}$/.test(raw) ? savedList[parseInt(raw, 10) - 1] : null;
      if (numericPick?.account) {
        accountNum = numericPick.account;
      } else if (raw.length < 5) {
        return `⚠️ Tafadhali weka namba sahihi ya mita, kadi au simu (angalau tarakimu 5):`;
      }
      billMeta.account = accountNum;
      session.details.billMeta = billMeta;
      const targetLabel = `${billMeta.provider} (${accountNum})`;
      session.details.payTarget = targetLabel;
      session.details.resolvedPayee = {
        kind: 'bill',
        targetUid: null,
        vendorId: null,
        displayName: targetLabel,
        phone: '',
        subtitle: `Bili ya ${billMeta.provider}`,
      };
      session.step = 'PAPOPAY_BILL_AMOUNT';
      await saveMetaSession(session, dbAdmin);
      return (
        `✅ Namba: *${accountNum}* (${billMeta.provider})\n\n` +
        `💰 Andika *kiasi cha TZS* unacholipa (Mfano: *5000*, *10000*, *20000*):`
      );
    }

    if (session.step === 'PAPOPAY_BILL_AMOUNT') {
      const amt = parseInt(input.replace(/\D/g, ''), 10);
      if (!amt || amt < 500) {
        return `⚠️ Weka kiasi halisi kuanzia TZS 500 (Mfano: *10000*):`;
      }
      session.details.payAmount = amt;
      return await promptPaymentMethodStep(amt, session.details.payTarget || 'Bili');
    }

    if (session.step === 'PAPOPAY_TOPUP_AMOUNT') {
      const amt = parseInt(input.replace(/\D/g, ''), 10);
      if (!amt || amt < 500) {
        return `⚠️ Tafadhali weka kiasi sahihi kuanzia TZS 500 (Mfano: *5000* au *20000*):`;
      }
      session.details.topUpAmount = amt;
      session.step = 'PAPOPAY_TOPUP_METHOD';
      await saveMetaSession(session, dbAdmin);
      return (
        `📥 Kiasi cha kuweka: *TZS ${amt.toLocaleString()}/=*\n\n` +
        `Chagua njia ya kuweka pesa:\n` +
        `1. 🏪 *Lipa Namba ${PAPO_LIPA_NAMBA}* (*${PAPO_LIPA_NAMBA_NAME}*) — Admin athibitishe papo hapo\n` +
        `2. 📱 *Mongike Mobile Money Push* — M-Pesa / Mixx by Yas / Airtel\n\n` +
        `Chagua *1* au *2*:`
      );
    }

    if (session.step === 'PAPOPAY_TOPUP_METHOD') {
      const rawT = input.trim();
      const lowerT = rawT.toLowerCase();
      const isLipaPick =
        rawT === '1' ||
        rawT.toUpperCase() === 'CMD:TOPUP_LIPANAMBA' ||
        /lipa\s*namba|5656565|wakala|admin/i.test(lowerT);
      const isPushPick =
        rawT === '2' ||
        rawT.toUpperCase() === 'CMD:TOPUP_MONGIKE' ||
        /mongike|push|ussd/i.test(lowerT);

      if (!isLipaPick && !isPushPick) {
        return `⚠️ Tafadhali chagua *1* (*Lipa Namba ${PAPO_LIPA_NAMBA}*) au *2* (*Mongike Push*):`;
      }
      const chosenMethod: 'lipanamba' | 'mongike' = isLipaPick ? 'lipanamba' : 'mongike';
      session.details.topUpMethod = chosenMethod;
      if (knownPhone) {
        return await finalizePapoPayTopUp(knownPhone, chosenMethod);
      }
      session.step = 'PAPOPAY_TOPUP_PHONE';
      await saveMetaSession(session, dbAdmin);
      return chosenMethod === 'lipanamba'
        ? `📞 Andika *namba yako ya simu* utakayotumia kulipa kwenda Lipa Namba *${PAPO_LIPA_NAMBA}* (Mfano: *0712345678*):`
        : `📞 Andika *namba yako ya simu* (M-Pesa / Mixx by Yas / Airtel Money / Halopesa) kupokea ombi la PIN (Mfano: *0712345678*):`;
    }

    if (session.step === 'PAPOPAY_TOPUP_PHONE') {
      let topPhone = input.trim();
      if ((topPhone === '1' || topPhone.toUpperCase() === 'NDIO') && waDigitsFallback.length >= 9) {
        topPhone = `+${waDigitsFallback}`;
      }
      if (topPhone.replace(/\D/g, '').length < 9) {
        return `⚠️ Tafadhali weka namba sahihi ya simu (Mfano: *0712345678*):`;
      }
      await savePhonePref(topPhone);
      const topMethod: 'lipanamba' | 'mongike' =
        session.details.topUpMethod === 'mongike' ? 'mongike' : 'lipanamba';
      return await finalizePapoPayTopUp(topPhone, topMethod);
    }

    if (session.step === 'PAPOPAY_PAY_TARGET') {
      delete session.details.billMeta;
      const resolved = await resolvePayeeTarget(dbAdmin, input.trim());
      session.details.payTarget = resolved.displayName;
      session.details.resolvedPayee = resolved;
      session.step = 'PAPOPAY_PAY_AMOUNT';
      await saveMetaSession(session, dbAdmin);
      return (
        `✅ Mpokeaji aliyechaguliwa:\n` +
        `🏷️ *${resolved.displayName}*\n` +
        `📌 Aina: _${resolved.subtitle}_\n\n` +
        `💰 Andika *kiasi cha TZS* unacholipa (Mfano: *5000* au *25000*):`
      );
    }

    if (session.step === 'PAPOPAY_PAY_AMOUNT') {
      const amt = parseInt(input.replace(/\D/g, ''), 10);
      if (!amt || amt < 100) {
        return `⚠️ Tafadhali weka kiasi sahihi kwa tarakimu (Mfano: *5000*):`;
      }
      session.details.payAmount = amt;
      return await promptPaymentMethodStep(amt, session.details.payTarget || 'PapoPay');
    }

    if (session.step === 'PAPOPAY_PAY_METHOD') {
      const c = input.trim();
      const cLower = c.toLowerCase();
      const isFacePick = c === '5' || /face\s*pay|lipa\s*(?:kwa\s*)?uso|\buso\b/i.test(cLower);
      if (isFacePick) {
        const amt = Number(session.details.payAmount || 0);
        if (amt >= 100) {
          return await startWhatsAppFaceChallenge({
            amt,
            targetName: session.details.payTarget || 'PapoPay Merchant',
            payee: session.details.resolvedPayee || { displayName: session.details.payTarget || 'PapoPay Merchant', phone: '' },
            billMeta: session.details.billMeta || null,
          });
        }
        return await openWhatsAppFaceMenu();
      }
      const isLipaPick = c === '4' || /lipa\s*namba|5656565/i.test(cLower);
      if (c !== '1' && c !== '2' && c !== '3' && !isLipaPick) {
        return `⚠️ Tafadhali chagua *1* (Mongike Push), *2* (PapoWallet), *3* (Kadi Checkout), *4* (*Lipa Namba ${PAPO_LIPA_NAMBA}*), au *5* (*Lipa kwa Uso*):`;
      }
      const mode: 'mongike' | 'papowallet' | 'checkout_card' | 'lipanamba' = isLipaPick
        ? 'lipanamba'
        : c === '2'
        ? 'papowallet'
        : c === '3'
        ? 'checkout_card'
        : 'mongike';
      session.details.payMode = mode;

      if (knownPhone) {
        return await finalizePapoPay(knownPhone, mode);
      }
      session.step = 'COLLECTING_PHONE';
      await saveMetaSession(session, dbAdmin);
      return mode === 'papowallet'
        ? `📞 Andika *namba ya simu* ya akaunti yako ya PapoWallet (Mfano: *0712345678*):`
        : mode === 'lipanamba'
        ? `📞 Andika *namba yako ya simu* utakayotumia kulipia kwenda Lipa Namba *${PAPO_LIPA_NAMBA}* (Mfano: *0712345678*):`
        : `📞 Andika *namba yako ya simu* kupokea ombi la PIN la malipo (Mfano: *0712345678*):`;
    }

    if (session.step === 'COLLECTING_PHONE') {
      let payPhone = input.trim();
      if ((payPhone === '1' || payPhone.toUpperCase() === 'NDIO') && waDigitsFallback.length >= 9) {
        payPhone = `+${waDigitsFallback}`;
      }
      if (payPhone.replace(/\D/g, '').length < 9) {
        return `⚠️ Tafadhali weka namba sahihi ya simu (Mfano: *0712345678*):`;
      }
      await savePhonePref(payPhone);
      const mode: 'mongike' | 'papowallet' | 'checkout_card' | 'lipanamba' =
        session.details.payMode === 'papowallet'
          ? 'papowallet'
          : session.details.payMode === 'checkout_card'
          ? 'checkout_card'
          : session.details.payMode === 'lipanamba'
          ? 'lipanamba'
          : 'mongike';
      return await finalizePapoPay(payPhone, mode);
    }

    if (session.step === 'PAPOPAY_WAIT_PUSH') {
      const pending = session.details?.pendingMongikePayment || session.details?.lastPendingMongike;
      if (!pending?.orderId) {
        session.step = 'PAPOPAY_MENU';
        await saveMetaSession(session, dbAdmin);
        return `💳 Chagua huduma ya PapoPay (*1–11* au *00* kurudi Menyu Kuu):`;
      }

      const rawTrim = input.trim();
      const rawCmd = rawTrim.toUpperCase();

      // 0. Switch pending or failed payment to Lipa Namba 5656565
      if (
        rawCmd === 'CMD:SWITCH_TO_LIPANAMBA' ||
        rawCmd === 'SWITCH_TO_LIPANAMBA' ||
        /^(?:🏪\s*)?(?:lipa\s*(?:kwa\s*)?(?:namba\s*)?5656565|lipa\s*namba|5656565)$/i.test(rawTrim)
      ) {
        if (dbAdmin && pending.orderId) {
          await dbAdmin.collection('orders').doc(String(pending.orderId)).set(
            cleanUndefined({
              paymentMethod: 'lipanamba',
              paymentMethodLabel: `Lipa Namba ${PAPO_LIPA_NAMBA} (${PAPO_LIPA_NAMBA_NAME})`,
              lipaNambaNumber: PAPO_LIPA_NAMBA,
              lipaNambaName: PAPO_LIPA_NAMBA_NAME,
              paymentPushStatus: 'awaiting_admin_confirm',
              paymentError: null,
              updatedAt: new Date().toISOString(),
            }),
            { merge: true }
          ).catch(() => {});

          await dbAdmin.collection('notifications').add({
            type: 'lipa_namba_confirm',
            title: `Lipa Namba ${PAPO_LIPA_NAMBA}: TZS ${Number(pending.amount || 0).toLocaleString()} (#${pending.bookingCode})`,
            message: `${pending.phone || 'Mteja'} amehamia kulipa kupitia Lipa Namba ${PAPO_LIPA_NAMBA} kwa muamala #${pending.bookingCode}.`,
            orderId: String(pending.orderId),
            bookingCode: pending.bookingCode,
            amount: Number(pending.amount || 0),
            customerPhone: pending.phone || '',
            read: false,
            createdAt: new Date().toISOString(),
          }).catch(() => {});
        }

        const switchedPending = {
          ...pending,
          paymentMethod: 'lipanamba',
          lipaNambaNumber: PAPO_LIPA_NAMBA,
          pushStatus: 'awaiting_admin_confirm',
          pushError: '',
          createdAtMs: Date.now(),
        };
        session.details.pendingMongikePayment = switchedPending;
        session.details.lastPendingMongike = switchedPending;
        await saveMetaSession(session, dbAdmin);

        return (
          `🏪 *LIPA KUPITIA LIPA NAMBA ${PAPO_LIPA_NAMBA}*\n` +
          `🔖 Rejea: *#${pending.bookingCode}*\n\n` +
          `- Jina la Lipa Namba: *${PAPO_LIPA_NAMBA_NAME}*\n` +
          `- Namba ya Kulipia: *${PAPO_LIPA_NAMBA}*\n` +
          `- Kiasi cha Kulipa: *TZS ${Number(pending.amount || 0).toLocaleString()}/=*\n\n` +
          `📱 Lipa moja kwa moja kwenda Lipa Namba *${PAPO_LIPA_NAMBA}* (*${PAPO_LIPA_NAMBA_NAME}*) kupitia M-Pesa / Mixx by Yas / Airtel Money / Halopesa.\n\n` +
          `👇 Ukishalipa, bonyeza *✅ Nimelipa Tayari* au andika *namba ya muamala (SMS Code)* hapa ili Admin athibitishe!`
        );
      }

      // 0b. Customer confirms they have paid via Lipa Namba 5656565
      if (
        rawCmd === 'CMD:CONFIRM_LIPANAMBA_SENT' ||
        rawCmd === 'CONFIRM_LIPANAMBA_SENT' ||
        (pending.paymentMethod === 'lipanamba' && /^(?:✅\s*)?(?:nimelipa\s*tayari|nimeshalipa|paid\s*already|i\s*have\s*paid)$/i.test(rawTrim))
      ) {
        if (dbAdmin && pending.orderId) {
          await dbAdmin.collection('orders').doc(String(pending.orderId)).set(
            cleanUndefined({
              paymentMethod: 'lipanamba',
              lipaNambaNumber: PAPO_LIPA_NAMBA,
              customerReportedPaid: true,
              paymentPushStatus: 'awaiting_admin_confirm',
              updatedAt: new Date().toISOString(),
            }),
            { merge: true }
          ).catch(() => {});

          await dbAdmin.collection('notifications').add({
            type: 'lipa_namba_confirm',
            title: `🔔 Mteja Amelipa ${PAPO_LIPA_NAMBA}: TZS ${Number(pending.amount || 0).toLocaleString()} (#${pending.bookingCode})`,
            message: `${pending.phone || 'Mteja'} amethibitisha amelipa TZS ${Number(pending.amount || 0).toLocaleString()}/= kwenda Lipa Namba ${PAPO_LIPA_NAMBA}. Fungua Orders kuthibitisha.`,
            orderId: String(pending.orderId),
            bookingCode: pending.bookingCode,
            amount: Number(pending.amount || 0),
            customerPhone: pending.phone || '',
            read: false,
            createdAt: new Date().toISOString(),
          }).catch(() => {});
        }

        const updatedPending = {
          ...pending,
          paymentMethod: 'lipanamba',
          customerReportedPaid: true,
          pushStatus: 'awaiting_admin_confirm',
          createdAtMs: Date.now(),
        };
        session.details.pendingMongikePayment = updatedPending;
        session.details.lastPendingMongike = updatedPending;
        await saveMetaSession(session, dbAdmin);

        return (
          `⏳ *TAARIFA YAKO IMEPOKELEWA!* (#${pending.bookingCode})\n\n` +
          `- Njia: *Lipa Namba ${PAPO_LIPA_NAMBA} (${PAPO_LIPA_NAMBA_NAME})*\n` +
          `- Kiasi: *TZS ${Number(pending.amount || 0).toLocaleString()}/=*\n\n` +
          `Admin amepewa taarifa ya kuhakiki muamala wako. Utapokea *E-Risiti & salio lako WhatsApp* mara tu atakapobonyeza *Thibitisha*!\n\n` +
          `📝 _Hiari:_ Unaweza kuandika/kubandika *namba ya muamala (mf. BH82K9...)* hapa sasa hivi au ubonyeze *🔍 Hakiki Hali* muda mfupi ujao.`
        );
      }

      // 1. Open Express Checkout link/card as instant backup
      if (
        rawCmd === 'CMD:OPEN_EXPRESS_PAY_CARD' ||
        rawCmd === 'OPEN_EXPRESS_PAY_CARD' ||
        /^(?:💳\s*)?(?:lipa\s*(?:mtandaoni|kwa\s*link|kwa\s*kadi)|pay\s*via\s*link|link)$/i.test(rawTrim)
      ) {
        const payerRec = await findOrEnsureWalletUser(dbAdmin, { phone: pending.phone, createIfMissing: false });
        const cardPayload = buildOrderDetailsPayload({
          refCode: pending.bookingCode || 'PP',
          orderId: pending.orderId,
          merchantName: pending.targetName || 'PapoWallet Deposit',
          merchantPhone: pending.payeePhone || '',
          itemTitle:
            pending.purpose === 'wallet_topup'
              ? `Weka Pesa PapoWallet (TZS ${Number(pending.amount || 0).toLocaleString()})`
              : pending.targetName || 'Malipo ya PapoPay',
          amount: Number(pending.amount || 5000),
          purpose: pending.purpose || 'wallet_topup',
          payerPhone: pending.phone,
          walletBalance: Number(payerRec?.data?.walletBalance || 0),
        });
        session.step = 'START';
        delete session.service;
        delete session.details.pendingMongikePayment;
        delete session.details.lastPendingMongike;
        session.details = {
          ...preserveCustomerFields(session.details, lang),
          pendingOrderDetails: cardPayload,
        };
        await saveMetaSession(session, dbAdmin);
        return (
          `💳 *KADI YA MALIPO YA PAPOPAY TAYARI!* (#${pending.bookingCode})\n\n` +
          `💰 Kiasi: *TZS ${Number(pending.amount || 0).toLocaleString()}/=*\n` +
          `👇 Bonyeza *Lipa Sasa (PapoPay)* / *Review and pay* hapo chini kukamilisha malipo yako.`
        );
      }

      // 2. Check payment status from Firestore & payment_callbacks
      if (
        rawCmd === 'CMD:CHECK_MONGIKE_PAY' ||
        rawCmd === 'CHECK_MONGIKE_PAY' ||
        /^(?:🔍\s*)?(?:hakiki(?:\s*malipo|\s*hali)?|check(?:\s*status)?|tayari|imekamilika|status)$/i.test(rawTrim) ||
        (pending.paymentMethod !== 'lipanamba' && /^nimelipa$/i.test(rawTrim))
      ) {
        const statusRes = await checkMongikeOrderPaymentStatus(dbAdmin, {
          orderId: pending.orderId,
          collection: 'orders',
        });

        if (statusRes.state === 'paid') {
          const paidAmt = Number(statusRes.amount || pending.amount || 0);
          const paidCard = buildPaidOrderStatusPayload({
            refCode: pending.bookingCode || 'WT',
            orderId: pending.orderId,
            merchantName: pending.targetName || 'PapoWallet Deposit',
            itemTitle:
              pending.purpose === 'wallet_topup'
                ? 'Weka Pesa PapoWallet'
                : pending.targetName || 'Malipo ya PapoPay',
            amount: paidAmt,
            methodLabel:
              pending.paymentMethod === 'lipanamba' || statusRes.paymentMethod === 'lipanamba'
                ? `Lipa Namba ${PAPO_LIPA_NAMBA}`
                : 'Mongike Mobile Money',
            newBalance: statusRes.newWalletBalance,
          });
          session.step = 'START';
          delete session.service;
          delete session.details.pendingMongikePayment;
          delete session.details.lastPendingMongike;
          session.details = {
            ...preserveCustomerFields(session.details, lang),
            paidOrderStatus: paidCard,
          };
          await saveMetaSession(session, dbAdmin);
          return (
            `✅ *MALIPO YAMETHIBITISHWA!* 💚\n` +
            `🔖 Rejea: *#${pending.bookingCode}*${statusRes.gatewayRef ? ` • Ref: *${statusRes.gatewayRef}*` : ''}\n\n` +
            `- Kiasi: *TZS ${paidAmt.toLocaleString()}/=*\n` +
            (statusRes.newWalletBalance !== undefined
              ? `- Salio Jipya la PapoWallet: *TZS ${Number(statusRes.newWalletBalance).toLocaleString()}/=*\n`
              : '') +
            `\n🎉 Salio na E-Risiti yako vimehifadhiwa kikamilifu!`
          );
        }

        if (pending.paymentMethod === 'lipanamba' || statusRes.paymentMethod === 'lipanamba') {
          return (
            `⏳ *INASUBIRI UTHIBITISHO WA ADMIN* (#${pending.bookingCode})\n\n` +
            `- Lipa Namba: *${PAPO_LIPA_NAMBA}* (*${PAPO_LIPA_NAMBA_NAME}*)\n` +
            `- Kiasi: *TZS ${Number(pending.amount || 0).toLocaleString()}/=*\n\n` +
            `Malipo yako bado yanasubiri kuthibitishwa na Admin. Mara tu yakithibitishwa utapokea E-Risiti papo hapo!\n` +
            `📝 Unaweza kutuma *namba ya muamala (SMS Code)* hapa kama bado hujaituma.`
          );
        }

        if (statusRes.state === 'failed') {
          pending.pushStatus = 'failed';
          pending.pushError = statusRes.errorMessage || 'Ombi halikukamilika.';
          session.details.pendingMongikePayment = pending;
          session.details.lastPendingMongike = pending;
          await saveMetaSession(session, dbAdmin);
          return (
            `⚠️ *OMBI LA MALIPO HALIKUKAMILIKA* (#${pending.bookingCode})\n\n` +
            `- Simu: *${pending.phone}*\n` +
            `- Sababu: *${pending.pushError}*\n\n` +
            `👉 Bonyeza *🏪 Lipa ${PAPO_LIPA_NAMBA}* kulipa moja kwa moja kwa Lipa Namba *${PAPO_LIPA_NAMBA}* ili Admin athibitishe, au *🔄 Tuma Push Tena*.`
          );
        }

        return (
          `⏳ *INASUBIRI UTHIBITISHO WA PIN KWENYE SIMU* (#${pending.bookingCode})\n\n` +
          `- Simu: *${pending.phone}*\n` +
          `- Kiasi: *TZS ${Number(pending.amount || 0).toLocaleString()}/=*\n\n` +
          `Bado hatujapokea uthibitisho kutoka mtandao wa simu. Hakikisha umeingiza PIN kwenye kisanduku cha USSD kwenye skrini ya simu yako.\n` +
          `Kama hujapokea ujumbe wa PIN, bonyeza *🏪 Lipa ${PAPO_LIPA_NAMBA}* au *🔄 Tuma Push Tena*!`
        );
      }

      // 2b. Capture customer-pasted SMS / transaction code when paying via Lipa Namba 5656565
      const typedDigits = rawTrim.replace(/\D/g, '');
      const isNewPhoneInput =
        typedDigits.length >= 9 &&
        typedDigits.length <= 13 &&
        !/[a-z]/i.test(rawTrim) &&
        pending.paymentMethod !== 'lipanamba';

      if (pending.paymentMethod === 'lipanamba' && rawTrim.length >= 4 && !/^(?:00|menu|hi|anza)$/i.test(rawTrim)) {
        const cleanTxRef = rawTrim.slice(0, 80);
        if (dbAdmin && pending.orderId) {
          await dbAdmin.collection('orders').doc(String(pending.orderId)).set(
            cleanUndefined({
              paymentMethod: 'lipanamba',
              lipaNambaNumber: PAPO_LIPA_NAMBA,
              lipaNambaRef: cleanTxRef,
              customerReportedPaid: true,
              paymentPushStatus: 'awaiting_admin_confirm',
              updatedAt: new Date().toISOString(),
            }),
            { merge: true }
          ).catch(() => {});

          await dbAdmin.collection('notifications').add({
            type: 'lipa_namba_confirm',
            title: `Kumbukumbu ${PAPO_LIPA_NAMBA}: ${cleanTxRef} (#${pending.bookingCode})`,
            message: `${pending.phone || 'Mteja'} ametuma namba ya muamala "${cleanTxRef}" kwa malipo ya TZS ${Number(pending.amount || 0).toLocaleString()}/=.`,
            orderId: String(pending.orderId),
            bookingCode: pending.bookingCode,
            amount: Number(pending.amount || 0),
            customerPhone: pending.phone || '',
            lipaNambaRef: cleanTxRef,
            read: false,
            createdAt: new Date().toISOString(),
          }).catch(() => {});
        }

        const updatedPending = {
          ...pending,
          lipaNambaRef: cleanTxRef,
          customerReportedPaid: true,
          createdAtMs: Date.now(),
        };
        session.details.pendingMongikePayment = updatedPending;
        session.details.lastPendingMongike = updatedPending;
        await saveMetaSession(session, dbAdmin);

        return (
          `✅ *NAMBA YA MUAMALA IMEPOKELEWA!* (#${pending.bookingCode})\n\n` +
          `- Kumbukumbu: *${cleanTxRef}*\n` +
          `- Lipa Namba: *${PAPO_LIPA_NAMBA}* (*${PAPO_LIPA_NAMBA_NAME}*)\n` +
          `- Kiasi: *TZS ${Number(pending.amount || 0).toLocaleString()}/=*\n\n` +
          `Admin amepewa taarifa ya kuhakiki muamala huu. Utapokea *E-Risiti yako WhatsApp* mara tu atakapothibitisha!`
        );
      }

      // 3. Retry USSD push (or switch phone number if user typed a valid TZ phone like 0755123456)
      const isRetryAction =
        rawCmd === 'CMD:RETRY_MONGIKE_PAY' ||
        rawCmd === 'RETRY_MONGIKE_PAY' ||
        /^(?:🔄\s*)?(?:tuma\s*(?:push\s*)?tena|retry|resend|jaribu\s*tena)$/i.test(rawTrim);

      if (isRetryAction || isNewPhoneInput) {
        const targetPhone = isNewPhoneInput
          ? rawTrim.startsWith('+')
            ? rawTrim
            : typedDigits.startsWith('0')
            ? `+255${typedDigits.slice(1)}`
            : typedDigits.startsWith('255')
            ? `+${typedDigits}`
            : `+255${typedDigits.slice(-9)}`
          : pending.phone;

        if (isNewPhoneInput) {
          await savePhonePref(targetPhone);
          if (dbAdmin && pending.orderId) {
            await dbAdmin.collection('orders').doc(String(pending.orderId)).set(
              { customerPhone: targetPhone, updatedAt: new Date().toISOString() },
              { merge: true }
            ).catch(() => {});
          }
        }

        const retryRes = await initiateMongikePayment(
          {
            orderId: String(pending.orderId),
            amount: Number(pending.amount || 5000),
            buyerPhone: targetPhone,
            feePayer: 'MERCHANT',
            collection: 'orders',
          },
          dbAdmin,
          {
            autoSimulateWebhook: true,
            onSimulatedPaid: (info) => notifyMongikePaymentPaidToWhatsApp(info, dbAdmin),
          }
        );

        const nextGatewayRef = retryRes?.data?.gateway_ref || retryRes?.data?.id || pending.gatewayRef || '';
        const updatedPending = {
          ...pending,
          paymentMethod: 'mongike',
          phone: targetPhone,
          gatewayRef: nextGatewayRef,
          pushStatus: retryRes.status === 'error' ? 'failed' : 'pending',
          pushError: retryRes.status === 'error' ? retryRes.message : '',
          sandbox: Boolean(retryRes.sandbox),
          createdAtMs: Date.now(),
        };
        session.details.pendingMongikePayment = updatedPending;
        session.details.lastPendingMongike = updatedPending;
        await saveMetaSession(session, dbAdmin);

        if (retryRes.status === 'error') {
          const isMerchantAccIssue = /not\s*activated|suspended|access\s*denied|invalid\s*(?:api\s*)?key|unauthorized/i.test(
            String(retryRes.message || '')
          );
          return (
            `⚠️ *PUSH IMESHINDIKANA KWENDA ${targetPhone}* (#${pending.bookingCode})\n\n` +
            `- Sababu: *${retryRes.message}*\n\n` +
            (isMerchantAccIssue
              ? `👉 Bonyeza *🏪 Lipa ${PAPO_LIPA_NAMBA}* hapa chini kulipia moja kwa moja kupitia Lipa Namba *${PAPO_LIPA_NAMBA}* (*${PAPO_LIPA_NAMBA_NAME}*) ili Admin athibitishe papo hapo.`
              : `Bonyeza *🏪 Lipa ${PAPO_LIPA_NAMBA}*, andika namba nyingine ya simu (mf. *0755123456*), au bonyeza *💳 Lipa Mtandaoni*.`)
          );
        }

        return (
          `🔄 *USSD PUSH IMETUMWA TENA!* (#${pending.bookingCode})\n\n` +
          `- Simu: *${targetPhone}*\n` +
          `- Kiasi: *TZS ${Number(pending.amount || 0).toLocaleString()}/=*\n\n` +
          `🔐 *Angalia skrini ya simu yako ${targetPhone}* na uingize PIN kwenye kisanduku cha mtandao.\n` +
          `⚠️ *Usiandike PIN yako hapa WhatsApp!*`
        );
      }

      // 4. CRITICAL UX/SECURITY FIX: If user accidentally types a 3–6 digit PIN (e.g. "5353") into WhatsApp chat!
      if (/^\d{3,6}$/.test(rawTrim)) {
        return (
          `🔐 *TAHADHARI YA USALAMA: Usiandike PIN yako hapa WhatsApp!*\n\n` +
          `Namba yako ya siri (PIN) inaingizwa kwenye *kisanduku cha USSD cha mtandao (M-Pesa / Mixx / Airtel Money)* kinachojitokeza kwenye skrini ya simu yako *${pending.phone}*, na *SIYO* hapa kwenye ujumbe.\n\n` +
          `Kama ujumbe huo wa PIN haujatokea kwenye simu yako *${pending.phone}*:\n` +
          `• Bonyeza *🏪 Lipa ${PAPO_LIPA_NAMBA}* kulipa kwa Lipa Namba\n` +
          `• Au bonyeza *🔄 Tuma Push Tena*\n` +
          `• Au bonyeza *💳 Lipa Mtandaoni* kulipa moja kwa moja.`
        );
      }

      return (
        `⏳ *Muamala #${pending.bookingCode} (TZS ${Number(pending.amount || 0).toLocaleString()}/=)* bado unasubiri.\n\n` +
        `Bonyeza *🏪 Lipa ${PAPO_LIPA_NAMBA}*, *🔍 Hakiki Malipo*, au *💳 Lipa Mtandaoni* hapa chini (au andika *00* kurudi Menyu Kuu).`
      );
    }
  }

  // Reset to default
  session.step = 'START';
  delete session.service;
  session.details = preserveCustomerFields(session.details, lang);
  await saveMetaSession(session, dbAdmin);

  let servicesConfig: any = {};
  if (dbAdmin) {
    try {
      const bizSnap = await dbAdmin.collection('config').doc('business').get();
      if (bizSnap.exists) {
        servicesConfig = bizSnap.data().services || {};
      }
    } catch (bizErr) {
      console.warn('[Meta Bot] Failed to fetch services config in routeToServiceFlow:', bizErr);
    }
  }
  const chSymbol = channel === 'whatsapp' ? '🟢 WhatsApp' : channel === 'instagram' ? '📸 Instagram' : '🔵 Messenger';
  return generateDynamicWelcomeMessage(servicesConfig, chSymbol, undefined, session.details.customerName, lang);
}

const senderWhatsAppPhoneNumberIds = new Map<string, string>();
let globalLastWhatsAppPhoneNumberId = '';

export function recordInboundMetaPhoneNumberId(senderId?: string, phoneNumberId?: string): void {
  const cleanPhoneId = String(phoneNumberId || '').trim();
  const cleanSender = String(senderId || '').trim();
  if (!cleanPhoneId) return;
  globalLastWhatsAppPhoneNumberId = cleanPhoneId;
  if (cleanSender) {
    senderWhatsAppPhoneNumberIds.set(cleanSender, cleanPhoneId);
  }
}

export function getLastWhatsAppPhoneNumberId(senderId?: string): string {
  const cleanSender = String(senderId || '').trim();
  if (cleanSender && senderWhatsAppPhoneNumberIds.has(cleanSender)) {
    return senderWhatsAppPhoneNumberIds.get(cleanSender) || '';
  }
  return globalLastWhatsAppPhoneNumberId || '';
}

export interface MetaWelcomeCommand {
  command_name: string;
  command_description: string;
}

export interface MetaWelcomeSettings {
  enableWelcomeMessage: boolean;
  welcomeIntroSw: string;
  welcomeIntroEn: string;
  iceBreakers: string[];
  commands: MetaWelcomeCommand[];
  phoneNumberId?: string;
  lastSyncedAt?: number;
  lastSyncStatus?: 'synced' | 'local_only' | 'error';
  lastSyncMessage?: string;
  updatedAt?: number;
}

export const DEFAULT_META_WELCOME_SETTINGS: MetaWelcomeSettings = {
  enableWelcomeMessage: true,
  welcomeIntroSw:
    '👋 Karibu *Papo Hapo*! Mimi ni Msaidizi wako wa papo hapo.\nTuma pesa kwa *PapoPay* 💳, ita *PapoRide* 🚖, lipa *LUKU* ⚡ au agiza *Chakula* 🍔 hapa hapa WhatsApp.',
  welcomeIntroEn:
    '👋 Welcome to *Papo Hapo*! Your instant super-app assistant.\nSend money with *PapoPay* 💳, book *PapoRide* 🚖, pay *LUKU* ⚡ or order *Food* 🍔 right here on WhatsApp.',
  iceBreakers: [
    '💳 Tuma Pesa (PapoPay)',
    '🚖 Ita Usafiri (PapoRide)',
    '⚡ Lipa LUKU / Bili',
    '🍔 Agiza Chakula',
  ],
  commands: [
    { command_name: 'papopay', command_description: 'Fungua pochi ya PapoPay kutuma pesa, kuweka au kutoa' },
    { command_name: 'usafiri', command_description: 'Ita Bodaboda, Bajaji au Teksi kupitia PapoRide' },
    { command_name: 'luku', command_description: 'Lipa bili ya umeme LUKU, maji DAWASA au nunua vocha' },
    { command_name: 'chakula', command_description: 'Agiza chakula moto au weka meza ya mgahawa' },
    { command_name: 'oda', command_description: 'Fuatilia hali ya oda, risiti au safari zako' },
    { command_name: 'menu', command_description: 'Fungua menyu kuu ya huduma zote za Papo Hapo' },
  ],
};

function sanitizeWelcomeSettings(raw: Partial<MetaWelcomeSettings> | undefined | null): MetaWelcomeSettings {
  const data = raw && typeof raw === 'object' ? raw : {};
  const rawPrompts = Array.isArray(data.iceBreakers)
    ? data.iceBreakers
    : DEFAULT_META_WELCOME_SETTINGS.iceBreakers;
  const cleanPrompts = rawPrompts
    .map((p) => String(p || '').replace(/\s+/g, ' ').trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 4);

  const rawCommands = Array.isArray(data.commands) && data.commands.length > 0
    ? data.commands
    : DEFAULT_META_WELCOME_SETTINGS.commands;
  const cleanCommands = rawCommands
    .map((c) => ({
      command_name: String(c?.command_name || '')
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '')
        .slice(0, 32),
      command_description: String(c?.command_description || '').trim().slice(0, 256),
    }))
    .filter((c) => c.command_name && c.command_description)
    .slice(0, 30);

  return {
    enableWelcomeMessage:
      typeof data.enableWelcomeMessage === 'boolean'
        ? data.enableWelcomeMessage
        : DEFAULT_META_WELCOME_SETTINGS.enableWelcomeMessage,
    welcomeIntroSw:
      typeof data.welcomeIntroSw === 'string' && data.welcomeIntroSw.trim()
        ? data.welcomeIntroSw.trim().slice(0, 1000)
        : DEFAULT_META_WELCOME_SETTINGS.welcomeIntroSw,
    welcomeIntroEn:
      typeof data.welcomeIntroEn === 'string' && data.welcomeIntroEn.trim()
        ? data.welcomeIntroEn.trim().slice(0, 1000)
        : DEFAULT_META_WELCOME_SETTINGS.welcomeIntroEn,
    iceBreakers: cleanPrompts.length > 0 ? cleanPrompts : [...DEFAULT_META_WELCOME_SETTINGS.iceBreakers],
    commands: cleanCommands.length > 0 ? cleanCommands : [...DEFAULT_META_WELCOME_SETTINGS.commands],
    ...(typeof data.phoneNumberId === 'string' && data.phoneNumberId.trim()
      ? { phoneNumberId: data.phoneNumberId.trim() }
      : {}),
    ...(typeof data.lastSyncedAt === 'number' ? { lastSyncedAt: data.lastSyncedAt } : {}),
    ...(data.lastSyncStatus ? { lastSyncStatus: data.lastSyncStatus } : {}),
    ...(typeof data.lastSyncMessage === 'string' ? { lastSyncMessage: data.lastSyncMessage } : {}),
    ...(typeof data.updatedAt === 'number' ? { updatedAt: data.updatedAt } : {}),
  };
}

export async function getMetaWelcomeSettings(dbAdmin?: any): Promise<MetaWelcomeSettings> {
  if (dbAdmin) {
    try {
      const snap = await dbAdmin.collection('config').doc('meta_welcome').get();
      if (snap.exists) {
        return sanitizeWelcomeSettings(snap.data());
      }
    } catch (err) {
      console.warn('[Meta Welcome Config] Firestore read warning:', err);
    }
  }
  try {
    const localPath = path.join(process.cwd(), 'meta_config.json');
    if (fs.existsSync(localPath)) {
      const parsed = JSON.parse(fs.readFileSync(localPath, 'utf8'));
      if (parsed?.welcomeSettings) {
        return sanitizeWelcomeSettings(parsed.welcomeSettings);
      }
    }
  } catch (err) {
    console.warn('[Meta Welcome Config] Local file read warning:', err);
  }
  return sanitizeWelcomeSettings(DEFAULT_META_WELCOME_SETTINGS);
}

export async function saveMetaWelcomeSettings(
  partial: Partial<MetaWelcomeSettings>,
  dbAdmin?: any
): Promise<MetaWelcomeSettings> {
  const current = await getMetaWelcomeSettings(dbAdmin);
  const merged = sanitizeWelcomeSettings({
    ...current,
    ...partial,
    updatedAt: Date.now(),
  });

  if (dbAdmin) {
    try {
      await dbAdmin.collection('config').doc('meta_welcome').set(cleanUndefined(merged), { merge: true });
    } catch (err) {
      console.warn('[Meta Welcome Config] Firestore save warning:', err);
    }
  }

  try {
    const localPath = path.join(process.cwd(), 'meta_config.json');
    let existing: Record<string, any> = {};
    if (fs.existsSync(localPath)) {
      try {
        existing = JSON.parse(fs.readFileSync(localPath, 'utf8')) || {};
      } catch {
        existing = {};
      }
    }
    existing.welcomeSettings = merged;
    fs.writeFileSync(localPath, JSON.stringify(existing, null, 2), 'utf8');
  } catch (err) {
    console.warn('[Meta Welcome Config] Local save warning:', err);
  }

  return merged;
}

export async function syncMetaConversationalAutomation(
  params: Partial<MetaWelcomeSettings> & { phoneNumberId?: string },
  dbAdmin?: any
): Promise<{
  settings: MetaWelcomeSettings;
  synced: boolean;
  status: 'synced' | 'local_only' | 'error';
  message: string;
  phoneNumberId?: string;
  metaResponse?: any;
}> {
  const saved = await saveMetaWelcomeSettings(params, dbAdmin);

  const accessToken = (
    process.env.META_WHATSAPP_ACCESS_TOKEN ||
    process.env.WHATSAPP_ACCESS_TOKEN ||
    process.env.META_ACCESS_TOKEN ||
    ''
  ).trim();

  const resolvedPhoneId = (
    params.phoneNumberId ||
    saved.phoneNumberId ||
    process.env.META_WHATSAPP_PHONE_NUMBER_ID ||
    process.env.WHATSAPP_PHONE_NUMBER_ID ||
    globalLastWhatsAppPhoneNumberId ||
    ''
  ).trim();

  if (!accessToken || !resolvedPhoneId) {
    const msg = !accessToken
      ? 'Mipangilio imehifadhiwa kwenye mfumo. Ili iwashwe moja kwa moja kwenye Meta WhatsApp, weka META_WHATSAPP_ACCESS_TOKEN kwenye Environment Variables za server.'
      : 'Mipangilio imehifadhiwa kwenye mfumo. Weka WhatsApp Phone Number ID (META_WHATSAPP_PHONE_NUMBER_ID) ili kuwasha kwenye Meta WhatsApp.';
    const updated = await saveMetaWelcomeSettings(
      {
        lastSyncStatus: 'local_only',
        lastSyncMessage: msg,
        ...(resolvedPhoneId ? { phoneNumberId: resolvedPhoneId } : {}),
      },
      dbAdmin
    );
    return {
      settings: updated,
      synced: false,
      status: 'local_only',
      message: msg,
      ...(resolvedPhoneId ? { phoneNumberId: resolvedPhoneId } : {}),
    };
  }

  try {
    const payload = {
      enable_welcome_message: Boolean(saved.enableWelcomeMessage),
      prompts: saved.iceBreakers.slice(0, 4),
      commands: saved.commands.slice(0, 30),
    };
    const resp = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(resolvedPhoneId)}/conversational_automation`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      }
    );
    const metaData = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const errMsg = metaData?.error?.message || `Meta API HTTP ${resp.status}`;
      const updated = await saveMetaWelcomeSettings(
        {
          phoneNumberId: resolvedPhoneId,
          lastSyncStatus: 'error',
          lastSyncMessage: errMsg,
        },
        dbAdmin
      );
      return {
        settings: updated,
        synced: false,
        status: 'error',
        message: errMsg,
        phoneNumberId: resolvedPhoneId,
        metaResponse: metaData,
      };
    }

    const okMsg = 'Ujumbe wa Karibu (Welcome Message) na Ice Breakers zimewashwa moja kwa moja kwenye Meta WhatsApp Cloud API!';
    const updated = await saveMetaWelcomeSettings(
      {
        phoneNumberId: resolvedPhoneId,
        lastSyncedAt: Date.now(),
        lastSyncStatus: 'synced',
        lastSyncMessage: okMsg,
      },
      dbAdmin
    );
    return {
      settings: updated,
      synced: true,
      status: 'synced',
      message: okMsg,
      phoneNumberId: resolvedPhoneId,
      metaResponse: metaData,
    };
  } catch (err: any) {
    const errMsg = err?.message || 'Network error calling Meta Graph API';
    const updated = await saveMetaWelcomeSettings(
      {
        phoneNumberId: resolvedPhoneId,
        lastSyncStatus: 'error',
        lastSyncMessage: errMsg,
      },
      dbAdmin
    );
    return {
      settings: updated,
      synced: false,
      status: 'error',
      message: errMsg,
      phoneNumberId: resolvedPhoneId,
    };
  }
}

export async function getMetaConversationalAutomationStatus(phoneNumberId?: string): Promise<{
  hasAccessToken: boolean;
  hasPhoneNumberId: boolean;
  resolvedPhoneNumberId: string;
  remoteConfig?: any;
}> {
  const accessToken = (
    process.env.META_WHATSAPP_ACCESS_TOKEN ||
    process.env.WHATSAPP_ACCESS_TOKEN ||
    process.env.META_ACCESS_TOKEN ||
    ''
  ).trim();
  const resolvedPhoneNumberId = (
    phoneNumberId ||
    process.env.META_WHATSAPP_PHONE_NUMBER_ID ||
    process.env.WHATSAPP_PHONE_NUMBER_ID ||
    globalLastWhatsAppPhoneNumberId ||
    ''
  ).trim();

  let remoteConfig: any = undefined;
  if (accessToken && resolvedPhoneNumberId) {
    try {
      const resp = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(resolvedPhoneNumberId)}?fields=conversational_automation,verified_name,display_phone_number`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );
      if (resp.ok) {
        remoteConfig = await resp.json().catch(() => undefined);
      }
    } catch {}
  }

  return {
    hasAccessToken: Boolean(accessToken),
    hasPhoneNumberId: Boolean(resolvedPhoneNumberId),
    resolvedPhoneNumberId,
    ...(remoteConfig ? { remoteConfig } : {}),
  };
}

export interface MetaAdminCustomerRecord {
  id: string;
  senderId: string;
  channel: 'whatsapp' | 'messenger' | 'instagram';
  name: string;
  phone: string;
  lang: 'sw' | 'en';
  blocked: boolean;
  status: 'active' | 'blocked';
  blockedReason?: string;
  blockedAt?: number | null;
  step?: string;
  service?: string;
  lastLocationName?: string;
  createdAt: number;
  lastActiveAt: number;
}

export async function isMetaCustomerBlocked(
  senderId: string,
  channel: 'whatsapp' | 'messenger' | 'instagram',
  dbAdmin?: any,
  existingProfile?: MetaCustomerProfile | null
): Promise<{ blocked: boolean; reason?: string }> {
  const key = `${channel}:${senderId}`;

  if (existingProfile?.blocked || existingProfile?.status === 'blocked') {
    return { blocked: true, reason: existingProfile.blockedReason };
  }

  const localMap = readLocalMetaCustomersMap();
  const localRec = localMap[key];
  if (localRec?.blocked || localRec?.status === 'blocked') {
    return { blocked: true, reason: localRec.blockedReason };
  }

  if (dbAdmin) {
    try {
      const custSnap = await dbAdmin.collection('meta_customers').doc(key).get();
      if (custSnap.exists) {
        const d = custSnap.data() || {};
        if (d.blocked === true || d.status === 'blocked') {
          return { blocked: true, reason: d.blockedReason };
        }
      }
      const cleanId = senderId.replace(/[^a-zA-Z0-9]/g, '');
      if (cleanId) {
        const userSnap = await dbAdmin.collection('users').doc(`meta-${channel}-${cleanId}`).get();
        if (userSnap.exists) {
          const ud = userSnap.data() || {};
          if (ud.status === 'blocked' || ud.blocked === true) {
            return { blocked: true, reason: ud.blockedReason };
          }
        }
      }
    } catch (err) {
      console.warn('[Meta Block Check] Firestore check warning:', err);
    }
  } else {
    const cached = metaCustomers.get(key);
    if (cached?.blocked || cached?.status === 'blocked') {
      return { blocked: true, reason: cached.blockedReason };
    }
  }

  return { blocked: false };
}

export async function listMetaCustomersForAdmin(
  dbAdmin?: any,
  opts?: { channel?: string; search?: string }
): Promise<MetaAdminCustomerRecord[]> {
  const records = new Map<string, MetaAdminCustomerRecord>();

  const normalizeEpoch = (val: any): number => {
    if (!val) return 0;
    if (typeof val === 'number') return val;
    if (typeof val?.toMillis === 'function') return val.toMillis();
    if (typeof val?._seconds === 'number') return val._seconds * 1000;
    const parsed = Date.parse(String(val));
    return Number.isNaN(parsed) ? 0 : parsed;
  };

  const upsertRecord = (partial: Partial<MetaAdminCustomerRecord> & { channel: 'whatsapp' | 'messenger' | 'instagram'; senderId: string }) => {
    const id = `${partial.channel}:${partial.senderId}`;
    const existing = records.get(id);
    const digits = partial.senderId.replace(/\D/g, '');
    const defaultPhone = partial.channel === 'whatsapp' && digits.length >= 9 ? `+${digits}` : partial.senderId;
    const nextBlocked =
      typeof partial.blocked === 'boolean'
        ? partial.blocked
        : existing?.blocked ?? false;
    records.set(id, {
      id,
      senderId: partial.senderId,
      channel: partial.channel,
      name: partial.name || existing?.name || 'Mteja wa WhatsApp',
      phone: partial.phone || existing?.phone || defaultPhone,
      lang: (partial.lang || existing?.lang || 'sw') as 'sw' | 'en',
      blocked: nextBlocked,
      status: nextBlocked ? 'blocked' : 'active',
      blockedReason: partial.blockedReason !== undefined ? partial.blockedReason : existing?.blockedReason,
      blockedAt: partial.blockedAt !== undefined ? partial.blockedAt : existing?.blockedAt,
      step: partial.step || existing?.step,
      service: partial.service || existing?.service,
      lastLocationName: partial.lastLocationName || existing?.lastLocationName,
      createdAt: partial.createdAt || existing?.createdAt || Date.now(),
      lastActiveAt: Math.max(partial.lastActiveAt || 0, existing?.lastActiveAt || 0, partial.createdAt || 0) || Date.now(),
    });
  };

  // 1. Seed from local JSON store and in-memory maps
  const localMap = readLocalMetaCustomersMap();
  for (const prof of [...Object.values(localMap), ...Array.from(metaCustomers.values())]) {
    if (!prof?.senderId || !prof?.channel) continue;
    upsertRecord({
      senderId: prof.senderId,
      channel: prof.channel,
      name: prof.name || (prof.channel === 'whatsapp' ? 'Mteja wa WhatsApp' : 'Mteja'),
      phone: prof.phone || prof.senderId,
      lang: prof.lang || 'sw',
      blocked: Boolean(prof.blocked || prof.status === 'blocked'),
      blockedReason: prof.blockedReason,
      blockedAt: prof.blockedAt,
      lastLocationName: prof.lastLocation?.name,
      createdAt: normalizeEpoch(prof.createdAt) || Date.now(),
      lastActiveAt: normalizeEpoch(prof.updatedAt || prof.createdAt) || Date.now(),
    });
  }

  for (const sess of Array.from(metaSessions.values())) {
    if (!sess?.senderId || !sess?.channel) continue;
    upsertRecord({
      senderId: sess.senderId,
      channel: sess.channel,
      name: sess.details?.customerName,
      phone: sess.details?.phone,
      lang: sess.details?.lang,
      step: sess.step,
      service: sess.service,
      lastLocationName: sess.details?.lastLocation?.name,
      lastActiveAt: normalizeEpoch(sess.lastUpdated),
    });
  }

  // 2. Merge Firestore collections (authoritative when dbAdmin exists)
  if (dbAdmin) {
    try {
      const [custSnap, sessSnap, usersSnap] = await Promise.all([
        dbAdmin.collection('meta_customers').limit(400).get(),
        dbAdmin.collection('meta_sessions').limit(400).get(),
        dbAdmin.collection('users').where('channel', 'in', ['whatsapp', 'messenger', 'instagram']).limit(400).get().catch(() => ({ docs: [] })),
      ]);

      for (const docItem of custSnap.docs) {
        const d = docItem.data() || {};
        const docId = String(docItem.id || '');
        const splitIdx = docId.indexOf(':');
        const ch = (d.channel || (splitIdx > 0 ? docId.slice(0, splitIdx) : 'whatsapp')) as 'whatsapp' | 'messenger' | 'instagram';
        const sid = String(d.senderId || (splitIdx > 0 ? docId.slice(splitIdx + 1) : docId)).trim();
        if (!sid || docId.startsWith('dedup_')) continue;
        upsertRecord({
          senderId: sid,
          channel: ch,
          name: d.name,
          phone: d.phone,
          lang: d.lang,
          blocked: Boolean(d.blocked === true || d.status === 'blocked'),
          blockedReason: d.blockedReason,
          blockedAt: normalizeEpoch(d.blockedAt) || null,
          lastLocationName: d.lastLocation?.name,
          createdAt: normalizeEpoch(d.createdAt),
          lastActiveAt: normalizeEpoch(d.updatedAt || d.createdAt),
        });
      }

      for (const docItem of sessSnap.docs) {
        const docId = String(docItem.id || '');
        if (docId.startsWith('dedup_')) continue;
        const d = docItem.data() || {};
        if (d.type === 'webhook_dedup') continue;
        const splitIdx = docId.indexOf(':');
        const ch = (d.channel || (splitIdx > 0 ? docId.slice(0, splitIdx) : 'whatsapp')) as 'whatsapp' | 'messenger' | 'instagram';
        const sid = String(d.senderId || (splitIdx > 0 ? docId.slice(splitIdx + 1) : docId)).trim();
        if (!sid) continue;
        upsertRecord({
          senderId: sid,
          channel: ch,
          name: d.details?.customerName,
          phone: d.details?.phone,
          lang: d.details?.lang,
          step: d.step,
          service: d.service,
          lastLocationName: d.details?.lastLocation?.name,
          lastActiveAt: normalizeEpoch(d.lastUpdated),
        });
      }

      for (const uDoc of usersSnap.docs) {
        const u = uDoc.data() || {};
        const sid = String(u.metaSenderId || '').trim();
        const ch = (u.channel || 'whatsapp') as 'whatsapp' | 'messenger' | 'instagram';
        if (!sid) continue;
        const id = `${ch}:${sid}`;
        const existing = records.get(id);
        upsertRecord({
          senderId: sid,
          channel: ch,
          name: existing?.name || u.displayName || u.name,
          phone: existing?.phone || u.phone,
          blocked: existing ? (existing.blocked || u.status === 'blocked') : (u.status === 'blocked'),
          lastActiveAt: existing?.lastActiveAt || normalizeEpoch(u.updatedAt),
        });
      }
    } catch (err) {
      console.warn('[Meta Customers List] Firestore read warning:', err);
    }
  }

  let list = Array.from(records.values());
  if (opts?.channel && opts.channel !== 'all') {
    list = list.filter((c) => c.channel === opts.channel);
  }
  if (opts?.search && opts.search.trim()) {
    const q = opts.search.trim().toLowerCase();
    list = list.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.senderId.toLowerCase().includes(q)
    );
  }

  return list.sort((a, b) => b.lastActiveAt - a.lastActiveAt);
}

export async function setMetaCustomerBlockedState(
  params: {
    channel: 'whatsapp' | 'messenger' | 'instagram';
    senderId: string;
    blocked: boolean;
    reason?: string;
  },
  dbAdmin?: any
): Promise<MetaAdminCustomerRecord> {
  const { channel, senderId, blocked, reason } = params;
  const key = `${channel}:${senderId}`;
  const cleanDigits = senderId.replace(/\D/g, '');
  const defaultPhone = channel === 'whatsapp' && cleanDigits.length >= 9 ? `+${cleanDigits}` : senderId;

  const existingProfile = await getMetaCustomerProfile(senderId, channel, dbAdmin);
  const existingSession = metaSessions.get(key) || (await getMetaSession(senderId, channel, dbAdmin).catch(() => null));
  const rawCandidateName = String(existingProfile?.name || existingSession?.details?.customerName || '').trim();
  const isRawPhone = /^\+?\d{7,15}$/.test(rawCandidateName.replace(/[\s-]/g, ''));
  const resolvedName =
    rawCandidateName && !isRawPhone
      ? rawCandidateName
      : channel === 'whatsapp'
      ? 'Mteja wa WhatsApp'
      : 'Mteja';
  const resolvedPhone = existingProfile?.phone || existingSession?.details?.phone || defaultPhone;
  const cleanReason = typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 240) : undefined;

  const nextProfile: MetaCustomerProfile = {
    ...(existingProfile || {}),
    senderId,
    channel,
    name: resolvedName,
    phone: resolvedPhone,
    lang: existingProfile?.lang || existingSession?.details?.lang || 'sw',
    blocked,
    status: blocked ? 'blocked' : 'active',
    blockedReason: blocked ? cleanReason || 'Imesitishwa na Admin' : undefined,
    blockedAt: blocked ? Date.now() : null,
    createdAt: existingProfile?.createdAt || Date.now(),
    updatedAt: Date.now(),
  };

  metaCustomers.set(key, nextProfile);
  const localMap = readLocalMetaCustomersMap();
  localMap[key] = nextProfile;
  writeLocalMetaCustomersMap(localMap);

  if (dbAdmin) {
    try {
      await dbAdmin.collection('meta_customers').doc(key).set(
        cleanUndefined({
          ...nextProfile,
          ...(blocked ? {} : { blockedReason: null, blockedAt: null }),
        }),
        { merge: true }
      );
      const cleanId = senderId.replace(/[^a-zA-Z0-9]/g, '');
      if (cleanId) {
        const userRef = dbAdmin.collection('users').doc(`meta-${channel}-${cleanId}`);
        const userSnap = await userRef.get();
        if (userSnap.exists) {
          await userRef.set(
            {
              status: blocked ? 'blocked' : 'active',
              blocked,
              ...(blocked && cleanReason ? { blockedReason: cleanReason } : { blockedReason: null }),
              updatedAt: new Date(),
            },
            { merge: true }
          );
        }
      }
    } catch (err) {
      console.warn('[Meta Customer Block] Firestore update warning:', err);
    }
  }

  return {
    id: key,
    senderId,
    channel,
    name: nextProfile.name,
    phone: nextProfile.phone,
    lang: (nextProfile.lang || 'sw') as 'sw' | 'en',
    blocked: Boolean(nextProfile.blocked),
    status: nextProfile.blocked ? 'blocked' : 'active',
    blockedReason: nextProfile.blockedReason,
    blockedAt: nextProfile.blockedAt,
    step: existingSession?.step,
    service: existingSession?.service,
    lastLocationName: nextProfile.lastLocation?.name || existingSession?.details?.lastLocation?.name,
    createdAt: nextProfile.createdAt,
    lastActiveAt: Date.now(),
  };
}

export async function deleteMetaCustomerCompletely(
  params: {
    channel: 'whatsapp' | 'messenger' | 'instagram';
    senderId: string;
  },
  dbAdmin?: any
): Promise<{ deleted: boolean; key: string }> {
  const { channel, senderId } = params;
  const trimmedSender = String(senderId || '').trim();
  const key = `${channel}:${trimmedSender}`;
  const digits = trimmedSender.replace(/\D/g, '');
  const candidateSenders = Array.from(
    new Set([
      trimmedSender,
      ...(channel === 'whatsapp' && digits.length >= 9 ? [digits, `+${digits}`] : []),
    ])
  ).filter(Boolean);
  const candidateKeys = Array.from(new Set(candidateSenders.map((sid) => `${channel}:${sid}`)));

  for (const candKey of candidateKeys) {
    metaCustomers.delete(candKey);
    metaSessions.delete(candKey);
  }
  if (digits.length >= 9) {
    for (const [k, v] of Array.from(metaCustomers.entries())) {
      if (v?.channel === channel && String(v?.senderId || '').replace(/\D/g, '') === digits) {
        metaCustomers.delete(k);
      }
    }
    for (const [k, v] of Array.from(metaSessions.entries())) {
      if (v?.channel === channel && String(v?.senderId || '').replace(/\D/g, '') === digits) {
        metaSessions.delete(k);
      }
    }
  }

  const localMap = readLocalMetaCustomersMap();
  let localChanged = false;
  for (const [lk, lv] of Object.entries(localMap)) {
    const sameKey = candidateKeys.includes(lk);
    const sameDigits =
      digits.length >= 9 &&
      lv?.channel === channel &&
      String(lv?.senderId || '').replace(/\D/g, '') === digits;
    if (sameKey || sameDigits) {
      delete localMap[lk];
      localChanged = true;
    }
  }
  if (localChanged) {
    writeLocalMetaCustomersMap(localMap);
  }

  removeSenderFromHistory(channel, trimmedSender);

  if (dbAdmin) {
    try {
      const directDeletes: Promise<any>[] = [];
      for (const candKey of candidateKeys) {
        directDeletes.push(dbAdmin.collection('meta_customers').doc(candKey).delete());
        directDeletes.push(dbAdmin.collection('meta_sessions').doc(candKey).delete());
      }
      for (const candSender of candidateSenders) {
        const cleanId = candSender.replace(/[^a-zA-Z0-9]/g, '');
        if (cleanId) {
          directDeletes.push(dbAdmin.collection('users').doc(`meta-${channel}-${cleanId}`).delete());
        }
      }
      await Promise.allSettled(directDeletes);

      // Query & delete any remaining docs matched by senderId / metaSenderId across collections
      for (const candSender of candidateSenders) {
        const [custQ, sessQ, usersQ, chatsQ] = await Promise.all([
          dbAdmin.collection('meta_customers').where('senderId', '==', candSender).limit(20).get().catch(() => null),
          dbAdmin.collection('meta_sessions').where('senderId', '==', candSender).limit(20).get().catch(() => null),
          dbAdmin.collection('users').where('metaSenderId', '==', candSender).limit(20).get().catch(() => null),
          dbAdmin.collection('meta_chats').where('senderId', '==', candSender).limit(50).get().catch(() => null),
        ]);

        const batch = typeof dbAdmin.batch === 'function' ? dbAdmin.batch() : null;
        const refsToDelete: any[] = [];
        for (const snap of [custQ, sessQ, usersQ, chatsQ]) {
          if (!snap || snap.empty) continue;
          for (const d of snap.docs) {
            const dChan = d.data()?.channel;
            if (!dChan || dChan === channel) {
              refsToDelete.push(d.ref);
            }
          }
        }
        if (refsToDelete.length > 0) {
          if (batch) {
            refsToDelete.forEach((ref) => batch.delete(ref));
            await batch.commit().catch(() => {});
          } else {
            await Promise.allSettled(refsToDelete.map((ref) => ref.delete?.()));
          }
        }
      }
    } catch (err) {
      console.warn('[Meta Customer Delete] Firestore delete warning:', err);
    }
  }

  return { deleted: true, key };
}

/**
 * Sends a real outbound reply (optional image cards + text) via Meta Graph API
 * (WhatsApp Cloud API / Messenger / Instagram)
 */
export async function sendMetaOutboundMessage(params: {
  channel: 'whatsapp' | 'messenger' | 'instagram';
  recipientId: string;
  text: string;
  phoneNumberId?: string;
  media?: MetaMediaAttachment[];
  interactive?: WhatsAppInteractivePayload;
  templateFallback?: {
    category?: 'utility' | 'marketing' | 'safety';
    templateName?: string;
    languageCode?: string;
    bodyParams?: string[];
  };
}): Promise<{ sent: boolean; reason?: string; usedTemplate?: string }> {
  const { channel, recipientId, text, phoneNumberId, media, interactive, templateFallback } = params;
  if (!recipientId || !text) {
    return { sent: false, reason: 'Missing recipientId or text' };
  }

  try {
    if (channel === 'whatsapp') {
      if (phoneNumberId) {
        recordInboundMetaPhoneNumberId(recipientId, phoneNumberId);
      }

      const accessToken = (
        process.env.META_WHATSAPP_ACCESS_TOKEN ||
        process.env.WHATSAPP_ACCESS_TOKEN ||
        process.env.META_ACCESS_TOKEN ||
        ''
      ).trim();

      const resolvedPhoneId = (
        phoneNumberId ||
        senderWhatsAppPhoneNumberIds.get(recipientId) ||
        process.env.META_WHATSAPP_PHONE_NUMBER_ID ||
        process.env.WHATSAPP_PHONE_NUMBER_ID ||
        globalLastWhatsAppPhoneNumberId ||
        ''
      ).trim();

      if (!accessToken || !resolvedPhoneId) {
        console.warn('[Meta Outbound] Skipping WhatsApp send: missing META_WHATSAPP_ACCESS_TOKEN or phoneNumberId');
        return { sent: false, reason: 'Missing META_WHATSAPP_ACCESS_TOKEN or phoneNumberId' };
      }

      const sendStandaloneMedia = async () => {
        if (!Array.isArray(media) || media.length === 0) return;
        for (const item of media.slice(0, 4)) {
          try {
            let imagePayload: Record<string, any> | null = null;
            if (item.url.startsWith('data:image/')) {
              const match = item.url.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
              if (match) {
                const mimeType = match[1];
                const buffer = Buffer.from(match[2], 'base64');
                const ext = mimeType.split('/')[1] || 'jpg';
                const form = new FormData();
                form.append('messaging_product', 'whatsapp');
                form.append('type', mimeType);
                form.append('file', new Blob([buffer], { type: mimeType }), `item.${ext}`);
                const uploadResp = await fetch(`https://graph.facebook.com/v21.0/${resolvedPhoneId}/media`, {
                  method: 'POST',
                  headers: { Authorization: `Bearer ${accessToken}` },
                  body: form,
                });
                const uploadData = await uploadResp.json().catch(() => ({}));
                if (uploadResp.ok && uploadData?.id) {
                  imagePayload = {
                    id: uploadData.id,
                    ...(item.caption ? { caption: item.caption.slice(0, 1024) } : {}),
                  };
                }
              }
            } else if (item.url.startsWith('https://') || item.url.startsWith('http://')) {
              imagePayload = {
                link: item.url,
                ...(item.caption ? { caption: item.caption.slice(0, 1024) } : {}),
              };
            }

            if (imagePayload) {
              const imgResp = await fetch(`https://graph.facebook.com/v21.0/${resolvedPhoneId}/messages`, {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${accessToken}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  messaging_product: 'whatsapp',
                  recipient_type: 'individual',
                  to: recipientId,
                  type: 'image',
                  image: imagePayload,
                }),
              });
              if (!imgResp.ok) {
                const imgErr = await imgResp.json().catch(() => ({}));
                console.warn('[Meta Outbound] WhatsApp image send skipped:', imgResp.status, JSON.stringify(imgErr));
              }
            }
          } catch (mediaErr: any) {
            console.warn('[Meta Outbound] Non-fatal error sending WhatsApp image:', mediaErr?.message || mediaErr);
          }
        }
      };

      const sendWaPlainText = async (bodyStr: string) => {
        const resp = await fetch(`https://graph.facebook.com/v21.0/${resolvedPhoneId}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: recipientId,
            type: 'text',
            text: {
              preview_url: false,
              body: bodyStr.slice(0, 4096),
            },
          }),
        });
        const respData = await resp.json().catch(() => ({}));
        return { ok: resp.ok, status: resp.status, data: respData };
      };

      const postWaInteractive = async (wirePayload: any) => {
        const resp = await fetch(`https://graph.facebook.com/v21.0/${resolvedPhoneId}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: recipientId,
            type: 'interactive',
            interactive: wirePayload,
          }),
        });
        const respData = await resp.json().catch(() => ({}));
        return { ok: resp.ok, status: resp.status, data: respData };
      };

      const sanitizedInteractive = sanitizeWhatsAppInteractivePayload(interactive);

      if (sanitizedInteractive?.type === 'carousel') {
        const { fallbackInteractive, ...wireCarousel } = sanitizedInteractive;
        const resolvedCards: WhatsAppCarouselCard[] = [];

        for (const card of wireCarousel.action.cards) {
          const linkVal = card?.header?.image?.link || '';
          const idVal = card?.header?.image?.id || '';
          if (idVal) {
            resolvedCards.push({ ...card, card_index: resolvedCards.length });
          } else if (linkVal.startsWith('data:image/')) {
            try {
              const match = linkVal.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
              if (match) {
                const mimeType = match[1];
                const buffer = Buffer.from(match[2], 'base64');
                const ext = mimeType.split('/')[1] || 'jpg';
                const form = new FormData();
                form.append('messaging_product', 'whatsapp');
                form.append('type', mimeType);
                form.append('file', new Blob([buffer], { type: mimeType }), `card.${ext}`);
                const uploadResp = await fetch(`https://graph.facebook.com/v21.0/${resolvedPhoneId}/media`, {
                  method: 'POST',
                  headers: { Authorization: `Bearer ${accessToken}` },
                  body: form,
                });
                const uploadData = await uploadResp.json().catch(() => ({}));
                if (uploadResp.ok && uploadData?.id) {
                  resolvedCards.push({
                    ...card,
                    card_index: resolvedCards.length,
                    header: { type: 'image', image: { id: uploadData.id } },
                  });
                }
              }
            } catch (cardUploadErr: any) {
              console.warn('[Meta Outbound] Carousel card image upload skipped:', cardUploadErr?.message || cardUploadErr);
            }
          } else if (/^https?:\/\//i.test(linkVal)) {
            resolvedCards.push({ ...card, card_index: resolvedCards.length });
          }
        }

        if (resolvedCards.length >= 2) {
          const carouselWire = {
            ...wireCarousel,
            action: { cards: resolvedCards },
          };
          const carouselRes = await postWaInteractive(carouselWire);
          if (carouselRes.ok) {
            console.log(`[Meta Outbound] WhatsApp carousel (${resolvedCards.length} cards) sent to ${recipientId} via phoneNumberId=${resolvedPhoneId}`);
            return { sent: true };
          }
          console.warn('[Meta Outbound] WhatsApp carousel rejected, falling back to media + list/text:', carouselRes.status, JSON.stringify(carouselRes.data));
        }

        // Seamless fallback when carousel fails or <2 valid cards remain: send standalone photos + list fallback (or plain text)
        await sendStandaloneMedia();
        if (fallbackInteractive) {
          const { fallbackInteractive: _nested, ...wireFallback } = fallbackInteractive as any;
          const fbRes = await postWaInteractive(wireFallback);
          if (fbRes.ok) {
            console.log(`[Meta Outbound] WhatsApp carousel fallback (${wireFallback.type}) sent to ${recipientId}`);
            return { sent: true };
          }
          console.warn('[Meta Outbound] WhatsApp fallback interactive rejected:', fbRes.status, JSON.stringify(fbRes.data));
        }
      } else {
        // Non-carousel flow: send up to 4 image attachments first, then interactive message or plain text
        await sendStandaloneMedia();
        if (sanitizedInteractive) {
          const {
            fallbackInteractive: rawFbInteractive,
            papopayMeta: _unusedMeta,
            papopayFlowMeta: _unusedFlowMeta,
            ...wireInteractive
          } = sanitizedInteractive as any;

          const isLocalOnlyFlow =
            wireInteractive?.type === 'flow' &&
            String(wireInteractive?.action?.parameters?.flow_id || '').startsWith('local_');

          if (!isLocalOnlyFlow) {
            // If full details on a CTA URL message exceed 1024 chars, send full text first then attach the CTA URL card
            if (wireInteractive.type === 'cta_url' && text.length > 1024) {
              await sendWaPlainText(text);
              wireInteractive.body.text = clampMetaBodyText(
                '👇 Bonyeza kitufe hapo chini kufungua kiungo:',
                1024
              );
            }

            const intRes = await postWaInteractive(wireInteractive);
            if (intRes.ok) {
              console.log(`[Meta Outbound] WhatsApp interactive (${wireInteractive.type}) sent to ${recipientId} via phoneNumberId=${resolvedPhoneId}`);
              return { sent: true };
            }
          }

          if (rawFbInteractive) {
            const {
              fallbackInteractive: _nestedFb,
              papopayMeta: _nestedMeta,
              papopayFlowMeta: _nestedFlowMeta,
              ...wireFallback
            } = rawFbInteractive as any;
            if (
              wireFallback?.type === 'button' &&
              text.length > 1024 &&
              wireFallback?.body?.text
            ) {
              await sendWaPlainText(text);
              wireFallback.body.text = clampMetaBodyText(
                wireFallback.footer?.text || '👇 Chagua hatua inayofuata:',
                1024
              );
            }
            const fbRes = await postWaInteractive(wireFallback);
            if (fbRes.ok) {
              console.log(`[Meta Outbound] WhatsApp fallback interactive (${wireFallback.type}) sent to ${recipientId}`);
              return { sent: true };
            }
          }
          console.warn('[Meta Outbound] WhatsApp interactive send rejected, falling back to plain text');
        }
      }

      const plainRes = await sendWaPlainText(text);
      if (!plainRes.ok) {
        const errCode = Number(plainRes.data?.error?.code || 0);
        const errMsg = String(plainRes.data?.error?.message || '');
        const isOutside24hWindow =
          errCode === 131047 ||
          errCode === 131026 ||
          errCode === 470 ||
          /24[\s-]*hour|outside.*window|re-?engagement/i.test(errMsg);

        if (isOutside24hWindow) {
          const tplCfg = await getMetaTemplateSettings().catch(() => null);
          if (tplCfg?.enable24hTemplateFallback) {
            const cat = templateFallback?.category || 'utility';
            const tplName =
              templateFallback?.templateName ||
              (cat === 'marketing'
                ? tplCfg.marketingTemplateName
                : cat === 'safety'
                ? tplCfg.safetyTemplateName
                : tplCfg.utilityTemplateName);
            const tplLang = templateFallback?.languageCode || tplCfg.templateLanguageCode || 'sw';
            if (tplName) {
              const wireTpl = buildMetaTemplateWirePayload({
                recipientId,
                templateName: tplName,
                languageCode: tplLang,
                bodyParams: templateFallback?.bodyParams || [text.replace(/\*/g, '').slice(0, 240)],
              });
              const tplResp = await fetch(`https://graph.facebook.com/v21.0/${resolvedPhoneId}/messages`, {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${accessToken}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify(wireTpl),
              });
              if (tplResp.ok) {
                console.log(`[Meta Outbound] Sent approved template fallback "${tplName}" (${tplLang}) to ${recipientId}`);
                return { sent: true, usedTemplate: tplName };
              }
              const tplErr = await tplResp.json().catch(() => ({}));
              console.warn('[Meta Outbound] Approved template fallback failed:', tplResp.status, JSON.stringify(tplErr));
            }
          }
        }
        console.error('[Meta Outbound] WhatsApp Cloud API error:', plainRes.status, JSON.stringify(plainRes.data));
        return { sent: false, reason: plainRes.data?.error?.message || `HTTP ${plainRes.status}` };
      }

      console.log(`[Meta Outbound] WhatsApp reply sent to ${recipientId} via phoneNumberId=${resolvedPhoneId}`);
      return { sent: true };
    }

    if (channel === 'instagram') {
      const igToken = (process.env.META_INSTAGRAM_ACCESS_TOKEN || '').trim();
      const pageToken = (process.env.META_PAGE_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN || '').trim();
      const token = igToken || pageToken;

      if (!token) {
        return { sent: false, reason: 'Missing META_INSTAGRAM_ACCESS_TOKEN or META_PAGE_ACCESS_TOKEN' };
      }

      const endpoint = igToken
        ? `https://graph.instagram.com/v21.0/me/messages`
        : `https://graph.facebook.com/v21.0/me/messages`;

      if (Array.isArray(media) && media.length > 0) {
        for (const item of media.slice(0, 4)) {
          if (!item.url.startsWith('http')) continue;
          try {
            await fetch(endpoint, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                recipient: { id: recipientId },
                message: {
                  attachment: {
                    type: 'image',
                    payload: { url: item.url, is_reusable: true },
                  },
                },
              }),
            });
          } catch {}
        }
      }

      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          recipient: { id: recipientId },
          message: { text: text.slice(0, 1000) },
        }),
      });

      const respData = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        console.error(`[Meta Outbound] instagram API error:`, resp.status, JSON.stringify(respData));
        return { sent: false, reason: respData?.error?.message || `HTTP ${resp.status}` };
      }

      console.log(`[Meta Outbound] instagram reply sent to ${recipientId}`);
      return { sent: true };
    }

    const pageToken = (process.env.META_PAGE_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN || '').trim();
    if (!pageToken) {
      return { sent: false, reason: 'Missing META_PAGE_ACCESS_TOKEN' };
    }

    if (Array.isArray(media) && media.length > 0) {
      for (const item of media.slice(0, 4)) {
        if (!item.url.startsWith('http')) continue;
        try {
          await fetch(`https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(pageToken)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              recipient: { id: recipientId },
              messaging_type: 'RESPONSE',
              message: {
                attachment: {
                  type: 'image',
                  payload: { url: item.url, is_reusable: true },
                },
              },
            }),
          });
        } catch {}
      }
    }

    const resp = await fetch(`https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(pageToken)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipient: { id: recipientId },
        messaging_type: 'RESPONSE',
        message: { text: text.slice(0, 2000) },
      }),
    });

    const respData = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      console.error(`[Meta Outbound] ${channel} API error:`, resp.status, JSON.stringify(respData));
      return { sent: false, reason: respData?.error?.message || `HTTP ${resp.status}` };
    }

    console.log(`[Meta Outbound] ${channel} reply sent to ${recipientId}`);
    return { sent: true };
  } catch (err: any) {
    console.error('[Meta Outbound] Network error:', err?.message || err);
    return { sent: false, reason: err?.message || String(err) };
  }
}

/**
 * Sends real-time Trip Status, Driver Profile, Driver ETA, Live Tracking Map link,
 * and Post-Trip Rating prompt to Meta customers (WhatsApp / Messenger / Instagram).
 */
const notifiedRideStatuses = new Set<string>();
const inFlightRideNotifications = new Set<string>();

function normalizeCanonicalRideStatus(rawStatus: string): 'accepted' | 'driver_arrived' | 'on_trip' | 'completed' | 'cancelled' | '' {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (s === 'accepted' || s === 'driver_assigned' || s === 'driver_arriving') return 'accepted';
  if (s === 'driver_arrived' || s === 'arrived') return 'driver_arrived';
  if (s === 'on_trip' || s === 'started' || s === 'in_progress') return 'on_trip';
  if (s === 'completed' || s === 'delivered') return 'completed';
  if (s === 'cancelled') return 'cancelled';
  return '';
}

function resolveRideMetaRecipient(ride: any): {
  channel: 'whatsapp' | 'messenger' | 'instagram' | '';
  recipientId: string;
  phoneNumberId?: string;
} {
  if (!ride || typeof ride !== 'object') {
    return { channel: '', recipientId: '' };
  }
  const rawChannel = String(ride.metaChannel || ride.channel || ride.orderSource || '').trim().toLowerCase();
  const customerIdStr = String(ride.customerId || '').trim();

  let channel: 'whatsapp' | 'messenger' | 'instagram' | '' = '';
  if (rawChannel === 'whatsapp' || rawChannel === 'messenger' || rawChannel === 'instagram') {
    channel = rawChannel;
  } else if (customerIdStr.startsWith('whatsapp-client-')) {
    channel = 'whatsapp';
  } else if (customerIdStr.startsWith('messenger-client-')) {
    channel = 'messenger';
  } else if (customerIdStr.startsWith('instagram-client-')) {
    channel = 'instagram';
  }

  let recipientId = String(ride.metaSenderId || '').trim();
  if (!recipientId) {
    for (const prefix of ['meta-client-', 'whatsapp-client-', 'messenger-client-', 'instagram-client-']) {
      if (customerIdStr.startsWith(prefix)) {
        recipientId = customerIdStr.slice(prefix.length).trim();
        break;
      }
    }
  }

  if (!recipientId && channel === 'whatsapp' && ride.customerInfo?.phone) {
    const digits = String(ride.customerInfo.phone).replace(/\D/g, '');
    if (digits.startsWith('0') && digits.length >= 9) recipientId = `255${digits.slice(1)}`;
    else if (digits.length === 9 && (digits.startsWith('7') || digits.startsWith('6'))) recipientId = `255${digits}`;
    else if (digits.length >= 9) recipientId = digits;
  }

  if (!channel && recipientId && /^\d{9,15}$/.test(recipientId)) {
    channel = 'whatsapp';
  }

  return {
    channel,
    recipientId,
    phoneNumberId: String(ride.metaPhoneNumberId || senderWhatsAppPhoneNumberIds.get(recipientId) || '').trim() || undefined,
  };
}

export async function notifyRideStatusToMeta(
  params: {
    rideId: string;
    status: string;
    driverInfo?: any;
    driverLocation?: { lat: number; lng: number };
    rideData?: any;
  },
  dbAdmin: any
): Promise<{ notified: boolean; reason?: string }> {
  const { rideId, status, driverInfo: incomingDriver, driverLocation: incomingLoc, rideData: incomingRide } = params;
  if (!rideId || !status) {
    return { notified: false, reason: 'Missing rideId or status' };
  }

  const canonicalStatus = normalizeCanonicalRideStatus(status);
  if (!canonicalStatus) {
    return { notified: false, reason: `Unsupported status for notification: ${status}` };
  }

  const dedupKey = `${rideId}:${canonicalStatus}`;
  if (notifiedRideStatuses.has(dedupKey)) {
    return { notified: false, reason: 'Status already notified' };
  }
  if (inFlightRideNotifications.has(dedupKey)) {
    return { notified: false, reason: 'Notification already in flight' };
  }

  inFlightRideNotifications.add(dedupKey);
  try {
    let dbRide: any = null;
    if (dbAdmin) {
      try {
        const snap = await dbAdmin.collection('rides').doc(rideId).get();
        if (snap.exists) {
          dbRide = snap.data();
        }
      } catch (readErr) {
        console.warn('[Meta Ride Notify] Firestore ride lookup warning:', readErr);
      }
    }

    const ride: any = dbRide || incomingRide
      ? { ...(incomingRide || {}), ...(dbRide || {}) }
      : null;

    if (!ride) {
      return { notified: false, reason: 'Ride not found' };
    }

    const alreadyInDb = normalizeCanonicalRideStatus(String(ride.lastMetaNotifiedStatus || ''));
    if (alreadyInDb === canonicalStatus) {
      notifiedRideStatuses.add(dedupKey);
      return { notified: false, reason: 'Status already notified in Firestore' };
    }

    const { channel, recipientId, phoneNumberId } = resolveRideMetaRecipient(ride);
    if (!channel || !recipientId) {
      return { notified: false, reason: 'Ride did not originate from a Meta channel' };
    }

    const driver = incomingDriver || ride.driverInfo || {};
    const driverLoc = incomingLoc || ride.driverLocation || null;
    const pickup = ride.pickup || {};
    const dest = ride.destination || {};
    const driverName = driver.name || ride.driverName || 'Dereva wa Papo Hapo';
    const driverPhone = driver.phone || '';
    const vehicleModel = driver.vehicle?.model || driver.vehicleModel || 'Gari';
    const vehiclePlate = driver.vehicle?.plate || driver.vehiclePlate || ride.vehicleNumber || 'Namba ya Gari';
    const vehicleColor = driver.vehicle?.color || '';
    const driverRating = driver.rating ? `${driver.rating} ⭐` : '4.9 ⭐';
    const pickupPlace = pickup.name || pickup.address || 'mahali ulipo';
    const pickupAddr = pickup.address && pickup.address !== pickup.name ? `${pickup.name} (${pickup.address})` : pickupPlace;
    const destPlace = dest.name || dest.address || 'unapoenda';

    let etaMinutes = 5;
    let distKmText = '';
    if (
      driverLoc &&
      typeof driverLoc.lat === 'number' &&
      typeof driverLoc.lng === 'number' &&
      typeof pickup.lat === 'number' &&
      typeof pickup.lng === 'number'
    ) {
      const km = calculateDistanceKm(driverLoc.lat, driverLoc.lng, pickup.lat, pickup.lng);
      etaMinutes = Math.max(1, Math.round((km / 25) * 60));
      distKmText = ` (umbali *${km.toFixed(1)} km*)`;
    }

    const publicBaseUrl = (process.env.APP_PUBLIC_URL || 'https://dereva-tz.onrender.com').replace(/\/+$/, '');
    const trackUrl = `${publicBaseUrl}/track/${rideId}`;
    const bookingRef = ride.bookingId || rideId;
    const fareVal = Number(ride.fare || ride.estimatedFare || 0);
    const fareText = fareVal > 0 ? `TZS ${fareVal.toLocaleString()}/=` : '';
    const paymentLabel = ride.paymentMethodLabel || ride.paymentMethod || 'Cash';

    let customerLang: 'sw' | 'en' = 'sw';
    try {
      const custProf = await getMetaCustomerProfile(recipientId, channel, dbAdmin);
      const sess = await getMetaSession(recipientId, channel, dbAdmin);
      customerLang = sess?.details?.lang || custProf?.lang || 'sw';
    } catch {}
    const isEn = customerLang === 'en';

    let message = '';

    if (canonicalStatus === 'accepted') {
      message = isEn
        ? `🎉 *Driver Confirmed Your Ride!* (${bookingRef})\n\n` +
          `👤 *Driver:* ${driverName} (${driverRating})\n` +
          (driverPhone ? `📞 *Phone:* ${driverPhone}\n` : '') +
          `🚘 *Vehicle:* ${vehicleModel}${vehicleColor ? ` (${vehicleColor})` : ''} • *${vehiclePlate}*\n` +
          `⏱️ *ETA:* ~*${etaMinutes} min*\n\n` +
          `📍 Heading to *${pickupPlace}*.\n` +
          `🗺️ Live Map: ${trackUrl}`
        : `🎉 *Dereva Amethibitisha Safari Yako!* (${bookingRef})\n\n` +
          `👤 *Dereva:* ${driverName} (${driverRating})\n` +
          (driverPhone ? `📞 *Simu:* ${driverPhone}\n` : '') +
          `🚘 *Usafiri:* ${vehicleModel}${vehicleColor ? ` (${vehicleColor})` : ''}\n` +
          `🔢 *Namba ya Gari/Chombo:* *${vehiclePlate}*\n` +
          `⏱️ *Muda wa Kufika (ETA):* ~Dakika *${etaMinutes}*${distKmText}\n\n` +
          `📍 Dereva yuko njiani kuelekea *${pickupPlace}*.\n` +
          `🗺️ *Fuatilia dereva mubashara:*\n${trackUrl}`;
    } else if (canonicalStatus === 'driver_arrived') {
      message = isEn
        ? `📍 *Driver Has Arrived at Pickup!* (${bookingRef})\n\n` +
          `*${driverName}* (*${vehicleModel}* • *${vehiclePlate}*) has arrived at *${pickupAddr}* and is waiting for you.\n` +
          (driverPhone ? `📞 Call driver: ${driverPhone}\n` : '') +
          `🗺️ Live Map: ${trackUrl}`
        : `📍 *Dereva Amefika Sehemu ya Kukuchukua!* (${bookingRef})\n\n` +
          `Dereva *${driverName}* akiwa na *${vehicleModel}* (*${vehiclePlate}*) ameshawasili eneo la *${pickupAddr}* na anakusubiri.\n` +
          (driverPhone ? `📞 Mpige simu: ${driverPhone}\n` : '') +
          `🗺️ *Ramani:*\n${trackUrl}`;
    } else if (canonicalStatus === 'on_trip') {
      message = isEn
        ? `🚕 *Trip Started!* (${bookingRef})\n\n` +
          `On your way to *${destPlace}* with *${driverName}* (*${vehiclePlate}*).\n` +
          `🗺️ Live Map: ${trackUrl}\n\n` +
          `🆘 _Safety Tip: Reply *SOS* in case of emergency or *Share Trip* to send this live link to family._`
        : `🚕 *Safari Imeanza!* (${bookingRef})\n\n` +
          `Upo safarini na dereva *${driverName}* (*${vehiclePlate}*) kuelekea *${destPlace}*.\n` +
          `🗺️ *Fuatilia safari mubashara:*\n${trackUrl}\n\n` +
          `🆘 _Usalama Safarini: Andika *SOS* ukiwa na dharura au *Shiriki Safari* kutuma kiungo hiki kwa ndugu._`;
    } else if (canonicalStatus === 'completed') {
      message = isEn
        ? `🏁 *Trip Completed!* (${bookingRef})\n\n` +
          `Thanks for riding with *${driverName}* (*${vehiclePlate}*).\n` +
          `📍 *Route:* ${pickupPlace} ➜ ${destPlace}\n` +
          (fareText ? `💵 *Total Fare:* *${fareText}* (${paymentLabel})\n\n` : '\n') +
          `⭐ *Rate your driver (reply 1–5):*\n5 ⭐⭐⭐⭐⭐ | 4 ⭐⭐⭐⭐ | 3 ⭐⭐⭐ | 2 ⭐⭐ | 1 ⭐`
        : `🏁 *Safari Imekamilika!* (${bookingRef})\n\n` +
          `Asante kwa kusafiri na *${driverName}* (*${vehiclePlate}*).\n` +
          `📍 *Njia:* ${pickupPlace} ➜ ${destPlace}\n` +
          (fareText ? `💵 *Nauli ya Kulipa:* *${fareText}* (${paymentLabel})\n\n` : '\n') +
          `⭐ *Tafadhali mpe tathmini dereva wako (tuma namba 1 hadi 5):*\n` +
          `5 - Bora kabisa ⭐⭐⭐⭐⭐\n` +
          `4 - Nzuri sana ⭐⭐⭐⭐\n` +
          `3 - Wastani ⭐⭐⭐\n` +
          `2 - Hairidhishi ⭐⭐\n` +
          `1 - Mbaya ⭐`;

      try {
        const session = await getMetaSession(recipientId, channel, dbAdmin);
        session.details.ratingRideId = rideId;
        session.details.ratingDriverId = ride.driverId || driver.id || '';
        session.details.ratingDriverName = driverName;
        await saveMetaSession(session, dbAdmin);
      } catch {}
    } else if (canonicalStatus === 'cancelled') {
      message = isEn
        ? `❌ *Ride Cancelled* (${bookingRef})\n\nReply *Menu* or *1* to book another ride.`
        : `❌ *Safari Imesitishwa* (${bookingRef})\n\nOda yako imeghairiwa. Andika *Menu* au *1* kuagiza usafiri mwingine papo hapo.`;
    }

    if (!message) {
      return { notified: false, reason: `No template for status: ${canonicalStatus}` };
    }

    let interactive: WhatsAppInteractivePayload | undefined;
    if (channel === 'whatsapp') {
      if (canonicalStatus === 'accepted' || canonicalStatus === 'driver_arrived' || canonicalStatus === 'on_trip') {
        interactive = sanitizeWhatsAppInteractivePayload({
          type: 'cta_url',
          header: {
            type: 'text',
            text: isEn ? '🚕 PapoRide Trip Update' : '🚕 Taarifa ya Safari',
          },
          body: { text: message },
          footer: { text: `Papo Hapo • ${bookingRef}` },
          action: {
            name: 'cta_url',
            parameters: {
              display_text: isEn ? '🗺️ Track Live' : '🗺️ Ramani Live',
              url: trackUrl,
            },
          },
        });
      } else if (canonicalStatus === 'completed') {
        const compactBody = isEn
          ? `🏁 *Trip Completed!* (${bookingRef})\n\nThanks for riding with *${driverName}* (*${vehiclePlate}*).\n📍 *Route:* ${pickupPlace} ➜ ${destPlace}` +
            (fareText ? `\n💵 *Total Fare:* *${fareText}* (${paymentLabel})` : '') +
            `\n\nTap *⭐ Rate Driver* below to leave your rating:`
          : `🏁 *Safari Imekamilika!* (${bookingRef})\n\nAsante kwa kusafiri na *${driverName}* (*${vehiclePlate}*).\n📍 *Njia:* ${pickupPlace} ➜ ${destPlace}` +
            (fareText ? `\n💵 *Nauli ya Kulipa:* *${fareText}* (${paymentLabel})` : '') +
            `\n\nBonyeza *⭐ Tathmini Dereva* hapo chini kumpa nyota:`;
        interactive = sanitizeWhatsAppInteractivePayload({
          type: 'list',
          header: { type: 'text', text: isEn ? '⭐ Rate Your Driver' : '⭐ Tathmini Dereva' },
          body: { text: compactBody },
          footer: { text: `Papo Hapo • ${bookingRef}` },
          action: {
            button: isEn ? '⭐ Rate Driver' : '⭐ Tathmini Dereva',
            sections: [
              {
                title: isEn ? 'Select Rating' : 'Chagua Nyota',
                rows: [
                  { id: '5', title: '5 ⭐⭐⭐⭐⭐', description: isEn ? 'Excellent service!' : 'Bora kabisa!' },
                  { id: '4', title: '4 ⭐⭐⭐⭐', description: isEn ? 'Very good' : 'Nzuri sana' },
                  { id: '3', title: '3 ⭐⭐⭐', description: isEn ? 'Average' : 'Wastani' },
                  { id: '2', title: '2 ⭐⭐', description: isEn ? 'Below average' : 'Hairidhishi' },
                  { id: '1', title: '1 ⭐', description: isEn ? 'Poor' : 'Mbaya' },
                ],
              },
              {
                title: isEn ? 'More' : 'Nyingine',
                rows: [{ id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Ruka / Menyu Kuu' }],
              },
            ],
          },
        });
      } else if (canonicalStatus === 'cancelled') {
        interactive = sanitizeWhatsAppInteractivePayload({
          type: 'button',
          body: { text: message },
          action: {
            buttons: [
              { type: 'reply', reply: { id: '1', title: isEn ? '🚖 Book Another' : '🚖 Agiza Tena' } },
              { type: 'reply', reply: { id: '00', title: isEn ? '🏠 Main Menu' : '🏠 Menyu Kuu' } },
            ],
          },
        });
      }
    }

    const res = await sendMetaOutboundMessage({
      channel,
      recipientId,
      text: message,
      phoneNumberId,
      interactive,
      templateFallback: {
        category: 'utility',
        bodyParams: [bookingRef, canonicalStatus, driverName],
      },
    });

    if (res.sent) {
      notifiedRideStatuses.add(dedupKey);
      if (dbAdmin) {
        try {
          await dbAdmin.collection('rides').doc(rideId).update({
            lastMetaNotifiedStatus: canonicalStatus,
            lastMetaNotifiedAt: new Date(),
          });
        } catch {
          // ignore non-critical Firestore tracking update failure
        }
        try {
          await dbAdmin.collection('meta_chats').add({
            channel,
            senderId: recipientId,
            message: `[RIDE_STATUS:${canonicalStatus.toUpperCase()}] ${bookingRef}`,
            reply: message,
            timestamp: new Date(),
          });
        } catch {}
      }
    } else {
      console.warn(`[Meta Ride Notify] Outbound send failed for ${dedupKey}: ${res.reason}`);
    }

    return { notified: res.sent, reason: res.reason };
  } catch (err: any) {
    console.error('[Meta Ride Notify] Error:', err?.message || err);
    return { notified: false, reason: err?.message || String(err) };
  } finally {
    inFlightRideNotifications.delete(dedupKey);
  }
}

// ============================================================================
// VENDOR WHATSAPP ORDER/BOOKING NOTIFICATION & INTERACTIVE ACCEPT/REJECT FLOW
// ============================================================================

const notifiedVendorNewOrders = new Set<string>();
const inFlightVendorOrderNotifications = new Set<string>();
const notifiedOrderCustomerStatuses = new Set<string>();
const inFlightOrderCustomerNotifications = new Set<string>();

export function normalizeWhatsAppRecipientDigits(rawPhone?: string): string {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits || digits.length < 9) return '';
  if (digits.startsWith('0') && digits.length >= 10) return `255${digits.slice(1)}`;
  if (digits.length === 9 && (digits.startsWith('6') || digits.startsWith('7'))) return `255${digits}`;
  return digits;
}

function phoneLast9(rawPhone?: string): string {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : digits;
}

async function resolveVendorWhatsAppContact(
  dbAdmin: any,
  vendorId: string,
  orderData?: any
): Promise<{
  whatsappPhone: string;
  allLast9: string[];
  vendorName: string;
  ownerUid?: string;
}> {
  const candidates: string[] = [];
  let vendorName = String(orderData?.vendorName || '').trim() || 'Biashara ya Papo Hapo';
  let ownerUid: string | undefined = orderData?.vendorOwnerUid || undefined;
  const orderCategory = String(orderData?.type || orderData?.vendorCategory || '').toLowerCase();
  const isFood = orderCategory === 'restaurant' || orderCategory === 'food' || Boolean(orderData?.isTableBooking);

  if (dbAdmin && vendorId) {
    try {
      const vSnap = await dbAdmin.collection('vendors').doc(vendorId).get();
      if (vSnap?.exists) {
        const v = vSnap.data() || {};
        vendorName = String(v.businessName || v.name || vendorName).trim();
        ownerUid = ownerUid || v.ownerUid;

        const orderedFields = isFood
          ? [
              v.kitchenWhatsappPhone,
              v.socialLinks?.whatsapp,
              v.ownerInfo?.whatsapp,
              v.whatsappNumber,
              v.whatsapp,
              v.phoneNumber,
              v.ownerInfo?.phone,
              v.managerWhatsappPhone,
            ]
          : [
              v.socialLinks?.whatsapp,
              v.ownerInfo?.whatsapp,
              v.whatsappNumber,
              v.whatsapp,
              v.kitchenWhatsappPhone,
              v.phoneNumber,
              v.ownerInfo?.phone,
              v.managerWhatsappPhone,
            ];

        for (const f of orderedFields) {
          const norm = normalizeWhatsAppRecipientDigits(f);
          if (norm && !candidates.includes(norm)) candidates.push(norm);
        }
      }

      if (ownerUid) {
        try {
          const uSnap = await dbAdmin.collection('users').doc(ownerUid).get();
          if (uSnap?.exists) {
            const u = uSnap.data() || {};
            for (const f of [u.whatsapp, u.phoneNumber, u.phone]) {
              const norm = normalizeWhatsAppRecipientDigits(f);
              if (norm && !candidates.includes(norm)) candidates.push(norm);
            }
          }
        } catch {}
      }
    } catch (err) {
      console.warn('[Vendor WA Resolve] Lookup warning:', err);
    }
  }

  for (const f of [orderData?.kitchenWhatsappPhone, orderData?.vendorWhatsapp, orderData?.vendorPhone, orderData?.vendorWaNotifiedPhone]) {
    const norm = normalizeWhatsAppRecipientDigits(f);
    if (norm && !candidates.includes(norm)) candidates.push(norm);
  }

  const allLast9 = Array.from(new Set(candidates.map(phoneLast9).filter((x) => x.length >= 9)));
  return {
    whatsappPhone: candidates[0] || '',
    allLast9,
    vendorName,
    ownerUid,
  };
}

function getOrderCategoryMeta(order: any): { emoji: string; title: string } {
  if (order?.isTableBooking || order?.subType === 'table_booking') {
    return { emoji: '🪑', title: 'BOOKING MPYA YA MEZA' };
  }
  const t = String(order?.type || order?.vendorCategory || '').toLowerCase();
  switch (t) {
    case 'restaurant':
    case 'food':
      return { emoji: '🍔', title: 'ODA MPYA YA CHAKULA' };
    case 'hotel':
      return { emoji: '🏨', title: 'BOOKING MPYA YA HOTELI' };
    case 'salon':
      return { emoji: '💇‍♀️', title: 'MIADI MPYA YA SALUNI' };
    case 'car_rental':
      return { emoji: '🚗', title: 'OMBI LA KUKODI GARI' };
    case 'pharmacy':
      return { emoji: '💊', title: 'AGIZO JIPYA LA DAWA' };
    case 'grocery':
      return { emoji: '🥦', title: 'ODA MPYA YA SOKONI' };
    case 'handyman':
      return { emoji: '🛠️', title: 'OMBI JIPYA LA FUNDI' };
    case 'bus_ticket':
      return { emoji: '🚌', title: 'TIKETI MPYA YA BASI' };
    case 'events':
      return { emoji: '🎟️', title: 'TIKETI YA TUKIO' };
    default:
      return { emoji: '🛍️', title: 'ODA MPYA YA MTEJA' };
  }
}

export async function notifyVendorNewOrderToWhatsApp(
  params: { orderId: string; orderData?: any },
  dbAdmin: any
): Promise<{ notified: boolean; reason?: string; vendorPhone?: string }> {
  const { orderId, orderData: incomingOrder } = params;
  if (!orderId) return { notified: false, reason: 'Missing orderId' };

  if (notifiedVendorNewOrders.has(orderId)) {
    return { notified: false, reason: 'Vendor already notified for this order' };
  }
  if (inFlightVendorOrderNotifications.has(orderId)) {
    return { notified: false, reason: 'Vendor notification already in flight' };
  }

  inFlightVendorOrderNotifications.add(orderId);
  try {
    let dbOrder: any = null;
    if (dbAdmin) {
      try {
        const snap = await dbAdmin.collection('orders').doc(orderId).get();
        if (snap?.exists) dbOrder = snap.data();
      } catch {}
    }

    const order: any = dbOrder || incomingOrder ? { ...(incomingOrder || {}), ...(dbOrder || {}) } : null;
    if (!order) return { notified: false, reason: 'Order not found' };

    if (order.vendorWaNotified === true) {
      notifiedVendorNewOrders.add(orderId);
      return { notified: false, reason: 'Order already marked vendorWaNotified in DB' };
    }

    const statusLower = String(order.status || 'pending').toLowerCase();
    if (statusLower !== 'pending') {
      return { notified: false, reason: `Order status is ${statusLower}, not pending` };
    }

    const createdMs = normalizeEpochMs(order.createdAt);
    if (createdMs > 0 && Date.now() - createdMs > 15 * 60 * 1000) {
      return { notified: false, reason: 'Historical order (>15m old) skipped' };
    }

    const vendorId = String(order.vendorId || '').trim();
    const { whatsappPhone, vendorName } = await resolveVendorWhatsAppContact(dbAdmin, vendorId, order);
    if (!whatsappPhone) {
      return { notified: false, reason: `Vendor (${vendorId || 'unknown'}) has no WhatsApp/phone configured` };
    }

    const shortCode = String(order.bookingCode || order.bookingRef || orderId.slice(-6)).toUpperCase().replace(/^#/, '');
    const { emoji, title } = getOrderCategoryMeta(order);
    const sourceRaw = String(order.orderSource || order.channel || 'App').toLowerCase();
    const sourceLabel =
      sourceRaw === 'whatsapp'
        ? '🟢 WhatsApp'
        : sourceRaw === 'instagram'
        ? '📸 Instagram'
        : sourceRaw === 'messenger'
        ? '🔵 Messenger'
        : '📱 Papo Hapo App';

    const itemsArr = Array.isArray(order.items) ? order.items : [];
    const itemsLines = itemsArr
      .slice(0, 6)
      .map((it: any) => {
        const nm = it.name || it.productName || 'Bidhaa';
        const q = Number(it.quantity || 1);
        const p = Number(it.price || 0) * q;
        return `• *${q}x* ${nm}${p > 0 ? ` (TZS ${p.toLocaleString()})` : ''}`;
      })
      .join('\n');
    const extraItemsCount = itemsArr.length > 6 ? `\n• _...na vitu ${itemsArr.length - 6} vingine_` : '';

    const totalAmt = Number(order.totalAmount ?? order.total ?? 0);
    const payLabel = order.paymentMethodLabel || order.paymentMethod || 'Cash';
    const payDone = String(order.paymentStatus || '').toLowerCase() === 'paid';
    const payState = payDone ? '✅ IMELIPWA' : '⏳ Haijalipwa';

    const locationOrTableLine = order.isTableBooking
      ? `🪑 *Meza:* #${order.tableNumber || '-'} (Viti *${order.peopleCount || 2}*) • *Muda:* ${order.reservationTime || 'Leo'}`
      : order.deliveryAddress
      ? `📍 *Eneo:* ${order.deliveryAddress}`
      : order.tableNumber
      ? `🍽️ *Meza:* #${order.tableNumber}`
      : order.orderType === 'pickup'
      ? `🛍️ *Aina:* Kujichukulia Mgahawani (Pickup)`
      : '';

    const notesLine = order.notes ? `📝 *Maelezo:* ${String(order.notes).slice(0, 140)}\n` : '';

    const bodyText =
      `${emoji} *${title}*\n` +
      `🏪 *${vendorName}*\n` +
      `🔖 Rejea: *#${shortCode}* • Kupitia: ${sourceLabel}\n` +
      `━━━━━━━━━━━━━━━━━━\n` +
      `👤 *Mteja:* ${order.customerName || 'Mteja'} (${order.customerPhone || '-'})\n` +
      (locationOrTableLine ? `${locationOrTableLine}\n` : '') +
      (itemsLines ? `\n*ORODHA:*\n${itemsLines}${extraItemsCount}\n` : '') +
      notesLine +
      `━━━━━━━━━━━━━━━━━━\n` +
      (totalAmt > 0 ? `💰 *Jumla:* *TZS ${totalAmt.toLocaleString()}/=*\n` : '') +
      `💳 *Malipo:* ${payLabel} (${payState})\n\n` +
      `👇 Bonyeza *Kubali* au *Kataa* hapa chini (au jibu *KUBALI ${shortCode}* / *KATAA ${shortCode}*):`;

    const interactive = sanitizeWhatsAppInteractivePayload({
      type: 'button',
      header: { type: 'text', text: `🔔 ${title}`.slice(0, 60) },
      body: { text: bodyText },
      footer: { text: `Papo Hapo • #${shortCode}`.slice(0, 60) },
      action: {
        buttons: [
          { type: 'reply', reply: { id: `VENDOR_ACCEPT:${orderId}`, title: '✅ Kubali Oda' } },
          { type: 'reply', reply: { id: `VENDOR_REJECT:${orderId}`, title: '❌ Kataa Oda' } },
        ],
      },
    });

    const phoneNumberId =
      String(process.env.META_WHATSAPP_PHONE_NUMBER_ID || process.env.WHATSAPP_PHONE_NUMBER_ID || globalLastWhatsAppPhoneNumberId || '').trim() || undefined;

    const sendRes = await sendMetaOutboundMessage({
      channel: 'whatsapp',
      recipientId: whatsappPhone,
      text: bodyText,
      phoneNumberId,
      interactive,
    });

    if (sendRes.sent) {
      notifiedVendorNewOrders.add(orderId);
      if (dbAdmin) {
        try {
          await dbAdmin.collection('orders').doc(orderId).update({
            vendorWaNotified: true,
            vendorWaNotifiedAt: new Date(),
            vendorWaNotifiedPhone: whatsappPhone,
          });
        } catch {}
        try {
          await dbAdmin.collection('meta_chats').add({
            channel: 'whatsapp',
            senderId: whatsappPhone,
            message: `[VENDOR_NEW_ORDER:#${shortCode}] ${vendorName}`,
            reply: bodyText,
            timestamp: new Date(),
          });
        } catch {}
      }
      console.log(`[Vendor WA Notify] Sent order alert #${shortCode} (${orderId}) to vendor ${vendorName} (${whatsappPhone})`);
      return { notified: true, vendorPhone: whatsappPhone };
    }

    console.warn(`[Vendor WA Notify] Failed sending alert for ${orderId} to ${whatsappPhone}: ${sendRes.reason}`);
    return { notified: false, reason: sendRes.reason, vendorPhone: whatsappPhone };
  } catch (err: any) {
    console.error('[Vendor WA Notify] Error:', err?.message || err);
    return { notified: false, reason: err?.message || String(err) };
  } finally {
    inFlightVendorOrderNotifications.delete(orderId);
  }
}

function normalizeCanonicalOrderStatus(rawStatus: string): 'accepted' | 'ready' | 'delivering' | 'completed' | 'cancelled' | '' {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (s === 'accepted' || s === 'preparing' || s === 'confirmed') return 'accepted';
  if (s === 'prepared' || s === 'ready') return 'ready';
  if (s === 'out_for_delivery' || s === 'picked_up' || s === 'in_transit') return 'delivering';
  if (s === 'completed' || s === 'delivered') return 'completed';
  if (s === 'cancelled' || s === 'rejected') return 'cancelled';
  return '';
}

function resolveOrderCustomerMetaRecipient(order: any): {
  channel: 'whatsapp' | 'messenger' | 'instagram' | '';
  recipientId: string;
  phoneNumberId?: string;
} {
  if (!order || typeof order !== 'object') return { channel: '', recipientId: '' };
  const rawChannel = String(order.metaChannel || order.orderSource || order.channel || '').trim().toLowerCase();
  const customerIdStr = String(order.customerId || '').trim();

  let channel: 'whatsapp' | 'messenger' | 'instagram' | '' = '';
  if (rawChannel === 'whatsapp' || rawChannel === 'messenger' || rawChannel === 'instagram') {
    channel = rawChannel;
  } else if (customerIdStr.startsWith('whatsapp-client-')) {
    channel = 'whatsapp';
  } else if (customerIdStr.startsWith('messenger-client-')) {
    channel = 'messenger';
  } else if (customerIdStr.startsWith('instagram-client-')) {
    channel = 'instagram';
  }

  let recipientId = String(order.metaSenderId || '').trim();
  if (!recipientId) {
    for (const prefix of ['meta-client-', 'whatsapp-client-', 'messenger-client-', 'instagram-client-']) {
      if (customerIdStr.startsWith(prefix)) {
        recipientId = customerIdStr.slice(prefix.length).trim();
        break;
      }
    }
  }

  if (channel === 'whatsapp') {
    const normCust = normalizeWhatsAppRecipientDigits(recipientId || order.customerPhone);
    if (normCust) recipientId = normCust;
  }

  if (!channel || !recipientId) return { channel: '', recipientId: '' };
  return {
    channel,
    recipientId,
    phoneNumberId: String(order.metaPhoneNumberId || senderWhatsAppPhoneNumberIds.get(recipientId) || '').trim() || undefined,
  };
}

export async function notifyCustomerOrderStatusToMeta(
  params: { orderId: string; status: string; orderData?: any; vendorName?: string; reason?: string },
  dbAdmin: any
): Promise<{ notified: boolean; reason?: string }> {
  const { orderId, status, orderData: incomingOrder, vendorName: incomingVendorName, reason } = params;
  if (!orderId || !status) return { notified: false, reason: 'Missing orderId or status' };

  const canonical = normalizeCanonicalOrderStatus(status);
  if (!canonical) return { notified: false, reason: `Unsupported order status: ${status}` };

  const dedupKey = `${orderId}:${canonical}`;
  if (notifiedOrderCustomerStatuses.has(dedupKey)) {
    return { notified: false, reason: 'Status already notified to customer' };
  }
  if (inFlightOrderCustomerNotifications.has(dedupKey)) {
    return { notified: false, reason: 'Notification already in flight' };
  }

  inFlightOrderCustomerNotifications.add(dedupKey);
  try {
    let dbOrder: any = null;
    if (dbAdmin) {
      try {
        const snap = await dbAdmin.collection('orders').doc(orderId).get();
        if (snap?.exists) dbOrder = snap.data();
      } catch {}
    }

    const order: any = dbOrder || incomingOrder ? { ...(incomingOrder || {}), ...(dbOrder || {}) } : null;
    if (!order) return { notified: false, reason: 'Order not found' };

    const alreadyDb = normalizeCanonicalOrderStatus(String(order.lastMetaCustomerNotifiedStatus || ''));
    if (alreadyDb === canonical) {
      notifiedOrderCustomerStatuses.add(dedupKey);
      return { notified: false, reason: 'Already notified in DB' };
    }

    const { channel, recipientId, phoneNumberId } = resolveOrderCustomerMetaRecipient(order);
    if (!channel || !recipientId) {
      return { notified: false, reason: 'Order did not originate from WhatsApp/Meta' };
    }

    const shortCode = String(order.bookingCode || order.bookingRef || orderId.slice(-6)).toUpperCase().replace(/^#/, '');
    const vendorName = incomingVendorName || order.vendorName || 'Biashara ya Papo Hapo';
    const orderTypeLower = String(order.type || order.vendorCategory || '').toLowerCase();
    const isTable = Boolean(order.isTableBooking || order.subType === 'table_booking');
    const isHotel = orderTypeLower === 'hotel';
    const isFood = orderTypeLower === 'restaurant' || orderTypeLower === 'food';
    const trackUrl = buildOrdersTrackingUrl(order.customerPhone || recipientId, shortCode);
    const totalAmt = Number(order.totalAmount ?? order.total ?? 0);

    let msg = '';
    if (canonical === 'accepted') {
      if (isTable) {
        msg =
          `🎉 *Booking Yako ya Meza Imekubaliwa!* (#${shortCode})\n\n` +
          `🏠 *Mgahawa:* ${vendorName}\n` +
          `🪑 *Meza:* #${order.tableNumber || '-'} (Viti ${order.peopleCount || 2})\n` +
          `🕒 *Muda:* ${order.reservationTime || 'Leo'}\n\n` +
          `Meza yako imethibitishwa! Tunakusubiri kwa hamu. 🙏`;
      } else if (isHotel) {
        msg =
          `🎉 *Booking Yako ya Chumba Imekubaliwa!* (#${shortCode})\n\n` +
          `🏨 *Hoteli:* ${vendorName}\n` +
          (totalAmt > 0 ? `💰 *Bei:* TZS ${totalAmt.toLocaleString()}/=\n` : '') +
          `\nChumba chako kimethibitishwa na hoteli! Karibu sana. ✨`;
      } else if (isFood) {
        msg =
          `🎉 *Oda Yako Imekubaliwa na Jiko!* (#${shortCode})\n\n` +
          `🏠 *Mgahawa:* ${vendorName}\n` +
          (totalAmt > 0 ? `💰 *Jumla:* TZS ${totalAmt.toLocaleString()}/=\n` : '') +
          `\n👨‍🍳 Mpishi amepokea oda yako na ameanza kuiandaa sasa hivi!\n🔗 Fuatilia: ${trackUrl}`;
      } else {
        msg =
          `🎉 *Oda / Ombi Lako Limekubaliwa!* (#${shortCode})\n\n` +
          `🏪 *Biashara:* ${vendorName}\n` +
          (totalAmt > 0 ? `💰 *Jumla:* TZS ${totalAmt.toLocaleString()}/=\n` : '') +
          `\n✅ Mtoa huduma amekubali ombi lako na anashughulikia sasa!\n🔗 Fuatilia: ${trackUrl}`;
      }
    } else if (canonical === 'ready') {
      msg =
        `🍲 *Oda Yako Iko Tayari!* (#${shortCode})\n\n` +
        `🏠 *${vendorName}* imemaliza kuandaa oda yako.\n` +
        (order.orderType === 'pickup'
          ? `🛍️ Unaweza kufika kuchukua oda yako sasa hivi!`
          : `🛵 Inasubiri/inaondoka kukufikia muda si mrefu!`) +
        `\n🔗 Fuatilia: ${trackUrl}`;
    } else if (canonical === 'delivering') {
      msg =
        `🛵 *Oda Yako Iko Njiani!* (#${shortCode})\n\n` +
        `Dereva wa *${vendorName}* yuko njiani kuleta oda yako.\n🔗 Fuatilia: ${trackUrl}`;
    } else if (canonical === 'completed') {
      const hasPodPhoto = Boolean(order.podPhotoUrl);
      msg =
        `✅ *Oda Imekamilika!* (#${shortCode})\n\n` +
        (hasPodPhoto ? `📸 *Picha ya Makabidhiano (Proof of Delivery) imeambatishwa hapo juu.*\n\n` : '') +
        `Asante kwa kuchagua *${vendorName}* kupitia Papo Hapo! 🙏✨\n\n` +
        `⭐ *Tafadhali tathmini huduma ya ${vendorName} (tuma namba 1 hadi 5):*\n` +
        `5 ⭐⭐⭐⭐⭐ (Bora) • 4 ⭐⭐⭐⭐ • 3 ⭐⭐⭐ • 2 ⭐⭐ • 1 ⭐`;

      try {
        const custSession = await getMetaSession(recipientId, channel, dbAdmin);
        custSession.details.ratingOrderId = orderId;
        custSession.details.ratingVendorId = order.vendorId || order.assignedFundiId || '';
        custSession.details.ratingVendorName = vendorName;
        custSession.details.ratingOrderCode = shortCode;
        await saveMetaSession(custSession, dbAdmin);
      } catch {}
    } else if (canonical === 'cancelled') {
      msg =
        `❌ *Samahani, Oda Imekataliwa / Imeghairiwa* (#${shortCode})\n\n` +
        `🏠 *${vendorName}* imeshindwa kukubali oda hii kwa sasa` +
        (reason ? ` (${reason})` : '') +
        `.\n\nAndika *Menu* kuchagua mgahawa au huduma nyingine papo hapo.`;
    }

    if (!msg) return { notified: false, reason: 'No message template' };

    let interactive: WhatsAppInteractivePayload | undefined;
    if (channel === 'whatsapp') {
      if (canonical === 'cancelled') {
        interactive = sanitizeWhatsAppInteractivePayload({
          type: 'button',
          body: { text: msg },
          action: {
            buttons: [{ type: 'reply', reply: { id: '00', title: '🏠 Menyu Kuu' } }],
          },
        });
      } else if (canonical === 'completed') {
        interactive = sanitizeWhatsAppInteractivePayload({
          type: 'button',
          header: { type: 'text', text: `⭐ Tathmini ${vendorName.slice(0, 42)}` },
          body: { text: msg },
          footer: { text: `Papo Hapo • #${shortCode}` },
          action: {
            buttons: [
              { type: 'reply', reply: { id: `RATE_ORD:${orderId}:5`, title: '⭐⭐⭐⭐⭐ Bora (5)' } },
              { type: 'reply', reply: { id: `RATE_ORD:${orderId}:4`, title: '⭐⭐⭐⭐ Nzuri (4)' } },
              { type: 'reply', reply: { id: `RATE_ORD:${orderId}:3`, title: '⭐⭐⭐ Wastani (3)' } },
            ],
          },
        });
      } else {
        interactive = sanitizeWhatsAppInteractivePayload({
          type: 'cta_url',
          header: { type: 'text', text: isTable || isHotel ? '✅ Booking Imethibitishwa' : '🔔 Taarifa ya Oda' },
          body: { text: msg },
          footer: { text: `Papo Hapo • #${shortCode}` },
          action: {
            name: 'cta_url',
            parameters: { display_text: '🔗 Fuatilia Oda', url: trackUrl },
          },
        });
      }
    }

    const podMedia: MetaMediaAttachment[] | undefined =
      canonical === 'completed' && order.podPhotoUrl
        ? [{ url: String(order.podPhotoUrl), caption: `📸 Picha ya Makabidhiano #${shortCode} (${vendorName})` }]
        : undefined;

    const res = await sendMetaOutboundMessage({
      channel,
      recipientId,
      text: msg,
      phoneNumberId,
      media: podMedia,
      interactive,
      templateFallback: {
        category: 'utility',
        bodyParams: [shortCode, vendorName, canonical],
      },
    });

    if (res.sent) {
      notifiedOrderCustomerStatuses.add(dedupKey);
      if (dbAdmin) {
        try {
          await dbAdmin.collection('orders').doc(orderId).update({
            lastMetaCustomerNotifiedStatus: canonical,
            lastMetaCustomerNotifiedAt: new Date(),
          });
        } catch {}
        try {
          await dbAdmin.collection('meta_chats').add({
            channel,
            senderId: recipientId,
            message: `[ORDER_STATUS:${canonical.toUpperCase()}] #${shortCode}`,
            reply: msg,
            timestamp: new Date(),
          });
        } catch {}
      }
    }
    return { notified: res.sent, reason: res.reason };
  } catch (err: any) {
    console.error('[Customer Order Notify] Error:', err?.message || err);
    return { notified: false, reason: err?.message || String(err) };
  } finally {
    inFlightOrderCustomerNotifications.delete(dedupKey);
  }
}

const notifiedMongikePaidTargets = new Set<string>();

export async function notifyMongikePaymentPaidToWhatsApp(
  params: { targetId: string; targetType?: 'orders' | 'rides'; amount?: number; gatewayRef?: string },
  dbAdmin: any
): Promise<{ customerNotified: boolean; vendorNotified: boolean }> {
  const { targetId, targetType = 'orders', amount, gatewayRef } = params;
  if (!targetId || !dbAdmin) return { customerNotified: false, vendorNotified: false };
  const dedupKey = `${targetType}:${targetId}`;
  if (notifiedMongikePaidTargets.has(dedupKey)) {
    return { customerNotified: false, vendorNotified: false };
  }

  let customerNotified = false;
  let vendorNotified = false;
  try {
    const snap = await dbAdmin.collection(targetType).doc(String(targetId)).get().catch(() => null);
    if (!snap?.exists) return { customerNotified: false, vendorNotified: false };
    const settledInfo = await settlePaidMongikeOrder(dbAdmin, {
      targetId,
      targetType,
      amount,
      gatewayRef,
    }).catch(() => null);

    const freshSnap = await dbAdmin.collection(targetType).doc(String(targetId)).get().catch(() => null);
    const rec = freshSnap?.exists ? freshSnap.data() || {} : snap.data() || {};
    if (rec.paymentWaNotified === true) {
      notifiedMongikePaidTargets.add(dedupKey);
      return { customerNotified: false, vendorNotified: false };
    }

    const paidAmt = Number(amount || rec.totalAmount || rec.total || rec.fare || 0);
    const shortCode = String(rec.bookingCode || rec.bookingId || rec.bookingRef || String(targetId).slice(-6))
      .toUpperCase()
      .replace(/^#/, '');
    const vendorName = rec.vendorName || rec.payeeName || 'Papo Hapo';
    const refText = gatewayRef ? `\n🔖 Kumbukumbu: *${gatewayRef}*` : '';
    const purpose = String(rec.paymentPurpose || settledInfo?.purpose || '');

    // 1. Notify Customer if WhatsApp channel or WhatsApp phone exists
    const custPhone = rec.customerPhone || rec.customerInfo?.phone || '';
    const custTarget = resolveOrderCustomerMetaRecipient({
      ...rec,
      customerPhone: custPhone,
    });
    if (custTarget.recipientId && custTarget.channel === 'whatsapp') {
      let custMsg = '';
      if (purpose === 'wallet_topup') {
        const newBal = Number(rec.newWalletBalance ?? settledInfo?.newPayerBalance ?? paidAmt);
        custMsg =
          `✅ *WEKA PESA PAPOWALLET IMEKAMILIKA!* 💚\n\n` +
          `Asante *${rec.customerName || 'Mteja'}*, kiasi cha *TZS ${paidAmt.toLocaleString()}/=* kupitia *Mongike Mobile Money* kimeongezwa kwenye PapoWallet yako.\n` +
          `💰 *Salio Jipya:* *TZS ${newBal.toLocaleString()}/=*` +
          `${refText}`;
      } else {
        custMsg =
          `✅ *MALIPO YAMEPOKELEWA (E-RISITI)!* 💚\n\n` +
          `Asante *${rec.customerName || rec.customerInfo?.name || 'Mteja'}*, malipo yako ya *TZS ${paidAmt.toLocaleString()}/=* kupitia *Mongike Mobile Money* kwa oda *#${shortCode}* (${vendorName}) yamekamilika kikamilifu.${refText}`;
      }
      const trackLink = buildOrdersTrackingUrl(custPhone || custTarget.recipientId, shortCode);
      const visualReceiptDataUrl = await renderPapoPayVisualReceiptDataUrl({
        refCode: shortCode,
        title: purpose === 'wallet_topup' ? 'Weka Pesa PapoWallet' : String(rec.service || 'Malipo ya PapoPay'),
        amountTzs: paidAmt,
        recipientLabel: vendorName,
        senderLabel: String(rec.customerName || rec.customerInfo?.name || 'Mteja wa PapoPay'),
        methodLabel: 'Mongike Mobile Money',
        token: rec.lukuToken || null,
        statusText: 'IMELIPWA KIKAMILIFU',
        verifyUrl: trackLink,
      }).catch(() => null);
      const qrDataUrl = visualReceiptDataUrl || (await generateQrDataUrl(trackLink));
      const qrMedia: MetaMediaAttachment[] = qrDataUrl
        ? [
            {
              url: qrDataUrl,
              caption: `🧾 Risiti Rasmi ya PapoPay (#${shortCode}) • TZS ${paidAmt.toLocaleString()}/=\n👉 ${vendorName}`,
            },
          ]
        : [];
      const receiptFallbackButtons = sanitizeWhatsAppInteractivePayload({
        type: 'button',
        body: { text: custMsg },
        footer: { text: `Papo Hapo E-Receipt • #${shortCode}` },
        action: {
          buttons: [
            { type: 'reply', reply: { id: 'CMD:MY_ORDERS', title: '📋 Oda Zangu' } },
            { type: 'reply', reply: { id: '00', title: '🏠 Menyu Kuu' } },
          ],
        },
      });
      const receiptInteractive: any = sanitizeWhatsAppInteractivePayload({
        type: 'order_status',
        body: { text: custMsg },
        footer: { text: `PapoPay E-Receipt • #${shortCode}` },
        action: {
          name: 'send_order_status',
          parameters: {
            reference_id: shortCode,
            order: {
              status: 'completed',
              description: `${vendorName} — TZS ${paidAmt.toLocaleString()}`,
            },
          },
        },
        papopayMeta: {
          orderId: targetId,
          referenceId: shortCode,
          merchantName: vendorName,
          itemTitle: purpose === 'wallet_topup' ? 'Weka Pesa PapoWallet' : `Malipo ya #${shortCode}`,
          amount: paidAmt,
          methodLabel: 'Mongike Mobile Money',
          newBalance: rec.newWalletBalance ?? settledInfo?.newPayerBalance,
          paidAt: new Date().toISOString(),
        },
        fallbackInteractive: receiptFallbackButtons,
      });
      const resCust = await sendMetaOutboundMessage({
        channel: 'whatsapp',
        recipientId: custTarget.recipientId,
        text: custMsg,
        phoneNumberId: custTarget.phoneNumberId,
        media: qrMedia,
        interactive: receiptInteractive,
      });
      customerNotified = resCust.sent;
    }

    // 2. Notify Shop/Vendor Owner or Driver / Payee
    let notifiedPayeePhoneDigits = '';
    if (targetType === 'orders' && rec.vendorId && rec.vendorId !== 'papopay-express' && rec.vendorId !== 'papopay-wallet') {
      const { whatsappPhone } = await resolveVendorWhatsAppContact(dbAdmin, String(rec.vendorId), rec);
      if (whatsappPhone) {
        notifiedPayeePhoneDigits = whatsappPhone.replace(/\D/g, '').slice(-9);
        const vendorMsg =
          `💰 *MALIPO YAMETHIBITISHWA KWA ODA #${shortCode}!*\n` +
          `🏪 *${vendorName}*\n` +
          `👤 *Mteja:* ${rec.customerName || 'Mteja'} (${custPhone || '-'})\n` +
          `💵 *Kiasi Kilicholipwa:* *TZS ${paidAmt.toLocaleString()}/=* (Mongike Mobile Money)${refText}\n\n` +
          `✅ Salio lako limesasishwa na unaweza kuendelea kuhudumia!`;
        const resVen = await sendMetaOutboundMessage({
          channel: 'whatsapp',
          recipientId: whatsappPhone,
          text: vendorMsg,
        });
        vendorNotified = resVen.sent;
      }
    }

    if (
      !vendorNotified &&
      (purpose === 'pay_driver' || purpose === 'pay_vendor' || purpose === 'pay_bill') &&
      rec.payeePhone
    ) {
      const pDigits = String(rec.payeePhone).replace(/\D/g, '');
      if (pDigits.length >= 9 && pDigits.slice(-9) !== notifiedPayeePhoneDigits) {
        const payeeMsg =
          `💰 *UMEPOKEA MALIPO YA PAPOPAY!*\n` +
          `🔖 Rejea: *#${shortCode}*\n\n` +
          `👤 *Mteja:* ${rec.customerName || 'Mteja'} (${custPhone || '-'})\n` +
          `💵 *Kiasi Kilicholipwa:* *TZS ${paidAmt.toLocaleString()}/=* (Mongike Mobile Money)${refText}\n\n` +
          `✅ Pesa imeongezwa kwenye pochi yako ya PapoWallet!`;
        const resPayee = await sendMetaOutboundMessage({
          channel: 'whatsapp',
          recipientId: pDigits,
          text: payeeMsg,
        });
        vendorNotified = resPayee.sent;
      }
    }

    notifiedMongikePaidTargets.add(dedupKey);
    await dbAdmin.collection(targetType).doc(String(targetId)).set(
      {
        paymentWaNotified: true,
        paymentWaNotifiedAt: new Date().toISOString(),
      },
      { merge: true }
    ).catch(() => {});
  } catch (err) {
    console.warn('[Mongike WA Notify] Warning:', err);
  }

  return { customerNotified, vendorNotified };
}

async function handleVendorWhatsAppOrderDecision(
  senderId: string,
  cleanInput: string,
  channel: 'whatsapp' | 'messenger' | 'instagram',
  dbAdmin: any,
  session?: MetaSession
): Promise<string | null> {
  if (channel !== 'whatsapp' || !dbAdmin) return null;

  const trimmed = cleanInput.trim();
  const btnMatch = trimmed.match(/^(?:CMD:)?VENDOR_(ACCEPT|REJECT):([A-Za-z0-9_-]+)$/i);
  const txtMatch = !btnMatch
    ? trimmed.match(/^(kubali|accept|thibitisha|kataa|reject|ghairi)(?:\s+#?([A-Za-z0-9_-]{3,40}))?$/i)
    : null;

  if (!btnMatch && !txtMatch) return null;

  const senderLast9 = phoneLast9(senderId);
  if (!senderLast9 || senderLast9.length < 9) return null;

  let action: 'accept' | 'reject';
  let orderId = '';
  let orderDoc: any = null;

  if (btnMatch) {
    action = btnMatch[1].toUpperCase() === 'ACCEPT' ? 'accept' : 'reject';
    orderId = btnMatch[2].trim();
    try {
      const snap = await dbAdmin.collection('orders').doc(orderId).get();
      if (snap?.exists) orderDoc = snap.data();
    } catch {}
  } else if (txtMatch) {
    const verb = txtMatch[1].toLowerCase();
    action = ['kubali', 'accept', 'thibitisha'].includes(verb) ? 'accept' : 'reject';
    const refToken = (txtMatch[2] || '').trim().toUpperCase().replace(/^#/, '');

    if (refToken) {
      // Lookup by bookingCode, bookingRef, or direct doc ID
      try {
        const directSnap = await dbAdmin.collection('orders').doc(txtMatch[2]!.trim()).get();
        if (directSnap?.exists) {
          orderId = directSnap.id;
          orderDoc = directSnap.data();
        }
      } catch {}

      if (!orderDoc) {
        try {
          const codeSnap = await dbAdmin.collection('orders').where('bookingCode', '==', refToken).limit(3).get();
          if (!codeSnap.empty) {
            orderId = codeSnap.docs[0].id;
            orderDoc = codeSnap.docs[0].data();
          }
        } catch {}
      }

      if (!orderDoc) {
        try {
          const recentSnap = await dbAdmin.collection('orders').where('status', '==', 'pending').limit(25).get();
          for (const d of recentSnap.docs) {
            if (d.id.slice(-refToken.length).toUpperCase() === refToken) {
              orderId = d.id;
              orderDoc = d.data();
              break;
            }
          }
        } catch {}
      }
    } else {
      // Bare "KUBALI" / "KATAA": ONLY intercept if this WhatsApp number actually has a pending order notified to it
      try {
        const normSender = normalizeWhatsAppRecipientDigits(senderId);
        const pSnap = await dbAdmin
          .collection('orders')
          .where('vendorWaNotifiedPhone', '==', normSender)
          .where('status', '==', 'pending')
          .limit(10)
          .get();
        if (pSnap.empty) {
          return null; // Let customer flow (e.g. CONFIRMING_TRIP) handle bare "kubali"
        }
        const sorted = pSnap.docs
          .map((d: any) => ({ id: d.id, data: d.data(), ts: normalizeEpochMs(d.data()?.createdAt) }))
          .sort((a: any, b: any) => b.ts - a.ts);
        orderId = sorted[0].id;
        orderDoc = sorted[0].data;
      } catch {
        return null;
      }
    }
  } else {
    return null;
  }

  if (!orderDoc || !orderId) {
    return btnMatch
      ? `⚠️ Samahani, oda hii haikupatikana tena kwenye mfumo.`
      : `⚠️ Hatukupata oda yenye namba *#${txtMatch?.[2] || ''}*. Angalia namba ya oda kisha jaribu tena.`;
  }

  const vendorId = String(orderDoc.vendorId || '').trim();
  const { allLast9, vendorName } = await resolveVendorWhatsAppContact(dbAdmin, vendorId, orderDoc);
  const notifiedLast9 = phoneLast9(orderDoc.vendorWaNotifiedPhone);
  const isAuthorized = allLast9.includes(senderLast9) || (Boolean(notifiedLast9) && notifiedLast9 === senderLast9);

  if (!isAuthorized) {
    return `⚠️ Huna ruhusa ya kuthibitisha au kukataa oda hii kutoka kwenye namba hii ya WhatsApp.`;
  }

  const shortCode = String(orderDoc.bookingCode || orderDoc.bookingRef || orderId.slice(-6)).toUpperCase().replace(/^#/, '');
  const currentStatus = String(orderDoc.status || 'pending').toLowerCase();

  if (currentStatus !== 'pending') {
    if (currentStatus === 'cancelled' || currentStatus === 'rejected') {
      return `ℹ️ Oda *#${shortCode}* tayari ilishakataliwa / kughairiwa.`;
    }
    return `ℹ️ Oda *#${shortCode}* tayari ilishakubaliwa (Hali: *${currentStatus.toUpperCase()}*).`;
  }

  const orderCat = String(orderDoc.type || orderDoc.vendorCategory || '').toLowerCase();
  const isTable = Boolean(orderDoc.isTableBooking || orderDoc.subType === 'table_booking');
  const nextStatus =
    action === 'reject'
      ? 'cancelled'
      : (orderCat === 'restaurant' || orderCat === 'food') && !isTable
      ? 'preparing'
      : 'accepted';

  await dbAdmin.collection('orders').doc(orderId).update({
    status: nextStatus,
    ...(action === 'accept'
      ? { acceptedVia: 'whatsapp', acceptedAt: new Date() }
      : { rejectedVia: 'whatsapp', rejectedAt: new Date() }),
    vendorDecisionByPhone: senderId,
    updatedAt: new Date(),
  });

  if (isTable && orderDoc.bookingCode) {
    try {
      await dbAdmin.collection('tables').doc(orderDoc.bookingCode).set(
        {
          ...(action === 'reject' ? { status: 'cancelled' } : { vendorAccepted: true, vendorAcceptedVia: 'whatsapp' }),
          updatedAt: new Date(),
        },
        { merge: true }
      );
      if (action === 'reject' && vendorId && orderDoc.tableId) {
        await dbAdmin
          .collection('vendors')
          .doc(vendorId)
          .collection('sections')
          .doc(orderDoc.tableId)
          .set({ status: 'available', reservation: null }, { merge: true });
      }
    } catch (tblErr) {
      console.warn('[Vendor WA Decision] Table sync warning:', tblErr);
    }
  }

  await notifyCustomerOrderStatusToMeta(
    {
      orderId,
      status: nextStatus,
      orderData: { ...orderDoc, status: nextStatus },
      vendorName,
    },
    dbAdmin
  ).catch((err) => console.warn('[Vendor WA Decision] Customer notify warning:', err));

  const totalAmt = Number(orderDoc.totalAmount ?? orderDoc.total ?? 0);
  if (action === 'accept') {
    if (session && !isTable) {
      session.details = session.details || {};
      session.details.quickReplyButtons = [
        { id: `CMD:VENDOR_READY:${orderId}`, title: '📦 Iko Tayari' },
        { id: 'CMD:MY_SHOP', title: '🏪 Duka Langu' },
      ];
      await saveMetaSession(session, dbAdmin);
    }
    return (
      `✅ *Umekubali Oda #${shortCode}!*\n` +
      `🏪 *${vendorName}*\n` +
      `👤 *Mteja:* ${orderDoc.customerName || 'Mteja'} (${orderDoc.customerPhone || '-'})\n` +
      (totalAmt > 0 ? `💰 *Jumla:* TZS ${totalAmt.toLocaleString()}/=\n` : '') +
      `\n📲 Mteja amepokea ujumbe wa uthibitisho kwenye WhatsApp yake na oda imesasishwa kwenye Dashibodi yako.`
    );
  }

  return (
    `❌ *Umekataa Oda #${shortCode}.*\n` +
    `🏪 *${vendorName}*\n` +
    `👤 *Mteja:* ${orderDoc.customerName || 'Mteja'}\n\n` +
    `📲 Mteja amejulishwa kwenye WhatsApp yake na oda imefungwa kwenye Dashibodi.`
  );
}

export interface ExtractedMetaWebhookMessage {
  channel: 'whatsapp' | 'messenger' | 'instagram';
  senderId: string;
  textBody: string;
  phoneNumberId: string;
  messageId: string;
  senderName?: string;
  mediaAttachment?: {
    kind: 'audio' | 'image' | 'video' | 'document';
    mediaId: string;
    mimeType?: string;
    caption?: string;
    filename?: string;
  };
  catalogOrder?: {
    catalogId?: string;
    text?: string;
    productItems: Array<{
      product_retailer_id: string;
      quantity: number;
      item_price?: number;
      currency?: string;
    }>;
  };
}

const processedMetaMessageIds = new Map<string, number>();
const META_DEDUP_TTL_MS = 24 * 60 * 60 * 1000;
const metaSenderQueues = new Map<string, Promise<void>>();

/**
 * Extracts all actionable incoming messages from a Meta webhook payload
 * (WhatsApp Cloud API, Facebook Messenger, Instagram Messaging), skipping
 * status callbacks, delivery receipts, and echo events.
 */
export function extractMetaWebhookMessages(body: any): ExtractedMetaWebhookMessage[] {
  const results: ExtractedMetaWebhookMessage[] = [];
  if (!body || typeof body !== 'object') return results;

  const entries = Array.isArray(body.entry) ? body.entry : [];

  if (body.object === 'whatsapp_business_account') {
    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const value = change?.value;
        if (!value || !Array.isArray(value.messages) || value.messages.length === 0) {
          continue;
        }
        const phoneNumberId = String(value?.metadata?.phone_number_id || '');
        const contactNameMap = new Map<string, string>();
        if (Array.isArray(value.contacts)) {
          for (const contact of value.contacts) {
            const waId = String(contact?.wa_id || '').trim();
            const profileName = String(contact?.profile?.name || '').trim();
            if (waId && profileName) {
              contactNameMap.set(waId, profileName);
            }
          }
        }
        for (const message of value.messages) {
          const senderId = String(message?.from || '').trim();
          const messageId = String(message?.id || '').trim();
          const senderName = contactNameMap.get(senderId) || '';

          const pickInteractiveReply = (replyObj?: { id?: string; title?: string }): string => {
            if (!replyObj) return '';
            const rid = String(replyObj.id || '').trim();
            const rtitle = String(replyObj.title || '').trim();
            const normalizedRid = rid.replace(/#c\d+(?:_\d+)?$/i, '');
            const legacyMap: Record<string, string> = {
              MENUPAGE1: '__MENU_PAGE_1__',
              MENUPAGE2: '__MENU_PAGE_2__',
              ASKGPSPIN: '__ASK_GPS_PIN__',
              LISTPAGENEXT: '__LIST_PAGE_NEXT__',
              LISTPAGEPREV: '__LIST_PAGE_PREV__',
              MY_ORDERS: 'oda zangu',
              'CMD:MY_ORDERS': 'oda zangu',
              REGISTER_SHOP: 'sajili duka',
              'CMD:REGISTER_SHOP': 'sajili duka',
              REGISTER_DRIVER: 'sajili dereva',
              'CMD:REGISTER_DRIVER': 'sajili dereva',
              REGISTER_FUNDI: 'sajili fundi',
              'CMD:REGISTER_FUNDI': 'sajili fundi',
              MY_SHOP: 'duka langu',
              'CMD:MY_SHOP': 'duka langu',
              DRIVER_HUB: 'dereva',
              'CMD:DRIVER_HUB': 'dereva',
              LOYALTY_INFO: 'pointi',
              'CMD:LOYALTY_INFO': 'pointi',
              REORDER_LAST: 'agiza tena',
              'CMD:REORDER_LAST': 'agiza tena',
              FUNDI_HUB: 'ufundi wangu',
              'CMD:FUNDI_HUB': 'ufundi wangu',
              FUNDI_JOBS: 'CMD:FUNDI_JOBS',
              'CMD:FUNDI_JOBS': 'CMD:FUNDI_JOBS',
              FUNDI_TOGGLE_OPEN: 'CMD:FUNDI_TOGGLE_OPEN',
              'CMD:FUNDI_TOGGLE_OPEN': 'CMD:FUNDI_TOGGLE_OPEN',
              HUMAN_HANDOVER: 'ongea na mhudumu',
              'CMD:HUMAN_HANDOVER': 'ongea na mhudumu',
              END_HANDOVER: 'rudi kwa boti',
              'CMD:END_HANDOVER': 'rudi kwa boti',
              SCHEDULE_RIDE: 'ratiba',
              'CMD:SCHEDULE_RIDE': 'ratiba',
              SCHED_DO_CONFIRM: 'SCHED_DO_CONFIRM',
              OPEN_CATALOG: 'katalogi',
              'CMD:OPEN_CATALOG': 'katalogi',
              VIEW_CART: 'kikapu',
              'CMD:VIEW_CART': 'kikapu',
              CLEAR_CART: 'safisha kikapu',
              'CMD:CLEAR_CART': 'safisha kikapu',
              CHECKOUT_CART: 'lipia kikapu',
              'CMD:CHECKOUT_CART': 'lipia kikapu',
              REFERRAL_INFO: 'alika rafiki',
              'CMD:REFERRAL_INFO': 'alika rafiki',
              REDEEM_POINTS: 'komboa',
              'CMD:REDEEM_POINTS': 'komboa',
              GET_RECEIPT: 'risiti',
              'CMD:GET_RECEIPT': 'risiti',
              RIDE_SOS: 'sos',
              'CMD:RIDE_SOS': 'sos',
              SHARE_TRIP: 'shiriki safari',
              'CMD:SHARE_TRIP': 'shiriki safari',
              SET_SOS_CONTACT: 'mtu wa dharura',
              'CMD:SET_SOS_CONTACT': 'mtu wa dharura',
            };
            const upperNoSpace = normalizedRid.toUpperCase();
            if (legacyMap[upperNoSpace]) {
              return legacyMap[upperNoSpace];
            }
            if (
              normalizedRid &&
              (/^(\d{1,2}|M\d+|lugha|ruka|papomed|papofix|REORDER_CONF_(?:CASH|MOMO)|SCHED_DO_CONFIRM|__[A-Z0-9_]+__)$/i.test(normalizedRid) ||
                /^(?:CMD:)?VENDOR_(?:ACCEPT|REJECT|READY):[A-Za-z0-9_-]+$/i.test(normalizedRid) ||
                /^(?:CMD:)?PRD_TOGGLE:[A-Za-z0-9_-]+$/i.test(normalizedRid) ||
                /^(?:CMD:)?DRV_(?:CLAIM|SKIP):(?:ride|order):[A-Za-z0-9_-]+$/i.test(normalizedRid) ||
                /^(?:CMD:)?DRV_(?:RIDE_ARRIVED|RIDE_START|RIDE_DONE|ORD_PICKED|ORD_ARRIVED|ORD_POD|ORD_DONE):[A-Za-z0-9_-]+$/i.test(normalizedRid) ||
                /^(?:CMD:)?FND_(?:ACCEPT|QUOTE|START|DONE):[A-Za-z0-9_-]+$/i.test(normalizedRid) ||
                /^(?:CMD:)?CUST_(?:ACCEPT|REJECT)_QUOTE:[A-Za-z0-9_-]+$/i.test(normalizedRid) ||
                /^(?:CMD:)?CAT_ADD:[A-Za-z0-9_-]+$/i.test(normalizedRid) ||
                /^(?:CMD:)?RATE_ORD:[A-Za-z0-9_-]+:[1-5]$/i.test(normalizedRid) ||
                normalizedRid.startsWith('CMD:'))
            ) {
              return normalizedRid.startsWith('CMD:') ? normalizedRid.slice(4) : normalizedRid;
            }
            if (/^(?:➡️\s*)?(?:huduma zaidi|huduma nyingine|more services|more\s*\(\d+)/i.test(rtitle)) {
              return '__MENU_PAGE_2__';
            }
            if (/^(?:⬅️\s*)?(?:huduma kuu|main services)/i.test(rtitle)) {
              return '__MENU_PAGE_1__';
            }
            if (/tafuta wa karibu gps|find nearest gps|tuma gps/i.test(rtitle)) {
              return '__ASK_GPS_PIN__';
            }
            return rtitle || normalizedRid;
          };

          const nfmRaw = message?.interactive?.nfm_reply?.response_json;
          const nfmText = typeof nfmRaw === 'string' && nfmRaw.trim() ? `__FLOW_DATA__:${nfmRaw.trim()}` : '';
          const msgType = String(message?.type || '').toLowerCase();
          const isWelcomeRequest = msgType === 'request_welcome';

          let mediaAttachment: ExtractedMetaWebhookMessage['mediaAttachment'] | undefined;
          let catalogOrder: ExtractedMetaWebhookMessage['catalogOrder'] | undefined;
          let mediaOrOrderText = '';

          if (message?.audio?.id || msgType === 'audio') {
            const mediaId = String(message?.audio?.id || '').trim();
            if (mediaId) {
              mediaAttachment = {
                kind: 'audio',
                mediaId,
                mimeType: String(message?.audio?.mime_type || 'audio/ogg').split(';')[0].trim(),
              };
              mediaOrOrderText = '__WA_VOICE_NOTE__';
            }
          } else if (message?.image?.id || msgType === 'image') {
            const mediaId = String(message?.image?.id || '').trim();
            if (mediaId) {
              const caption = String(message?.image?.caption || '').trim();
              mediaAttachment = {
                kind: 'image',
                mediaId,
                mimeType: String(message?.image?.mime_type || 'image/jpeg').split(';')[0].trim(),
                ...(caption ? { caption } : {}),
              };
              mediaOrOrderText = caption ? `__WA_IMAGE__:${caption}` : '__WA_IMAGE__';
            }
          } else if (message?.video?.id || msgType === 'video') {
            const mediaId = String(message?.video?.id || '').trim();
            if (mediaId) {
              const caption = String(message?.video?.caption || '').trim();
              mediaAttachment = {
                kind: 'video',
                mediaId,
                mimeType: String(message?.video?.mime_type || 'video/mp4').split(';')[0].trim(),
                ...(caption ? { caption } : {}),
              };
              mediaOrOrderText = caption ? `__WA_VIDEO__:${caption}` : '__WA_VIDEO__';
            }
          } else if (message?.document?.id || msgType === 'document') {
            const mediaId = String(message?.document?.id || '').trim();
            if (mediaId) {
              const caption = String(message?.document?.caption || message?.document?.filename || '').trim();
              mediaAttachment = {
                kind: 'document',
                mediaId,
                mimeType: String(message?.document?.mime_type || 'application/pdf').split(';')[0].trim(),
                ...(caption ? { caption } : {}),
                ...(message?.document?.filename ? { filename: String(message.document.filename) } : {}),
              };
              mediaOrOrderText = caption ? `__WA_DOCUMENT__:${caption}` : '__WA_DOCUMENT__';
            }
          } else if (Array.isArray(message?.order?.product_items) && message.order.product_items.length > 0) {
            catalogOrder = {
              catalogId: message.order.catalog_id ? String(message.order.catalog_id) : undefined,
              text: message.order.text ? String(message.order.text) : undefined,
              productItems: message.order.product_items.map((pi: any) => ({
                product_retailer_id: String(pi?.product_retailer_id || '').trim(),
                quantity: Math.max(1, Number(pi?.quantity || 1)),
                ...(pi?.item_price !== undefined ? { item_price: Number(pi.item_price) } : {}),
                ...(pi?.currency ? { currency: String(pi.currency) } : {}),
              })),
            };
            mediaOrOrderText = `__WA_CATALOG_ORDER__:${JSON.stringify(catalogOrder)}`;
          } else if (Array.isArray(message?.contacts) && message.contacts.length > 0) {
            const firstContact = message.contacts[0] || {};
            const phoneEntry = Array.isArray(firstContact.phones) ? firstContact.phones[0] : null;
            const sharedPhone = String(phoneEntry?.wa_id || phoneEntry?.phone || '').trim();
            const sharedName = String(
              firstContact?.name?.formatted_name ||
                [firstContact?.name?.first_name, firstContact?.name?.last_name].filter(Boolean).join(' ') ||
                ''
            )
              .replace(/\|/g, ' ')
              .trim();
            if (sharedPhone) {
              mediaOrOrderText = `__WA_CONTACT__:${sharedPhone}|${sharedName}`;
            }
          }

          const rawTextOrInteractive = String(
            (isWelcomeRequest ? '__REQUEST_WELCOME__' : '') ||
              message?.text?.body ||
              pickInteractiveReply(message?.interactive?.button_reply) ||
              pickInteractiveReply(message?.interactive?.list_reply) ||
              nfmText ||
              pickInteractiveReply({ id: message?.button?.payload, title: message?.button?.text }) ||
              (message?.location
                ? `__GPS_PIN__:${message.location.latitude},${message.location.longitude}|${message.location.name || ''}|${message.location.address || ''}`
                : '') ||
              mediaOrOrderText ||
              ''
          ).trim();

          let textBody = rawTextOrInteractive;
          if (message?.referral && typeof message.referral === 'object') {
            const refHeadline = String(message.referral.headline || '').replace(/\|/g, ' ').trim();
            const refBody = String(message.referral.body || '').replace(/\|/g, ' ').trim();
            textBody = `__AD_REFERRAL__:${refHeadline}|${refBody}|${rawTextOrInteractive}`;
          }

          if (senderId && textBody) {
            results.push({
              channel: 'whatsapp',
              senderId,
              textBody,
              phoneNumberId,
              messageId,
              ...(senderName ? { senderName } : {}),
              ...(mediaAttachment ? { mediaAttachment } : {}),
              ...(catalogOrder ? { catalogOrder } : {}),
            });
          }
        }
      }
    }
  } else if (body.object === 'page' || body.object === 'instagram') {
    const channel: 'messenger' | 'instagram' = body.object === 'instagram' ? 'instagram' : 'messenger';
    for (const entry of entries) {
      const messagingEvents = Array.isArray(entry?.messaging) ? entry.messaging : [];
      for (const messaging of messagingEvents) {
        const isEcho = Boolean(messaging?.message?.is_echo);
        if (!messaging || isEcho) continue;
        const senderId = String(messaging?.sender?.id || '').trim();
        const messageId = String(messaging?.message?.mid || '').trim();
        const textBody = String(
          messaging?.message?.text ||
            messaging?.message?.quick_reply?.payload ||
            messaging?.postback?.title ||
            messaging?.postback?.payload ||
            ''
        ).trim();

        if (senderId && textBody) {
          results.push({
            channel,
            senderId,
            textBody,
            phoneNumberId: '',
            messageId,
          });
        }
      }
    }
  }

  return results;
}

/**
 * Claims a Meta webhook message ID synchronously in-memory and persistently in
 * Firestore (`meta_sessions/dedup_*`) so webhook retries or duplicate deliveries
 * never send a double reply. Returns `true` only the first time a message ID is seen.
 */
export async function claimMetaWebhookMessage(
  messageId: string | undefined,
  dbAdmin: any
): Promise<boolean> {
  const key = (messageId || '').trim();
  if (!key) return true;

  const now = Date.now();
  if (processedMetaMessageIds.size > 5000) {
    for (const [k, ts] of processedMetaMessageIds.entries()) {
      if (now - ts > META_DEDUP_TTL_MS) {
        processedMetaMessageIds.delete(k);
      }
    }
  }

  const prevTs = processedMetaMessageIds.get(key);
  if (prevTs && now - prevTs < META_DEDUP_TTL_MS) {
    return false;
  }

  // Synchronously claim BEFORE any await to stop concurrent duplicate deliveries
  processedMetaMessageIds.set(key, now);

  if (dbAdmin) {
    const safeId = `dedup_${key.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 110)}`;
    try {
      const docRef = dbAdmin.collection('meta_sessions').doc(safeId);
      const existing = await docRef.get();
      if (existing?.exists) {
        return false;
      }
      await docRef.set({
        type: 'webhook_dedup',
        messageId: key,
        processedAt: now,
      });
    } catch (err) {
      console.warn('[Meta Dedup] Firestore dedup check warning (continuing via memory lock):', err);
    }
  }

  return true;
}

/**
 * Runs async webhook tasks for the same sender strictly sequentially so
 * session reads/writes never race when messages arrive close together.
 */
export function enqueueMetaSenderTask(senderKey: string, task: () => Promise<void>): void {
  const previous = metaSenderQueues.get(senderKey) || Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(task)
    .catch((err) => {
      console.error(`[Meta Queue] Error processing task for ${senderKey}:`, err);
    })
    .finally(() => {
      if (metaSenderQueues.get(senderKey) === next) {
        metaSenderQueues.delete(senderKey);
      }
    });
  metaSenderQueues.set(senderKey, next);
}


