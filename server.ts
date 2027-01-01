import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import fs from "fs";
import { GoogleGenAI } from "@google/genai";
import { handleSMSInput, getSession, saveSession } from "./api/_lib/smsBot";
import { handleMetaInputWithMedia, sendMetaOutboundMessage, sendWhatsAppReadAndTyping, notifyRideStatusToMeta, notifyVendorNewOrderToWhatsApp, notifyCustomerOrderStatusToMeta, notifyMongikePaymentPaidToWhatsApp, notifyPartnerApprovedToWhatsApp, notifyDriversNewJobToWhatsApp, notifyFundisNewJobToWhatsApp, processDueScheduledBookings, sendWhatsAppPromoBroadcast, generateVisualReceiptQrBuffer, clearMetaHumanHandoverState, extractMetaWebhookMessages, claimMetaWebhookMessage, enqueueMetaSenderTask, verifyMetaVerifyToken, lookupCustomerAllTrackables, recordInboundMetaPhoneNumberId, getMetaWelcomeSettings, saveMetaWelcomeSettings, syncMetaConversationalAutomation, getMetaConversationalAutomationStatus, listMetaCustomersForAdmin, setMetaCustomerBlockedState, deleteMetaCustomerCompletely, processAbandonedSessionsRecovery, listSosAlerts, resolveSosAlert, getMetaTemplateSettings, saveMetaTemplateSettings } from "./api/_lib/metaBot";
import {
  checkMetaSenderRateLimit,
  evaluateMetaWebhookSignaturePolicy,
  extractMetaWebhookStatuses,
  listRecentMetaMessageStatuses,
  recordMetaMessageStatuses,
} from "./api/_lib/meta/webhookUtils";
import { getFirestoreDb, subscribeCollectionChanges } from "./api/_lib/getFirestoreDb";
import { getHistory, addMessageToHistory, clearHistory } from "./api/_lib/historyStore";
import { initiateMongikePayment, isMongikeLiveConfigured, MONGIKE_TANZANIA_MOMO_ENDPOINT, PAPO_LIPA_NAMBA, processMongikeWebhook, confirmManualOrderPayment } from "./api/_lib/mongike";
import { getDaliPayConfig, getPublicWebhookCallbackUrl, normalizePhoneForDaliPay, processDaliPayWebhook, verifyDaliPaySignature } from "./api/_lib/dalipay";
import {
  getClickPesaConfig,
  initiateClickPesaUssdDeposit,
  processClickPesaWebhookEvent,
  verifyClickPesaWebhookSignature,
} from "./api/_lib/clickpesa";
import {
  getSnippeConfig,
  initiateSnippeMobileDeposit,
  processSnippeWebhookEvent,
  verifySnippeWebhookSignature,
} from "./api/_lib/snippe";
import { computeDepositFeeBreakdown } from "./src/lib/papopayFees";
import { verifyAdminRequest } from "./api/_lib/adminAuth";
import { fetchNextSmsBalance, getNextSmsConfigStatus, sendNextSms } from "./api/_lib/nextsms";
import { processPapoPayWhatsAppCheckout } from "./api/_lib/papopayWhatsAppCheckout";
import { processWhatsAppFaceCheckoutFromWeb } from "./api/_lib/whatsappFacePay";
import {
  listWakalaFaceCustomers,
  listPortalTransactions,
  getMyBiometricStatus,
  checkPhoneOrNidaInBioVault,
  checkPhoneAndNidaAvailableServer,
  verifyFaceProbeServer,
  verifyPalmProbeServer,
  upsertWakalaFaceCustomer,
  rehydrateUndecryptableFaceRecord,
  syncLocalFaceCustomersBatch,
  recordWakalaFaceTxServer,
  verifyBiometricAssertionToken,
} from "./api/_lib/wakalaFaceSync";
import { KIZINGITI_USO, KIZINGITI_KIGANJA } from "./src/lib/registrationValidation";
import { findOrEnsureWalletUser, getPapoWalletSummaryAndStatement } from "./api/_lib/papoWalletSettlement";
import {
  applyCorsHeaders,
  authorizePortalRole,
  authorizeWalletOwnerOrAdmin,
  normalizeTz9Digits,
  signWhatsAppWalletToken,
  verifyUserBearerToken,
  verifyWhatsAppWalletToken,
} from "./api/_lib/userAuth";
import {
  verifyStaffPrecheckServer,
  linkStaffUidServer,
  createVendorStaffServer,
  updateVendorStaffPasswordServer,
  executePapoPassSubscription,
  executeSaccoJoinServer,
  executeSaccoContribution,
  executeAiOverdraftToggleServer,
  executeIncentiveClaimServer,
  executeDriverRidePaymentServer,
  executePoiFeePaymentServer,
  executeDailyCoinsClaimServer,
  executeOrderCheckoutServer,
} from "./api/_lib/walletAppOperations";
import { fetchGuardedImageBuffer } from "./api/_lib/imageProxyGuard";
import {
  computeTransferFee,
  computeWithdrawalFee,
  getMobileMoneyNetworkLabel,
  getPapoPayTreasurySettings,
  SUPPORTED_MOBILE_MONEY_NETWORKS,
} from "./api/_lib/payoutProviders";
import {
  ACTIVATION_MIN_DEPOSIT_TZS,
  adminProcessPayoutAction,
  assertWalletOnboardingUnlocked,
  executeSecureMobileWithdrawal,
  executeSecureP2PTransfer,
  getUserWalletTransactions,
  isUserWalletActivated,
  lookupP2PRecipientVerified,
  normalizeNidaDigits,
  updatePapoPayTreasuryConfig,
  updateWalletSecurityProfile,
} from "./api/_lib/walletEngine";
import { buildAdminOpsBriefing, dispatchOpsWebhookEvent, getOpsAutomationSettings, normalizeAdminPhoneForWhatsApp, pollRealtimeOpsEvents, processScheduledOpsBriefing, resolveWhatsAppPhoneNumberId, saveOpsAutomationSettings, verifyOpsOrAdminRequest } from "./api/_lib/opsBriefing";
import {
  buildCheckoutButtonTemplateWirePayload,
  buildPapoFoodFlowJson,
  buildPapoHapoSuperHubFlowJson,
  buildPapoPayWalletFlowJson,
  buildPapoRideFlowJson,
  buildPaymentLinkCheckoutFlowJson,
  createEnhancedPaymentLink,
  getEnhancedPaymentLink,
  getPublicAppBaseUrl,
  getRecentP2PRecipientsForFlow,
  getWhatsAppFlowsConfig,
  handleWhatsAppFlowDataExchange,
  publishWhatsAppFlowToMeta,
  saveWhatsAppFlowsConfig,
  verifyMetaXHubSignature,
} from "./api/_lib/whatsappFlows";
import { renderPapoPayVisualReceiptPngBuffer } from "./api/_lib/papoPngRenderer";
import { lookupPublicRideByIdOrCode, pingPublicRideViewer } from "./api/_lib/publicRideTracker";
import { getAdminParticipantDossier } from "./api/_lib/participantDossier";
import {
  adminManageFaceProfile,
  adminManagePaymentLink,
  adminManageTerminalAndRequest,
  adminManageWakala,
  adminDeleteWallets,
  adminPerformWalletAction,
  getPapoPayAdminOverview,
} from "./api/_lib/papopayAdmin";
import {
  deleteMerchantProduct,
  executeCustomerBillPayment,
  executeCustomerNfcPay,
  executeMerchantNfcPosCheckout,
  executeStationQrPayment,
  getMerchantPortalProfile,
  getOrInitCustomerVirtualCard,
  getWakalaPortalProfile,
  listCustomerNotifications,
  listCustomerStudentCards,
  listMerchantCatalog,
  listPublicVerifiedStations,
  lookupCustomerForMerchantNfc,
  lookupPublicReceiptById,
  markCustomerNotificationsRead,
  saveCustomerStudentCard,
  saveMerchantProduct,
  submitMerchantSettlement,
  submitWakalaFloatTopUp,
  syncMerchantRegistrationServer,
  syncWakalaRegistrationServer,
  topUpCustomerStudentCard,
  updateCustomerVirtualCard,
  withdrawWakalaCommission,
} from "./api/_lib/portalFinance";

dotenv.config();

// Audio transcription and TTS require v1beta (module-scope singleton client).
const audioAi = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: "v1beta",
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    })
  : null;

// Shared fast Gemini client for Interactions API (voiceMode minimal thinking).
const fastAi = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    })
  : null;

process.on("unhandledRejection", (reason) => {
  console.error("[Server] Unhandled Promise Rejection:", reason);
});

process.on("uncaughtException", (err) => {
  console.error("[Server] Uncaught Exception:", err);
});

async function startServer() {
  const app = express();
  const args = process.argv.slice(2);
  const readArg = (flag: string): string | undefined => {
    const idx = args.indexOf(flag);
    return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : undefined;
  };
  const cliPort = readArg("--port") ? parseInt(readArg("--port")!, 10) : NaN;
  const HOST = readArg("--host") || "0.0.0.0";
  const envPort = process.env.PORT ? parseInt(process.env.PORT, 10) : NaN;
  const nginxPort = process.env.NGINX_PORT ? parseInt(process.env.NGINX_PORT, 10) : NaN;
  const PORT =
    Number.isFinite(cliPort) && cliPort > 0
      ? cliPort
      : Number.isFinite(envPort) && envPort > 0 && (!Number.isFinite(nginxPort) || envPort !== nginxPort)
      ? envPort
      : parseInt(process.env.DEFAULT_APP_PORT || "3000", 10);

  app.use((req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
    if (applyCorsHeaders(req, res)) return;
    next();
  });

  app.use(express.json({
    limit: '15mb',
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    },
  }));
  app.use(express.urlencoded({ extended: true, limit: '15mb' }));

  // Chat history log using local historyStore file
  const recordMetaChatInMemory = (channel: string, senderId: string, message: string, reply: string) => {
    addMessageToHistory(channel, senderId, message, reply);
  };

  // Safe, crash-proof Firestore instance using Web SDK (no service account admin permission required)
  const dbAdmin = getFirestoreDb();


  // Twilio incoming Webhook (receives URL-encoded POST with Form params 'From' and 'Body')
  app.post("/api/twilio/sms", async (req, res) => {
    const fromPhone = req.body.From || req.body.from || "unknown";
    const textBody = req.body.Body || req.body.body || "";
    
    console.log(`[Twilio Webhook] Received message from ${fromPhone}: "${textBody}"`);
    
    try {
      const replyMessage = await handleSMSInput(fromPhone, textBody, dbAdmin);
      
      const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
    <Message>${replyMessage}</Message>
</Response>`;
      
      res.type('text/xml');
      res.send(twiml);
    } catch (error) {
      console.error("[Twilio Hook] Failed to process SMS:", error);
      const errorTwiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
    <Message>Mfumo una hitilafu kidogo, tafadhali jaribu tena baadae.</Message>
</Response>`;
      res.type('text/xml');
      res.send(errorTwiml);
    }
  });

  // Twilio Interactive Voice IVR Webhook (Handles incoming or outbound callback calls)
  app.post("/api/twilio/voice", (req, res) => {
    const fromPhone = req.body.From || req.body.from || "mteja";
    console.log(`[Twilio Voice Hook] Call connected with ${fromPhone}`);

    const voiceTwiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
    <Gather numDigits="1" action="/api/twilio/voice/gather" method="POST" timeout="10">
        <Say language="sw-TZ" voice="Polly.Astrid">
            Habari! Umepokea simu kutoka Papo Hapo. Agizo lako liko tayari. Bofya 1 kuongea na dereva, au Bofya 2 kuthibitisha umepokea mzigo wako.
        </Say>
    </Gather>
    <Say language="sw-TZ">Hutujapokea chaguo lako. Asante kwa kutumia Papo Hapo.</Say>
</Response>`;

    res.type('text/xml');
    res.send(voiceTwiml);
  });

  // Twilio Voice Gather Action endpoint (processes DTMF keypad choice 1 or 2)
  app.post("/api/twilio/voice/gather", (req, res) => {
    const digits = req.body.Digits || req.body.digits || "";
    console.log(`[Twilio Voice Gather] User pressed key: ${digits}`);

    let responseScript = "";
    if (digits === "1") {
      responseScript = `<Say language="sw-TZ">Tunakuunganisha na dereva wako sasa hivi. Tafadhali subiri kigogo...</Say><Dial>+255712345678</Dial>`;
    } else if (digits === "2") {
      responseScript = `<Say language="sw-TZ">Hongera! Agizo lako limethibitishwa kupokelewa kikamilifu. Asante kwa kutumia Papo Hapo!</Say>`;
    } else {
      responseScript = `<Say language="sw-TZ">Chaguo si sahihi. Asante kwa kutumia Papo Hapo.</Say>`;
    }

    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
    ${responseScript}
</Response>`;

    res.type('text/xml');
    res.send(twiml);
  });

  // Africa's Talking incoming Webhook (receives Form urlencoded POST with 'from' and 'text')
  app.post("/api/africastalking/sms", async (req, res) => {
    const fromPhone = req.body.from || "unknown";
    const textBody = req.body.text || "";
    const vendorId = req.query.vendorId ? String(req.query.vendorId) : "admin-global";

    console.log(`[Africa's Talking Webhook] Received from ${fromPhone}: "${textBody}" for vendor: ${vendorId}`);

    if (fromPhone === "unknown") {
      return res.status(400).json({ error: "Missing sender phone number (from)" });
    }

    try {
      // 1. Process message through SMS Bot logic
      const replyMessage = await handleSMSInput(fromPhone, textBody, dbAdmin, vendorId);

      // 2. Send the reply back to the user via Africa's Talking
      const { sendAfricaTalkingSMS } = await import("./api/_lib/smsBot.js");
      const result = await sendAfricaTalkingSMS(fromPhone, replyMessage, dbAdmin, vendorId);

      if (result.success) {
        res.status(200).json({ status: "success", reply: replyMessage });
      } else {
        console.error("[Africa's Talking Hook] Failed to send response back:", result.error);
        res.status(500).json({ error: "Failed to send SMS reply", details: result.error });
      }
    } catch (error: any) {
      console.error("[Africa's Talking Hook] Error processing SMS:", error);
      res.status(500).json({ error: "Failed to process Africa's Talking webhook", details: error.message });
    }
  });

  // Africa's Talking USSD Webhook (receives Form urlencoded POST with sessionId, serviceCode, phoneNumber, text)
  app.post("/api/africastalking/ussd", async (req, res) => {
    const sessionId = req.body.sessionId || req.body.sessionid || req.body.session_id;
    const serviceCode = req.body.serviceCode || req.body.servicecode || req.body.service_code;
    const phoneNumber = req.body.phoneNumber || req.body.phonenumber || req.body.phone_number;
    const text = req.body.text !== undefined ? String(req.body.text) : "";
    const vendorId = req.query.vendorId ? String(req.query.vendorId) : "admin-global";

    console.log(`[Africa's Talking USSD] Received: sessionId=${sessionId}, phoneNumber=${phoneNumber}, text="${text}" for vendor=${vendorId}`);

    if (!phoneNumber) {
      res.type("text/plain");
      return res.send("END Missing phone number. Please try again.");
    }

    try {
      // 1. Split the text by '*' to get the sequence of choices
      const rawInputs = text && typeof text === 'string' && text.trim() !== "" ? text.trim().split("*") : [];
      // Clean inputs to avoid empty/whitespace values
      const inputs = rawInputs.map(i => i.trim()).filter(i => i !== "");

      // Use a specific prefix to isolate USSD sessions from normal SMS sessions
      const ussdPhoneKey = `ussd:${phoneNumber}`;

      // Reset the session state to START to replay the sequence cleanly from the beginning
      const session = await getSession(ussdPhoneKey, dbAdmin);
      session.step = 'START';
      session.selectedService = undefined;
      session.busRoute = undefined;
      session.selectedOperatorId = undefined;
      session.selectedOperatorName = undefined;
      session.selectedSeat = undefined;
      session.taxiRoute = undefined;
      session.selectedDriverName = undefined;
      session.selectedDriverPrice = undefined;
      session.selectedSalonCategory = undefined;
      session.selectedSalonName = undefined;
      session.selectedProductId = undefined;
      session.selectedProductName = undefined;
      session.selectedProductPrice = undefined;
      session.optionsList = [];
      await saveSession(session, dbAdmin);

      // Replay the sequence of user choices
      // First, trigger the greeting/welcome message
      let lastReply = await handleSMSInput(ussdPhoneKey, "Hi", dbAdmin, vendorId);

      // Now, feed each input in the sequence sequentially
      for (const input of inputs) {
        lastReply = await handleSMSInput(ussdPhoneKey, input, dbAdmin, vendorId);
      }

      // Check the final step of the session after playing all inputs
      const finalSession = await getSession(ussdPhoneKey, dbAdmin);

      // Remove emojis or special characters that don't play well with USSD menus
      const cleanReply = lastReply
        .replace(/🚕|💇‍♀️|🚌|🥗|🥦|💊|🏍️|🛺|💵|📌|🚖|✨|🎉|💅|💆‍♀️|🍹|🍔/g, "")
        .replace(/\n\s*\n/g, "\n") // remove double blank lines
        .trim();

      // If the step is START (meaning the flow completed or was reset), transition to SELECT_SERVICE so the session stays active
      if (finalSession.step === 'START') {
        finalSession.step = 'SELECT_SERVICE';
        await saveSession(finalSession, dbAdmin);
      }

      res.type('text/plain');
      res.send(`CON ${cleanReply}`);
    } catch (error: any) {
      console.error("[Africa's Talking USSD] Error:", error);
      res.type('text/plain');
      res.send("END Mfumo una hitilafu kwa sasa. Tafadhali jaribu tena baadae.");
    }
  });

  // GET Meta Webhook Verification (WhatsApp, Facebook Messenger, Instagram)
  app.get("/api/meta/webhook", (req, res) => {
    // Helper to extract nested or flat query parameters
    const getQueryParam = (key: string): string => {
      if (req.query[key]) return String(req.query[key]);
      if (key.startsWith("hub.")) {
        const subKey = key.substring(4);
        const hub = req.query.hub;
        if (hub && typeof hub === 'object' && (hub as any)[subKey]) {
          return String((hub as any)[subKey]);
        }
      }
      const altKey = key.replace(".", "_");
      if (req.query[altKey]) return String(req.query[altKey]);
      return "";
    };

    const mode = getQueryParam("hub.mode") || (req.query["mode"] as string) || "";
    const token = getQueryParam("hub.verify_token") || (req.query["verify_token"] as string) || (req.query["token"] as string) || "";
    const challenge = getQueryParam("hub.challenge") || (req.query["challenge"] as string) || "";
    const expectedToken = (process.env.META_VERIFY_TOKEN || "papo_hapo_meta_secure_token_2026").trim();
    const receivedToken = String(token).trim();

    if (mode || receivedToken || challenge) {
      if (mode === "subscribe" && verifyMetaVerifyToken(receivedToken, expectedToken)) {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        return res.status(200).send(String(challenge || "OK"));
      }
      return res.status(403).send("Forbidden");
    }
    return res.status(200).json({
      status: "active",
      service: "Papo Hapo Meta Webhook",
    });
  });

  // POST Meta Webhook Event Handler (WhatsApp, Messenger, Instagram)
  app.post("/api/meta/webhook", (req: any, res) => {
    const appSecret = String(process.env.META_APP_SECRET || "").trim();
    const sig = String(req.headers["x-hub-signature-256"] || "");
    const sigDecision = evaluateMetaWebhookSignaturePolicy({
      appSecret,
      signatureHeader: sig,
      rawBody: req.rawBody,
      verifyFn: verifyMetaXHubSignature,
    });
    if (sigDecision.allowed === false) {
      console.warn(`[Meta Webhook] Rejected POST (${sigDecision.status}): ${sigDecision.error}`);
      return res.status(sigDecision.status).json({ error: sigDecision.error });
    }
    const incomingMessages = extractMetaWebhookMessages(req.body);
    const incomingStatuses = extractMetaWebhookStatuses(req.body);

    // Acknowledge Meta immediately (<10ms) so Meta Cloud API never times out or retries the webhook
    res.status(200).send("EVENT_RECEIVED");

    if (incomingStatuses.length > 0) {
      void recordMetaMessageStatuses(incomingStatuses, dbAdmin).catch((err) => {
        console.warn("[Meta Webhook] Failed recording delivery statuses:", err);
      });
    }

    for (const msg of incomingMessages) {
      enqueueMetaSenderTask(`${msg.channel}:${msg.senderId}`, async () => {
        if (!checkMetaSenderRateLimit(`${msg.channel}:${msg.senderId}`)) {
          const masked = msg.senderId ? `***${msg.senderId.slice(-4)}` : 'unknown';
          console.warn(`[Meta Webhook] Rate limit exceeded for ${msg.channel}:${masked}`);
          return;
        }
        const claimed = await claimMetaWebhookMessage(msg.messageId, dbAdmin);
        if (!claimed) {
          console.log(`[Meta Webhook] Duplicate message ignored (${msg.channel}:${msg.senderId}, id=${msg.messageId})`);
          return;
        }

        recordInboundMetaPhoneNumberId(msg.senderId, msg.phoneNumberId);
        if (msg.channel === 'whatsapp' && msg.messageId) {
          void sendWhatsAppReadAndTyping({
            phoneNumberId: msg.phoneNumberId,
            messageId: msg.messageId,
            senderId: msg.senderId,
          });
        }
        console.log(`[Meta Webhook] Incoming message on ${msg.channel} from ${msg.senderId} (id=${msg.messageId || 'none'}): "${msg.textBody}"`);
        const { text: reply, media, interactive } = await handleMetaInputWithMedia(
          msg.senderId,
          msg.textBody,
          msg.channel,
          dbAdmin,
          {
            mediaAttachment: msg.mediaAttachment,
            catalogOrder: msg.catalogOrder,
            senderName: msg.senderName,
          }
        );
        console.log(`[Meta Webhook] Responding to ${msg.channel}:${msg.senderId} (${media.length} photo(s)${interactive ? `, interactive=${interactive.type}` : ''}) -> "${reply}"`);

        await sendMetaOutboundMessage({
          channel: msg.channel,
          recipientId: msg.senderId,
          text: reply,
          phoneNumberId: msg.phoneNumberId,
          media,
          interactive,
        });

        recordMetaChatInMemory(msg.channel, msg.senderId, msg.textBody, reply);

        // Log in Firestore for dashboard visibility if available
        if (dbAdmin) {
          try {
            await dbAdmin.collection('meta_chats').add({
              channel: msg.channel,
              senderId: msg.senderId,
              messageId: msg.messageId || undefined,
              message: msg.textBody,
              reply,
              mediaCount: media.length,
              timestamp: new Date()
            });
          } catch (dbErr) {
            console.warn("[Meta Webhook] Notice: Firestore write skipped or failed, saved to memory.");
          }
        }
      });
    }
  });

  // GET recent outbound WhatsApp delivery statuses (sent / delivered / read / failed) - Admin only
  app.get("/api/meta/message-statuses", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if (adminAuth.ok === false) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    try {
      const limit = Math.max(1, Math.min(200, Number(req.query.limit) || 50));
      const statuses = await listRecentMetaMessageStatuses(dbAdmin, limit);
      return res.json({ status: "ok", statuses });
    } catch (err) {
      console.error("[Meta Message Statuses] Error:", err);
      return res.status(500).json({ error: "Failed to load message delivery statuses" });
    }
  });

  // Notify Meta customer (WhatsApp / Messenger / Instagram) when driver updates ride status
  app.post("/api/meta/ride-status-notify", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok) {
        return res.status(authRes.status || 401).json({ error: authRes.error || "Unauthorized" });
      }
      const { rideId, status, driverInfo, driverLocation, rideData } = req.body || {};
      if (!rideId || !status) {
        return res.status(400).json({ error: "rideId and status are required" });
      }
      const result = await notifyRideStatusToMeta(
        { rideId, status, driverInfo, driverLocation, rideData },
        dbAdmin
      );
      return res.json({ status: "ok", ...result });
    } catch (err: any) {
      console.error("[Meta Ride Status Notify] Error:", err);
      return res.status(500).json({ error: err?.message || "Failed to send ride status notification" });
    }
  });

  // Notify vendor on WhatsApp with interactive Kubali / Kataa buttons when a new order/booking arrives
  app.post("/api/meta/vendor-order-notify", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok) {
        return res.status(authRes.status || 401).json({ error: authRes.error || "Unauthorized" });
      }
      const { orderId, orderData } = req.body || {};
      if (!orderId) {
        return res.status(400).json({ error: "orderId is required" });
      }
      const result = await notifyVendorNewOrderToWhatsApp({ orderId, orderData }, dbAdmin);
      return res.json({ status: "ok", ...result });
    } catch (err: any) {
      console.error("[Meta Vendor Order Notify] Error:", err);
      return res.status(500).json({ error: err?.message || "Failed to notify vendor on WhatsApp" });
    }
  });

  // Notify Meta/WhatsApp customer when vendor accepts, prepares, completes, or rejects an order
  app.post("/api/meta/order-status-notify", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok) {
        return res.status(authRes.status || 401).json({ error: authRes.error || "Unauthorized" });
      }
      const { orderId, status, orderData, vendorName, reason } = req.body || {};
      if (!orderId || !status) {
        return res.status(400).json({ error: "orderId and status are required" });
      }
      const result = await notifyCustomerOrderStatusToMeta(
        { orderId, status, orderData, vendorName, reason },
        dbAdmin
      );
      return res.json({ status: "ok", ...result });
    } catch (err: any) {
      console.error("[Meta Order Status Notify] Error:", err);
      return res.status(500).json({ error: err?.message || "Failed to send order status notification" });
    }
  });

  // Notify newly approved vendor or driver on WhatsApp with quick-action buttons (Admin only)
  app.post("/api/meta/notify-partner-approved", async (req, res) => {
    try {
      const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
      if ('error' in adminAuth) {
        return res.status(adminAuth.status).json({ error: adminAuth.error });
      }
      const { partnerType, partnerId, partnerData } = req.body || {};
      if (!partnerType || !partnerId || !['vendor', 'driver'].includes(partnerType)) {
        return res.status(400).json({ error: "Valid partnerType ('vendor' | 'driver') and partnerId are required" });
      }
      const result = await notifyPartnerApprovedToWhatsApp(
        { partnerType, partnerId, partnerData },
        dbAdmin,
        sendMetaOutboundMessage
      );
      return res.json({ status: "ok", ...result });
    } catch (err: any) {
      console.error("[Meta Partner Approved Notify] Error:", err);
      return res.status(500).json({ error: err?.message || "Failed to notify approved partner on WhatsApp" });
    }
  });

  // Notify WhatsApp customer when Admin updates a Personal Shopper (#SHP) order (Admin only)
  app.post("/api/meta/personal-shopper-notify", async (req, res) => {
    try {
      const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
      if ('error' in adminAuth) {
        return res.status(adminAuth.status).json({ error: adminAuth.error });
      }
      const {
        bookingCode,
        customerPhone,
        metaSenderId,
        status,
        actualTotal,
        serviceFee,
        assignedShopperName,
        shopperNote,
      } = req.body || {};

      const rawRecipient = String(metaSenderId || customerPhone || "").replace(/\D/g, "");
      if (!rawRecipient) {
        return res.status(400).json({ error: "customerPhone or metaSenderId is required" });
      }
      const recipientId =
        rawRecipient.startsWith("0") && rawRecipient.length === 10
          ? `255${rawRecipient.slice(1)}`
          : rawRecipient.length === 9 && (rawRecipient.startsWith("6") || rawRecipient.startsWith("7"))
          ? `255${rawRecipient}`
          : rawRecipient;

      const statusLabels: Record<string, string> = {
        pending: "Inasubiri Mnunuzi ⏳",
        shopping: "Mnunuzi Yuko Sokoni Ananunua 🧺",
        out_for_delivery: "Mzigo Uko Njiani Unakujia 🛵",
        delivered: "Imekamilika & Imefikishwa ✅",
        cancelled: "Imeghairiwa ❌",
      };
      const label = statusLabels[String(status || "pending").toLowerCase()] || String(status || "Imesasishwa");
      const actualNum = Math.max(0, Math.round(Number(actualTotal) || 0));
      const feeNum = Math.max(0, Math.round(Number(serviceFee) || 0));
      const totalNum = actualNum + feeNum;

      const lines = [
        `🧺 *TAARIFA YA NINUNULIE SOKONI*${bookingCode ? ` (#${String(bookingCode).replace(/^#/, "")})` : ""}`,
        ``,
        `📌 *Hali:* ${label}`,
      ];
      if (actualNum > 0) {
        lines.push(`🏷️ *Bei ya Sokoni:* TZS ${actualNum.toLocaleString()}/=`);
      }
      if (feeNum > 0) {
        lines.push(`🛵 *Ada ya Huduma:* TZS ${feeNum.toLocaleString()}/=`);
      }
      if (totalNum > 0) {
        lines.push(`💰 *Jumla:* TZS ${totalNum.toLocaleString()}/=`);
      }
      if (assignedShopperName && String(assignedShopperName).trim()) {
        lines.push(`👤 *Mnunuzi/Dereva:* ${String(assignedShopperName).trim()}`);
      }
      if (shopperNote && String(shopperNote).trim()) {
        lines.push(`📝 *Ujumbe:* ${String(shopperNote).trim()}`);
      }
      lines.push(``, `_Asante kwa kutumia Papo Hapo!_`);

      const sendRes = await sendMetaOutboundMessage({
        channel: "whatsapp",
        recipientId,
        text: lines.join("\n"),
      });
      return res.json({ status: "ok", ...sendRes });
    } catch (err: any) {
      console.error("[Meta Personal Shopper Notify] Error:", err);
      return res.status(500).json({ error: err?.message || "Failed to notify personal shopper customer" });
    }
  });

  // Meta Omni-Channel Simulator endpoint for Admin console testing
  app.post("/api/meta/simulate", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    const { senderId, message, channel, audioBase64, imageBase64, videoBase64, mimeType, caption, catalogOrder } = req.body || {};
    const effectiveMessage =
      message ||
      (audioBase64 ? "__WA_VOICE_NOTE__" : "") ||
      (videoBase64 ? (caption ? `__WA_VIDEO__:${caption}` : "__WA_VIDEO__") : "") ||
      (imageBase64 ? (caption ? `__WA_IMAGE__:${caption}` : "__WA_IMAGE__") : "") ||
      (catalogOrder ? `__WA_CATALOG_ORDER__:${JSON.stringify(catalogOrder)}` : "");
    if (!senderId || !effectiveMessage || !channel) {
      return res.status(400).json({ error: "senderId, channel, and message (or audio/image/video/catalog payload) are required parameters." });
    }
    
    console.log(`[Meta Simulator] Received simulated message from ${channel}:${senderId}: "${effectiveMessage}"`);
    
    try {
      const { text: reply, media, interactive } = await handleMetaInputWithMedia(
        senderId,
        effectiveMessage,
        channel,
        dbAdmin,
        { audioBase64, imageBase64, videoBase64, mimeType, caption, catalogOrder }
      );
      
      recordMetaChatInMemory(channel, senderId, effectiveMessage, reply);

      // Save simulated conversation in FireStore for real-time monitoring if available
      if (dbAdmin) {
        try {
          await dbAdmin.collection('meta_chats').add({
            channel,
            senderId,
            message: effectiveMessage,
            reply,
            mediaCount: media.length,
            timestamp: new Date()
          });
        } catch (dbErr) {
          console.warn("[Meta Simulator] Notice: Firestore write skipped or failed, saved to memory.");
        }
      }
      
      res.json({ reply, media, interactive, status: "success" });
    } catch (error: any) {
      console.error("[Meta Simulator] Failed to simulate:", error);
      res.status(500).json({ error: "Failed to simulate Meta response", details: error.message });
    }
  });

  // Retrieve Meta live chat logs for Admin Console
  app.get("/api/meta/history", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    try {
      let chats: any[] = getHistory();
      const clearedPath = path.join(process.cwd(), 'logs_cleared.txt');
      const isCleared = fs.existsSync(clearedPath);
      
      // Fallback to beautiful mock history if no logs yet and not explicitly cleared by the user
      if (chats.length === 0 && !isCleared) {
        chats = [
          {
            id: "m-mock-1",
            channel: "whatsapp",
            senderId: "+255716543210",
            message: "Naomba taxi kwenda Posta kutoka Mwenge",
            reply: "🚖 *Papo Hapo Taxi Service Router*:\n\nNjia uliyochagua: *POSTA KUTOKA MWENGE*\nTumepata madereva 3 karibu nawe:\n\n*1. Ally Rajabu (Passo - White)*\nBeji: ⭐ 4.9 (Uber Partner)\n💰 Bei: *TSH 7,500*\n\n*2. Salum Juma (Bajaji - Yellow)*\nBeji: ⭐ 4.8 (Fastest)\n💰 Bei: *TSH 4,500*\n\nAndika namba ya Dereva unayetaka kumuita sasa hivi:",
            timestamp: new Date(Date.now() - 5 * 60000)
          },
          {
            id: "m-mock-2",
            channel: "instagram",
            senderId: "tz_fashion_star",
            message: "Mambo! Kuna chips kuku hapo?",
            reply: "🍔 *Papo Hapo Food Court Bot*:\n\nTulichopata kwa jina: *\"CHIPS KUKU\"*\n\n*1. Chips Kuku Choma (Nusu)*\n📍 Papo Hapo Kitchen\n💰 Bei: *TSH 8,500*\n\n*2. Chips Kuku Fry*\n📍 Burger Point\n💰 Bei: *TSH 9,000*\n\nAndika namba ya chakula unachotaka kuagiza sasa hivi:",
            timestamp: new Date(Date.now() - 15 * 60000)
          },
          {
            id: "m-mock-3",
            channel: "messenger",
            senderId: "John_Mrema",
            message: "Nataka kukata tiketi ya basi kwenda Mwanza",
            reply: "🚌 *Papo Hapo Bus Booking System*:\n\nRoute: *DAR - MWANZA*\nMabasi yanayotoka leo:\n\n*1. Shabiby Line (Luxury VIP)*\n💰 Bei: *TSH 45,000*\n\n*2. Katarama Express (Business)*\n💰 Bei: *TSH 42,000*\n\nAndika namba ya basi unayotaka kukata tiketi sasa:",
            timestamp: new Date(Date.now() - 25 * 60000)
          }
        ];
      }
      
      res.json({ chats });
    } catch (err: any) {
      console.warn("[Meta History API] Soft warning loading chat history:", err?.message || err);
      res.json({ chats: [] });
    }
  });

  // Public live ride lookup by Firestore ID or booking code (e.g. PH-894282) for unauthenticated WhatsApp tracking links
  app.get("/api/rides/track", async (req, res) => {
    try {
      const idOrCode = typeof req.query.id === 'string' ? req.query.id : typeof req.query.code === 'string' ? req.query.code : '';
      if (!idOrCode.trim()) {
        return res.status(400).json({ found: false, ride: null, error: "Missing ride id or booking code" });
      }
      const result = await lookupPublicRideByIdOrCode(dbAdmin, idOrCode);
      return res.json(result);
    } catch (err: any) {
      console.error("[Rides Track API] Error:", err);
      return res.status(500).json({ found: false, ride: null, error: "Failed to load ride" });
    }
  });

  app.get("/api/rides/track/:rideOrCode", async (req, res) => {
    try {
      const idOrCode = String(req.params.rideOrCode || '').trim();
      if (!idOrCode) {
        return res.status(400).json({ found: false, ride: null, error: "Missing ride id or booking code" });
      }
      const result = await lookupPublicRideByIdOrCode(dbAdmin, idOrCode);
      return res.json(result);
    } catch (err: any) {
      console.error("[Rides Track Param API] Error:", err);
      return res.status(500).json({ found: false, ride: null, error: "Failed to load ride" });
    }
  });

  app.post("/api/rides/track", async (req, res) => {
    try {
      const rideId = String(req.body?.rideId || req.query?.id || '').trim();
      const viewerId = String(req.body?.viewerId || '').trim();
      const remove = Boolean(req.body?.remove);
      const ok = await pingPublicRideViewer(dbAdmin, rideId, viewerId, remove);
      return res.json({ ok });
    } catch {
      return res.json({ ok: false });
    }
  });

  // Authenticated customer order/booking/ride/parcel tracking endpoint (owner or admin scoped)
  app.get("/api/orders/track", async (req, res) => {
    try {
      const rawPhone = typeof req.query.phone === 'string' ? req.query.phone.trim() : '';
      const rawUid = typeof req.query.uid === 'string' ? req.query.uid.trim() : '';
      const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
      const senderId = typeof req.query.senderId === 'string' ? req.query.senderId.trim() : '';

      const adminCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, ['admin']);
      let callerUid = adminCheck.ok ? adminCheck.user?.uid || '' : '';
      let isAdmin = adminCheck.ok;

      if (!isAdmin) {
        const ownerAuth = await authorizeWalletOwnerOrAdmin(req.headers.authorization, dbAdmin, {
          uid: rawUid || undefined,
          phone: rawPhone || undefined,
        });
        if (!ownerAuth.ok) {
          return res.status(ownerAuth.status || 401).json({
            error: ownerAuth.error || 'Tafadhali ingia kwenye akaunti yako kwanza.',
            items: [],
          });
        }
        isAdmin = ownerAuth.via === 'admin';
        callerUid = ownerAuth.callerUid || '';
      }

      const effectiveUid = isAdmin ? rawUid : (callerUid || rawUid);
      if (!rawPhone && !effectiveUid && !code && !senderId) {
        return res.json({ items: [] });
      }

      let items = await lookupCustomerAllTrackables(dbAdmin, {
        phone: rawPhone,
        uid: effectiveUid,
        code,
        senderId,
      });

      if (!isAdmin && callerUid) {
        const callerPhone9 = normalizeTz9Digits(rawPhone);
        items = (items || []).filter((it: any) => {
          const raw = it?.raw || {};
          const docUid = String(raw.customerId || raw.passengerId || raw.userId || raw.uid || '').trim();
          if (docUid && docUid === callerUid) return true;
          const docPhone9 = normalizeTz9Digits(
            raw.customerPhone || raw.phone || raw.phoneNumber || raw.senderPhone || raw.customerInfo?.phone || ''
          );
          return Boolean(callerPhone9 && docPhone9 && docPhone9 === callerPhone9);
        });
      }

      return res.json({ items });
    } catch (err: any) {
      console.error("[Orders Track API] Error:", err);
      return res.status(500).json({ error: "Failed to track orders", items: [] });
    }
  });

  // Save Meta Automation config locally (Admin only)
  app.post("/api/meta/save-config", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    try {
      const config = req.body;
      if (!config) {
        return res.status(400).json({ error: "Missing config body" });
      }
      const localPath = path.join(process.cwd(), 'meta_config.json');
      let existing: Record<string, any> = {};
      if (fs.existsSync(localPath)) {
        try {
          existing = JSON.parse(fs.readFileSync(localPath, 'utf8')) || {};
        } catch {
          existing = {};
        }
      }
      const merged = {
        ...existing,
        ...config,
        ...(existing.welcomeSettings && !config.welcomeSettings ? { welcomeSettings: existing.welcomeSettings } : {}),
      };
      fs.writeFileSync(localPath, JSON.stringify(merged, null, 2), 'utf8');
      console.log("[Meta Config Server] Config saved locally to:", localPath);
      res.json({ status: "success", message: "Config saved successfully" });
    } catch (error: any) {
      console.error("[Meta Config Server] Error saving:", error);
      res.status(500).json({ error: "Failed to save config", details: error.message });
    }
  });

  // Get WhatsApp Welcome Message & Ice Breakers config (Admin only)
  app.get("/api/meta/welcome-config", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    try {
      const settings = await getMetaWelcomeSettings(dbAdmin);
      const phoneId = typeof req.query.phoneNumberId === 'string' ? req.query.phoneNumberId : settings.phoneNumberId;
      const metaStatus = await getMetaConversationalAutomationStatus(phoneId);
      return res.json({ status: "ok", settings, metaStatus });
    } catch (err: any) {
      console.error("[Meta Welcome Config GET] Error:", err);
      return res.status(500).json({ error: err?.message || "Failed to load welcome config" });
    }
  });

  // Save WhatsApp Welcome Message & Ice Breakers (Admin only)
  app.post("/api/meta/welcome-config", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    try {
      const body = req.body || {};
      const syncToMeta = body.syncToMeta !== false;
      if (syncToMeta) {
        const result = await syncMetaConversationalAutomation(body, dbAdmin);
        const metaStatus = await getMetaConversationalAutomationStatus(result.phoneNumberId || result.settings.phoneNumberId);
        return res.json({ status: "ok", ...result, metaStatus });
      }
      const settings = await saveMetaWelcomeSettings(body, dbAdmin);
      const metaStatus = await getMetaConversationalAutomationStatus(settings.phoneNumberId);
      return res.json({
        status: "ok",
        settings,
        synced: false,
        syncState: "local_only",
        message: "Mipangilio ya ujumbe wa karibu imehifadhiwa kwenye mfumo.",
        metaStatus,
      });
    } catch (err: any) {
      console.error("[Meta Welcome Config POST] Error:", err);
      return res.status(500).json({ error: err?.message || "Failed to save welcome config" });
    }
  });

  // Clear Meta chat history logs (Admin only)
  app.post("/api/meta/clear-logs", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    try {
      clearHistory();
      res.json({ status: "success", message: "Logs cleared successfully" });
    } catch (error: any) {
      console.error("[Meta Clear Logs Server] Error:", error);
      res.status(500).json({ error: "Failed to clear logs", details: error.message });
    }
  });

  // List WhatsApp / Meta customers for Admin CRM (Admin only)
  app.get("/api/meta/customers", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    try {
      const channel = typeof req.query.channel === 'string' ? req.query.channel : 'all';
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const customers = await listMetaCustomersForAdmin(dbAdmin, { channel, search });
      return res.json({ status: "ok", customers });
    } catch (error: any) {
      console.error("[Meta Customers GET] Error:", error);
      return res.status(500).json({ error: error?.message || "Failed to list customers" });
    }
  });

  // Block, Unblock, or Delete a WhatsApp / Meta customer (Admin only)
  app.post("/api/meta/customers", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    try {
      const { action, channel = 'whatsapp', senderId, blocked, reason } = req.body || {};
      const cleanSenderId = String(senderId || '').trim();
      const validChannel = (channel === 'messenger' || channel === 'instagram' ? channel : 'whatsapp') as
        | 'whatsapp'
        | 'messenger'
        | 'instagram';

      if (!cleanSenderId) {
        return res.status(400).json({ error: "senderId is required" });
      }

      if (action === 'delete') {
        const result = await deleteMetaCustomerCompletely(
          { channel: validChannel, senderId: cleanSenderId },
          dbAdmin
        );
        return res.json({ status: "ok", action: "delete", ...result });
      }

      if (action === 'block' || action === 'unblock' || typeof blocked === 'boolean') {
        const nextBlocked = action === 'block' ? true : action === 'unblock' ? false : Boolean(blocked);
        const customer = await setMetaCustomerBlockedState(
          {
            channel: validChannel,
            senderId: cleanSenderId,
            blocked: nextBlocked,
            reason,
          },
          dbAdmin
        );
        return res.json({
          status: "ok",
          action: nextBlocked ? "block" : "unblock",
          customer,
        });
      }

      return res.status(400).json({ error: "Unsupported action. Use block, unblock, or delete." });
    } catch (error: any) {
      console.error("[Meta Customers POST] Error:", error);
      return res.status(500).json({ error: error?.message || "Failed to update customer" });
    }
  });

  // Visual QR Code PNG receipt / tracking image endpoint for WhatsApp & web cards
  app.get("/api/meta/receipt-qr/:entityType/:id.png", async (req, res) => {
    try {
      const entityType = req.params.entityType === 'ride' ? 'ride' : 'order';
      const cleanId = String(req.params.id || '').trim();
      if (!cleanId) return res.status(400).send("Invalid ID");
      const baseUrl = (process.env.APP_PUBLIC_URL || 'https://dereva-tz.onrender.com').replace(/\/+$/, '');
      const targetUrl =
        entityType === 'ride'
          ? `${baseUrl}/track/${encodeURIComponent(cleanId)}`
          : `${baseUrl}/verify-receipt/${encodeURIComponent(cleanId)}`;
      const pngBuffer = await generateVisualReceiptQrBuffer(targetUrl);
      if (!pngBuffer) return res.status(500).send("Failed to render QR");
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.send(pngBuffer);
    } catch (err: any) {
      return res.status(500).send(err?.message || "QR generation error");
    }
  });

  // List Live Human Support Handover Tickets (Admin only)
  app.get("/api/meta/support-tickets", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    try {
      if (!dbAdmin) return res.json({ status: "ok", tickets: [] });
      const snap = await dbAdmin.collection('support_tickets').limit(80).get();
      const tickets = (snap.docs || [])
        .map((d: any) => {
          const data = d.data() || {};
          const toMs = (v: any) =>
            typeof v === 'number'
              ? v
              : typeof v?.toMillis === 'function'
              ? v.toMillis()
              : typeof v?.seconds === 'number'
              ? v.seconds * 1000
              : Date.parse(String(v || '')) || 0;
          return {
            id: d.id,
            channel: data.channel || 'whatsapp',
            senderId: data.senderId || '',
            customerName: data.customerName || 'Mteja',
            customerPhone: data.customerPhone || '',
            status: data.status || 'open',
            lastMessage: data.lastMessage || '',
            messages: Array.isArray(data.messages) ? data.messages : [],
            createdAt: toMs(data.createdAt),
            updatedAt: toMs(data.updatedAt) || toMs(data.createdAt),
          };
        })
        .sort((a: any, b: any) => (a.status === 'open' ? -1 : 1) - (b.status === 'open' ? -1 : 1) || b.updatedAt - a.updatedAt);
      return res.json({ status: "ok", tickets });
    } catch (error: any) {
      console.error("[Meta Support Tickets GET] Error:", error);
      return res.status(500).json({ error: error?.message || "Failed to list support tickets" });
    }
  });

  // Admin reply to a Live Support Handover ticket or resolve & hand control back to Bot
  app.post("/api/meta/support-reply", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    try {
      const { ticketId, action = 'reply', message } = req.body || {};
      const cleanTicketId = String(ticketId || '').trim();
      const cleanMessage = String(message || '').trim();
      if (!cleanTicketId) return res.status(400).json({ error: "ticketId is required" });
      if (!dbAdmin) return res.status(500).json({ error: "Database unavailable" });

      const tRef = dbAdmin.collection('support_tickets').doc(cleanTicketId);
      const tSnap = await tRef.get();
      if (!tSnap.exists) return res.status(404).json({ error: "Support ticket not found" });

      const tData = tSnap.data() || {};
      const senderId = String(tData.senderId || '').trim();
      const channel = (tData.channel === 'messenger' || tData.channel === 'instagram' ? tData.channel : 'whatsapp') as
        | 'whatsapp'
        | 'messenger'
        | 'instagram';
      const prevMsgs = Array.isArray(tData.messages) ? tData.messages : [];
      const nextMsgs = [...prevMsgs];

      let sentToMeta = false;
      if (cleanMessage && senderId) {
        const outboundText =
          action === 'resolve'
            ? `👨‍💼 *Mhudumu (Papo Hapo):*\n${cleanMessage}\n\n✅ _Mazungumzo ya msaada yamefungwa — sasa boti iko tayari kukuhudumia tena! Andika *Menu*._`
            : `👨‍💼 *Mhudumu (Papo Hapo):*\n${cleanMessage}\n\n_(Jibu hapa hapa kuendelea na mhudumu, au bonyeza *Rudi kwa Boti*.)_`;
        const sendRes = await sendMetaOutboundMessage({
          channel,
          recipientId: senderId,
          text: outboundText,
        }).catch(() => ({ sent: false }));
        sentToMeta = Boolean(sendRes?.sent);
        nextMsgs.push({
          sender: 'agent',
          text: cleanMessage,
          timestamp: new Date().toISOString(),
        });
      } else if (action === 'resolve' && senderId) {
        const sendRes = await sendMetaOutboundMessage({
          channel,
          recipientId: senderId,
          text: `✅ *Suala lako limetatuliwa!* Umerudishwa kwa *Papo Hapo Bot* 🤖. Andika *Menu* muda wowote kuchagua huduma zetu.`,
        }).catch(() => ({ sent: false }));
        sentToMeta = Boolean(sendRes?.sent);
      }

      const nextStatus = action === 'resolve' ? 'resolved' : 'open';
      await tRef.set(
        {
          status: nextStatus,
          messages: nextMsgs.slice(-40),
          ...(cleanMessage ? { lastMessage: `Admin: ${cleanMessage}` } : {}),
          ...(action === 'resolve' ? { resolvedBy: 'admin', resolvedAt: new Date() } : {}),
          updatedAt: new Date(),
        },
        { merge: true }
      );

      if (action === 'resolve' && senderId) {
        await clearMetaHumanHandoverState(senderId, channel, dbAdmin).catch(() => {});
      }

      return res.json({ status: "ok", ticketId: cleanTicketId, ticketStatus: nextStatus, sentToMeta });
    } catch (error: any) {
      console.error("[Meta Support Reply POST] Error:", error);
      return res.status(500).json({ error: error?.message || "Failed to send support reply" });
    }
  });

  // Real Opt-In Promo Broadcast Sender (Admin only)
  app.post("/api/meta/broadcast-promo", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    try {
      const { message, audience = 'all', couponCode, channel = 'whatsapp', dryRun = false } = req.body || {};
      const cleanMessage = String(message || '').trim();
      if (!cleanMessage) {
        return res.status(400).json({ error: "Broadcast message is required" });
      }
      const validChannel = (channel === 'messenger' || channel === 'instagram' ? channel : 'whatsapp') as
        | 'whatsapp'
        | 'messenger'
        | 'instagram';
      const validAudience = (
        ['all', 'customers', 'drivers', 'vendors'].includes(String(audience)) ? audience : 'all'
      ) as 'all' | 'customers' | 'drivers' | 'vendors';

      const result = await sendWhatsAppPromoBroadcast(dbAdmin, sendMetaOutboundMessage, {
        message: cleanMessage,
        audience: validAudience,
        couponCode: couponCode ? String(couponCode).trim().toUpperCase() : undefined,
        channel: validChannel,
        dryRun: Boolean(dryRun),
      });
      return res.json({ status: "ok", ...result });
    } catch (error: any) {
      console.error("[Meta Broadcast Promo POST] Error:", error);
      return res.status(500).json({ error: error?.message || "Failed to send promo broadcast" });
    }
  });

  // In-Ride Safety SOS Alerts Desk (Admin only)
  app.get("/api/meta/sos-alerts", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    try {
      const alerts = await listSosAlerts(dbAdmin);
      return res.json({ status: "ok", alerts });
    } catch (error: any) {
      console.error("[Meta SOS Alerts GET] Error:", error);
      return res.status(500).json({ error: error?.message || "Failed to load SOS alerts" });
    }
  });

  app.post("/api/meta/sos-alerts/:id/resolve", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    try {
      const alertId = String(req.params.id || '').trim();
      const note = req.body?.note ? String(req.body.note).trim() : undefined;
      if (!alertId) return res.status(400).json({ error: "Alert ID is required" });
      const result = await resolveSosAlert(dbAdmin, alertId, sendMetaOutboundMessage, note);
      if (!result.resolved) return res.status(404).json({ error: "SOS alert not found" });
      return res.json({ status: "ok", ...result });
    } catch (error: any) {
      console.error("[Meta SOS Alert Resolve POST] Error:", error);
      return res.status(500).json({ error: error?.message || "Failed to resolve SOS alert" });
    }
  });

  // Abandoned Cart & Unfinished Booking Recovery Runner (Admin only)
  app.post("/api/meta/abandoned-recovery/run", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    try {
      const { minIdleMs, maxIdleMs, dryRun = false } = req.body || {};
      const result = await processAbandonedSessionsRecovery(dbAdmin, sendMetaOutboundMessage, {
        ...(minIdleMs !== undefined ? { minIdleMs: Number(minIdleMs) } : {}),
        ...(maxIdleMs !== undefined ? { maxIdleMs: Number(maxIdleMs) } : {}),
        dryRun: Boolean(dryRun),
      });
      return res.json({ status: "ok", ...result });
    } catch (error: any) {
      console.error("[Meta Abandoned Recovery POST] Error:", error);
      return res.status(500).json({ error: error?.message || "Failed to run abandoned recovery" });
    }
  });

  // Meta Approved Template Fallback Config (Admin only)
  app.get("/api/meta/template-config", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    try {
      const settings = await getMetaTemplateSettings(dbAdmin);
      return res.json({ status: "ok", settings });
    } catch (error: any) {
      return res.status(500).json({ error: error?.message || "Failed to load Meta template settings" });
    }
  });

  app.post("/api/meta/template-config", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    try {
      const settings = await saveMetaTemplateSettings(req.body || {}, dbAdmin);
      return res.json({ status: "ok", settings });
    } catch (error: any) {
      return res.status(500).json({ error: error?.message || "Failed to save Meta template settings" });
    }
  });

  // Meta WhatsApp Flows Encrypted Data Exchange Endpoint (v3.0 Data Channel)
  app.post("/api/meta/flows/data", async (req: any, res) => {
    try {
      const sig = String(req.headers["x-hub-signature-256"] || "");
      const appSecret = String(process.env.META_APP_SECRET || "").trim();
      if (appSecret && !verifyMetaXHubSignature(req.rawBody, sig, appSecret)) {
        return res.status(432).json({ error: "Invalid X-Hub-Signature-256" });
      }
      const result = await handleWhatsAppFlowDataExchange(dbAdmin, req.body || {});
      if (result.encryptedText) {
        return res.status(result.statusCode || 200).type("text/plain").send(result.encryptedText);
      }
      return res.status(result.statusCode || 200).json(result.json || { data: { status: "active" } });
    } catch (error: any) {
      console.error("[Meta Flows Data Exchange] Error:", error);
      return res.status(500).json({ error: error?.message || "Flows data exchange failed" });
    }
  });

  // WhatsApp Flows Config & Official Meta Flow JSON v6.0 Export (Admin only)
  app.get("/api/meta/flows/config", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    try {
      const config = await getWhatsAppFlowsConfig(dbAdmin);
      const dataEndpointUri = `${getPublicAppBaseUrl()}/api/meta/flows/data`;
      return res.json({
        status: "ok",
        config,
        dataEndpointUri,
        schemas: {
          hub: buildPapoHapoSuperHubFlowJson(dataEndpointUri),
          papopay: buildPapoPayWalletFlowJson(dataEndpointUri),
          ride: buildPapoRideFlowJson(dataEndpointUri),
          food: buildPapoFoodFlowJson(dataEndpointUri),
          checkout: buildPaymentLinkCheckoutFlowJson(dataEndpointUri),
        },
      });
    } catch (error: any) {
      return res.status(500).json({ error: error?.message || "Failed to load WhatsApp Flows config" });
    }
  });

  app.post("/api/meta/flows/config", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    try {
      const config = await saveWhatsAppFlowsConfig(req.body || {}, dbAdmin);
      return res.json({ status: "ok", config });
    } catch (error: any) {
      return res.status(500).json({ error: error?.message || "Failed to save WhatsApp Flows config" });
    }
  });

  app.post("/api/meta/flows/publish", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    try {
      const rawKey = String(req.body?.flowKey || "hub").trim().toLowerCase();
      const flowKey: "hub" | "papopay" | "checkout" | "ride" | "food" =
        rawKey === "papopay" || rawKey === "checkout" || rawKey === "ride" || rawKey === "food"
          ? rawKey
          : "hub";
      const result = await publishWhatsAppFlowToMeta({
        flowKey,
        wabaId: req.body?.wabaId,
        accessToken: req.body?.accessToken,
        dataEndpointUri: req.body?.dataEndpointUri,
        publish: req.body?.publish !== false,
        dbAdmin,
      });
      if (!result.ok) {
        return res.status(400).json({ status: "error", ...result });
      }
      return res.json({ status: "ok", ...result });
    } catch (error: any) {
      return res.status(500).json({ error: error?.message || "Failed to publish WhatsApp Flow to Meta" });
    }
  });

  // Resilient helper to call Gemini generateContent with retries and fallback models
  async function generateContentWithRetry(client: any, params: any, maxRetries = 2) {
    let attempt = 0;
    let delay = 1000;
    const modelsToTry = [params.model, "gemini-4-hydrogen", "gemini-2.5-flash", "gemini-3.5-flash-lite"];
    const models = Array.from(new Set(modelsToTry.filter(Boolean)));

    for (const model of models) {
      for (attempt = 0; attempt < maxRetries; attempt++) {
        try {
          console.log(`[Gemini API] Calling model ${model}, attempt ${attempt + 1}...`);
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
            console.warn(`[Gemini API] Model ${model} failed with ${isQuotaExceeded ? 'Quota Exceeded (429)' : 'Unavailable (503)'}: ${message}. Switching to next fallback model immediately...`);
            break; // Break the retry loop for this model, proceed to the next model in the outer loop
          }

          const isTransient = status === 500 || status === 502 || status === 504 || message.includes("502") || message.includes("504") || message.includes("timeout");
          if (isTransient && attempt < maxRetries - 1) {
            console.warn(`[Gemini API] Transient error (status: ${status}) on model ${model}: ${message}. Retrying in ${delay}ms...`);
            await new Promise(resolve => setTimeout(resolve, delay));
            delay *= 1.5;
          } else {
            console.error(`[Gemini API] Error or out of retries for model ${model}: ${message}`);
            break; // Break current retry loop to try the next fallback model
          }
        }
      }
    }
    throw new Error("Gemini API failed on all models and retries. Please try again later.");
  }

  // AI Copilot Flow Generator (Admin only)
  app.post("/api/meta/generate-flow", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    const { prompt } = req.body;
    if (!prompt) {
      return res.status(400).json({ error: "Prompt is required to generate workflow." });
    }

    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ error: "GEMINI_API_KEY environment variable is not set." });
      }

      const { GoogleGenAI } = await import("@google/genai");
      const client = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
      });

      const systemInstruction = `You are an expert conversational flowchart engineer. Generate a list of interconnected nodes representing a WhatsApp/Messenger/Instagram Chatbot automation flow based on the user's request.
The request is: "${prompt}"

Return ONLY a valid JSON array of nodes. Do not wrap it in \`\`\`json markdown blocks, and do not add any explanation or greeting.

Supported node types are:
1. "start" - The beginning of the flow. Should have a single starting node with id "n_start" and nextNodeId pointing to the first interactive node.
2. "message" - Sends a text message. Properties in "data": "label", "text" (Swahili/English friendly text), and "nextNodeId" (optional).
3. "question" - Asks the user a question and captures their text input into a variable. Properties in "data": "label", "text", "variableName" (the name of the variable to store the response, e.g. "pickup", "destination", "quantity", "food_name"), and "nextNodeId".
4. "ai_decision" - Real-time NLP classifier using keywords or AI. Properties in "data": "label", "nextNodeId" (default path), and "intentMappings" (an array of objects, e.g. { keywords: "taxi, gari, safari", nextNodeId: "n_taxi_welcome" }).
5. "payment" - Request/process mobile payment. Properties in "data": "label", "paymentAmount" (number), "nextNodeId".
6. "create_order" - Creates a database record for Papo Hapo Super App. Properties in "data": "label", "serviceType" (one of "taxi", "food", "parcel", "salon", "bus"), "nextNodeId".
7. "end" - Goodbye or summary screen. Properties in "data": "label", "text". "nextNodeId" should be empty/null or omitted for "end" nodes.

Every node must have:
- "id": a unique string (e.g. "n_start", "n_welcome", "n_ask_location", "n_create_ride", "n_end")
- "type": one of the types above
- "position": an object with x and y coordinates (e.g. { x: 100, y: 150 }) arranged horizontally/vertically in a clean 2D layout (spacing nodes approx 200px apart so they don't overlap)
- "data": the object containing specific keys for that node type.

Arrange the nodes in a complete, highly realistic, logical flow to satisfy the user's intent. Ensure all path linkages (nextNodeId/intentMappings) refer to valid node ids in the same array! Keep language professional and in Swahili combined with easy English accents as typical of Dar es Salaam (e.g., "Karibu Papo Hapo", "Tafadhali chagua...").`;

      const response = await generateContentWithRetry(client, {
        model: "gemini-3.5-flash",
        contents: systemInstruction,
      });

      let responseText = response.text || "[]";
      if (responseText.includes("```")) {
        responseText = responseText.replace(/```json/g, "").replace(/```/g, "").trim();
      }

      const nodes = JSON.parse(responseText);
      res.json({ nodes, status: "success" });
    } catch (err: any) {
      console.error("[Flow Generator Error]", err);
      res.status(500).json({ error: "Failed to generate workflow nodes via AI: " + err.message });
    }
  });

  // AI Website Builder & Canvas Architect Copilot (Vendor/Admin only)
  app.post("/api/website-builder/ai-assist", async (req, res) => {
    const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, ["vendor", "admin"]);
    if (!roleCheck.ok) {
      return res.status(roleCheck.status || 401).json({ error: roleCheck.error || "Unauthorized" });
    }
    const { prompt, currentWidgets, channel, action } = req.body;
    if (!prompt) {
      return res.status(400).json({ error: "Prompt is required." });
    }

    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ error: "GEMINI_API_KEY environment variable is not configured." });
      }

      const { GoogleGenAI } = await import("@google/genai");
      const client = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
      });

      const systemInstruction = `You are the Lead Website & E-commerce Layout Architect for "Papo Hapo Super App" Website Builder.
The administrator wants assistance building or modifying the drag-and-drop website layout.
Active Channel/Theme: "${channel || 'Grocery'}"
Administrator Prompt: "${prompt}"
Action requested: "${action || 'generate'}"
Existing widgets count: ${(currentWidgets || []).length}

Output valid JSON matching this schema:
{
  "reply": "Conversational friendly Swahili & English response explaining what layout was crafted and actionable e-commerce conversion advice",
  "recommendations": ["Tip 1", "Tip 2", "Tip 3"],
  "widgets": [
    {
      "id": "widget_unique_id",
      "order": 1,
      "type": "PRODUCT",
      "title": "Widget Title",
      "subtitle": "Subtitle description",
      "showTitleInApp": true,
      "active": true,
      "displayStyle": "grid",
      "contentSource": "featured",
      "selectedItemIds": ["item-1", "item-2"],
      "deviceTarget": "all",
      "mobileVisible": true,
      "desktopVisible": true,
      "mobileItemsPerRow": 2,
      "desktopItemsPerRow": 6,
      "rowsCount": 2,
      "autoScrollAnimation": false,
      "customBackgroundEnabled": false,
      "backgroundType": "solid",
      "backgroundColor": "#f8fafc",
      "showViewAllButton": true,
      "tagLabel": "PRODUCT",
      "tagLayout": "Grid"
    }
  ]
}

Allowed types: "PRODUCT", "CATEGORY", "BRAND", "MEDIA_BANNER", "STORE".
Allowed displayStyle: "grid", "horizontal", "item_list", "circle", "card_grid", "tabs_products", "banner", "u_shape_grid".
Allowed mobileItemsPerRow: 1, 2, or 3.
Allowed desktopItemsPerRow: 2, 3, 4, 5, 6, or 7.

Ensure the widget layout is modern, clean, responsive, and specifically tailored to the user's prompt (e.g. Ramadan Kareem specials, Electronics flash sale, Pharmacy wellness, Fresh groceries, etc.).
Return ONLY pure JSON without markdown code fences.`;

      const response = await generateContentWithRetry(client, {
        model: "gemini-3.5-flash",
        contents: systemInstruction,
      });

      let responseText = response.text || "{}";
      if (responseText.includes("```")) {
        responseText = responseText.replace(/```json/g, "").replace(/```/g, "").trim();
      }

      const result = JSON.parse(responseText);
      res.json({ status: "success", ...result });
    } catch (err: any) {
      console.error("[Website Builder AI Error]", err);
      res.status(500).json({ error: "Failed to process AI layout: " + err.message });
    }
  });

  // AI Sales & Operations Insights Endpoint (Vendor/Admin only)
  app.post("/api/ai/sales-insights", async (req, res) => {
    const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, ["vendor", "admin"]);
    if (!roleCheck.ok) {
      return res.status(roleCheck.status || 401).json({ error: roleCheck.error || "Unauthorized" });
    }
    const { vendorName, category, products, orders, expenses, customQuestion } = req.body;

    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ error: "GEMINI_API_KEY environment variable is not configured." });
      }

      const { GoogleGenAI } = await import("@google/genai");
      const client = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
      });

      // Prepare condensed summary for AI
      const productsSummary = (products || []).slice(0, 30).map((p: any) => ({
        name: p.name,
        price: p.price,
        cost: p.costPrice || p.cost || Math.round((p.price || 1000) * 0.45),
        category: p.category || 'general',
        inStock: p.inStock !== false,
        stock: p.stock ?? 20,
        departureTime: p.departureTime,
        origin: p.origin,
        destination: p.destination
      }));

      const ordersSummary = (orders || []).slice(0, 50).map((o: any) => ({
        total: o.totalAmount,
        items: (o.items || []).map((i: any) => ({ name: i.name || i.productName, qty: i.quantity || 1 })),
        status: o.status,
        date: o.createdAt?.seconds ? new Date(o.createdAt.seconds * 1000).toISOString() : (o.createdAt || 'recent'),
        selectedSeats: o.selectedSeats,
        busRoute: o.busRoute
      }));

      const catStr = (category || '').toLowerCase();
      const nameStr = (vendorName || '').toLowerCase();
      const isBus = catStr === 'bus_ticket' || catStr.includes('bus') || nameStr.includes('bus') || nameStr.includes('coach') || nameStr.includes('safari') || nameStr.includes('trans');
      const isHotel = catStr === 'hotel' || catStr.includes('stay') || catStr.includes('lodge') || nameStr.includes('hotel') || nameStr.includes('lodge');
      const isPharmacy = catStr === 'pharmacy' || catStr.includes('pharma') || catStr.includes('dawa') || nameStr.includes('pharmacy') || nameStr.includes('dawa');
      const isSalon = catStr === 'salon' || catStr.includes('style') || nameStr.includes('salon') || nameStr.includes('kinyozi');
      const isCarRental = catStr === 'car_rental' || nameStr.includes('rental') || nameStr.includes('rent a car');
      const isGrocery = catStr === 'grocery' || catStr.includes('mart') || catStr.includes('soko') || nameStr.includes('mart');
      const isRestaurant = catStr === 'restaurant' || catStr.includes('food') || catStr.includes('chakula') || nameStr.includes('restaurant') || nameStr.includes('cafe') || nameStr.includes('kitchen') || (!isBus && !isHotel && !isPharmacy && !isSalon && !isCarRental && !isGrocery);

      let systemRole = "";
      let itemTypeLabel = "Bidhaa / Huduma";
      let cogsDescription = "Gharama za uendeshaji (COGS)";
      let forecastExample = "Bidhaa au rasilimali inayohitaji kuongezwa";
      let peakHoursExample = "Muda wa foleni kubwa au safari nyingi";
      let profitTipContext = "Ushauri wa kupunguza gharama na kuongeza mapato";

      if (isBus) {
        systemRole = `You are an elite Bus Fleet & Intercity Transit Operations Consultant and Revenue Management AI Analyst for "PapoBus" in East Africa (Tanzania, Kenya, Uganda).
You specialize in bus ticketing, passenger seat occupancy (load factor), route profitability (e.g. Dar es Salaam, Arusha, Dodoma, Mwanza, Mbeya, Morogoro), bus departure schedules, diesel fuel efficiency, and fleet operational costs.
CRITICAL: Do NOT give restaurant or food advice. Treat all products as bus routes/trips, and orders as passenger ticket bookings.`;
        itemTypeLabel = "Njia ya Basi / Tiketi (Bus Route)";
        cogsDescription = "Gharama za mafuta ya dizeli, madereva, posho za wafanyakazi na vituo vya mabasi";
        forecastExample = "Idadi ya viti vya ziada au basi la nyongeza kwenye njia maarufu";
        peakHoursExample = "Masaa ya kuondoka asubuhi na siku za wiki zenye abiria wengi (Ijumaa, Jumapili na msimu wa sikukuu)";
        profitTipContext = "Ushauri wa viwango vya nauli (VIP vs Standard), kuongeza viti vilivyolipiwa (load factor), na kudhibiti mafuta";
      } else if (isHotel) {
        systemRole = `You are a world-class Hospitality & Hotel Operations Consultant for "PapoStay" in East Africa.
You specialize in room booking management, occupancy rate optimization, RevPAR, guest satisfaction, housekeeping, and accommodation pricing.
CRITICAL: Treat products as hotel room types (Single, Double, VIP Suites) and orders as room reservations.`;
        itemTypeLabel = "Aina ya Chumba (Room Type)";
        cogsDescription = "Gharama za umeme, usafi wa vyumba, sabuni, mashuka na huduma za wageni";
        forecastExample = "Vyumba vinavyotakiwa kuwa tayari kwa wageni wa wikendi";
        peakHoursExample = "Masaa ya Check-in/Check-out na vipindi vya wageni wengi";
        profitTipContext = "Ushauri wa bei za vyumba kulingana na misimu ya utalii au mikutano";
      } else if (isPharmacy) {
        systemRole = `You are a certified Clinical Pharmacist & Pharmacy Retail Consultant for "PapoPharmacy" in East Africa.
You specialize in essential medicines, prescription dispensation (Rx), OTC medications, expiry monitoring, and clinical inventory management.
CRITICAL: Treat products as medications and pharmaceutical products, NOT restaurant food.`;
        itemTypeLabel = "Dawa / Bidhaa ya Afya (Medication)";
        cogsDescription = "Gharama za kuagiza dawa kutoka kwa wasambazaji (Wholesalers & MSD)";
        forecastExample = "Dawa muhimu zinazotakiwa kuagizwa kabla hazijaisha stoo";
        peakHoursExample = "Muda wa maagizo mengi ya wagonjwa (asubuhi na jioni)";
        profitTipContext = "Ushauri wa ununuzi wa jumla na kuzuia dawa kuisha muda wake (expiry)";
      } else if (isSalon) {
        systemRole = `You are an expert Salon & Beauty Studio Business Consultant for "PapoStyle" in East Africa.
You specialize in hair styling, barbering, beauty treatments, stylist appointment scheduling, and cosmetic retail.
CRITICAL: Treat products as salon services/beauty products and orders as client appointments.`;
        itemTypeLabel = "Huduma ya Saluni / Urembo";
        cogsDescription = "Gharama za bidhaa za urembo, mafuta, dawa za nywele na vifaa";
        forecastExample = "Nafasi za wateja na bidhaa za saluni";
        peakHoursExample = "Muda wa wateja wengi wa kinyozi na nywele (Ijumaa jioni na Jumamosi)";
        profitTipContext = "Ushauri wa ratiba za wateja na ofa za pamoja za huduma";
      } else if (isCarRental) {
        systemRole = `You are a Fleet Rental & Automotive Operations Consultant for "PapoRent" in East Africa.
You specialize in vehicle rental utilization, fleet servicing, car booking schedules, and rental pricing.`;
        itemTypeLabel = "Gari la Kukodi (Rental Vehicle)";
        cogsDescription = "Gharama za bima, matengenezo ya magari na ufuatiliaji wa GPS";
        forecastExample = "Magari yanayohitaji matengenezo au maandalizi ya safari";
        peakHoursExample = "Vipindi vya safari za wikendi, mikutano na uwanja wa ndege";
        profitTipContext = "Ushauri wa viwango vya kodi kwa siku na ulinzi wa vyombo vya usafiri";
      } else if (isGrocery) {
        systemRole = `You are a Supermarket & Fresh Produce Retail Consultant for "PapoMart" in East Africa.
You specialize in grocery sales, fast-moving consumer goods (FMCG), fresh produce turnover, shelf management, and retail shrinkage reduction.`;
        itemTypeLabel = "Bidhaa ya Sokoni / Grocery Item";
        cogsDescription = "Gharama za ununuzi wa bidhaa sokoni au kwa mawakala";
        forecastExample = "Bidhaa zinazotakiwa kuagizwa sokoni kabla ya wikendi";
        peakHoursExample = "Masaa ya ununuzi wa jioni ya familia na siku za sokoni";
        profitTipContext = "Ushauri wa kuzuia kuharibika kwa vyakula vibichi na ofa za bidhaa za haraka";
      } else {
        systemRole = `You are an Executive Chef & Restaurant Business Consultant for "PapoFood" in East Africa (Tanzania, Kenya, Uganda).
You specialize in dining floor management, menu engineering, kitchen food costs (COGS), recipes, portioning, and culinary inventory.`;
        itemTypeLabel = "Chakula / Kinywaji (Dish / Beverage)";
        cogsDescription = "Gharama ya viungo vya jikoni (nyama, mchele, mafuta, mboga)";
        forecastExample = "Viungo vya chakula vinavyohitajika kuagizwa sokoni";
        peakHoursExample = "Masaa ya mchana (Lunch: 12:30 PM - 2:30 PM) na jioni (Dinner: 7:00 PM - 10:00 PM)";
        profitTipContext = "Ushauri wa ununuzi wa viungo na kuzuia upotevu wa jikoni";
      }

      const prompt = `${systemRole}
Analyze the business performance and provide high-value, actionable insights and inventory forecasts.

Business: "${vendorName || 'Biashara'}" (${category || (isBus ? 'bus_ticket' : 'biashara')})
Offerings / Inventory Sample: ${JSON.stringify(productsSummary)}
Recent Bookings / Orders Sample: ${JSON.stringify(ordersSummary)}
Expenses Sample: ${JSON.stringify((expenses || []).slice(0, 10))}
${customQuestion ? `Specific Question from Business Owner: "${customQuestion}"` : ''}

Provide your response in JSON format matching this schema:
{
  "executiveSummary": "Concise overview in fluent, encouraging Swahili with key English business terms directly addressing this specific business type (${isBus ? 'Mabasi & Tiketi' : isHotel ? 'Hoteli & Vyumba' : isPharmacy ? 'Dawa & Afya' : isRestaurant ? 'Mgahawa & Chakula' : 'Biashara ya Rejareja'}, approx 2-3 sentences)",
  "salesHealthScore": 88, // integer 0-100
  "topPerformers": [
    { "name": "${itemTypeLabel} Name", "salesCount": 14, "revenue": 140000, "insight": "High demand, strong profit contribution" }
  ],
  "slowMovers": [
    { "name": "${itemTypeLabel} Name", "suggestion": "Actionable suggestion tailored to this business type" }
  ],
  "cogsAndProfitAnalysis": {
    "estimatedRevenue": 850000,
    "estimatedCogs": 380000,
    "grossProfitMarginPercent": 55.3,
    "profitAdvice": "${profitTipContext}"
  },
  "inventoryForecast": [
    {
      "ingredientOrItem": "${forecastExample}",
      "action": "increase_stock", // "increase_stock" | "reduce_stock" | "maintain"
      "quantityRecommendation": "Specific recommendation in Swahili",
      "reasoning": "Clear business reasoning based on sales pattern"
    }
  ],
  "peakHoursAdvice": "${peakHoursExample}",
  "marketingActionTips": [
    "Tip 1: Practical recommendation in Swahili for this specific business",
    "Tip 2: Practical recommendation in Swahili for this specific business",
    "Tip 3: Practical recommendation in Swahili for this specific business"
  ],
  "generatedAt": "${new Date().toISOString()}"
}

Return ONLY clean valid JSON. Do not include markdown code block syntax.`;

      const response = await generateContentWithRetry(client, {
        model: "gemini-3.7-flash",
        contents: prompt
      });

      let responseText = response.text || "{}";
      if (responseText.includes("```")) {
        responseText = responseText.replace(/```json/g, "").replace(/```/g, "").trim();
      }

      const report = JSON.parse(responseText);
      res.json({ report, status: "success" });
    } catch (err: any) {
      console.error("[AI Sales Insights Error]", err);
      res.status(500).json({ error: "Failed to generate AI insights: " + err.message });
    }
  });

  // Twilio SMS Simulation endpoint for Admin testing only
  app.post("/api/twilio/simulate", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    const { phone, message } = req.body;
    if (!phone || !message) {
      return res.status(400).json({ error: "phone and message parameters are required" });
    }

    try {
      const reply = await handleSMSInput(phone, message, dbAdmin);
      res.json({ reply });
    } catch (error: any) {
      console.error("[Twilio Simulator] Failed to process:", error);
      res.status(500).json({ error: "Failed to simulate SMS response", details: error.message });
    }
  });

  // Unified Payment Gateway Status (Admin only - contains callback telemetry)
  app.get("/api/payments/status", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ error: adminAuth.error });
    }
    try {
      const mongikeConfigured = isMongikeLiveConfigured();
      const dalipayCfg = getDaliPayConfig();
      const activeProvider = dalipayCfg.configured
        ? "dalipay"
        : mongikeConfigured
        ? "mongike"
        : "sandbox";
      let recentCallbacks: any[] = [];
      if (dbAdmin) {
        try {
          const snap = await dbAdmin.collection("payment_callbacks").limit(15).get();
          recentCallbacks = (snap.docs || [])
            .map((d: any) => ({ id: d.id, ...(d.data() || {}) }))
            .sort((a: any, b: any) => {
              const ta = Date.parse(String(a.updated_at || 0)) || 0;
              const tb = Date.parse(String(b.updated_at || 0)) || 0;
              return tb - ta;
            })
            .slice(0, 8);
        } catch {}
      }
      return res.json({
        provider: activeProvider,
        configured: dalipayCfg.configured || mongikeConfigured,
        mode: dalipayCfg.configured
          ? dalipayCfg.mode === "test"
            ? "sandbox"
            : "live"
          : mongikeConfigured
          ? "live"
          : "sandbox",
        endpoint: dalipayCfg.configured
          ? `${dalipayCfg.baseUrl}${dalipayCfg.collectionsPath}`
          : MONGIKE_TANZANIA_MOMO_ENDPOINT,
        webhookPath: dalipayCfg.configured ? "/webhooks/gateway" : "/api/payments/webhook",
        gatewayWebhookPath: "/webhooks/gateway",
        gatewayWebhookUrl: getPublicWebhookCallbackUrl(),
        lipaNamba: PAPO_LIPA_NAMBA,
        dalipay: {
          configured: dalipayCfg.configured,
          mode: dalipayCfg.mode,
          hasCallbackSecret: dalipayCfg.hasCallbackSecret,
          collectionsEndpoint: `${dalipayCfg.baseUrl}${dalipayCfg.collectionsPath}`,
          disbursementsEndpoint: `${dalipayCfg.baseUrl}${dalipayCfg.disbursementsPath}`,
        },
        mongike: {
          configured: mongikeConfigured,
          mode: mongikeConfigured ? "live" : "sandbox",
        },
        recentCallbacks,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || "Failed to read gateway status" });
    }
  });

  const maskBiometricOwnerHint = (name?: string, phone?: string): string => {
    const cleanName = String(name || "").trim();
    const maskedName = cleanName
      ? `${cleanName.slice(0, 1)}${"*".repeat(Math.min(4, Math.max(2, cleanName.length - 1)))}`
      : "Mteja";
    const normDigits = String(phone || "").replace(/\D/g, "");
    const digits =
      normDigits.startsWith("255") && normDigits.length >= 12
        ? `0${normDigits.slice(-9)}`
        : normDigits.length === 9 && /^[67]/.test(normDigits)
        ? `0${normDigits}`
        : normDigits;
    const maskedPhone =
      digits.length >= 6 ? `${digits.slice(0, 4)}***${digits.slice(-2)}` : digits ? `***${digits.slice(-2)}` : "";
    return maskedPhone ? `${maskedName} (${maskedPhone})` : maskedName;
  };

  // Pre-registration Duplicate Face / Palm Check (Rate-limited, never exposes full PII)
  app.post("/api/auth/check-biometric-duplicate", async (req, res) => {
    try {
      const body = req.body || {};
      const mode: "face" | "palm" = body.mode === "palm" ? "palm" : "face";
      const clientIp =
        String(req.headers["x-forwarded-for"] || req.ip || "signup")
          .split(",")[0]
          .trim() || "signup";

      if (mode === "palm") {
        const result = await verifyPalmProbeServer(dbAdmin, {
          descriptor: body.descriptor,
          handedness:
            body.handedness === "Left" || body.handedness === "Right" || body.handedness === "Any"
              ? body.handedness
              : undefined,
          excludeUid: typeof body.excludeUid === "string" ? body.excludeUid : undefined,
          excludePhone: typeof body.excludePhone === "string" ? body.excludePhone : undefined,
          terminalId: `signup_dup_palm_${clientIp}`,
          purpose: "signup_duplicate_check",
          maxDistance: KIZINGITI_KIGANJA,
        });
        if (result.statusCode === 429) {
          return res.status(429).json({ ok: false, biometricExists: false, error: result.reason });
        }
        if (result.statusCode === 400) {
          return res.status(400).json({ ok: false, biometricExists: false, error: result.reason });
        }
        const matched = Boolean(result.matched && result.customer);
        return res.json({
          ok: true,
          mode: "palm",
          biometricExists: matched,
          checkedCount: Number(result.checkedCount ?? 0),
          closestDistance: typeof result.distance === "number" ? result.distance : null,
          threshold: KIZINGITI_KIGANJA,
          confidencePct: matched ? result.confidencePct : 0,
          maskedHint: matched ? maskBiometricOwnerHint(result.customer?.name, result.customer?.phone) : "",
          message: matched
            ? "Kiganja hiki tayari kimesajiliwa kwenye akaunti nyingine ya PapoPay! Tafadhali ingia (Login) au tumia akaunti yako iliyopo."
            : "",
        });
      }

      const result = await verifyFaceProbeServer(dbAdmin, {
        descriptor: body.descriptor,
        alternateDescriptor: body.alternateDescriptor,
        excludeUid: typeof body.excludeUid === "string" ? body.excludeUid : undefined,
        excludePhone: typeof body.excludePhone === "string" ? body.excludePhone : undefined,
        terminalId: `signup_dup_face_${clientIp}`,
        purpose: "signup_duplicate_check",
        maxDistance: KIZINGITI_USO,
      });
      if (result.statusCode === 429) {
        return res.status(429).json({ ok: false, biometricExists: false, error: result.reason });
      }
      if (result.statusCode === 400) {
        return res.status(400).json({ ok: false, biometricExists: false, error: result.reason });
      }
      const matched = Boolean(result.matched && result.customer);
      return res.json({
        ok: true,
        mode: "face",
        biometricExists: matched,
        checkedCount: Number(result.checkedCount ?? 0),
        closestDistance: typeof result.distance === "number" ? result.distance : null,
        threshold: KIZINGITI_USO,
        confidencePct: matched ? result.confidencePct : 0,
        maskedHint: matched ? maskBiometricOwnerHint(result.customer?.name, result.customer?.phone) : "",
        message: matched
          ? "Uso huu tayari umesajiliwa kwenye akaunti nyingine ya PapoPay! Tafadhali ingia (Login) badala ya kufungua akaunti mpya."
          : "",
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        biometricExists: false,
        error: err?.message || "Imeshindwa kukagua bayometriki.",
      });
    }
  });

  // Pre-registration Uniqueness Check (1 Phone = 1 Account, Unique NIDA, Unique Face/Palm; Duplicate Full Names ARE allowed)
  app.post("/api/auth/check-registration", async (req, res) => {
    try {
      const body = req.body || {};
      const rawPhone = String(body.phone || "").trim();
      const rawNida = String(body.nidaNumber || "").trim();
      const excludeUid = typeof body.excludeUid === "string" ? body.excludeUid.trim() : undefined;
      const clientIp =
        String(req.headers["x-forwarded-for"] || req.ip || "signup")
          .split(",")[0]
          .trim() || "signup";

      const avail = await checkPhoneAndNidaAvailableServer(dbAdmin, {
        phone: rawPhone,
        nidaNumber: rawNida,
        excludeUid,
      });

      if (!avail.ok) {
        return res.status(400).json({
          ok: false,
          invalidReason: avail.invalidReason,
          phoneExists: false,
          nidaExists: false,
          biometricExists: false,
          error: avail.message,
          message: avail.message,
        });
      }

      const { phoneExists, nidaExists, hasBiometric, canonicalPhone, cleanNida } = avail;
      let biometricExists = false;
      let biometricMode: "face" | "palm" | null = null;
      let biometricMessage = "";
      let maskedHint = "";

      // Only check biometrics if phone & NIDA are both free
      if (!phoneExists && !nidaExists) {
        if (Array.isArray(body.faceDescriptor) && body.faceDescriptor.length === 128) {
          const faceRes = await verifyFaceProbeServer(dbAdmin, {
            descriptor: body.faceDescriptor,
            alternateDescriptor: body.alternateFaceDescriptor,
            excludeUid,
            excludePhone: canonicalPhone || (typeof body.excludePhone === "string" ? body.excludePhone : undefined),
            terminalId: `signup_reg_face_${clientIp}`,
            purpose: "signup_duplicate_check",
            maxDistance: KIZINGITI_USO,
          }).catch(() => null);
          if (faceRes?.matched && faceRes.customer) {
            biometricExists = true;
            biometricMode = "face";
            maskedHint = maskBiometricOwnerHint(faceRes.customer.name, faceRes.customer.phone);
            biometricMessage =
              "Uso huu tayari umesajiliwa kwenye akaunti nyingine ya PapoPay! Tafadhali ingia (Login) kwenye akaunti yako.";
          }
        }
        if (!biometricExists && Array.isArray(body.palmDescriptor) && body.palmDescriptor.length === 96) {
          const palmRes = await verifyPalmProbeServer(dbAdmin, {
            descriptor: body.palmDescriptor,
            handedness:
              body.palmHandedness === "Left" || body.palmHandedness === "Right" || body.palmHandedness === "Any"
                ? body.palmHandedness
                : undefined,
            excludeUid,
            excludePhone: canonicalPhone || (typeof body.excludePhone === "string" ? body.excludePhone : undefined),
            terminalId: `signup_reg_palm_${clientIp}`,
            purpose: "signup_duplicate_check",
            maxDistance: KIZINGITI_KIGANJA,
          }).catch(() => null);
          if (palmRes?.matched && palmRes.customer) {
            biometricExists = true;
            biometricMode = "palm";
            maskedHint = maskBiometricOwnerHint(palmRes.customer.name, palmRes.customer.phone);
            biometricMessage =
              "Kiganja hiki tayari kimesajiliwa kwenye akaunti nyingine ya PapoPay! Tafadhali ingia (Login) kwenye akaunti yako.";
          }
        }
      }

      return res.json({
        ok: true,
        canonicalPhone,
        cleanNida,
        phoneExists,
        nidaExists,
        hasBiometric,
        biometricExists,
        biometricMode,
        maskedHint,
        message: phoneExists || nidaExists ? avail.message : biometricExists ? biometricMessage : "",
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Imeshindwa kuhakiki usajili." });
    }
  });

  // Atomic Final Registration Save (saves phone lock, NIDA lock, PIN hash, face & palm in ONE transaction)
  app.post("/api/auth/finalize-registration", async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      const authRes = await verifyUserBearerToken(authHeader);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
      }
      const callerUid = authRes.user.uid;
      const callerIdToken = String(authHeader || "").replace(/^Bearer\s+/i, "").trim();
      const body = req.body || {};

      const avail = await checkPhoneAndNidaAvailableServer(dbAdmin, {
        phone: String(body.phone || ""),
        nidaNumber: String(body.nidaNumber || ""),
        excludeUid: callerUid,
      });
      if (!avail.ok) {
        return res.status(400).json({ ok: false, error: avail.message });
      }
      if (avail.phoneExists || avail.nidaExists) {
        return res.status(409).json({
          ok: false,
          phoneExists: avail.phoneExists,
          nidaExists: avail.nidaExists,
          error: avail.message,
        });
      }

      const hasFace = Array.isArray(body.faceDescriptor) && body.faceDescriptor.length === 128;
      const hasPalm = Array.isArray(body.palmDescriptor) && body.palmDescriptor.length === 96;
      const enrollMode = hasFace && hasPalm ? "both" : hasPalm ? "palm" : hasFace ? "face" : "none";

      const result = await upsertWakalaFaceCustomer(
        dbAdmin,
        {
          uid: callerUid,
          name: body.name || body.fullName,
          email: authRes.user.email || (typeof body.email === "string" ? body.email.trim().toLowerCase() : undefined),
          gender: typeof body.gender === "string" ? body.gender.trim() : undefined,
          phone: avail.canonicalPhone || body.phone,
          normalizedPhone: avail.canonicalPhone || body.phone,
          nidaNumber: avail.cleanNida || body.nidaNumber,
          pin: body.pin,
          dailyLimit: body.dailyLimit || 500000,
          enrollMode,
          ...(hasFace
            ? {
                embeddingId: body.faceEmbeddingId || `EMB-TZ-${Date.now()}`,
                photoUrl: body.facePhotoUrl || body.photoUrl,
                faceDescriptor: body.faceDescriptor,
                faceTemplates: body.faceTemplates,
                biometricProfile: body.biometricProfile,
              }
            : {}),
          ...(hasPalm
            ? {
                palmEmbeddingId: body.palmEmbeddingId || `PALM-TZ-${Date.now()}`,
                palmPhotoUrl: body.palmPhotoUrl,
                palmDescriptor: body.palmDescriptor,
                palmTemplates: body.palmTemplates,
                palmHandedness: body.palmHandedness || "Any",
                palmRegisteredAt: new Date().toISOString(),
              }
            : {}),
        },
        { callerUid, callerIdToken, isPrivilegedCaller: false }
      );

      if (!result.ok) {
        return res.status(result.statusCode || 400).json(result);
      }

      return res.json({
        ok: true,
        canonicalPhone: avail.canonicalPhone,
        cleanNida: avail.cleanNida,
        customer: result.customer,
      });
    } catch (err: any) {
      console.error("[Finalize Registration] Error:", err);
      return res.status(500).json({ ok: false, error: err?.message || "Imeshindwa kuhifadhi usajili." });
    }
  });

  // Mongike Payment Initiation Proxy
  app.post("/api/payments/initiate", async (req, res) => {
    const { order_id, amount, buyer_phone, fee_payer, collection } = req.body || {};
    const cleanOrderId = String(order_id || "").trim();
    const numericAmount = Math.round(Number(amount) || 0);
    if (dbAdmin && cleanOrderId) {
      try {
        const targetCol = collection === "rides" ? "rides" : "orders";
        const oSnap = await dbAdmin.collection(targetCol).doc(cleanOrderId).get().catch(() => null);
        const oData = oSnap?.data() || null;
        if (oData && (oData.paymentPurpose === "wallet_topup" || oData.orderType === "wallet_topup")) {
          const topUpUser = await findOrEnsureWalletUser(dbAdmin, {
            uid: oData.payerUid || oData.uid,
            phone: oData.customerPhone || oData.buyerPhone || String(buyer_phone || ""),
            createIfMissing: false,
          }).catch(() => null);
          if (topUpUser && !isUserWalletActivated(topUpUser.data) && numericAmount < ACTIVATION_MIN_DEPOSIT_TZS) {
            return res.status(400).json({
              status: "error",
              code: "ACTIVATION_MIN_DEPOSIT",
              message: `Kiwango cha chini cha kuwasha pochi kwa mara ya kwanza ni TZS ${ACTIVATION_MIN_DEPOSIT_TZS.toLocaleString()}.`,
            });
          }
        }
      } catch {}
    }

    const result = await initiateMongikePayment(
      {
        orderId: cleanOrderId,
        amount: Number(amount) || 0,
        buyerPhone: String(buyer_phone || ""),
        feePayer: fee_payer === "CUSTOMER" ? "CUSTOMER" : "MERCHANT",
        collection: collection === "rides" ? "rides" : "orders",
      },
      dbAdmin,
      {
        autoSimulateWebhook: true,
        onSimulatedPaid: (info) => notifyMongikePaymentPaidToWhatsApp(info, dbAdmin),
      }
    );

    if (result.status === "error") {
      return res.status(result.httpStatus || 500).json(result.error || { status: "error", message: result.message });
    }

    return res.status(result.httpStatus || 201).json({
      status: result.status,
      message: result.message,
      sandbox: result.sandbox,
      data: result.data,
    });
  });

  // PapoPay WhatsApp Express Checkout (PapoWallet PIN, Card, Lipa Namba 5656565, or Mongike Mobile Money)
  app.post("/api/payments/papopay-whatsapp-checkout", async (req, res) => {
    try {
      const { statusCode, payload } = await processPapoPayWhatsAppCheckout(dbAdmin, req.body || {});
      return res.status(statusCode).json(payload);
    } catch (err: any) {
      console.error("[PapoPay WhatsApp Checkout] Error:", err);
      return res.status(500).json({ ok: false, error: "Hitilafu ya mfumo wakati wa kuchakata malipo." });
    }
  });

  // PapoPay Biometric Face Payment Settlement (requires server biometric assertion token or authenticated owner)
  app.post("/api/payments/papopay-face-checkout", async (req, res) => {
    try {
      let authenticatedCallerUid: string | undefined;
      if (req.headers.authorization) {
        const authRes = await verifyUserBearerToken(req.headers.authorization);
        if (authRes.ok && authRes.user) {
          authenticatedCallerUid = authRes.user.uid;
        }
      }
      const { statusCode, payload } = await processWhatsAppFaceCheckoutFromWeb(
        dbAdmin,
        { ...(req.body || {}), authenticatedCallerUid },
        async (recipientDigits, text) =>
          sendMetaOutboundMessage({
            channel: "whatsapp",
            recipientId: recipientDigits,
            text,
          })
      );
      return res.status(statusCode).json(payload);
    } catch (err: any) {
      console.error("[PapoPay Face Checkout] Error:", err);
      return res.status(500).json({ ok: false, error: "Hitilafu ya mfumo wakati wa kukamilisha malipo ya uso." });
    }
  });

  // Authenticated User's Own Biometric Enrollment Status (never leaks other users' data)
  app.get("/api/biometrics/me", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
      }
      const callerIdToken = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
      const status = await getMyBiometricStatus(dbAdmin, authRes.user.uid, callerIdToken);
      return res.json(status);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to read biometric status" });
    }
  });

  // Server-side 1:N / 1:1 Face Descriptor Verification (never exposes descriptors to client)
  app.post("/api/biometrics/verify-face", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, matched: false, error: authRes.error || "Unauthorized" });
      }
      const callerIdToken = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
      const body = req.body || {};
      const purpose = typeof body.purpose === "string" ? body.purpose : undefined;
      const result = await verifyFaceProbeServer(dbAdmin, {
        descriptor: body.descriptor,
        alternateDescriptor: body.alternateDescriptor,
        customerId: typeof body.customerId === "string" ? body.customerId : undefined,
        targetUid: typeof body.targetUid === "string" ? body.targetUid : undefined,
        targetPhone: typeof body.targetPhone === "string" ? body.targetPhone : undefined,
        excludeUid: typeof body.excludeUid === "string" ? body.excludeUid : undefined,
        excludePhone: typeof body.excludePhone === "string" ? body.excludePhone : undefined,
        terminalId: typeof body.terminalId === "string" ? body.terminalId : authRes.user.uid,
        purpose,
        maxDistance: typeof body.maxDistance === "number" ? body.maxDistance : undefined,
        callerUid: authRes.user.uid,
        callerIdToken,
      });
      if (purpose === "duplicate_check") {
        const rawName = String(result.customer?.name || "").trim();
        const maskedName = rawName
          ? `${rawName.slice(0, 1)}${"*".repeat(Math.min(4, Math.max(2, rawName.length - 1)))}`
          : "Mteja";
        const rawDigits = String(result.customer?.phone || result.customer?.normalizedPhone || "").replace(/\D/g, "");
        const maskedPhone = rawDigits.length >= 6 ? `${rawDigits.slice(0, 4)}***${rawDigits.slice(-2)}` : rawDigits ? `***${rawDigits.slice(-2)}` : "";
        return res.status(result.statusCode || 200).json({
          ok: result.ok,
          matched: Boolean(result.matched),
          reasonCode: result.reasonCode,
          reason: result.reason,
          distance: result.distance,
          confidencePct: result.confidencePct,
          maskedHint: result.matched ? (maskedPhone ? `${maskedName} (${maskedPhone})` : maskedName) : undefined,
        });
      }
      return res.status(result.statusCode || 200).json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, matched: false, reason: err?.message || "Biometric verification error" });
    }
  });

  // Server-side 1:N / 1:1 Palm Descriptor Verification (never exposes descriptors to client)
  app.post("/api/biometrics/verify-palm", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, matched: false, error: authRes.error || "Unauthorized" });
      }
      const callerIdToken = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
      const body = req.body || {};
      const purpose = typeof body.purpose === "string" ? body.purpose : undefined;
      const result = await verifyPalmProbeServer(dbAdmin, {
        descriptor: body.descriptor,
        handedness: body.handedness,
        customerId: typeof body.customerId === "string" ? body.customerId : undefined,
        targetUid: typeof body.targetUid === "string" ? body.targetUid : undefined,
        targetPhone: typeof body.targetPhone === "string" ? body.targetPhone : undefined,
        excludeUid: typeof body.excludeUid === "string" ? body.excludeUid : undefined,
        excludePhone: typeof body.excludePhone === "string" ? body.excludePhone : undefined,
        terminalId: typeof body.terminalId === "string" ? body.terminalId : authRes.user.uid,
        purpose,
        maxDistance: typeof body.maxDistance === "number" ? body.maxDistance : undefined,
        callerUid: authRes.user.uid,
        callerIdToken,
      });
      if (purpose === "duplicate_check") {
        const rawName = String(result.customer?.name || "").trim();
        const maskedName = rawName
          ? `${rawName.slice(0, 1)}${"*".repeat(Math.min(4, Math.max(2, rawName.length - 1)))}`
          : "Mteja";
        const rawDigits = String(result.customer?.phone || result.customer?.normalizedPhone || "").replace(/\D/g, "");
        const maskedPhone = rawDigits.length >= 6 ? `${rawDigits.slice(0, 4)}***${rawDigits.slice(-2)}` : rawDigits ? `***${rawDigits.slice(-2)}` : "";
        return res.status(result.statusCode || 200).json({
          ok: result.ok,
          matched: Boolean(result.matched),
          reasonCode: result.reasonCode,
          reason: result.reason,
          distance: result.distance,
          confidencePct: result.confidencePct,
          maskedHint: result.matched ? (maskedPhone ? `${maskedName} (${maskedPhone})` : maskedName) : undefined,
        });
      }
      return res.status(result.statusCode || 200).json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, matched: false, reason: err?.message || "Palm biometric verification error" });
    }
  });

  // Cross-device Wakala & POS Biometrics Directory (Wakala/Vendor/Admin only - vectors & balances stripped)
  app.get("/api/wakala/face-customers", async (req, res) => {
    try {
      const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, [
        "wakala",
        "vendor",
        "merchant",
        "merchant_pos",
        "agent",
        "admin",
      ]);
      if (!roleCheck.ok) {
        return res.status(roleCheck.status || 401).json({ ok: false, customers: [], error: roleCheck.error });
      }
      const callerIdToken = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
      const customers = await listWakalaFaceCustomers(dbAdmin, {
        callerUid: roleCheck.user?.uid,
        callerIdToken,
      });
      return res.json({ ok: true, customers });
    } catch (err: any) {
      console.error("[Wakala Face List] Error:", err);
      return res.status(500).json({ ok: false, customers: [], error: err?.message || "Imeshindwa kusoma orodha ya nyuso." });
    }
  });

  app.get("/api/wakala/my-transactions", async (req, res) => {
    try {
      const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, [
        "wakala",
        "vendor",
        "merchant",
        "merchant_pos",
        "agent",
        "admin",
      ]);
      if (!roleCheck.ok || !roleCheck.user) {
        return res.status(roleCheck.status || 401).json({ ok: false, transactions: [], error: roleCheck.error || "Unauthorized" });
      }
      const rawScope = String(req.query.scope || "wakala").toLowerCase();
      const scope: "wakala" | "merchant" | "all" =
        rawScope === "merchant" ? "merchant" : rawScope === "all" && roleCheck.role === "admin" ? "all" : "wakala";
      const wakalaId = req.query.wakalaId ? String(req.query.wakalaId).trim() : undefined;
      const isAdmin = roleCheck.role === "admin";
      const transactions = await listPortalTransactions(dbAdmin, {
        scope,
        wakalaUid: isAdmin && !wakalaId ? undefined : roleCheck.user.uid,
        wakalaId,
        limit: Number(req.query.limit || 80),
      });
      return res.json({ ok: true, transactions });
    } catch (err: any) {
      console.error("[Portal Transactions] Error:", err);
      return res.status(500).json({ ok: false, transactions: [], error: err?.message || "Imeshindwa kusoma miamala." });
    }
  });

  app.post("/api/wakala/face-enroll", async (req, res) => {
    try {
      const body = req.body || {};
      const authHeader = req.headers.authorization;
      const hasBearer = typeof authHeader === "string" && /^Bearer\s+.+$/i.test(authHeader);
      const waToken = typeof body.waToken === "string" ? body.waToken.trim() : "";
      const waPhone = String(body.normalizedPhone || body.phone || "").trim();

      let callerUid = "";
      let callerIdToken = "";
      let isPrivilegedCaller = false;

      if (hasBearer) {
        const authRes = await verifyUserBearerToken(authHeader);
        if (!authRes.ok || !authRes.user) {
          return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
        }
        callerUid = authRes.user.uid;
        callerIdToken = String(authHeader || "").replace(/^Bearer\s+/i, "").trim();
        const roleCheck = await authorizePortalRole(authHeader, dbAdmin, [
          "wakala",
          "vendor",
          "merchant",
          "merchant_pos",
          "agent",
          "admin",
        ]);
        isPrivilegedCaller = Boolean(roleCheck.ok);
        const targetUid = String(body.uid || body.id || "").trim();
        if (!isPrivilegedCaller && targetUid && targetUid !== callerUid && !targetUid.startsWith("face_")) {
          return res.status(403).json({ ok: false, error: "Huna ruhusa ya kusajili uso wa akaunti nyingine." });
        }
      } else if (waToken && waPhone && verifyWhatsAppWalletToken(waToken, waPhone)) {
        const norm9 = normalizeTz9Digits(waPhone);
        callerUid = norm9 ? `face_0${norm9}` : "";
        isPrivilegedCaller = false;
      } else {
        return res.status(401).json({
          ok: false,
          error: "Tafadhali ingia kwenye akaunti yako ya PapoPay kwanza ili kuhifadhi usajili wa uso.",
        });
      }

      const result = await upsertWakalaFaceCustomer(
        dbAdmin,
        {
          ...body,
          uid: isPrivilegedCaller ? body.uid : callerUid,
        },
        { callerUid, callerIdToken, isPrivilegedCaller }
      );
      if (!result.ok) {
        return res.status(result.statusCode || 400).json(result);
      }
      return res.json(result);
    } catch (err: any) {
      console.error("[Wakala Face Enroll] Error:", err);
      return res.status(500).json({ ok: false, error: err?.message || "Imeshindwa kuhifadhi usajili wa uso." });
    }
  });

  app.post("/api/wakala/biometrics-rehydrate", async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      const authRes = await verifyUserBearerToken(authHeader);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
      }
      const callerUid = authRes.user.uid;
      const roleCheck = await authorizePortalRole(authHeader, dbAdmin, [
        "wakala",
        "vendor",
        "merchant",
        "merchant_pos",
        "agent",
        "admin",
      ]);
      const isPrivilegedCaller = Boolean(roleCheck.ok);
      const body = req.body || {};
      const result = await rehydrateUndecryptableFaceRecord(dbAdmin, {
        targetUid: body.uid || body.id,
        targetPhone: body.phone || body.normalizedPhone,
        descriptor: body.faceDescriptor,
        callerUid,
        isPrivilegedCaller,
      });
      if (!result.ok) {
        return res.status(result.statusCode || 400).json(result);
      }
      return res.json(result);
    } catch (err: any) {
      console.error("[Biometrics Rehydrate] Error:", err);
      return res.status(500).json({ ok: false, error: err?.message || "Imeshindwa kurejesha data ya uso." });
    }
  });

  app.post("/api/wakala/palm-enroll", async (req, res) => {
    try {
      const body = req.body || {};
      const authHeader = req.headers.authorization;
      const hasBearer = typeof authHeader === "string" && /^Bearer\s+.+$/i.test(authHeader);
      const waToken = typeof body.waToken === "string" ? body.waToken.trim() : "";
      const waPhone = String(body.normalizedPhone || body.phone || "").trim();

      let callerUid = "";
      let callerIdToken = "";
      let isPrivilegedCaller = false;

      if (hasBearer) {
        const authRes = await verifyUserBearerToken(authHeader);
        if (!authRes.ok || !authRes.user) {
          return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
        }
        callerUid = authRes.user.uid;
        callerIdToken = String(authHeader || "").replace(/^Bearer\s+/i, "").trim();
        const roleCheck = await authorizePortalRole(authHeader, dbAdmin, [
          "wakala",
          "vendor",
          "merchant",
          "merchant_pos",
          "agent",
          "admin",
        ]);
        isPrivilegedCaller = Boolean(roleCheck.ok);
        const targetUid = String(body.uid || body.id || "").trim();
        if (!isPrivilegedCaller && targetUid && targetUid !== callerUid && !targetUid.startsWith("face_")) {
          return res.status(403).json({ ok: false, error: "Huna ruhusa ya kusajili kiganja cha akaunti nyingine." });
        }
      } else if (waToken && waPhone && verifyWhatsAppWalletToken(waToken, waPhone)) {
        const norm9 = normalizeTz9Digits(waPhone);
        callerUid = norm9 ? `face_0${norm9}` : "";
        isPrivilegedCaller = false;
      } else {
        return res.status(401).json({
          ok: false,
          error: "Tafadhali ingia kwenye akaunti yako ya PapoPay kwanza ili kuhifadhi usajili wa kiganja.",
        });
      }

      const result = await upsertWakalaFaceCustomer(
        dbAdmin,
        {
          ...body,
          uid: isPrivilegedCaller ? body.uid : callerUid,
          enrollMode: (body && body.enrollMode) || "palm",
        },
        { callerUid, callerIdToken, isPrivilegedCaller }
      );
      if (!result.ok) {
        return res.status(result.statusCode || 400).json(result);
      }
      return res.json(result);
    } catch (err: any) {
      console.error("[Wakala Palm Enroll] Error:", err);
      return res.status(500).json({ ok: false, error: err?.message || "Imeshindwa kuhifadhi usajili wa kiganja." });
    }
  });

  app.post("/api/wakala/face-sync-local", async (req, res) => {
    try {
      const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, [
        "wakala",
        "vendor",
        "merchant",
        "merchant_pos",
        "agent",
        "admin",
      ]);
      if (!roleCheck.ok) {
        return res.status(roleCheck.status || 401).json({ ok: false, syncedCount: 0, customers: [], error: roleCheck.error });
      }
      const records = Array.isArray(req.body?.records) ? req.body.records : [];
      const result = await syncLocalFaceCustomersBatch(dbAdmin, records);
      return res.json(result);
    } catch (err: any) {
      console.error("[Wakala Face Local Sync] Error:", err);
      return res.status(500).json({ ok: false, syncedCount: 0, customers: [], error: err?.message });
    }
  });

  app.post("/api/wakala/face-tx", async (req, res) => {
    try {
      const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, [
        "wakala",
        "vendor",
        "merchant",
        "merchant_pos",
        "agent",
        "admin",
      ]);
      if (!roleCheck.ok || !roleCheck.user) {
        return res.status(roleCheck.status || 401).json({ ok: false, error: roleCheck.error || "Unauthorized" });
      }
      const body = req.body || {};
      if (!body.txId || !body.customerId) {
        return res.status(400).json({ ok: false, error: "txId and customerId are required" });
      }
      const callerIdToken = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
      const result = await recordWakalaFaceTxServer(dbAdmin, {
        ...body,
        wakalaUid: body.wakalaUid || roleCheck.user.uid,
        terminalScope: body.terminalScope || (body.type === "merchant_pos" ? "merchant" : "wakala"),
        authenticatedCallerUid: roleCheck.user.uid,
        callerIdToken: callerIdToken || undefined,
        isPrivilegedWakalaCaller: true,
      });
      if (!result.ok) {
        return res.status(result.statusCode || 400).json({
          ok: false,
          insufficientBalance: Boolean(result.insufficientBalance),
          error: result.error || "Imeshindikana kukamilisha muamala.",
        });
      }

      // Send private WhatsApp receipt WITH new balance directly to customer's own WhatsApp ONLY
      const notify = result.privateCustomerNotify;
      if (notify?.phone) {
        const custDigits = String(notify.phone).replace(/\D/g, "");
        if (custDigits.length >= 9) {
          const wt = signWhatsAppWalletToken(custDigits);
          const appBase = (process.env.APP_PUBLIC_URL || getPublicAppBaseUrl()).replace(/\/+$/, "");
          const portalUrl = `${appBase}/papopay?phone=${encodeURIComponent(custDigits)}${wt ? `&wt=${encodeURIComponent(wt)}` : ""}`;
          const opName = String(body.typeLabel || result.type || "Muamala wa PapoPay").trim();
          const placeName = String(body.wakalaName || "Wakala / POS Kaunta").trim();
          const feeLine = Number(result.fee || 0) > 0 ? `• Ada: *TZS ${Number(result.fee).toLocaleString()}/=*\n` : "";
          const netLine =
            result.type === "deposit" && typeof result.netCredited === "number" && result.netCredited !== result.amount
              ? `• Iliyoingia Pochi: *+TZS ${Number(result.netCredited).toLocaleString()}/=*\n`
              : "";
          sendMetaOutboundMessage({
            channel: "whatsapp",
            recipientId: custDigits,
            text:
              `🔔 *RISITI YA SIRI YA PAPOPAY*\n` +
              `🔖 Rejea: *#${result.txId}*\n\n` +
              `• Huduma: *${opName}*\n` +
              `• Kituo: *${placeName}*\n` +
              `• Kiasi: *TZS ${Number(result.amount || 0).toLocaleString()}/=*\n` +
              feeLine +
              netLine +
              `• Salio Lako Jipya: *TZS ${Number(notify.newBalance || 0).toLocaleString()}/=*\n\n` +
              `🔒 _Kwa usalama wako, wakala wala muuzaji hawezi kuona salio lako._\n` +
              `👉 Fungua akaunti yako: ${portalUrl}`,
          }).catch(() => {});
        }
      }

      // NEVER return walletBalance / newBalance / balanceAfter to Wakala, POS Kaunta, or Kiosk
      return res.json({
        ok: true,
        txId: result.txId,
        type: result.type,
        amount: result.amount,
        fee: result.fee,
        netCredited: result.netCredited,
        totalCustomerDebit: result.totalCustomerDebit,
        commission: result.commission,
        merchantFee: result.merchantFee,
        merchantNetCredited: result.merchantNetCredited,
        wakalaNewFloat: result.wakalaNewFloat,
        wakalaNewCommission: result.wakalaNewCommission,
      });
    } catch (err: any) {
      console.error("[Wakala Face Tx] Error:", err);
      return res.status(500).json({ ok: false, error: err?.message || "Imeshindwa kuhifadhi muamala." });
    }
  });

  // Reusable Face Pay & Palm Pay endpoint for Daladala/Mabasi, Rides, Checkout & Other Services
  const BIOMETRIC_SERVICE_LABELS: Record<string, string> = {
    daladala_fare: "Nauli ya Daladala",
    student_fare: "Nauli ya Mwanafunzi",
    bus_ticket: "Tiketi ya Basi",
    ride_fare: "Nauli ya PapoRide / Taxi",
    parking: "Ada ya Maegesho",
    ticket: "Tiketi ya Tukio",
    clinic: "Malipo ya Kliniki",
    order_checkout: "Malipo ya Oda ya Papo Hapo",
    service_pay: "Malipo ya Huduma",
  };

  app.post("/api/biometrics/pay-service", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({
          ok: false,
          error: authRes.error || "Tafadhali ingia kwenye akaunti yako kwanza.",
        });
      }

      const body = req.body || {};
      const targetMode = body.targetMode === "operator" ? "operator" : "self";
      const serviceType = String(body.serviceType || "service_pay").trim();
      if (!Object.prototype.hasOwnProperty.call(BIOMETRIC_SERVICE_LABELS, serviceType)) {
        return res.status(400).json({ ok: false, error: "Aina ya huduma haitambuliki." });
      }

      const txId = String(body.txId || "").trim();
      const customerId = String(body.customerId || "").trim();
      const amount = Math.round(Number(body.amount || 0));
      const customerPin = String(body.customerPin || "").trim();
      const biometricAssertionToken = String(body.biometricAssertionToken || "").trim();
      const serviceLabel = String(body.serviceLabel || BIOMETRIC_SERVICE_LABELS[serviceType]).trim().slice(0, 90);
      const stationName = String(body.stationName || BIOMETRIC_SERVICE_LABELS[serviceType]).trim().slice(0, 90);
      const securityMethod =
        body.securityMethod === "PalmBiometric" ? "Palm Biometric (Face/Palm Service)" : "Face Biometric (Face/Palm Service)";

      if (!txId || !/^[A-Za-z0-9_-]{6,80}$/.test(txId)) {
        return res.status(400).json({ ok: false, error: "Rejea ya muamala (txId) si sahihi." });
      }
      if (!customerId) {
        return res.status(400).json({ ok: false, error: "Utambulisho wa mteja unahitajika." });
      }
      if (!Number.isFinite(amount) || amount < 100 || amount > 5_000_000) {
        return res.status(400).json({ ok: false, error: "Kiasi cha malipo lazima kiwe kati ya TZS 100 na 5,000,000." });
      }
      if (!biometricAssertionToken) {
        return res.status(403).json({
          ok: false,
          error: "Uthibitisho halisi wa uso au kiganja kutoka seva unahitajika kabla ya kulipa.",
        });
      }
      if (!/^\d{4}$/.test(customerPin)) {
        return res.status(400).json({ ok: false, error: "Weka PIN yako ya tarakimu 4 kuthibitisha malipo." });
      }

      let resolvedRecipientUid: string | undefined;
      if (targetMode === "operator") {
        const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, [
          "wakala",
          "vendor",
          "merchant",
          "merchant_pos",
          "agent",
          "driver",
          "rider",
          "conductor",
          "daladala",
          "admin",
        ]);
        if (!roleCheck.ok || !roleCheck.user) {
          return res.status(roleCheck.status || 403).json({
            ok: false,
            error: roleCheck.error || "Huna ruhusa ya kukusanya nauli kwa njia hii.",
          });
        }
        resolvedRecipientUid = roleCheck.user.uid;
      } else {
        // Self-pay mode: customer can only debit their own wallet, optionally crediting an existing vendor doc
        if (customerId !== authRes.user.uid) {
          return res.status(403).json({
            ok: false,
            error: "Kwa malipo binafsi, unaweza kutumia uso au kiganja chako pekee.",
          });
        }
        const candidateRecipient = typeof body.recipientUid === "string" ? body.recipientUid.trim() : "";
        if (
          candidateRecipient &&
          candidateRecipient !== authRes.user.uid &&
          /^[A-Za-z0-9_-]{4,64}$/.test(candidateRecipient) &&
          dbAdmin
        ) {
          const recSnap = await dbAdmin.collection("users").doc(candidateRecipient).get().catch(() => null);
          if (recSnap?.exists) {
            resolvedRecipientUid = candidateRecipient;
          }
        }
      }

      const callerIdToken = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
      const result = await recordWakalaFaceTxServer(dbAdmin, {
        txId,
        customerId,
        customerName: typeof body.customerName === "string" ? body.customerName.trim().slice(0, 80) : undefined,
        customerPhone: typeof body.customerPhone === "string" ? body.customerPhone.trim().slice(0, 30) : undefined,
        type: "merchant_pos",
        typeLabel: serviceLabel,
        amount,
        commission: 0,
        customerPin,
        requirePin: true,
        biometricAssertionToken,
        authenticatedCallerUid: authRes.user.uid,
        callerIdToken: callerIdToken || undefined,
        isPrivilegedWakalaCaller: targetMode === "operator",
        wakalaId: resolvedRecipientUid || authRes.user.uid,
        wakalaUid: resolvedRecipientUid || authRes.user.uid,
        wakalaName: stationName,
        terminalScope: "merchant",
        securityMethod,
        faceConfidence: typeof body.faceConfidence === "number" ? body.faceConfidence : undefined,
        extraNote: typeof body.extraNote === "string" ? body.extraNote.trim().slice(0, 140) : undefined,
      });

      if (!result.ok) {
        return res.status(result.statusCode || 400).json({
          ok: false,
          insufficientBalance: Boolean(result.insufficientBalance),
          error: result.error || "Imeshindikana kukamilisha malipo.",
        });
      }

      // Send private WhatsApp receipt ONLY to the customer's own phone
      const notify = result.privateCustomerNotify;
      if (notify?.phone) {
        const custDigits = String(notify.phone).replace(/\D/g, "");
        if (custDigits.length >= 9) {
          const wt = signWhatsAppWalletToken(custDigits);
          const appBase = (process.env.APP_PUBLIC_URL || getPublicAppBaseUrl()).replace(/\/+$/, "");
          const portalUrl = `${appBase}/papopay?phone=${encodeURIComponent(custDigits)}${wt ? `&wt=${encodeURIComponent(wt)}` : ""}`;
          sendMetaOutboundMessage({
            channel: "whatsapp",
            recipientId: custDigits,
            text:
              `🔔 *RISITI YA PAPOPAY*\n` +
              `🔖 Rejea: *#${result.txId}*\n\n` +
              `• Huduma: *${serviceLabel}*\n` +
              `• Kituo: *${stationName}*\n` +
              `• Kiasi: *TZS ${Number(result.amount || 0).toLocaleString()}/=*\n` +
              `• Salio Lako Jipya: *TZS ${Number(notify.newBalance || 0).toLocaleString()}/=*\n\n` +
              `🔒 _Kwa usalama wako, kituo wala konda hawezi kuona salio lako._\n` +
              `👉 Fungua akaunti yako: ${portalUrl}`,
          }).catch(() => {});
        }
      }

      // NEVER return customer wallet balance to operator/conductor UI
      return res.json({
        ok: true,
        txId: result.txId,
        serviceType,
        amount: result.amount,
        merchantFee: result.merchantFee,
        merchantNetCredited: result.merchantNetCredited,
      });
    } catch (err: any) {
      console.error("[Biometric Service Pay] Error:", err);
      return res.status(500).json({ ok: false, error: err?.message || "Imeshindikana kukamilisha malipo." });
    }
  });

  // Phone-free / Ticketless Boarding Check-In via Face Pay or Palm Pay
  app.post("/api/biometrics/verify-ticket", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({
          ok: false,
          error: authRes.error || "Tafadhali ingia kwenye akaunti yako kwanza.",
        });
      }
      if (!dbAdmin) {
        return res.status(503).json({ ok: false, error: "Huduma ya uhakiki haipatikani kwa sasa." });
      }

      const body = req.body || {};
      const customerId = String(body.customerId || "").trim();
      const biometricAssertionToken = String(body.biometricAssertionToken || "").trim();
      const action = body.action === "redeem" ? "redeem" : "lookup";
      const scope: "transit" | "all" = body.scope === "all" ? "all" : "transit";
      const vehicleLabel = String(body.vehicleLabel || "").trim().slice(0, 80);

      if (!customerId) {
        return res.status(400).json({ ok: false, error: "Utambulisho wa abiria unahitajika." });
      }

      const isSelfCheck = customerId === authRes.user.uid;
      if (!isSelfCheck) {
        const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, [
          "wakala",
          "vendor",
          "merchant",
          "merchant_pos",
          "agent",
          "driver",
          "rider",
          "conductor",
          "daladala",
          "admin",
        ]);
        if (!roleCheck.ok || !roleCheck.user) {
          return res.status(roleCheck.status || 403).json({
            ok: false,
            error: roleCheck.error || "Huna ruhusa ya kuhakiki tiketi au oda za mteja.",
          });
        }
      }

      const tokenCheck = verifyBiometricAssertionToken(biometricAssertionToken, customerId);
      if (!tokenCheck.valid) {
        return res.status(403).json({
          ok: false,
          error: tokenCheck.reason || "Uthibitisho halisi wa uso au kiganja unahitajika.",
        });
      }

      const toMillisSafe = (val: any): number => {
        if (typeof val === "number" && Number.isFinite(val)) return val;
        if (val && typeof val.toMillis === "function") return Number(val.toMillis()) || 0;
        const parsed = Date.parse(String(val || ""));
        return Number.isFinite(parsed) ? parsed : 0;
      };

      const isTransitLikeText = (txt: string): boolean => {
        const s = txt.toLowerCase();
        return /daladala|nauli|kiti|mwanafunzi|tiketi|ticket|basi|bus|safari|parking|maegesho|event|tukio|kliniki|clinic/.test(
          s
        );
      };

      const resolveCategory = (txt: string, source: "payment" | "order", hasSeats: boolean): "transit" | "event" | "order" | "service" => {
        const s = txt.toLowerCase();
        if (/event|tukio|tamasha|concert/.test(s)) return "event";
        if (hasSeats || /daladala|nauli|kiti|mwanafunzi|basi|bus|safari|papo?ride|taxi/.test(s)) return "transit";
        if (source === "order") return "order";
        return "service";
      };

      const summarizeOrderItems = (items: any): string | undefined => {
        if (!Array.isArray(items) || items.length === 0) return undefined;
        const parts = items
          .slice(0, 3)
          .map((it: any) => {
            const name = String(it?.name || it?.title || "").trim().slice(0, 28);
            const qty = Math.max(1, Math.round(Number(it?.quantity || it?.qty || 1)));
            return name ? `${qty}x ${name}` : "";
          })
          .filter(Boolean);
        if (parts.length === 0) return undefined;
        return items.length > 3 ? `${parts.join(", ")} +${items.length - 3}` : parts.join(", ");
      };

      if (action === "redeem") {
        const ticketId = String(body.ticketId || "").trim();
        const source = body.source === "order" ? "order" : "payment";
        if (!ticketId || !/^[A-Za-z0-9_-]{4,80}$/.test(ticketId)) {
          return res.status(400).json({ ok: false, error: "Rejea ya tiketi au oda si sahihi." });
        }

        const colName = source === "order" ? "orders" : "payments";
        const ref = dbAdmin.collection(colName).doc(ticketId);
        const nowIso = new Date().toISOString();

        const txResult = await dbAdmin.runTransaction(async (tx: any) => {
          const snap = await tx.get(ref);
          if (!snap?.exists) {
            return { ok: false as const, status: 404, error: "Tiketi au oda haikupatikana kwenye mfumo." };
          }
          const d = snap.data() || {};
          const ownerId = String(d.customerId || d.uid || "");
          if (ownerId !== customerId) {
            return { ok: false as const, status: 403, error: "Hii si tiketi wala oda ya mteja aliyeskaniwa." };
          }
          const isPaid = source === "order" ? d.paymentStatus === "paid" : d.status === "completed";
          if (!isPaid) {
            return { ok: false as const, status: 400, error: "Tiketi au oda hii bado haijalipiwa." };
          }
          if (d.boardingStatus === "boarded") {
            return {
              ok: false as const,
              status: 409,
              error: `Tayari ilishakubaliwa/kutumika (${d.boardedAt ? new Date(d.boardedAt).toLocaleString("sw-TZ") : "awali"}).`,
            };
          }
          tx.set(
            ref,
            {
              boardingStatus: "boarded",
              boardedAt: nowIso,
              boardedByUid: authRes.user!.uid,
              boardedVehicle: vehicleLabel || null,
              boardedMethod: tokenCheck.mode === "palm" ? "palm_biometric" : "face_biometric",
            },
            { merge: true }
          );
          return {
            ok: true as const,
            ticketId,
            source,
            title: String(
              d.typeLabel ||
                (source === "order" ? (d.vendorName ? `Oda · ${d.vendorName}` : "Oda Iliyolipiwa") : "Huduma / Nauli")
            ),
            amount: Number(source === "order" ? d.totalAmount || 0 : d.amount || 0),
            seats: Array.isArray(d.selectedSeats) ? d.selectedSeats.map(String) : [],
            boardedAt: nowIso,
          };
        });

        if (!txResult.ok) {
          return res.status(txResult.status).json({ ok: false, error: txResult.error });
        }
        return res.json(txResult);
      }

      // LOOKUP mode: fetch recent paid items from both `payments` and `orders`
      const [paySnap, payUidSnap, ordSnap] = await Promise.all([
        dbAdmin.collection("payments").where("customerId", "==", customerId).limit(30).get().catch(() => null),
        dbAdmin.collection("payments").where("uid", "==", customerId).limit(30).get().catch(() => null),
        dbAdmin.collection("orders").where("customerId", "==", customerId).limit(30).get().catch(() => null),
      ]);

      const tickets: Array<{
        id: string;
        source: "payment" | "order";
        category: "transit" | "event" | "order" | "service";
        title: string;
        amount: number;
        seats: string[];
        itemsSummary?: string;
        createdAtMs: number;
        createdAtIso: string;
        alreadyUsed: boolean;
        boardedAt?: string | null;
        boardedVehicle?: string | null;
        note?: string;
      }> = [];

      // Collect order biometricTxIds first so a single checkout purchase never appears twice
      const linkedPaymentIds = new Set<string>();
      if (ordSnap && !ordSnap.empty) {
        for (const docSnap of ordSnap.docs) {
          const d = docSnap.data() || {};
          if (d.paymentStatus !== "paid") continue;
          if (typeof d.biometricTxId === "string" && d.biometricTxId.trim()) {
            linkedPaymentIds.add(d.biometricTxId.trim());
          }
          const orderType = String(d.type || "");
          const vendorName = String(d.vendorName || "");
          const hasSeats = Array.isArray(d.selectedSeats) && d.selectedSeats.length > 0;
          if (
            scope === "transit" &&
            !hasSeats &&
            !isTransitLikeText(orderType) &&
            !isTransitLikeText(vendorName)
          ) {
            continue;
          }
          const category = resolveCategory(`${orderType} ${vendorName}`, "order", hasSeats);
          const ms = toMillisSafe(d.createdAtMs || d.createdAt);
          tickets.push({
            id: docSnap.id,
            source: "order",
            category,
            title: String(
              vendorName
                ? `${hasSeats ? "Tiketi" : category === "event" ? "Tiketi" : "Oda"} · ${vendorName}`
                : orderType === "bus_ticket"
                ? "Tiketi ya Basi"
                : category === "event"
                ? "Tiketi ya Tukio"
                : "Oda Iliyolipiwa"
            ),
            amount: Math.round(Number(d.totalAmount || 0)),
            seats: hasSeats ? d.selectedSeats.map(String) : [],
            itemsSummary: summarizeOrderItems(d.items),
            createdAtMs: ms,
            createdAtIso: ms ? new Date(ms).toISOString() : "",
            alreadyUsed: d.boardingStatus === "boarded",
            boardedAt: d.boardedAt || null,
            boardedVehicle: d.boardedVehicle || null,
          });
        }
      }

      const seenPaymentIds = new Set<string>();
      const payDocs = [
        ...(paySnap && !paySnap.empty ? paySnap.docs : []),
        ...(payUidSnap && !payUidSnap.empty ? payUidSnap.docs : []),
      ];
      for (const docSnap of payDocs) {
        if (seenPaymentIds.has(docSnap.id) || linkedPaymentIds.has(docSnap.id)) continue;
        seenPaymentIds.add(docSnap.id);
        const d = docSnap.data() || {};
        if (d.status !== "completed") continue;
        const pType = String(d.type || "");
        // Never expose private cash deposit/withdrawal entries on terminal check-in screens
        if (pType === "deposit" || pType === "withdraw") continue;
        const label = String(d.typeLabel || d.wakalaName || pType || "");
        const extra = String(d.extraNote || "");
        if (scope === "transit" && !isTransitLikeText(label) && !isTransitLikeText(extra)) continue;
        const ms = toMillisSafe(d.createdAtMs || d.createdAt);
        tickets.push({
          id: docSnap.id,
          source: "payment",
          category: resolveCategory(`${label} ${extra}`, "payment", false),
          title: label || "Malipo ya Huduma",
          amount: Math.round(Number(d.amount || 0)),
          seats: [],
          createdAtMs: ms,
          createdAtIso: ms ? new Date(ms).toISOString() : "",
          alreadyUsed: d.boardingStatus === "boarded",
          boardedAt: d.boardedAt || null,
          boardedVehicle: d.boardedVehicle || null,
          note: extra ? extra.slice(0, 100) : undefined,
        });
      }

      // Unused (ready to redeem/board/pickup) first, then newest first
      tickets.sort((a, b) => {
        if (a.alreadyUsed !== b.alreadyUsed) return a.alreadyUsed ? 1 : -1;
        return b.createdAtMs - a.createdAtMs;
      });

      // NEVER return walletBalance, phone, PIN, or biometric templates
      return res.json({
        ok: true,
        scope,
        verifiedMode: tokenCheck.mode,
        confidencePct: tokenCheck.confidencePct,
        validUnusedCount: tickets.filter((t) => !t.alreadyUsed).length,
        tickets: tickets.slice(0, 15),
      });
    } catch (err: any) {
      console.error("[Biometric Verify Ticket] Error:", err);
      return res.status(500).json({ ok: false, error: err?.message || "Imeshindikana kuhakiki tiketi." });
    }
  });

  // Merchant POS Catalog & Settlement Endpoints
  app.get("/api/merchant/catalog", async (req, res) => {
    try {
      const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, [
        "vendor",
        "merchant",
        "merchant_pos",
        "admin",
      ]);
      if (!roleCheck.ok || !roleCheck.user) {
        return res.status(roleCheck.status || 401).json({ ok: false, error: roleCheck.error || "Unauthorized" });
      }
      const products = await listMerchantCatalog(dbAdmin, roleCheck.user.uid);
      return res.json({ ok: true, products });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to load catalog" });
    }
  });

  app.post("/api/merchant/catalog", async (req, res) => {
    try {
      const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, [
        "vendor",
        "merchant",
        "merchant_pos",
        "admin",
      ]);
      if (!roleCheck.ok || !roleCheck.user) {
        return res.status(roleCheck.status || 401).json({ ok: false, error: roleCheck.error || "Unauthorized" });
      }
      const body = req.body || {};
      const result = await saveMerchantProduct(dbAdmin, roleCheck.user.uid, {
        id: typeof body.id === "string" ? body.id : undefined,
        name: String(body.name || ""),
        price: Number(body.price || 0),
        stock: Number(body.stock ?? 0),
        category: typeof body.category === "string" ? body.category : undefined,
        sku: typeof body.sku === "string" ? body.sku : undefined,
      });
      if (!result.ok) return res.status(400).json(result);
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to save product" });
    }
  });

  app.delete("/api/merchant/catalog/:id", async (req, res) => {
    try {
      const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, [
        "vendor",
        "merchant",
        "merchant_pos",
        "admin",
      ]);
      if (!roleCheck.ok || !roleCheck.user) {
        return res.status(roleCheck.status || 401).json({ ok: false, error: roleCheck.error || "Unauthorized" });
      }
      const result = await deleteMerchantProduct(dbAdmin, roleCheck.user.uid, String(req.params.id || ""));
      if (!result.ok) return res.status(400).json(result);
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to delete product" });
    }
  });

  app.get("/api/merchant/profile", async (req, res) => {
    try {
      const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, [
        "vendor",
        "merchant",
        "merchant_pos",
        "admin",
      ]);
      if (!roleCheck.ok || !roleCheck.user) {
        return res.status(roleCheck.status || 401).json({ ok: false, error: roleCheck.error || "Unauthorized" });
      }
      const profile = await getMerchantPortalProfile(dbAdmin, roleCheck.user.uid, roleCheck.userData);
      return res.json({ ok: true, profile });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to load merchant profile" });
    }
  });

  app.post("/api/merchant/register-sync", async (req, res) => {
    try {
      const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, [
        "vendor",
        "merchant",
        "merchant_pos",
        "admin",
      ]);
      if (!roleCheck.ok || !roleCheck.user) {
        return res.status(roleCheck.status || 401).json({ ok: false, error: roleCheck.error || "Unauthorized" });
      }
      const body = req.body || {};
      const result = await syncMerchantRegistrationServer(dbAdmin, roleCheck.user.uid, {
        posTerminalId: typeof body.posTerminalId === "string" ? body.posTerminalId : undefined,
        businessName: typeof body.businessName === "string" ? body.businessName : undefined,
        merchantStoreName: typeof body.merchantStoreName === "string" ? body.merchantStoreName : undefined,
        merchantCategory: typeof body.merchantCategory === "string" ? body.merchantCategory : undefined,
        ownerName: typeof body.ownerName === "string" ? body.ownerName : undefined,
        fullName: typeof body.fullName === "string" ? body.fullName : undefined,
        phone: typeof body.phone === "string" ? body.phone : undefined,
        email: roleCheck.user.email || (typeof body.email === "string" ? body.email : undefined),
        location: typeof body.location === "string" ? body.location : undefined,
        settlementAccount: typeof body.settlementAccount === "string" ? body.settlementAccount : undefined,
      });
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to sync merchant profile" });
    }
  });

  app.post("/api/merchant/settlement", async (req, res) => {
    try {
      const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, [
        "vendor",
        "merchant",
        "merchant_pos",
        "admin",
      ]);
      if (!roleCheck.ok || !roleCheck.user) {
        return res.status(roleCheck.status || 401).json({ ok: false, error: roleCheck.error || "Unauthorized" });
      }
      const body = req.body || {};
      const result = await submitMerchantSettlement(dbAdmin, roleCheck.user.uid, {
        amount: Number(body.amount || 0),
        method: body.method === "bank" ? "bank" : "mpesa",
        accountNumber: String(body.accountNumber || ""),
        accountName: typeof body.accountName === "string" ? body.accountName : undefined,
      });
      if (!result.ok) return res.status(400).json(result);
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Settlement failed" });
    }
  });

  app.post("/api/merchant/nfc-lookup", async (req, res) => {
    try {
      const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, [
        "vendor",
        "merchant",
        "merchant_pos",
        "wakala",
        "admin",
      ]);
      if (!roleCheck.ok || !roleCheck.user) {
        return res.status(roleCheck.status || 401).json({ ok: false, error: roleCheck.error || "Unauthorized" });
      }
      const identifier = String(req.body?.identifier || req.body?.walletId || req.body?.phone || "");
      const result = await lookupCustomerForMerchantNfc(dbAdmin, roleCheck.user.uid, identifier);
      if (!result.ok) return res.status(404).json(result);
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to look up NFC customer" });
    }
  });

  app.post("/api/merchant/nfc-checkout", async (req, res) => {
    try {
      const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, [
        "vendor",
        "merchant",
        "merchant_pos",
        "wakala",
        "admin",
      ]);
      if (!roleCheck.ok || !roleCheck.user) {
        return res.status(roleCheck.status || 401).json({ ok: false, error: roleCheck.error || "Unauthorized" });
      }
      const body = req.body || {};
      const result = await executeMerchantNfcPosCheckout(dbAdmin, roleCheck.user.uid, {
        txId: typeof body.txId === "string" ? body.txId : undefined,
        identifier: String(body.identifier || body.customerUid || body.walletId || body.phone || ""),
        amount: Number(body.amount || 0),
        pin: String(body.pin || ""),
        merchantName: typeof body.merchantName === "string" ? body.merchantName : undefined,
        posTerminalId: typeof body.posTerminalId === "string" ? body.posTerminalId : undefined,
        nfcMedium:
          body.nfcMedium === "nfc_card" || body.nfcMedium === "qr_wallet" ? body.nfcMedium : "phone_nfc",
        cartItems: Array.isArray(body.cartItems) ? body.cartItems : undefined,
      });
      if (!result.ok) {
        return res.status(result.statusCode || 400).json(result);
      }
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "NFC POS checkout failed" });
    }
  });

  // Wakala Profile, Float Top-Up & Commission Withdrawal Endpoints
  app.get("/api/wakala/profile", async (req, res) => {
    try {
      const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, [
        "wakala",
        "agent",
        "admin",
      ]);
      if (!roleCheck.ok || !roleCheck.user) {
        return res.status(roleCheck.status || 401).json({ ok: false, error: roleCheck.error || "Unauthorized" });
      }
      const profile = await getWakalaPortalProfile(dbAdmin, roleCheck.user.uid, roleCheck.userData);
      return res.json({ ok: true, profile });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to load wakala profile" });
    }
  });

  app.post("/api/wakala/register-sync", async (req, res) => {
    try {
      const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, [
        "wakala",
        "agent",
        "admin",
      ]);
      if (!roleCheck.ok || !roleCheck.user) {
        return res.status(roleCheck.status || 401).json({ ok: false, error: roleCheck.error || "Unauthorized" });
      }
      const body = req.body || {};
      const result = await syncWakalaRegistrationServer(dbAdmin, roleCheck.user.uid, {
        wakalaId: typeof body.wakalaId === "string" ? body.wakalaId : undefined,
        businessName: typeof body.businessName === "string" ? body.businessName : undefined,
        agentName: typeof body.agentName === "string" ? body.agentName : undefined,
        fullName: typeof body.fullName === "string" ? body.fullName : undefined,
        phone: typeof body.phone === "string" ? body.phone : undefined,
        email: roleCheck.user.email || (typeof body.email === "string" ? body.email : undefined),
        location: typeof body.location === "string" ? body.location : undefined,
        nidaNumber: typeof body.nidaNumber === "string" ? body.nidaNumber : undefined,
      });
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to sync wakala profile" });
    }
  });

  app.post("/api/wakala/float-topup", async (req, res) => {
    try {
      const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, [
        "wakala",
        "agent",
        "admin",
      ]);
      if (!roleCheck.ok || !roleCheck.user) {
        return res.status(roleCheck.status || 401).json({ ok: false, error: roleCheck.error || "Unauthorized" });
      }
      const body = req.body || {};
      const allowedFloatMethods = [
        "mpesa",
        "tigo",
        "tigopesa",
        "airtel",
        "halotel",
        "bank",
        "lipanamba",
        "cash",
        "admin_request",
      ];
      const result = await submitWakalaFloatTopUp(
        dbAdmin,
        roleCheck.user.uid,
        {
          amount: Number(body.amount || 0),
          method: allowedFloatMethods.includes(body.method) ? body.method : "mpesa",
          reference: typeof body.reference === "string" ? body.reference : undefined,
          senderPhone: typeof body.senderPhone === "string" ? body.senderPhone : undefined,
          payerName: typeof body.payerName === "string" ? body.payerName : undefined,
          officeBranch: typeof body.officeBranch === "string" ? body.officeBranch : undefined,
          note: typeof body.note === "string" ? body.note : undefined,
        },
        roleCheck.userData
      );
      if (!result.ok) return res.status(400).json(result);
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Float top-up failed" });
    }
  });

  app.post("/api/wakala/commission-withdraw", async (req, res) => {
    try {
      const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, [
        "wakala",
        "agent",
        "admin",
      ]);
      if (!roleCheck.ok || !roleCheck.user) {
        return res.status(roleCheck.status || 401).json({ ok: false, error: roleCheck.error || "Unauthorized" });
      }
      const body = req.body || {};
      const callerIdToken = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
      const result = await withdrawWakalaCommission(dbAdmin, roleCheck.user.uid, {
        amount: body.amount !== undefined ? Number(body.amount) : undefined,
        destination: ["float", "wallet", "mpesa"].includes(body.destination) ? body.destination : "float",
        phone: typeof body.phone === "string" ? body.phone : undefined,
        callerIdToken: callerIdToken || undefined,
      });
      if (!result.ok) return res.status(400).json(result);
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Commission withdrawal failed" });
    }
  });

  // Send / Resend Official POS / Wakala Receipt to Customer WhatsApp
  app.post("/api/payments/send-pos-receipt-whatsapp", async (req, res) => {
    try {
      const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, [
        "wakala",
        "vendor",
        "merchant",
        "merchant_pos",
        "agent",
        "admin",
      ]);
      if (!roleCheck.ok) {
        return res.status(roleCheck.status || 401).json({ ok: false, error: roleCheck.error || "Unauthorized" });
      }
      const body = req.body || {};
      const txId = String(body.txId || "").trim();
      if (!txId) return res.status(400).json({ ok: false, error: "Taja txId ya risiti." });

      const lookup = await lookupPublicReceiptById(dbAdmin, txId);
      const paySnap = await dbAdmin.collection("payments").doc(txId).get().catch(() => null);
      const payData = paySnap?.exists ? paySnap.data() || {} : {};
      const rawPhone = String(payData.customerPhone || payData.normalizedPhone || body.customerPhone || "").replace(/\D/g, "");
      if (rawPhone.length < 9) {
        return res.status(400).json({ ok: false, error: "Namba ya WhatsApp ya mteja haikupatikana." });
      }

      const appBase = (process.env.APP_PUBLIC_URL || getPublicAppBaseUrl()).replace(/\/+$/, "");
      const verifyUrl = `${appBase}/verify-receipt/${encodeURIComponent(txId)}`;
      const amount = Number(payData.amount || lookup.receipt?.amount || body.amount || 0);
      const storeName = String(payData.wakalaName || lookup.receipt?.businessName || body.storeName || "PapoPay POS");

      const waRes = await sendMetaOutboundMessage({
        channel: "whatsapp",
        recipientId: rawPhone,
        text:
          `🧾 *RISITI RASMI YA PAPOPAY POS*\n` +
          `🔖 Rejea: *#${txId}*\n\n` +
          `• Duka / Kituo: *${storeName}*\n` +
          `• Kiasi Kilicholipwa: *TZS ${amount.toLocaleString()}/=*\n` +
          `• Njia ya Uthibitisho: *${payData.securityMethod || lookup.receipt?.securityMethod || "Face/Palm + PIN"}*\n\n` +
          `🔎 Hakiki risiti hii mtandaoni:\n${verifyUrl}`,
      });

      return res.json({
        ok: true,
        sent: Boolean(waRes?.sent),
        verifyUrl,
        message: "Risiti imetumwa kikamilifu kwenye WhatsApp ya mteja.",
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to send WhatsApp receipt" });
    }
  });

  // Public Receipt Verification Endpoint (supports POS, Wakala, Bills, NFC & Orders)
  app.get("/api/payments/verify-receipt/:id", async (req, res) => {
    try {
      const result = await lookupPublicReceiptById(dbAdmin, String(req.params.id || ""));
      if (!result.ok) return res.status(404).json(result);
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Verification failed" });
    }
  });

  // Wakala / POS can trigger a private balance WhatsApp delivery directly to customer without seeing it on screen
  app.post("/api/wakala/send-balance-whatsapp", async (req, res) => {
    try {
      const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, [
        "wakala",
        "vendor",
        "merchant",
        "merchant_pos",
        "agent",
        "admin",
      ]);
      if (!roleCheck.ok) {
        return res.status(roleCheck.status || 401).json({ ok: false, error: roleCheck.error || "Unauthorized" });
      }
      const body = req.body || {};
      const customerId = String(body.customerId || "").trim();
      const rawPhone = String(body.customerPhone || body.normalizedPhone || "").trim();
      const digits = rawPhone.replace(/\D/g, "");
      if (digits.length < 9 && !customerId) {
        return res.status(400).json({ ok: false, error: "Namba ya simu ya mteja inahitajika." });
      }
      const summary = await getPapoWalletSummaryAndStatement(dbAdmin, rawPhone, customerId || undefined);
      const targetPhone = String(summary.phone || rawPhone).replace(/\D/g, "");
      if (targetPhone.length < 9) {
        return res.status(400).json({ ok: false, error: "Namba ya WhatsApp ya mteja haijapatikana." });
      }

      const wt = signWhatsAppWalletToken(targetPhone);
      const appBase = (process.env.APP_PUBLIC_URL || getPublicAppBaseUrl()).replace(/\/+$/, "");
      const portalUrl = `${appBase}/papopay?phone=${encodeURIComponent(targetPhone)}${wt ? `&wt=${encodeURIComponent(wt)}` : ""}`;
      const wakalaName = String(body.wakalaName || "Kituo cha PapoPay").trim();

      const waRes = await sendMetaOutboundMessage({
        channel: "whatsapp",
        recipientId: targetPhone,
        text:
          `🔐 *SALIO LAKO LA SIRI — PAPOPAY*\n\n` +
          `👤 Mmiliki: *${summary.displayName || body.customerName || "Mteja wa PapoPay"}*\n` +
          `🆔 Wallet ID: *${summary.walletId || `PP${targetPhone.slice(-7)}`}*\n` +
          `💰 Salio Linalopatikana: *TZS ${Number(summary.walletBalance || 0).toLocaleString()}/=*\n` +
          (summary.reservedBalance ? `⏳ Salio Lililoshikiliwa (Escrow): *TZS ${Number(summary.reservedBalance).toLocaleString()}/=*\n` : "") +
          `⭐ PapoPoints: *${Number(summary.points || 0).toLocaleString()}*\n\n` +
          `🔒 _Ombi limetumwa kupitia ${wakalaName}. Wakala HAJAONA salio lako._\n` +
          `👉 Fungua taarifa kamili: ${portalUrl}`,
      });

      return res.json({
        ok: true,
        sent: Boolean(waRes?.sent),
        message: "Taarifa ya salio imetumwa kwa siri moja kwa moja kwenye WhatsApp ya mteja.",
      });
    } catch (err: any) {
      console.error("[Wakala Send Balance WhatsApp] Error:", err);
      return res.status(500).json({ ok: false, error: "Imeshindikana kutuma salio kwenye WhatsApp ya mteja." });
    }
  });

  // Create Enhanced Payment Link (Authenticated user - binds merchantUid from Bearer token)
  app.post("/api/payments/create-payment-link", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
      }
      if (dbAdmin) {
        const uSnap = await dbAdmin.collection("users").doc(authRes.user.uid).get().catch(() => null);
        if (uSnap?.exists) {
          const unlockCheck = assertWalletOnboardingUnlocked(uSnap.data() || {});
          if (!unlockCheck.ok) {
            return res.status(403).json({ ok: false, code: unlockCheck.code, error: unlockCheck.error });
          }
        }
      }
      const body = req.body || {};
      const amount = Math.round(Number(body.amount || 0));
      if (!Number.isFinite(amount) || amount < 100 || amount > 50_000_000) {
        return res.status(400).json({ ok: false, error: "Weka kiasi halisi kati ya TZS 100 na TZS 50,000,000." });
      }
      const title = String(body.title || "Malipo ya PapoPay").trim();
      const merchantName = String(body.merchantName || body.name || "PapoPay Merchant").trim();
      const merchantPhone = String(body.merchantPhone || body.phone || "").trim();
      const flowsCfg = await getWhatsAppFlowsConfig(dbAdmin).catch(() => null);

      const link = await createEnhancedPaymentLink(dbAdmin, {
        refCode: body.refCode,
        title,
        description: body.description,
        amount,
        merchantName,
        merchantPhone,
        merchantUid: authRes.user.uid,
        merchantWalletId: body.merchantWalletId || null,
        purpose: body.purpose || "payment_request",
        items: Array.isArray(body.items) ? body.items : undefined,
        paymentType: body.paymentType || "payment_link",
        paymentConfiguration: body.paymentConfiguration || flowsCfg?.paymentConfigurationName || undefined,
        expiresInHours: body.expiresInHours,
      });

      const recipientWhatsapp = String(body.sendToWhatsapp || "").replace(/\D/g, "");
      let whatsappDispatched = false;
      if (recipientWhatsapp.length >= 9) {
        const orderInteractive: any = {
          type: "order_details",
          body: {
            text:
              `💳 *${link.merchantName}* — Ombi la Malipo\n` +
              `📦 *${link.title}*\n` +
              `💰 Jumla: *TZS ${link.amount.toLocaleString()}/=*`,
          },
          footer: { text: `PapoPay • Rejea #${link.refCode}` },
          action: {
            name: "review_and_pay",
            parameters: {
              reference_id: link.refCode,
              type: "digital-goods",
              ...(link.paymentConfiguration
                ? { payment_configuration: link.paymentConfiguration }
                : {
                    payment_settings: [
                      {
                        type: "payment_link",
                        payment_link: { uri: link.checkoutUrl },
                      },
                    ],
                  }),
              currency: "TZS",
              total_amount: { value: link.amount, offset: 1 },
              order: {
                status: "pending",
                items: (link.items || []).map((it) => ({
                  retailer_id: link.refCode,
                  name: it.name,
                  amount: { value: it.price, offset: 1 },
                  quantity: it.quantity,
                })),
                subtotal: { value: link.amount, offset: 1 },
              },
            },
          },
          fallbackInteractive: {
            type: "cta_url",
            body: {
              text:
                `💳 *${link.merchantName}* anakudai *TZS ${link.amount.toLocaleString()}/=*\n` +
                `📦 Huduma: *${link.title}*\n` +
                `🔖 Rejea: *#${link.refCode}*`,
            },
            action: {
              name: "cta_url",
              parameters: {
                display_text: "💳 Lipa Sasa",
                url: link.checkoutUrl,
              },
            },
          },
        };
        const sent = await sendMetaOutboundMessage({
          channel: "whatsapp",
          recipientId: recipientWhatsapp,
          text:
            `💳 *${link.merchantName}* anakudai *TZS ${link.amount.toLocaleString()}/=*\n` +
            `📦 ${link.title}\n👉 ${link.checkoutUrl}`,
          interactive: orderInteractive,
        }).catch(() => ({ sent: false }));
        whatsappDispatched = Boolean(sent?.sent);
      }

      return res.status(201).json({
        ok: true,
        link,
        whatsappDispatched,
      });
    } catch (err: any) {
      console.error("[Create Payment Link] Error:", err);
      return res.status(500).json({ ok: false, error: err?.message || "Imeshindwa kutengeneza Link ya Malipo." });
    }
  });

  // Lookup Enhanced Payment Link by refCode (used by /pay?ref=...)
  app.get("/api/payments/payment-link/:refCode", async (req, res) => {
    try {
      const refCode = String(req.params.refCode || "").trim();
      if (!refCode) return res.status(400).json({ ok: false, error: "refCode is required" });
      const link = await getEnhancedPaymentLink(dbAdmin, refCode);
      if (!link) return res.status(404).json({ ok: false, error: "Link ya malipo haikupatikana." });
      const authRes = await verifyUserBearerToken(req.headers.authorization).catch(() => ({ ok: false }));
      const safeLink = authRes.ok
        ? link
        : {
            ...link,
            merchantPhone: undefined,
          };
      return res.json({ ok: true, link: safeLink });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Imeshindwa kusoma link ya malipo." });
    }
  });

  // Send WhatsApp Checkout Button Template (Admin only)
  app.post("/api/payments/send-checkout-template", async (req, res) => {
    const adminAuth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
    if ('error' in adminAuth) {
      return res.status(adminAuth.status).json({ ok: false, error: adminAuth.error });
    }
    try {
      const body = req.body || {};
      const toDigits = String(body.recipientPhone || body.to || "").replace(/\D/g, "");
      if (toDigits.length < 9) {
        return res.status(400).json({ ok: false, error: "Weka namba sahihi ya WhatsApp ya mteja." });
      }
      const amount = Math.max(100, Math.round(Number(body.amount || 0)));
      const itemTitle = String(body.itemTitle || body.title || "Oda ya PapoPay").trim();
      const merchantName = String(body.merchantName || "PapoPay Merchant").trim();
      const templateName = String(body.templateName || "papopay_checkout_prompt").trim();
      const languageCode = String(body.languageCode || "sw").trim();
      const mode = body.mode === "order_details" ? "order_details" : "url_button";

      const flowsCfg = await getWhatsAppFlowsConfig(dbAdmin).catch(() => null);
      const link = await createEnhancedPaymentLink(dbAdmin, {
        refCode: body.refCode,
        title: itemTitle,
        amount,
        merchantName,
        merchantPhone: body.merchantPhone,
        purpose: body.purpose || "payment_request",
        paymentConfiguration: body.paymentConfiguration || flowsCfg?.paymentConfigurationName || undefined,
      });

      const wireTemplate = buildCheckoutButtonTemplateWirePayload({
        recipientId: toDigits,
        templateName,
        languageCode,
        customerName: body.customerName || "Mteja",
        itemTitle: link.title,
        amountTZS: link.amount,
        refCode: link.refCode,
        checkoutUrl: link.checkoutUrl,
        mode,
        paymentConfiguration: link.paymentConfiguration,
      });

      const phoneNumberId = resolveWhatsAppPhoneNumberId(toDigits);
      const token = String(
        process.env.META_WHATSAPP_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN || ""
      ).trim();

      let graphResponse: any = null;
      let sent = false;
      if (phoneNumberId && token) {
        const resp = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(wireTemplate),
        });
        graphResponse = await resp.json().catch(() => ({}));
        sent = resp.ok;
      }

      return res.json({
        ok: true,
        sent,
        link,
        wireTemplate,
        ...(graphResponse ? { graphResponse } : {}),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Checkout template dispatch failed" });
    }
  });

  // Admin Manual Confirmation for Lipa Namba 5656565 / Pending Payments
  app.post("/api/payments/confirm-manual", async (req, res) => {
    try {
      const authRes = await verifyAdminRequest(req.headers.authorization, dbAdmin);
      if ('error' in authRes) {
        return res.status(authRes.status).json({ ok: false, error: authRes.error });
      }
      const { orderId, collection, transactionRef, note } = req.body || {};
      const cleanOrderId = String(orderId || "").trim();
      if (!cleanOrderId || cleanOrderId.length > 128) {
        return res.status(400).json({ ok: false, error: "Kitambulisho cha oda hakipo au si sahihi." });
      }
      const colName: "orders" | "rides" = collection === "rides" ? "rides" : "orders";
      const callerIdToken = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim() || undefined;
      const result = await confirmManualOrderPayment(dbAdmin, {
        orderId: cleanOrderId,
        collection: colName,
        adminUid: authRes.admin.uid,
        adminEmail: authRes.admin.email,
        callerIdToken,
        transactionRef: typeof transactionRef === "string" ? transactionRef.trim().slice(0, 80) : undefined,
        note: typeof note === "string" ? note.trim().slice(0, 200) : undefined,
        onConfirmedPaid: (info) => notifyMongikePaymentPaidToWhatsApp(info, dbAdmin),
      });
      if (!result.ok) {
        return res.status(result.statusCode || 400).json({ ok: false, error: result.error });
      }
      return res.status(200).json(result);
    } catch (err: any) {
      console.error("[Confirm Manual Payment] Error:", err);
      return res.status(500).json({ ok: false, error: "Hitilafu ya seva wakati wa kuthibitisha malipo." });
    }
  });

  // PapoPay Wallet Balance Summary (strictly locked to Owner Bearer, Admin, or HMAC-signed WhatsApp Token)
  app.get("/api/payments/papopay-wallet-balance", async (req, res) => {
    try {
      const phone = String(req.query.phone || "").trim();
      const reqUid = String(req.query.uid || "").trim();
      const waToken = String(req.query.wt || "").trim();
      const rawAuth = String(req.headers.authorization || "");
      const callerIdToken = rawAuth.replace(/^Bearer\s+/i, "").trim() || undefined;

      let boundUid = "";
      if (callerIdToken) {
        const bearerCheck = await verifyUserBearerToken(req.headers.authorization).catch(() => null);
        if (bearerCheck?.ok && bearerCheck.user?.uid) {
          boundUid = bearerCheck.user.uid;
        }
      }

      const effectiveUid = reqUid || boundUid;
      if (phone.replace(/\D/g, "").length < 9 && !effectiveUid) {
        return res.json({
          found: false,
          walletId: "",
          walletBalance: 0,
          reservedBalance: 0,
          points: 0,
          isCardFrozen: false,
          transactions: [],
        });
      }

      const auth = await authorizeWalletOwnerOrAdmin(req.headers.authorization, dbAdmin, {
        uid: effectiveUid || undefined,
        phone: phone || undefined,
        waToken: waToken || undefined,
      });
      if (!auth.ok) {
        return res.status(auth.status).json({
          found: false,
          authRequired: true,
          walletId: "",
          walletBalance: 0,
          reservedBalance: 0,
          points: 0,
          isCardFrozen: false,
          transactions: [],
          error: auth.error,
        });
      }

      const summary = await getPapoWalletSummaryAndStatement(
        dbAdmin,
        phone,
        effectiveUid || undefined,
        callerIdToken
      );
      return res.json({
        found: summary.found,
        uid: summary.uid || null,
        walletId: summary.walletId,
        walletBalance: summary.walletBalance,
        reservedBalance: summary.reservedBalance || 0,
        points: summary.points,
        isCardFrozen: summary.isCardFrozen,
        displayName: summary.displayName || null,
        username: summary.username || null,
        hasPinSet: Boolean(summary.hasPinSet),
        verified: Boolean(summary.verified),
        hasFaceEnrolled: Boolean(summary.hasFaceEnrolled),
        hasPalmEnrolled: Boolean(summary.hasPalmEnrolled),
        hasNidaSet: Boolean(summary.hasNidaSet),
        walletActivated: Boolean(summary.walletActivated),
        activationDepositedTotalTzs: Number(summary.activationDepositedTotalTzs || 0),
        minActivationDepositTzs: Number(summary.minActivationDepositTzs || 10500),
        phone: summary.phone || null,
        transactions: summary.transactions || [],
      });
    } catch {
      return res.json({
        found: false,
        walletId: "",
        walletBalance: 0,
        reservedBalance: 0,
        points: 0,
        isCardFrozen: false,
        username: null,
        hasPinSet: false,
        verified: false,
        hasFaceEnrolled: false,
        hasPalmEnrolled: false,
        hasNidaSet: false,
        walletActivated: false,
        activationDepositedTotalTzs: 0,
        minActivationDepositTzs: 10500,
        transactions: [],
      });
    }
  });

  // Self-service WhatsApp Balance Delivery: sends private balance + signed portal link ONLY to that phone's WhatsApp
  app.post("/api/payments/request-whatsapp-balance", async (req, res) => {
    try {
      const rawPhone = String(req.body?.phone || "").trim();
      const digits = rawPhone.replace(/\D/g, "");
      if (digits.length < 9) {
        return res.status(400).json({ ok: false, error: "Weka namba sahihi ya simu ya Tanzania." });
      }
      const norm9 = digits.slice(-9);
      const waRecipient = `255${norm9}`;
      const summary = await getPapoWalletSummaryAndStatement(dbAdmin, `0${norm9}`);
      const wt = signWhatsAppWalletToken(waRecipient);
      const appBase = (process.env.APP_PUBLIC_URL || getPublicAppBaseUrl()).replace(/\/+$/, "");
      const portalUrl = `${appBase}/papopay?phone=${encodeURIComponent(waRecipient)}${wt ? `&wt=${encodeURIComponent(wt)}` : ""}`;

      const msg = summary.found
        ? `🔐 *SALIO LAKO LA PAPOPAY*\n\n` +
          `👤 Mmiliki: *${summary.displayName || "Mteja wa PapoPay"}*\n` +
          `🆔 Wallet ID: *${summary.walletId}*\n` +
          `💰 Salio: *TZS ${Number(summary.walletBalance || 0).toLocaleString()}/=*\n` +
          (summary.reservedBalance ? `⏳ Escrow: *TZS ${Number(summary.reservedBalance).toLocaleString()}/=*\n` : "") +
          `⭐ PapoPoints: *${Number(summary.points || 0).toLocaleString()}*\n\n` +
          `👉 Fungua akaunti yako salama kwenye kivinjari:\n${portalUrl}`
        : `🔐 *PAPOPAY WALLET*\n\n` +
          `Akaunti ya namba *0${norm9}* bado haijaanza kutumika au haina salio bado.\n` +
          `👉 Fungua au sajili kupitia kiungo hiki:\n${portalUrl}`;

      const waRes = await sendMetaOutboundMessage({
        channel: "whatsapp",
        recipientId: waRecipient,
        text: msg,
      });

      // NEVER return walletBalance in HTTP response
      return res.json({
        ok: true,
        sent: Boolean(waRes?.sent),
        message: "Salio lako na kiungo salama vimetumwa moja kwa moja kwenye WhatsApp ya namba hiyo.",
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Imeshindikana kutuma salio kwenye WhatsApp." });
    }
  });

  // Recent PapoPay P2P recipients (strictly locked to Owner Bearer, Admin, or signed WhatsApp token)
  app.get("/api/payments/papopay-recent-recipients", async (req, res) => {
    try {
      const phone = String(req.query.phone || "").trim();
      const uid = String(req.query.uid || "").trim();
      const waToken = String(req.query.wt || "").trim();
      const auth = await authorizeWalletOwnerOrAdmin(req.headers.authorization, dbAdmin, {
        uid: uid || undefined,
        phone: phone || undefined,
        waToken: waToken || undefined,
      });
      if (!auth.ok) {
        return res.status(auth.status || 401).json({ ok: false, recipients: [], error: auth.error });
      }
      const recipients = await getRecentP2PRecipientsForFlow(dbAdmin, phone || uid);
      return res.json({ ok: true, recipients });
    } catch {
      return res.json({ ok: true, recipients: [] });
    }
  });

  // Branded Visual PapoPay E-Receipt PNG Card for WhatsApp & receipt verification
  app.get("/api/meta/receipt-card/:ref.png", async (req, res) => {
    try {
      const refCode = String(req.params.ref || "PAPOPAY").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) || "PAPOPAY";
      const amountTzs = Math.max(0, Math.round(Number(req.query.amount || 0)));
      const feeTzs = Math.max(0, Math.round(Number(req.query.fee || 0)));
      const title = String(req.query.title || "Malipo ya PapoPay").slice(0, 48);
      const recipientLabel = String(req.query.recipient || "Mteja wa PapoPay").slice(0, 48);
      const senderLabel = req.query.sender ? String(req.query.sender).slice(0, 48) : undefined;
      const methodLabel = String(req.query.method || "PapoPay Wallet").slice(0, 40);
      const token = req.query.token ? String(req.query.token).slice(0, 40) : null;
      const statusText = String(req.query.status || "PAID").toUpperCase().slice(0, 12);
      const verifyUrl = `${getPublicAppBaseUrl()}/pay?ref=${encodeURIComponent(refCode)}`;

      const pngBuffer = await renderPapoPayVisualReceiptPngBuffer({
        refCode,
        title,
        amountTzs,
        feeTzs,
        recipientLabel,
        senderLabel,
        methodLabel,
        verifyUrl,
        token,
        statusText,
      });

      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "public, max-age=86400");
      return res.status(200).send(pngBuffer);
    } catch (err: any) {
      console.error("[Meta Receipt Card PNG] Error:", err);
      return res.status(500).json({ error: err?.message || "Failed to generate receipt card" });
    }
  });

  // Public Treasury Settings & Supported Mobile Money Networks
  app.get("/api/wallet/settings", async (_req, res) => {
    try {
      const settings = await getPapoPayTreasurySettings(dbAdmin);
      return res.json({
        ok: true,
        settings: {
          transferFeePercent: settings.transferFeePercent,
          transferFeeFlat: settings.transferFeeFlat,
          transferFeeMin: settings.transferFeeMin,
          withdrawalFeeMode: settings.withdrawalFeeMode,
          withdrawalMarkupPercent: settings.withdrawalMarkupPercent,
          withdrawalMarkupMin: settings.withdrawalMarkupMin,
          withdrawalFeePercent: settings.withdrawalFeePercent,
          withdrawalFeeMin: settings.withdrawalFeeMin,
          withdrawalMinAmount: settings.withdrawalMinAmount,
          withdrawalMaxAmount: settings.withdrawalMaxAmount,
          wakalaDepositFeePercent: settings.wakalaDepositFeePercent,
          wakalaDepositFeeMin: settings.wakalaDepositFeeMin,
          wakalaDepositCommissionPercent: settings.wakalaDepositCommissionPercent,
          wakalaWithdrawFeePercent: settings.wakalaWithdrawFeePercent,
          wakalaWithdrawFeeMin: settings.wakalaWithdrawFeeMin,
          wakalaWithdrawCommissionPercent: settings.wakalaWithdrawCommissionPercent,
          defaultMerchantFeePercent: settings.defaultMerchantFeePercent,
          depositFeePercent: settings.depositFeePercent,
          depositFeeMin: settings.depositFeeMin,
          facePayDefaultDailyLimit: settings.facePayDefaultDailyLimit,
          lipaNambaNumber: settings.lipaNambaNumber,
          lipaNambaName: settings.lipaNambaName,
          enabledNetworks: settings.enabledNetworks,
          features: settings.features,
          b2cProvider: settings.b2cProvider,
          daliPayDisbursementApiDisabled: settings.daliPayDisbursementApiDisabled,
          clickpesaConfigured: getClickPesaConfig().configured,
          snippeConfigured: getSnippeConfig().configured,
          networks: SUPPORTED_MOBILE_MONEY_NETWORKS.map((n) => ({
            ...n,
            enabled: settings.enabledNetworks[n.id] !== false,
          })),
        },
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to load settings" });
    }
  });

  // Verified Recipient Lookup (@username, Wallet ID, or Phone) - requires signed-in user or valid WhatsApp wallet token
  app.get("/api/wallet/recipient-lookup", async (req, res) => {
    try {
      const q = String(req.query.q || "").trim();
      if (!q || q.length < 2) {
        return res.json({ ok: true, found: false });
      }
      let authorized = false;
      if (req.headers.authorization) {
        const authRes = await verifyUserBearerToken(req.headers.authorization);
        if (authRes.ok && authRes.user) authorized = true;
      }
      const wt = String(req.query.wt || "").trim();
      const senderPhone = String(req.query.senderPhone || "").trim();
      if (!authorized && wt && senderPhone && verifyWhatsAppWalletToken(wt, senderPhone)) {
        authorized = true;
      }
      if (!authorized) {
        return res.status(401).json({ ok: false, found: false, error: "Uthibitisho wa akaunti unahitajika." });
      }
      const profile = await lookupP2PRecipientVerified(dbAdmin, q);
      return res.json({
        ok: true,
        ...profile,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, found: false, error: err?.message || "Lookup failed" });
    }
  });

  // Set or Update @username and Transaction PIN (requires verified Bearer OR signed WhatsApp Wallet Token)
  app.post("/api/wallet/profile", async (req, res) => {
    try {
      const body = req.body || {};
      let boundUid: string | undefined;
      if (req.headers.authorization) {
        const authRes = await verifyUserBearerToken(req.headers.authorization);
        if (!authRes.ok || !authRes.user) {
          return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
        }
        boundUid = authRes.user.uid;
      }

      const phone = typeof body.phone === "string" ? body.phone.trim() : undefined;
      const waToken = typeof body.waToken === "string" ? body.waToken.trim() : typeof body.wt === "string" ? body.wt.trim() : "";
      const hasValidWaToken = Boolean(phone && waToken && verifyWhatsAppWalletToken(waToken, phone));
      const callerIdToken = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim() || undefined;

      if (!boundUid && !hasValidWaToken) {
        return res.status(401).json({ ok: false, error: "Ingia kwenye akaunti au fungua kupitia kiungo salama cha WhatsApp." });
      }

      const result = await updateWalletSecurityProfile(dbAdmin, {
        uid: boundUid,
        phone: hasValidWaToken || boundUid ? phone : undefined,
        allowPhoneUpdate: Boolean(boundUid && phone && phone.replace(/\D/g, "").length >= 9),
        callerIdToken,
        displayName: typeof body.displayName === "string" ? body.displayName : undefined,
        username: typeof body.username === "string" ? body.username : undefined,
        nidaNumber: typeof body.nidaNumber === "string" ? body.nidaNumber : undefined,
        newPin: typeof body.newPin === "string" ? body.newPin : undefined,
        currentPin: typeof body.currentPin === "string" ? body.currentPin : undefined,
      });

      if (!result.ok) {
        return res.status(400).json(result);
      }
      return res.status(200).json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Profile update failed" });
    }
  });

  // Atomic, PIN-verified, Idempotent PapoPay-to-PapoPay Transfer (strictly bound to Bearer UID or HMAC wt)
  app.post("/api/wallet/transfer", async (req, res) => {
    try {
      const body = req.body || {};
      let boundUid: string | undefined;
      if (req.headers.authorization) {
        const authRes = await verifyUserBearerToken(req.headers.authorization);
        if (!authRes.ok || !authRes.user) {
          return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
        }
        boundUid = authRes.user.uid;
      }

      const senderPhone = typeof body.senderPhone === "string" ? body.senderPhone.trim() : undefined;
      const waToken = typeof body.waToken === "string" ? body.waToken.trim() : typeof body.wt === "string" ? body.wt.trim() : "";
      const hasValidWaToken = Boolean(senderPhone && waToken && verifyWhatsAppWalletToken(waToken, senderPhone));

      if (!boundUid && !hasValidWaToken) {
        return res.status(401).json({ ok: false, error: "Tafadhali ingia kwenye akaunti yako ya PapoPay." });
      }

      const result = await executeSecureP2PTransfer(dbAdmin, {
        senderUid: boundUid,
        senderPhone: hasValidWaToken ? senderPhone : undefined,
        recipientQuery: String(body.recipientQuery || body.recipient || ""),
        amount: Number(body.amount || 0),
        pin: String(body.pin || ""),
        idempotencyKey: typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : undefined,
        note: typeof body.note === "string" ? body.note.trim().slice(0, 140) : undefined,
        channel: "web",
      });

      if (!result.ok) {
        const status =
          result.code === "LOCKED"
            ? 429
            : result.code === "INVALID_PIN" || result.code === "PIN_NOT_SET" || result.code === "PIN_REQUIRED"
            ? 403
            : result.code === "RECIPIENT_NOT_FOUND"
            ? 404
            : 400;
        return res.status(status).json(result);
      }

      if (!result.duplicate) {
        const recDigits = String(result.recipient?.phone || "").replace(/\D/g, "");
        if (recDigits.length >= 9) {
          sendMetaOutboundMessage({
            channel: "whatsapp",
            recipientId: recDigits,
            text:
              `💸 *UMEPOKEA PESA PAPOPAY!*\n` +
              `🔖 Rejea: *#${result.refCode}*\n\n` +
              `• Kutoka kwa: *${result.sender?.displayName || "PapoPay User"}*${result.sender?.username ? ` (${result.sender.username})` : ""}\n` +
              `• Kiasi: *TZS ${Number(result.amount || 0).toLocaleString()}/=*\n` +
              `• Ada: *TZS 0* ✅`,
          }).catch(() => {});
        }
      }

      return res.status(200).json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, reason: err?.message || "Transfer failed" });
    }
  });

  // Atomic, PIN-verified, Idempotent Mobile Money Withdrawal (strictly bound to Bearer UID or HMAC wt)
  app.post("/api/wallet/withdraw", async (req, res) => {
    try {
      const body = req.body || {};
      let boundUid: string | undefined;
      if (req.headers.authorization) {
        const authRes = await verifyUserBearerToken(req.headers.authorization);
        if (!authRes.ok || !authRes.user) {
          return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
        }
        boundUid = authRes.user.uid;
      }

      const senderPhone = typeof body.senderPhone === "string" ? body.senderPhone.trim() : undefined;
      const waToken = typeof body.waToken === "string" ? body.waToken.trim() : typeof body.wt === "string" ? body.wt.trim() : "";
      const hasValidWaToken = Boolean(senderPhone && waToken && verifyWhatsAppWalletToken(waToken, senderPhone));

      if (!boundUid && !hasValidWaToken) {
        return res.status(401).json({ ok: false, error: "Tafadhali ingia kwenye akaunti yako ya PapoPay." });
      }

      const result = await executeSecureMobileWithdrawal(dbAdmin, {
        senderUid: boundUid,
        senderPhone: hasValidWaToken ? senderPhone : undefined,
        network: String(body.network || ""),
        recipientPhone: String(body.recipientPhone || ""),
        amount: Number(body.amount || 0),
        pin: String(body.pin || ""),
        idempotencyKey: typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : undefined,
        note: typeof body.note === "string" ? body.note.trim().slice(0, 140) : undefined,
        channel: "web",
      });

      if (!result.ok) {
        const status =
          result.code === "LOCKED"
            ? 429
            : result.code === "INVALID_PIN" || result.code === "PIN_NOT_SET" || result.code === "PIN_REQUIRED"
            ? 403
            : 400;
        return res.status(status).json(result);
      }

      if (!result.duplicate && result.status === "pending") {
        let adminPhone = (process.env.ADMIN_WHATSAPP_PHONE || process.env.OWNER_WHATSAPP_PHONE || "").trim();
        if (!adminPhone) {
          const opsSettings = await getOpsAutomationSettings(dbAdmin).catch(() => null);
          adminPhone = String(opsSettings?.adminPhone || "").trim();
        }
        const adminDigits = adminPhone.replace(/\D/g, "");
        if (adminDigits.length >= 9) {
          sendMetaOutboundMessage({
            channel: "whatsapp",
            recipientId: adminDigits,
            text:
              `📱 *OMBI JIPYA LA KUTOA PESA (${result.networkLabel || result.network})*\n` +
              `🔖 Rejea: *#${result.refCode}*\n\n` +
              `• Simu ya Mpokeaji: *${result.recipientPhone}*\n` +
              `• Kiasi: *TZS ${Number(result.amount || 0).toLocaleString()}/=*\n` +
              `• Ada: *TZS ${Number(result.fee || 0).toLocaleString()}/=*\n\n` +
              `_Fedha zimewekwa kwenye Reserved Escrow. Kamilisha kupitia Admin Dashboard -> Financial Treasury._`,
          }).catch(() => {});
        }
      }

      return res.status(200).json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, reason: err?.message || "Withdrawal failed" });
    }
  });

  // Wallet Deposit Initiation (ClickPesa USSD Push / Mongike / Lipa Namba)
  app.post("/api/wallet/deposit", async (req, res) => {
    try {
      const body = req.body || {};
      let boundUid: string | undefined;
      if (req.headers.authorization) {
        const authRes = await verifyUserBearerToken(req.headers.authorization);
        if (!authRes.ok || !authRes.user) {
          return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
        }
        boundUid = authRes.user.uid;
      }

      const rawPhone = typeof body.phoneNumber === "string" ? body.phoneNumber.trim() : typeof body.phone === "string" ? body.phone.trim() : "";
      const waToken = typeof body.waToken === "string" ? body.waToken.trim() : typeof body.wt === "string" ? body.wt.trim() : "";
      const hasValidWaToken = Boolean(rawPhone && waToken && verifyWhatsAppWalletToken(waToken, rawPhone));

      if (!boundUid && !hasValidWaToken) {
        return res.status(401).json({ ok: false, error: "Tafadhali ingia kwenye akaunti yako ya PapoPay." });
      }

      const amount = Math.round(Number(body.amount || 0));
      if (!Number.isFinite(amount) || amount < 500 || amount > 5_000_000) {
        return res.status(400).json({ ok: false, error: "Kiasi cha kuweka lazima kiwe kati ya TZS 500 na TZS 5,000,000." });
      }

      const method =
        body.method === "mongike"
          ? "mongike"
          : body.method === "lipanamba"
          ? "lipanamba"
          : body.method === "snippe_ussd"
          ? "snippe_ussd"
          : "clickpesa_ussd";
      const cleanMsisdn = normalizePhoneForDaliPay(rawPhone);
      if (method !== "lipanamba" && cleanMsisdn.replace(/\D/g, "").length < 9) {
        return res.status(400).json({ ok: false, error: "Weka namba sahihi ya simu ya Tanzania (mf. 0712345678)." });
      }

      const walletUser = await findOrEnsureWalletUser(dbAdmin, {
        uid: boundUid,
        phone: rawPhone || undefined,
        createIfMissing: true,
      });
      if (!walletUser) {
        return res.status(404).json({ ok: false, error: "Akaunti ya PapoPay haikupatikana." });
      }

      const isActivated = isUserWalletActivated(walletUser.data);
      if (!isActivated && amount < ACTIVATION_MIN_DEPOSIT_TZS) {
        return res.status(400).json({
          ok: false,
          code: "ACTIVATION_MIN_DEPOSIT",
          error: `Kiwango cha chini cha kuwasha pochi ya PapoPay kwa mara ya kwanza ni TZS ${ACTIVATION_MIN_DEPOSIT_TZS.toLocaleString()}.`,
        });
      }

      const settings = await getPapoPayTreasurySettings(dbAdmin);
      const depFee = computeDepositFeeBreakdown(amount, settings);
      const refPrefix = method === "snippe_ussd" ? "SNDEP" : "CPDEP";
      const refCode = `${refPrefix}-${String(Date.now()).slice(-7)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const nowIso = new Date().toISOString();
      const nowMs = Date.now();
      const formattedPhone = cleanMsisdn ? `+${cleanMsisdn}` : String(walletUser.data?.phone || "");

      await dbAdmin.collection("wallet_deposits").doc(refCode).set({
        reference: refCode,
        uid: walletUser.uid,
        phone: formattedPhone,
        method,
        principalAmount: depFee.amount,
        platformFee: depFee.platformFee,
        totalPayable: depFee.totalPayable,
        status: "pending",
        createdAt: nowIso,
        createdAtMs: nowMs,
        updatedAt: nowIso,
      });

      if (method === "snippe_ussd") {
        const publicBase = (process.env.APP_PUBLIC_URL || getPublicAppBaseUrl()).replace(/\/+$/, "");
        const webhookUrl =
          publicBase && !publicBase.includes("localhost") && !publicBase.includes("127.0.0.1")
            ? `${publicBase}/webhooks/snippe`
            : undefined;
        const snRes = await initiateSnippeMobileDeposit({
          reference: refCode,
          amount: depFee.totalPayable,
          phoneNumber: cleanMsisdn,
          customerName: walletUser.data?.displayName || walletUser.data?.fullName || "Mteja wa PapoPay",
          customerEmail: typeof walletUser.data?.email === "string" ? walletUser.data.email : undefined,
          webhookUrl,
        });

        if (snRes.ok) {
          await dbAdmin.collection("wallet_deposits").doc(refCode).set(
            {
              status: "pending_ussd",
              provider: "snippe_api",
              gatewayRef: snRes.gatewayRef || refCode,
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          );
          return res.json({
            ok: true,
            status: "pending_ussd",
            method: "snippe_ussd",
            snippeConfigured: true,
            refCode,
            gatewayRef: snRes.gatewayRef || refCode,
            principalAmount: depFee.amount,
            fee: depFee.platformFee,
            totalPayable: depFee.totalPayable,
            message: snRes.message,
          });
        }

        if (!snRes.configured) {
          await dbAdmin.collection("orders").doc(refCode).set({
            id: refCode,
            orderType: "wallet_topup",
            paymentPurpose: "wallet_topup",
            uid: walletUser.uid,
            payerUid: walletUser.uid,
            buyerPhone: formattedPhone,
            customerPhone: formattedPhone,
            customerName: walletUser.data?.displayName || walletUser.data?.fullName || "Mteja wa PapoPay",
            paymentMethod: "lipanamba",
            lipaNambaRef: refCode,
            amount: depFee.amount,
            totalAmount: depFee.totalPayable,
            platformFee: depFee.platformFee,
            paymentStatus: "pending",
            status: "awaiting_payment",
            createdAt: nowIso,
            createdAtMs: nowMs,
          });
          return res.json({
            ok: true,
            status: "awaiting_payment",
            method: "lipanamba",
            snippeConfigured: false,
            fallbackReason: snRes.message,
            refCode,
            lipaNambaNumber: settings.lipaNambaNumber,
            lipaNambaName: settings.lipaNambaName,
            principalAmount: depFee.amount,
            fee: depFee.platformFee,
            totalPayable: depFee.totalPayable,
            message: `Snippe API key haijawekwa bado. Lipa TZS ${depFee.totalPayable.toLocaleString()} kwenda Lipa Namba ${settings.lipaNambaNumber} (${settings.lipaNambaName}) yenye rejea #${refCode}.`,
          });
        }

        return res.status(400).json({ ok: false, error: snRes.message, refCode });
      }

      if (method === "clickpesa_ussd") {
        const cpRes = await initiateClickPesaUssdDeposit({
          reference: refCode,
          amount: depFee.totalPayable,
          phoneNumber: cleanMsisdn,
          currency: "TZS",
        });

        if (cpRes.ok) {
          await dbAdmin.collection("wallet_deposits").doc(refCode).set(
            {
              status: "pending_ussd",
              gatewayRef: cpRes.gatewayRef || refCode,
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          );
          return res.json({
            ok: true,
            status: "pending_ussd",
            method: "clickpesa_ussd",
            clickpesaConfigured: true,
            refCode,
            gatewayRef: cpRes.gatewayRef || refCode,
            principalAmount: depFee.amount,
            fee: depFee.platformFee,
            totalPayable: depFee.totalPayable,
            message: cpRes.message,
          });
        }

        if (!cpRes.configured) {
          // Graceful fallback to Lipa Namba order so customer can deposit seamlessly even before ClickPesa keys are pasted
          await dbAdmin.collection("orders").doc(refCode).set({
            id: refCode,
            orderType: "wallet_topup",
            paymentPurpose: "wallet_topup",
            uid: walletUser.uid,
            payerUid: walletUser.uid,
            buyerPhone: formattedPhone,
            customerPhone: formattedPhone,
            customerName: walletUser.data?.displayName || walletUser.data?.fullName || "Mteja wa PapoPay",
            paymentMethod: "lipanamba",
            lipaNambaRef: refCode,
            amount: depFee.amount,
            totalAmount: depFee.totalPayable,
            platformFee: depFee.platformFee,
            paymentStatus: "pending",
            status: "awaiting_payment",
            createdAt: nowIso,
            createdAtMs: nowMs,
          });
          return res.json({
            ok: true,
            status: "awaiting_payment",
            method: "lipanamba",
            clickpesaConfigured: false,
            refCode,
            lipaNambaNumber: settings.lipaNambaNumber,
            lipaNambaName: settings.lipaNambaName,
            principalAmount: depFee.amount,
            fee: depFee.platformFee,
            totalPayable: depFee.totalPayable,
            message: `ClickPesa USSD bado haijawekewa API keys. Lipa TZS ${depFee.totalPayable.toLocaleString()} kwenda Lipa Namba ${settings.lipaNambaNumber} (${settings.lipaNambaName}) au weka pesa kwa Wakala wa PapoPay.`,
          });
        }

        await dbAdmin.collection("wallet_deposits").doc(refCode).set(
          { status: "failed", failureReason: cpRes.message, updatedAt: new Date().toISOString() },
          { merge: true }
        );
        return res.status(400).json({ ok: false, error: cpRes.message });
      }

      // Mongike or Lipa Namba order creation
      await dbAdmin.collection("orders").doc(refCode).set({
        id: refCode,
        orderType: "wallet_topup",
        paymentPurpose: "wallet_topup",
        uid: walletUser.uid,
        payerUid: walletUser.uid,
        buyerPhone: formattedPhone,
        customerPhone: formattedPhone,
        customerName: walletUser.data?.displayName || walletUser.data?.fullName || "Mteja wa PapoPay",
        paymentMethod: method,
        lipaNambaRef: refCode,
        amount: depFee.amount,
        totalAmount: depFee.totalPayable,
        platformFee: depFee.platformFee,
        paymentStatus: "pending",
        status: "awaiting_payment",
        createdAt: nowIso,
        createdAtMs: nowMs,
      });

      if (method === "mongike") {
        const mkRes = await initiateMongikePayment({
          orderId: refCode,
          amount: depFee.totalPayable,
          buyerPhone: cleanMsisdn,
          feePayer: "CUSTOMER",
          collection: "orders",
        });
        return res.json({
          ok: true,
          status: "pending_ussd",
          method: "mongike",
          refCode,
          principalAmount: depFee.amount,
          fee: depFee.platformFee,
          totalPayable: depFee.totalPayable,
          message: mkRes?.message || "Ombi la malipo limetumwa kwenye simu yako. Ingiza PIN kuthibitisha.",
          raw: mkRes,
        });
      }

      return res.json({
        ok: true,
        status: "awaiting_payment",
        method: "lipanamba",
        refCode,
        lipaNambaNumber: settings.lipaNambaNumber,
        lipaNambaName: settings.lipaNambaName,
        principalAmount: depFee.amount,
        fee: depFee.platformFee,
        totalPayable: depFee.totalPayable,
        message: `Lipa TZS ${depFee.totalPayable.toLocaleString()} kwenda Lipa Namba ${settings.lipaNambaNumber} (${settings.lipaNambaName}) kisha bofya Thibitisha Malipo.`,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Imeshindwa kuanzisha muamala wa kuweka pesa." });
    }
  });

  // Unified Wallet Ledger History (strictly locked to Owner Bearer, Admin, or HMAC-signed WhatsApp Token)
  app.get("/api/wallet/transactions", async (req, res) => {
    try {
      let boundUid: string | undefined;
      if (req.headers.authorization) {
        const authRes = await verifyUserBearerToken(req.headers.authorization);
        if (authRes.ok) {
          boundUid = authRes.user.uid;
        }
      }
      const reqUid = typeof req.query.uid === "string" ? req.query.uid.trim() : undefined;
      const uid = boundUid || reqUid;
      const phone = typeof req.query.phone === "string" ? req.query.phone.trim() : undefined;
      const waToken = typeof req.query.wt === "string" ? req.query.wt.trim() : undefined;
      const limitNum = Number(req.query.limit || 50);

      if (!uid && (!phone || phone.replace(/\D/g, "").length < 9)) {
        return res.json({ ok: true, transactions: [] });
      }

      const auth = await authorizeWalletOwnerOrAdmin(req.headers.authorization, dbAdmin, {
        uid,
        phone,
        waToken,
      });
      if (!auth.ok) {
        return res.status(auth.status).json({
          ok: false,
          authRequired: true,
          transactions: [],
          error: auth.error,
        });
      }

      const callerIdToken = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim() || undefined;
      const transactions = await getUserWalletTransactions(dbAdmin, {
        uid,
        phone,
        limit: limitNum,
        callerIdToken,
      });
      return res.json({ ok: true, transactions });
    } catch (err: any) {
      return res.status(500).json({ ok: false, transactions: [], error: err?.message || "Failed to load transactions" });
    }
  });

  // Customer Bill Payments (LUKU / DAWASA / AzamTV / DStv / Vocha)
  app.post("/api/wallet/pay-bill", async (req, res) => {
    try {
      const body = req.body || {};
      let boundUid: string | undefined;
      if (req.headers.authorization) {
        const authRes = await verifyUserBearerToken(req.headers.authorization);
        if (!authRes.ok || !authRes.user) {
          return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
        }
        boundUid = authRes.user.uid;
      }
      const senderPhone = typeof body.phone === "string" ? body.phone.trim() : undefined;
      const waToken = typeof body.waToken === "string" ? body.waToken.trim() : typeof body.wt === "string" ? body.wt.trim() : "";
      const hasValidWaToken = Boolean(senderPhone && waToken && verifyWhatsAppWalletToken(waToken, senderPhone));
      if (!boundUid && !hasValidWaToken) {
        return res.status(401).json({ ok: false, error: "Tafadhali ingia kwenye akaunti yako ya PapoPay." });
      }

      const result = await executeCustomerBillPayment(dbAdmin, {
        uid: boundUid,
        phone: hasValidWaToken ? senderPhone : undefined,
        billType: ["luku", "dawasa", "tv", "vocha"].includes(body.billType) ? body.billType : "dawasa",
        provider: String(body.provider || "LUKU"),
        accountNumber: String(body.accountNumber || ""),
        amount: Number(body.amount || 0),
        pin: typeof body.pin === "string" ? body.pin : undefined,
      });
      if (!result.ok) {
        return res.status(result.code === "INVALID_PIN" || result.code === "LOCKED" ? 403 : 400).json(result);
      }

      const notifyDigits = String(result.phone || senderPhone || "").replace(/\D/g, "");
      if (notifyDigits.length >= 9) {
        sendMetaOutboundMessage({
          channel: "whatsapp",
          recipientId: notifyDigits,
          text:
            `🧾 *RISITI YA MALIPO YA BILI (#${result.txId})*\n\n` +
            `• Huduma: *${body.provider || body.billType}*\n` +
            `• Akaunti / Mita: *${body.accountNumber}*\n` +
            (result.lukuToken ? `⚡ *TOKEN YA LUKU:*\n*${result.lukuToken}*\n• Units: *${result.unitsKwh} kWh*\n` : "") +
            `• Kiasi: *TZS ${Number(body.amount || 0).toLocaleString()}/=*\n` +
            `• Salio Jipya: *TZS ${Number(result.newBalance || 0).toLocaleString()}/=*`,
        }).catch(() => {});
      }
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Bill payment failed" });
    }
  });

  // Customer NFC Tap-to-Pay (Restaurant / Daladala / Retail)
  app.post("/api/wallet/nfc-pay", async (req, res) => {
    try {
      const body = req.body || {};
      let boundUid: string | undefined;
      if (req.headers.authorization) {
        const authRes = await verifyUserBearerToken(req.headers.authorization);
        if (!authRes.ok || !authRes.user) {
          return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
        }
        boundUid = authRes.user.uid;
      }
      const senderPhone = typeof body.phone === "string" ? body.phone.trim() : undefined;
      const waToken = typeof body.waToken === "string" ? body.waToken.trim() : typeof body.wt === "string" ? body.wt.trim() : "";
      const hasValidWaToken = Boolean(senderPhone && waToken && verifyWhatsAppWalletToken(waToken, senderPhone));
      if (!boundUid && !hasValidWaToken) {
        return res.status(401).json({ ok: false, error: "Tafadhali ingia kwenye akaunti yako ya PapoPay." });
      }

      const result = await executeCustomerNfcPay(dbAdmin, {
        uid: boundUid,
        phone: hasValidWaToken ? senderPhone : undefined,
        txId: typeof body.txId === "string" ? body.txId : typeof body.idempotencyKey === "string" ? body.idempotencyKey : undefined,
        merchantName: String(body.merchantName || "PapoPay NFC"),
        description: String(body.description || "NFC Tap-to-Pay"),
        category: ["restaurant", "transport", "retail"].includes(body.category) ? body.category : "restaurant",
        amount: Number(body.amount || 0),
        pin: typeof body.pin === "string" ? body.pin : undefined,
      });
      if (!result.ok) {
        return res.status(result.code === "INVALID_PIN" || result.code === "LOCKED" ? 403 : 400).json(result);
      }

      const notifyDigits = String(result.phone || senderPhone || "").replace(/\D/g, "");
      if (!result.deduped && notifyDigits.length >= 9) {
        sendMetaOutboundMessage({
          channel: "whatsapp",
          recipientId: notifyDigits,
          text:
            `📲 *MALIPO YA NFC YAMEKAMILIKA (#${result.txId})*\n\n` +
            `• Sehemu: *${body.merchantName || "NFC Terminal"}*\n` +
            `• Kiasi: *TZS ${Number(body.amount || 0).toLocaleString()}/=*\n` +
            `• Salio Jipya: *TZS ${Number(result.newBalance || 0).toLocaleString()}/=*`,
        }).catch(() => {});
      }
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "NFC payment failed" });
    }
  });

  // Customer Station QR / Station Code + PIN Payment (Wakala Cash-Out or Merchant POS Pay)
  app.post("/api/wallet/station-pay", async (req, res) => {
    try {
      const body = req.body || {};
      let boundUid: string | undefined;
      if (req.headers.authorization) {
        const authRes = await verifyUserBearerToken(req.headers.authorization);
        if (!authRes.ok || !authRes.user) {
          return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
        }
        boundUid = authRes.user.uid;
      }
      const senderPhone = typeof body.phone === "string" ? body.phone.trim() : undefined;
      const waToken = typeof body.waToken === "string" ? body.waToken.trim() : typeof body.wt === "string" ? body.wt.trim() : "";
      const hasValidWaToken = Boolean(senderPhone && waToken && verifyWhatsAppWalletToken(waToken, senderPhone));
      if (!boundUid && !hasValidWaToken) {
        return res.status(401).json({ ok: false, error: "Tafadhali ingia kwenye akaunti yako ya PapoPay." });
      }

      const result = await executeStationQrPayment(dbAdmin, {
        uid: boundUid,
        phone: hasValidWaToken ? senderPhone : undefined,
        txId: typeof body.txId === "string" ? body.txId : typeof body.idempotencyKey === "string" ? body.idempotencyKey : undefined,
        stationCode: String(body.stationCode || ""),
        operation: body.operation === "merchant_pay" ? "merchant_pay" : "wakala_withdraw",
        amount: Number(body.amount || 0),
        pin: String(body.pin || ""),
        note: typeof body.note === "string" ? body.note : undefined,
      });
      if (!result.ok) {
        return res.status(result.code === "INVALID_PIN" || result.code === "PIN_NOT_SET" || result.code === "LOCKED" ? 403 : 400).json(result);
      }
      const notifyDigits = String(result.phone || senderPhone || "").replace(/\D/g, "");
      if (!result.deduped && notifyDigits.length >= 9) {
        sendMetaOutboundMessage({
          channel: "whatsapp",
          recipientId: notifyDigits,
          text:
            `✅ *MUAMALA WA KITUO UMEKAMILIKA (#${result.txId})*\n\n` +
            `• Kituo: *${result.stationName}*\n` +
            `• Kiasi: *TZS ${Number(body.amount || 0).toLocaleString()}/=*\n` +
            `• Salio Jipya: *TZS ${Number(result.newBalance || 0).toLocaleString()}/=*`,
        }).catch(() => {});
      }
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Station payment failed" });
    }
  });

  app.get("/api/wallet/stations", async (req, res) => {
    try {
      let authorized = false;
      if (req.headers.authorization) {
        const authRes = await verifyUserBearerToken(req.headers.authorization);
        if (authRes.ok && authRes.user) authorized = true;
      }
      const phone = typeof req.query.phone === "string" ? req.query.phone.trim() : "";
      const waToken = typeof req.query.waToken === "string" ? req.query.waToken.trim() : "";
      if (!authorized && phone && waToken && verifyWhatsAppWalletToken(waToken, phone)) {
        authorized = true;
      }
      if (!authorized) {
        return res.status(401).json({ ok: false, stations: [], error: "Unauthorized" });
      }
      const stations = await listPublicVerifiedStations(dbAdmin);
      return res.json({ ok: true, stations });
    } catch (err: any) {
      return res.status(500).json({ ok: false, stations: [], error: err?.message || "Failed to load stations" });
    }
  });

  // Student Smart Cards & Virtual Mastercard Endpoints (Per-User Server-Persisted)
  app.get("/api/wallet/student-cards", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
      }
      const cards = await listCustomerStudentCards(dbAdmin, authRes.user.uid);
      return res.json({ ok: true, cards });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to load student cards" });
    }
  });

  app.post("/api/wallet/student-cards", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
      }
      const body = req.body || {};
      const result = await saveCustomerStudentCard(dbAdmin, authRes.user.uid, {
        studentName: String(body.studentName || ""),
        schoolName: String(body.schoolName || ""),
        dailyLimit: Number(body.dailyLimit || 2000),
      });
      if (!result.ok) return res.status(400).json(result);
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to save student card" });
    }
  });

  app.post("/api/wallet/student-cards/topup", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
      }
      const body = req.body || {};
      const result = await topUpCustomerStudentCard(dbAdmin, authRes.user.uid, {
        cardId: String(body.cardId || ""),
        amount: Number(body.amount || 0),
        pin: typeof body.pin === "string" ? body.pin : undefined,
      });
      if (!result.ok) return res.status(400).json(result);
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Top-up failed" });
    }
  });

  app.get("/api/wallet/virtual-card", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
      }
      const userDoc = await dbAdmin.collection("users").doc(authRes.user.uid).get().catch(() => null);
      const userData = userDoc?.exists ? userDoc.data() || {} : {};
      const holderName = String(
        userData.displayName || userData.name || authRes.user.email?.split("@")[0] || authRes.user.phoneNumber || ""
      ).trim() || undefined;
      const card = await getOrInitCustomerVirtualCard(dbAdmin, authRes.user.uid, holderName);
      return res.json({ ok: true, card });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to load virtual card" });
    }
  });

  app.post("/api/wallet/virtual-card", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
      }
      const body = req.body || {};
      const result = await updateCustomerVirtualCard(dbAdmin, authRes.user.uid, {
        isFrozen: typeof body.isFrozen === "boolean" ? body.isFrozen : undefined,
        dailyLimit: body.dailyLimit !== undefined ? Number(body.dailyLimit) : undefined,
        regenerateCvv: Boolean(body.regenerateCvv),
      });
      if (!result.ok) return res.status(400).json(result);
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to update virtual card" });
    }
  });

  app.get("/api/wallet/notifications", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
      }
      const notifications = await listCustomerNotifications(dbAdmin, authRes.user.uid, Number(req.query.limit || 40));
      return res.json({ ok: true, notifications });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to load notifications" });
    }
  });

  app.post("/api/wallet/notifications/read", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
      }
      const result = await markCustomerNotificationsRead(dbAdmin, authRes.user.uid, req.body?.ids);
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to update notifications" });
    }
  });

  // Admin Treasury Overview (Pending Withdrawals, Ledger, Audit Logs, Settings & Fees)
  app.get("/api/admin/wallet/overview", async (req, res) => {
    try {
      const authRes = await verifyAdminRequest(req.headers.authorization, dbAdmin);
      if ('error' in authRes) {
        return res.status(authRes.status).json({ ok: false, error: authRes.error });
      }
      const settings = await getPapoPayTreasurySettings(dbAdmin);

      const [disbSnap, txSnap, auditSnap, usersSnap] = await Promise.all([
        dbAdmin.collection("disbursements").limit(120).get().catch(() => ({ docs: [] })),
        dbAdmin.collection("wallet_transactions").limit(150).get().catch(() => ({ docs: [] })),
        dbAdmin.collection("admin_audit_logs").limit(80).get().catch(() => ({ docs: [] })),
        dbAdmin.collection("users").limit(250).get().catch(() => ({ docs: [] })),
      ]);

      const disbursements = (disbSnap.docs || [])
        .map((d: any) => ({ id: d.id, ...(d.data() || {}) }))
        .sort((a: any, b: any) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0));

      const transactions = (txSnap.docs || [])
        .map((d: any) => ({ id: d.id, ...(d.data() || {}) }))
        .sort((a: any, b: any) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0));

      const auditLogs = (auditSnap.docs || [])
        .map((d: any) => ({ id: d.id, ...(d.data() || {}) }))
        .sort((a: any, b: any) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0));

      let totalAvailableFloat = 0;
      let totalReservedFloat = 0;
      for (const u of usersSnap.docs || []) {
        const ud = u.data() || {};
        totalAvailableFloat += Number(ud.walletBalance || 0);
        totalReservedFloat += Number(ud.reservedBalance || 0);
      }

      const pendingDisbursements = disbursements.filter(
        (d: any) =>
          d.status === "pending" ||
          d.status === "pending_admin_settlement" ||
          d.status === "pending_provider_webhook" ||
          d.status === "processing"
      );
      const pendingWithdrawalAmount = pendingDisbursements.reduce(
        (sum: number, d: any) => sum + Number(d.amount || 0),
        0
      );
      const collectedFees = transactions
        .filter((t: any) => t.type === "TRANSACTION_FEE" || (t.type === "MOBILE_MONEY_WITHDRAWAL" && t.status === "completed"))
        .reduce((sum: number, t: any) => sum + Number(t.type === "TRANSACTION_FEE" ? t.amount || 0 : t.fee || 0), 0);

      return res.json({
        ok: true,
        summary: {
          totalAvailableFloat,
          totalReservedFloat,
          pendingCount: pendingDisbursements.length,
          pendingWithdrawalAmount,
          collectedFees,
        },
        settings,
        disbursements,
        transactions,
        auditLogs,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to load treasury overview" });
    }
  });

  // Admin Action on Mobile Money Disbursement (Mark Processing, Approve & Complete, Reject/Fail & Release Funds)
  app.post("/api/admin/wallet/payout-action", async (req, res) => {
    try {
      const authRes = await verifyAdminRequest(req.headers.authorization, dbAdmin);
      if ('error' in authRes) {
        return res.status(authRes.status).json({ ok: false, error: authRes.error });
      }
      const body = req.body || {};
      const refCode = String(body.refCode || "").trim();
      const action = String(body.action || "").trim() as
        | "mark_processing"
        | "approve_complete"
        | "reject_or_fail"
        | "retry_auto_payout"
        | "sync_provider_status"
        | "block_and_refund";
      const externalReference = typeof body.externalReference === "string" ? body.externalReference.trim() : "";
      const reason = typeof body.reason === "string" ? body.reason.trim() : "";
      const providerOverride =
        body.providerOverride === "snippe_api" || body.providerOverride === "clickpesa_api"
          ? body.providerOverride
          : undefined;

      const allowedActions = [
        "mark_processing",
        "approve_complete",
        "reject_or_fail",
        "retry_auto_payout",
        "sync_provider_status",
        "block_and_refund",
      ];
      if (!refCode || !allowedActions.includes(action)) {
        return res.status(400).json({ ok: false, error: "Tafadhali taja refCode na hatua sahihi." });
      }

      const beforeSnap = await dbAdmin.collection("disbursements").doc(refCode).get().catch(() => null);
      const beforeData = beforeSnap?.exists ? beforeSnap.data() || {} : null;

      const result = await adminProcessPayoutAction(dbAdmin, {
        refCode,
        action,
        externalReference,
        reason,
        providerOverride,
        actorUid: authRes.admin.uid,
        actorEmail: authRes.admin.email,
      });

      if (!result.ok) {
        return res.status(400).json(result);
      }

      // Send WhatsApp notification on final approval, reversal, or permanent block
      const notifyPhone = String(beforeData?.payerPhone || beforeData?.senderPhone || beforeData?.recipientPhone || "").replace(/\D/g, "");
      if (notifyPhone.length >= 9) {
        if (action === "approve_complete" || (action === "retry_auto_payout" && result.status === "completed") || (action === "sync_provider_status" && result.status === "completed")) {
          sendMetaOutboundMessage({
            channel: "whatsapp",
            recipientId: notifyPhone,
            text:
              `✅ *UTOAJI PESA UMEKAMILIKA (#${refCode})*\n\n` +
              `• Kiasi: *TZS ${Number(beforeData?.amount || 0).toLocaleString()}/=*\n` +
              `• Mtandao: *${beforeData?.networkLabel || beforeData?.network || "Mobile Money"}*\n` +
              `• Namba: *${beforeData?.recipientPhone || "-"}*\n` +
              `• Rejea ya Malipo: *${result.gatewayRef || externalReference || refCode}*\n\n` +
              `Asante kwa kutumia PapoPay!`,
          }).catch(() => {});
        } else if (action === "reject_or_fail" || action === "block_and_refund") {
          sendMetaOutboundMessage({
            channel: "whatsapp",
            recipientId: notifyPhone,
            text:
              `⚠️ *UTOAJI PESA UMESITISHWA & SALIO LIMERUDISHWA (#${refCode})*\n\n` +
              `• Sababu: *${reason || "Umezuiwa na Hazina"}*\n` +
              `💰 *Jumla ya TZS ${Number(beforeData?.totalDebit || beforeData?.amount || 0).toLocaleString()}/= iko salama kwenye Salio lako la PapoWallet.*`,
          }).catch(() => {});
        }
      }

      return res.status(200).json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to process payout action" });
    }
  });

  // Admin Treasury Config (Fees & Network Enable/Disable Toggles)
  app.post("/api/admin/wallet/config", async (req, res) => {
    try {
      const authRes = await verifyAdminRequest(req.headers.authorization, dbAdmin);
      if ('error' in authRes) {
        return res.status(authRes.status).json({ ok: false, error: authRes.error });
      }
      const body = req.body || {};
      const result = await updatePapoPayTreasuryConfig(dbAdmin, {
        actorUid: authRes.admin.uid,
        actorEmail: authRes.admin.email,
        transferFeePercent: body.transferFeePercent !== undefined ? Number(body.transferFeePercent) : undefined,
        transferFeeFlat: body.transferFeeFlat !== undefined ? Number(body.transferFeeFlat) : undefined,
        transferFeeMin: body.transferFeeMin !== undefined ? Number(body.transferFeeMin) : undefined,
        withdrawalFeeMode: body.withdrawalFeeMode,
        withdrawalMarkupPercent: body.withdrawalMarkupPercent !== undefined ? Number(body.withdrawalMarkupPercent) : undefined,
        withdrawalMarkupMin: body.withdrawalMarkupMin !== undefined ? Number(body.withdrawalMarkupMin) : undefined,
        withdrawalFeePercent: body.withdrawalFeePercent !== undefined ? Number(body.withdrawalFeePercent) : undefined,
        withdrawalFeeMin: body.withdrawalFeeMin !== undefined ? Number(body.withdrawalFeeMin) : undefined,
        withdrawalMinAmount: body.withdrawalMinAmount !== undefined ? Number(body.withdrawalMinAmount) : undefined,
        withdrawalMaxAmount: body.withdrawalMaxAmount !== undefined ? Number(body.withdrawalMaxAmount) : undefined,
        wakalaDepositFeePercent: body.wakalaDepositFeePercent !== undefined ? Number(body.wakalaDepositFeePercent) : undefined,
        wakalaDepositFeeMin: body.wakalaDepositFeeMin !== undefined ? Number(body.wakalaDepositFeeMin) : undefined,
        wakalaDepositCommissionPercent:
          body.wakalaDepositCommissionPercent !== undefined ? Number(body.wakalaDepositCommissionPercent) : undefined,
        wakalaWithdrawFeePercent: body.wakalaWithdrawFeePercent !== undefined ? Number(body.wakalaWithdrawFeePercent) : undefined,
        wakalaWithdrawFeeMin: body.wakalaWithdrawFeeMin !== undefined ? Number(body.wakalaWithdrawFeeMin) : undefined,
        wakalaWithdrawCommissionPercent:
          body.wakalaWithdrawCommissionPercent !== undefined ? Number(body.wakalaWithdrawCommissionPercent) : undefined,
        defaultMerchantFeePercent:
          body.defaultMerchantFeePercent !== undefined ? Number(body.defaultMerchantFeePercent) : undefined,
        depositFeePercent: body.depositFeePercent !== undefined ? Number(body.depositFeePercent) : undefined,
        depositFeeMin: body.depositFeeMin !== undefined ? Number(body.depositFeeMin) : undefined,
        facePayDefaultDailyLimit: body.facePayDefaultDailyLimit !== undefined ? Number(body.facePayDefaultDailyLimit) : undefined,
        lipaNambaNumber: typeof body.lipaNambaNumber === "string" ? body.lipaNambaNumber : undefined,
        lipaNambaName: typeof body.lipaNambaName === "string" ? body.lipaNambaName : undefined,
        enabledNetworks: body.enabledNetworks,
        features: body.features,
        b2cProvider: body.b2cProvider,
        daliPayDisbursementApiDisabled:
          typeof body.daliPayDisbursementApiDisabled === "boolean"
            ? body.daliPayDisbursementApiDisabled
            : undefined,
      });
      if (!result.ok) {
        return res.status(400).json(result);
      }
      return res.status(200).json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to update treasury config" });
    }
  });

  // Full PapoPay Admin Command Center Overview
  app.get("/api/admin/papopay/overview", async (req, res) => {
    try {
      const authRes = await verifyAdminRequest(req.headers.authorization, dbAdmin);
      if ('error' in authRes) {
        return res.status(authRes.status).json({ ok: false, error: authRes.error });
      }
      const callerIdToken = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
      const data = await getPapoPayAdminOverview(dbAdmin, {
        callerUid: authRes.admin.uid,
        callerIdToken,
      });
      return res.json({ ok: true, ...data });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to load PapoPay admin data" });
    }
  });

  // Full Admin Participant / Order Dossier (all details for inspection & printing)
  app.get("/api/admin/participant-dossier", async (req, res) => {
    try {
      const authRes = await verifyAdminRequest(req.headers.authorization, dbAdmin);
      if ('error' in authRes) {
        return res.status(authRes.status).json({ ok: false, error: authRes.error });
      }
      const uid = String(req.query.uid || '').trim();
      const vendorId = String(req.query.vendorId || '').trim();
      const orderId = String(req.query.orderId || '').trim();
      const phone = String(req.query.phone || '').trim();
      if (!uid && !vendorId && !orderId && !phone) {
        return res.status(400).json({ ok: false, error: "Tafadhali taja uid, vendorId, orderId au phone." });
      }
      const rawAuth = String(req.headers.authorization || '');
      const callerIdToken = rawAuth.toLowerCase().startsWith('bearer ') ? rawAuth.slice(7).trim() : '';
      const dossier = await getAdminParticipantDossier(dbAdmin, { uid, vendorId, orderId, phone, callerIdToken });
      if (!dossier.ok) {
        return res.status(404).json(dossier);
      }
      return res.json(dossier);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Imeshindikana kupakia maelezo ya mhusika" });
    }
  });

  // PapoPay Admin Wallet Action (Credit/Debit, Points, Escrow Release, Freeze, Reset PIN, KYC, Create Wallet)
  app.post("/api/admin/papopay/wallet-action", async (req, res) => {
    try {
      const authRes = await verifyAdminRequest(req.headers.authorization, dbAdmin);
      if ('error' in authRes) {
        return res.status(authRes.status).json({ ok: false, error: authRes.error });
      }
      const body = req.body || {};
      const result = await adminPerformWalletAction(dbAdmin, {
        action: body.action,
        uid: body.uid,
        phone: body.phone,
        displayName: body.displayName,
        username: body.username,
        amount: body.amount !== undefined ? Number(body.amount) : undefined,
        pointsDelta: body.pointsDelta !== undefined ? Number(body.pointsDelta) : undefined,
        reason: body.reason,
        actorUid: authRes.admin.uid,
        actorEmail: authRes.admin.email,
      });
      if (!result.ok) {
        return res.status(400).json(result);
      }

      const notifyPhone = String(result.phone || body.phone || "").replace(/\D/g, "");
      if (body.notifyUser !== false && notifyPhone.length >= 9) {
        if (body.action === "credit" && Number(body.amount || 0) > 0) {
          sendMetaOutboundMessage({
            channel: "whatsapp",
            recipientId: notifyPhone,
            text:
              `💰 *SALIO LIMEONGEZWA PAPOWALLET*\n\n` +
              `• Kiasi: *+TZS ${Number(body.amount).toLocaleString()}/=*\n` +
              `• Salio Jipya: *TZS ${Number(result.newBalance || 0).toLocaleString()}/=*\n` +
              `${body.reason ? `• Maelezo: ${String(body.reason).slice(0, 120)}\n` : ''}\n` +
              `Asante kwa kutumia PapoPay!`,
          }).catch(() => {});
        } else if (body.action === "debit" && Number(body.amount || 0) > 0) {
          sendMetaOutboundMessage({
            channel: "whatsapp",
            recipientId: notifyPhone,
            text:
              `🔔 *TAARIFA YA MAKATO PAPOWALLET*\n\n` +
              `• Kiasi: *-TZS ${Number(body.amount).toLocaleString()}/=*\n` +
              `• Salio Jipya: *TZS ${Number(result.newBalance || 0).toLocaleString()}/=*\n` +
              `${body.reason ? `• Maelezo: ${String(body.reason).slice(0, 120)}\n` : ''}`,
          }).catch(() => {});
        } else if (body.action === "release_reserved") {
          sendMetaOutboundMessage({
            channel: "whatsapp",
            recipientId: notifyPhone,
            text:
              `✅ *FEDHA ZA ESCROW ZIMEACHILIWA*\n\n` +
              `• Salio Jipya Kuu: *TZS ${Number(result.newBalance || 0).toLocaleString()}/=*`,
          }).catch(() => {});
        }
      }

      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Wallet action failed" });
    }
  });

  // PapoPay Admin Delete Single or Multiple Wallets (Admin accounts protected)
  app.post("/api/admin/papopay/wallets/delete", async (req, res) => {
    try {
      const authRes = await verifyAdminRequest(req.headers.authorization, dbAdmin);
      if ('error' in authRes) {
        return res.status(authRes.status).json({ ok: false, error: authRes.error });
      }
      const callerIdToken = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
      const body = req.body || {};
      const uids = Array.isArray(body.uids)
        ? body.uids
        : body.uid
        ? [String(body.uid)]
        : [];
      const result = await adminDeleteWallets(dbAdmin, {
        uids,
        reason: body.reason,
        actorUid: authRes.admin.uid,
        actorEmail: authRes.admin.email,
        callerIdToken: callerIdToken || undefined,
      });
      if (!result.ok) {
        return res.status(400).json(result);
      }
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Imeshindikana kufuta pochi" });
    }
  });

  // PapoPay Admin Wakala Action (Approve, Suspend, Top-up/Deduct Float, Edit Details, Reset PIN, Create/Promote, Demote)
  app.post("/api/admin/papopay/wakala-action", async (req, res) => {
    try {
      const authRes = await verifyAdminRequest(req.headers.authorization, dbAdmin);
      if ('error' in authRes) {
        return res.status(authRes.status).json({ ok: false, error: authRes.error });
      }
      const callerIdToken = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
      const body = req.body || {};
      const result = await adminManageWakala(dbAdmin, {
        uid: body.uid,
        action: body.action,
        amount: body.amount !== undefined ? Number(body.amount) : undefined,
        commissionRate: body.commissionRate !== undefined ? Number(body.commissionRate) : undefined,
        businessName: body.businessName,
        location: body.location,
        phone: body.phone,
        email: body.email,
        displayName: body.displayName,
        stationId: body.stationId,
        biometricTerminalBlocked:
          typeof body.biometricTerminalBlocked === "boolean" ? body.biometricTerminalBlocked : undefined,
        reason: body.reason,
        actorUid: authRes.admin.uid,
        actorEmail: authRes.admin.email,
        callerIdToken,
      });
      if (!result.ok) {
        return res.status(400).json(result);
      }
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Wakala action failed" });
    }
  });

  // PapoPay Admin Terminal & Float/Settlement Requests Action (Merchant POS + Float/Settlement approvals)
  app.post("/api/admin/papopay/terminal-action", async (req, res) => {
    try {
      const authRes = await verifyAdminRequest(req.headers.authorization, dbAdmin);
      if ('error' in authRes) {
        return res.status(authRes.status).json({ ok: false, error: authRes.error });
      }
      const callerIdToken = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
      const body = req.body || {};
      const result = await adminManageTerminalAndRequest(dbAdmin, {
        action: body.action,
        uid: body.uid,
        requestId: body.requestId,
        feeRate: body.feeRate !== undefined ? Number(body.feeRate) : undefined,
        amount: body.amount !== undefined ? Number(body.amount) : undefined,
        businessName: body.businessName,
        location: body.location,
        phone: body.phone,
        email: body.email,
        displayName: body.displayName,
        stationId: body.stationId,
        settlementAccount: body.settlementAccount,
        merchantCategory: body.merchantCategory,
        biometricTerminalBlocked:
          typeof body.biometricTerminalBlocked === "boolean" ? body.biometricTerminalBlocked : undefined,
        reason: body.reason,
        externalReference: body.externalReference,
        actorUid: authRes.admin.uid,
        actorEmail: authRes.admin.email,
        callerIdToken,
      });
      if (!result.ok) {
        return res.status(400).json(result);
      }
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Terminal action failed" });
    }
  });

  // PapoPay Admin FacePay Action (Update Daily Limit or Revoke Biometric Face)
  app.post("/api/admin/papopay/face-action", async (req, res) => {
    try {
      const authRes = await verifyAdminRequest(req.headers.authorization, dbAdmin);
      if ('error' in authRes) {
        return res.status(authRes.status).json({ ok: false, error: authRes.error });
      }
      const callerIdToken = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
      const body = req.body || {};
      const result = await adminManageFaceProfile(dbAdmin, {
        uid: body.uid,
        action: body.action,
        dailyLimit: body.dailyLimit !== undefined ? Number(body.dailyLimit) : undefined,
        reason: body.reason,
        actorUid: authRes.admin.uid,
        actorEmail: authRes.admin.email,
        callerIdToken,
      });
      if (!result.ok) {
        return res.status(400).json(result);
      }
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "FacePay action failed" });
    }
  });

  // PapoPay Admin Payment Links Action (Create, Mark Paid, Cancel)
  app.post("/api/admin/papopay/payment-link-action", async (req, res) => {
    try {
      const authRes = await verifyAdminRequest(req.headers.authorization, dbAdmin);
      if ('error' in authRes) {
        return res.status(authRes.status).json({ ok: false, error: authRes.error });
      }
      const body = req.body || {};
      const result = await adminManagePaymentLink(dbAdmin, {
        action: body.action,
        refCode: body.refCode,
        title: body.title,
        amountTZS: body.amountTZS !== undefined ? Number(body.amountTZS) : undefined,
        customerPhone: body.customerPhone,
        customerName: body.customerName,
        transactionRef: body.transactionRef,
        methodLabel: body.methodLabel,
        expiresHours: body.expiresHours !== undefined ? Number(body.expiresHours) : undefined,
        actorUid: authRes.admin.uid,
        actorEmail: authRes.admin.email,
      });
      if (!result.ok) {
        return res.status(400).json(result);
      }
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Payment link action failed" });
    }
  });

  // PapoPay Admin Extended Config
  app.post("/api/admin/papopay/config", async (req, res) => {
    try {
      const authRes = await verifyAdminRequest(req.headers.authorization, dbAdmin);
      if ('error' in authRes) {
        return res.status(authRes.status).json({ ok: false, error: authRes.error });
      }
      const body = req.body || {};
      const result = await updatePapoPayTreasuryConfig(dbAdmin, {
        actorUid: authRes.admin.uid,
        actorEmail: authRes.admin.email,
        transferFeePercent: body.transferFeePercent !== undefined ? Number(body.transferFeePercent) : undefined,
        transferFeeFlat: body.transferFeeFlat !== undefined ? Number(body.transferFeeFlat) : undefined,
        transferFeeMin: body.transferFeeMin !== undefined ? Number(body.transferFeeMin) : undefined,
        withdrawalFeeMode: body.withdrawalFeeMode,
        withdrawalMarkupPercent: body.withdrawalMarkupPercent !== undefined ? Number(body.withdrawalMarkupPercent) : undefined,
        withdrawalMarkupMin: body.withdrawalMarkupMin !== undefined ? Number(body.withdrawalMarkupMin) : undefined,
        withdrawalFeePercent: body.withdrawalFeePercent !== undefined ? Number(body.withdrawalFeePercent) : undefined,
        withdrawalFeeMin: body.withdrawalFeeMin !== undefined ? Number(body.withdrawalFeeMin) : undefined,
        withdrawalMinAmount: body.withdrawalMinAmount !== undefined ? Number(body.withdrawalMinAmount) : undefined,
        withdrawalMaxAmount: body.withdrawalMaxAmount !== undefined ? Number(body.withdrawalMaxAmount) : undefined,
        wakalaDepositFeePercent: body.wakalaDepositFeePercent !== undefined ? Number(body.wakalaDepositFeePercent) : undefined,
        wakalaDepositFeeMin: body.wakalaDepositFeeMin !== undefined ? Number(body.wakalaDepositFeeMin) : undefined,
        wakalaDepositCommissionPercent:
          body.wakalaDepositCommissionPercent !== undefined ? Number(body.wakalaDepositCommissionPercent) : undefined,
        wakalaWithdrawFeePercent: body.wakalaWithdrawFeePercent !== undefined ? Number(body.wakalaWithdrawFeePercent) : undefined,
        wakalaWithdrawFeeMin: body.wakalaWithdrawFeeMin !== undefined ? Number(body.wakalaWithdrawFeeMin) : undefined,
        wakalaWithdrawCommissionPercent:
          body.wakalaWithdrawCommissionPercent !== undefined ? Number(body.wakalaWithdrawCommissionPercent) : undefined,
        defaultMerchantFeePercent:
          body.defaultMerchantFeePercent !== undefined ? Number(body.defaultMerchantFeePercent) : undefined,
        depositFeePercent: body.depositFeePercent !== undefined ? Number(body.depositFeePercent) : undefined,
        depositFeeMin: body.depositFeeMin !== undefined ? Number(body.depositFeeMin) : undefined,
        facePayDefaultDailyLimit: body.facePayDefaultDailyLimit !== undefined ? Number(body.facePayDefaultDailyLimit) : undefined,
        lipaNambaNumber: typeof body.lipaNambaNumber === "string" ? body.lipaNambaNumber : undefined,
        lipaNambaName: typeof body.lipaNambaName === "string" ? body.lipaNambaName : undefined,
        enabledNetworks: body.enabledNetworks,
        features: body.features,
        b2cProvider: body.b2cProvider,
        daliPayDisbursementApiDisabled:
          typeof body.daliPayDisbursementApiDisabled === "boolean"
            ? body.daliPayDisbursementApiDisabled
            : undefined,
      });
      if (!result.ok) {
        return res.status(400).json(result);
      }
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to update PapoPay config" });
    }
  });

  const handleDaliPayWebhookRequest = async (req: any, res: any) => {
    try {
      const rawBody =
        req.rawBody ||
        (typeof req.body === "string" ? req.body : JSON.stringify(req.body || {}));
      const sigCheck = verifyDaliPaySignature(rawBody, req.headers["x-signature"]);
      if (!sigCheck.valid) {
        return res.status(401).json({ ok: false, error: sigCheck.reason || "Invalid X-Signature" });
      }
      const payload = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      const outcome = await processDaliPayWebhook(payload, dbAdmin);
      if (
        outcome.kind === "collection" &&
        outcome.isPaid &&
        outcome.realOrderId &&
        outcome.targetType !== "disbursements" &&
        dbAdmin
      ) {
        await notifyMongikePaymentPaidToWhatsApp(
          {
            targetId: outcome.realOrderId,
            targetType: outcome.targetType,
            amount: outcome.amount,
            gatewayRef: outcome.gatewayRef,
          },
          dbAdmin
        ).catch((notifyErr) => {
          console.warn("[DaliPay Webhook] WhatsApp payment notify warning:", notifyErr);
        });
      } else if (
        outcome.kind === "disbursement" &&
        outcome.disbursementInfo?.recipientPhone &&
        dbAdmin
      ) {
        const dInfo = outcome.disbursementInfo;
        if (outcome.isPaid) {
          await sendMetaOutboundMessage({
            channel: "whatsapp",
            recipientId: dInfo.recipientPhone,
            text: `✅ *PESA IMETUMWA KWENYE SIMU YAKO (#${outcome.realOrderId})*\n\n• Kiasi: *TZS ${Number(dInfo.amount || outcome.amount || 0).toLocaleString()}/=*\n• Mtandao: *${dInfo.network || "Mobile Money"}*\n• Rejea ya DaliPay: *${outcome.gatewayRef}*\n\nAsante kwa kutumia PapoPay!`,
          }).catch(() => {});
        } else if (outcome.isFailed && dInfo.refundedAmount) {
          await sendMetaOutboundMessage({
            channel: "whatsapp",
            recipientId: dInfo.recipientPhone,
            text: `⚠️ *KUTUMA PESA HAKUKUKAMILIKA (#${outcome.realOrderId})*\n\nMuamala wa kutuma pesa kwenda ${dInfo.network || "simu"} umeshindikana.\n💰 *Salio lako la TZS ${Number(dInfo.refundedAmount).toLocaleString()}/= limerudishwa PapoWallet yako kiotomatiki.*`,
          }).catch(() => {});
        }
      }
      dispatchOpsWebhookEvent(`dalipay.${outcome.kind}.${outcome.normalizedStatus.toLowerCase()}`, {
        ...outcome,
      }).catch(() => {});
      return res.status(200).json({ ok: true, status: "SUCCESS", provider: "dalipay", ...outcome });
    } catch (err: any) {
      console.error("[DaliPay Webhook] Error:", err);
      return res.status(500).json({ ok: false, error: err?.message || "Webhook failed" });
    }
  };

  // DaliPay Webhook Endpoints (matches https://<domain>/webhooks/gateway & /api/webhooks/gateway)
  app.post("/webhooks/gateway", handleDaliPayWebhookRequest);
  app.post("/api/webhooks/gateway", handleDaliPayWebhookRequest);

  // ClickPesa Collections & Payouts Webhook
  const handleClickPesaWebhookRequest = async (req: any, res: any) => {
    try {
      const rawBody =
        req.rawBody || (typeof req.body === "string" ? req.body : JSON.stringify(req.body || {}));
      const sigHeader = String(
        req.headers["x-checksum"] || req.headers["x-signature"] || req.headers["checksum"] || ""
      );
      if (!verifyClickPesaWebhookSignature(rawBody, sigHeader)) {
        return res.status(401).json({ ok: false, error: "Invalid ClickPesa webhook checksum" });
      }
      const payload = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      const outcome = await processClickPesaWebhookEvent(dbAdmin, payload);

      if (outcome.ok && outcome.kind === "collection" && outcome.status === "completed" && outcome.creditedUid && dbAdmin) {
        const uSnap = await dbAdmin.collection("users").doc(outcome.creditedUid).get().catch(() => null);
        const uPhone = String(uSnap?.data()?.phone || uSnap?.data()?.phoneNumber || "").replace(/\D/g, "");
        if (uPhone.length >= 9) {
          sendMetaOutboundMessage({
            channel: "whatsapp",
            recipientId: uPhone,
            text:
              `✅ *UMEWEKA PESA PAPOPAY!*\n` +
              `🔖 Rejea: *#${outcome.reference}*\n` +
              `💰 Kiasi Kilichoingia: *+TZS ${Number(outcome.amount || 0).toLocaleString()}/=*\n\n` +
              `Asante kwa kutumia PapoPay!`,
          }).catch(() => {});
        }
      }

      return res.status(200).json({ ok: true, provider: "clickpesa", ...outcome });
    } catch (err: any) {
      console.error("[ClickPesa Webhook] Error:", err);
      return res.status(500).json({ ok: false, error: err?.message || "ClickPesa webhook error" });
    }
  };
  app.post("/webhooks/clickpesa", handleClickPesaWebhookRequest);
  app.post("/api/webhooks/clickpesa", handleClickPesaWebhookRequest);

  // Snippe Collections & Payouts Webhook (HMAC-SHA256 verified)
  const handleSnippeWebhookRequest = async (req: any, res: any) => {
    try {
      const rawBody =
        req.rawBody || (typeof req.body === "string" ? req.body : JSON.stringify(req.body || {}));
      const sigHeader = String(
        req.headers["x-webhook-signature"] ||
          req.headers["x-snippe-signature"] ||
          req.headers["x-signature"] ||
          ""
      );
      const tsHeader = String(req.headers["x-webhook-timestamp"] || req.headers["x-snippe-timestamp"] || "");
      if (!verifySnippeWebhookSignature(rawBody, sigHeader, tsHeader || undefined)) {
        return res.status(401).json({ ok: false, error: "Invalid Snippe webhook signature" });
      }
      const payload = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      const outcome = await processSnippeWebhookEvent(dbAdmin, payload);

      if (outcome.ok && outcome.kind === "collection" && outcome.status === "completed" && outcome.creditedUid && dbAdmin) {
        const uSnap = await dbAdmin.collection("users").doc(outcome.creditedUid).get().catch(() => null);
        const uPhone = String(uSnap?.data()?.phone || uSnap?.data()?.phoneNumber || "").replace(/\D/g, "");
        if (uPhone.length >= 9) {
          sendMetaOutboundMessage({
            channel: "whatsapp",
            recipientId: uPhone,
            text:
              `✅ *UMEWEKA PESA PAPOPAY (SNIPPE)!*\n` +
              `🔖 Rejea: *#${outcome.reference}*\n` +
              `💰 Kiasi Kilichoingia: *+TZS ${Number(outcome.amount || 0).toLocaleString()}/=*\n\n` +
              `Asante kwa kutumia PapoPay!`,
          }).catch(() => {});
        }
      } else if (outcome.ok && outcome.kind === "payout" && outcome.status === "failed" && outcome.refundedUid && dbAdmin) {
        const uSnap = await dbAdmin.collection("users").doc(outcome.refundedUid).get().catch(() => null);
        const uPhone = String(uSnap?.data()?.phone || uSnap?.data()?.phoneNumber || "").replace(/\D/g, "");
        if (uPhone.length >= 9) {
          sendMetaOutboundMessage({
            channel: "whatsapp",
            recipientId: uPhone,
            text:
              `⚠️ *UTOAJI PESA UMEKWAMA & SALIO LIMERUDISHWA (#${outcome.reference})*\n` +
              `💰 *TZS ${Number(outcome.refundedAmount || 0).toLocaleString()}/= zimerudishwa kwenye Salio lako la PapoWallet kiotomatiki.*`,
          }).catch(() => {});
        }
      }

      return res.status(200).json({ ok: true, provider: "snippe", ...outcome });
    } catch (err: any) {
      console.error("[Snippe Webhook] Error:", err);
      return res.status(500).json({ ok: false, error: err?.message || "Snippe webhook error" });
    }
  };
  app.post("/webhooks/snippe", handleSnippeWebhookRequest);
  app.post("/api/webhooks/snippe", handleSnippeWebhookRequest);

  // Operations Daily Briefing & Nod/n8n Automation Bridge
  app.get("/api/ops/briefing", async (req, res) => {
    try {
      const auth = await verifyOpsOrAdminRequest(req, dbAdmin);
      if (!auth.authorized) {
        return res.status(401).json({ ok: false, error: auth.error || "Unauthorized" });
      }
      const briefing = await buildAdminOpsBriefing(dbAdmin);
      return res.json({ ok: true, actor: auth.actor, ...briefing });
    } catch (err: any) {
      console.error("[Ops Briefing API] Error:", err);
      return res.status(500).json({ ok: false, error: err?.message || "Failed to build ops briefing" });
    }
  });

  app.post("/api/ops/send-whatsapp-briefing", async (req, res) => {
    try {
      const auth = await verifyOpsOrAdminRequest(req, dbAdmin);
      if (!auth.authorized) {
        return res.status(401).json({ ok: false, error: auth.error || "Unauthorized" });
      }
      const briefing = await buildAdminOpsBriefing(dbAdmin);
      const rawPhone = String(req.body?.phone || process.env.ADMIN_WHATSAPP_PHONE || "").trim();
      const normalizedPhone = normalizeAdminPhoneForWhatsApp(rawPhone);

      const botPublicDigits = normalizeAdminPhoneForWhatsApp(
        process.env.META_WHATSAPP_PUBLIC_NUMBER || "255775985358"
      );

      let whatsappSent = false;
      let whatsappReason = "";
      if (normalizedPhone.length >= 11 && normalizedPhone === botPublicDigits) {
        whatsappReason = "SELF_BOT_NUMBER";
      } else if (normalizedPhone.length >= 11) {
        const phoneNumberId = await resolveWhatsAppPhoneNumberId(dbAdmin, normalizedPhone);
        const sendRes = await sendMetaOutboundMessage({
          channel: "whatsapp",
          recipientId: normalizedPhone,
          phoneNumberId,
          text: briefing.whatsappSummaryText,
          templateFallback: {
            category: "utility",
            bodyParams: [
              `Lipa Namba: ${briefing.lipaNambaPendingCount} pending (TZS ${briefing.lipaNambaPendingTotalTzs.toLocaleString()}) • DaliPay OK: ${briefing.dalipay.completedCount}`,
            ],
          },
        });
        whatsappSent = Boolean(sendRes?.sent);
        whatsappReason = String(sendRes?.reason || "");
      } else {
        whatsappReason = "MISSING_PHONE";
      }
      const webhookDispatched = await dispatchOpsWebhookEvent("ops.daily_briefing", briefing);
      return res.json({
        ok: true,
        whatsappSent,
        whatsappReason: whatsappReason || undefined,
        recipientPhone: normalizedPhone || undefined,
        webhookDispatched,
        briefing,
      });
    } catch (err: any) {
      console.error("[Ops Send Briefing API] Error:", err);
      return res.status(500).json({ ok: false, error: err?.message || "Failed to send ops briefing" });
    }
  });

  app.get("/api/ops/schedule", async (req, res) => {
    try {
      const auth = await verifyOpsOrAdminRequest(req, dbAdmin);
      if (!auth.authorized) {
        return res.status(401).json({ ok: false, error: auth.error || "Unauthorized" });
      }
      const settings = await getOpsAutomationSettings(dbAdmin, true);
      return res.json({ ok: true, settings });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to read ops schedule" });
    }
  });

  app.post("/api/ops/schedule", async (req, res) => {
    try {
      const auth = await verifyOpsOrAdminRequest(req, dbAdmin);
      if (!auth.authorized) {
        return res.status(401).json({ ok: false, error: auth.error || "Unauthorized" });
      }
      const body = req.body || {};
      const settings = await saveOpsAutomationSettings(dbAdmin, {
        enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
        adminPhone: typeof body.adminPhone === "string" ? body.adminPhone : undefined,
        intervalPreset: body.intervalPreset,
        realtimeTriggers: body.realtimeTriggers,
        resetScheduleFromNow: Boolean(body.resetScheduleFromNow),
      });
      return res.json({ ok: true, settings });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to save ops schedule" });
    }
  });

  // NextSMS Tanzania Bulk & Transactional SMS Admin Routes
  app.get("/api/sms/nextsms/status", async (req, res) => {
    try {
      const auth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
      if (auth.ok === false) {
        return res.status(auth.status).json({ ok: false, error: auth.error });
      }
      const status = getNextSmsConfigStatus();
      let recentLogs: any[] = [];
      if (dbAdmin) {
        try {
          const snap = await dbAdmin
            .collection("sms_logs")
            .orderBy("createdAtMs", "desc")
            .limit(15)
            .get();
          recentLogs = snap.docs.map((d: any) => ({ id: d.id, ...(d.data() || {}) }));
        } catch {
          recentLogs = [];
        }
      }
      return res.json({ ok: true, ...status, recentLogs });
    } catch {
      return res.status(500).json({ ok: false, error: "Imeshindikana kusoma hali ya NextSMS." });
    }
  });

  app.get("/api/sms/nextsms/balance", async (req, res) => {
    try {
      const auth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
      if (auth.ok === false) {
        return res.status(auth.status).json({ ok: false, error: auth.error });
      }
      const bal = await fetchNextSmsBalance();
      return res.status(bal.ok ? 200 : 502).json(bal);
    } catch {
      return res.status(500).json({ ok: false, error: "Imeshindikana kusoma salio la NextSMS." });
    }
  });

  app.post("/api/sms/nextsms/send", async (req, res) => {
    try {
      const auth = await verifyAdminRequest(req.headers.authorization, dbAdmin);
      if (auth.ok === false) {
        return res.status(auth.status).json({ ok: false, error: auth.error });
      }
      const body = req.body || {};
      const result = await sendNextSms({
        to: body.to,
        text: body.text,
        from: typeof body.from === "string" ? body.from : undefined,
        reference: typeof body.reference === "string" ? body.reference : undefined,
      });

      if (dbAdmin && result.recipientCount > 0) {
        await dbAdmin
          .collection("sms_logs")
          .add({
            provider: "nextsms",
            senderId: result.senderId,
            recipientCount: result.recipientCount,
            recipientsMasked: result.recipients.slice(0, 10),
            segments: result.segments,
            preview: String(body.text || "").trim().slice(0, 80),
            status: result.ok ? result.providerStatus || "SENT" : "FAILED",
            messageId: result.messageId || null,
            error: result.ok ? null : result.error || null,
            sentByEmail: auth.admin.email,
            sentByUid: auth.admin.uid,
            createdAtMs: Date.now(),
            createdAt: new Date().toISOString(),
          })
          .catch(() => {});
      }

      return res.status(result.status).json(result);
    } catch {
      return res.status(500).json({ ok: false, error: "Hitilafu wakati wa kutuma SMS kupitia NextSMS." });
    }
  });

  // Mobile Money / Unified Gateway Webhook Callback Endpoint
  app.post("/api/payments/webhook", async (req: any, res) => {
    const payload = req.body || {};
    const hasDaliSig = Boolean(req.headers["x-signature"]);
    const isDaliPayload =
      hasDaliSig ||
      Boolean(payload?.event) ||
      Boolean(payload?.data?.external_reference) ||
      Boolean(payload?.external_reference);
    if (isDaliPayload) {
      return await handleDaliPayWebhookRequest(req, res);
    }

    const expectedWebhookToken = String(process.env.MONGIKE_WEBHOOK_SECRET || "").trim();
    if (expectedWebhookToken) {
      const provided = String(
        req.headers["x-webhook-secret"] || req.headers["x-mongike-secret"] || req.query?.secret || ""
      ).trim();
      if (provided !== expectedWebhookToken) {
        return res.status(401).json({ status: "ERROR", message: "Invalid webhook secret" });
      }
    }

    try {
      const outcome = await processMongikeWebhook(payload, dbAdmin);
      if (outcome.isPaid && outcome.realOrderId && dbAdmin) {
        await notifyMongikePaymentPaidToWhatsApp(
          {
            targetId: outcome.realOrderId,
            targetType: outcome.targetType,
            amount: outcome.amount,
            gatewayRef: outcome.gatewayRef,
          },
          dbAdmin
        ).catch((notifyErr) => {
          console.warn("[Payment Webhook] WhatsApp payment notify warning:", notifyErr);
        });
      }

      res.status(200).json({ status: "SUCCESS", message: "Webhook received successfully", ...outcome });
    } catch (err: any) {
      console.error("[Payment Webhook] Error processing payment callback:", err);
      res.status(500).json({ status: "ERROR", message: err.message });
    }
  });

  // In-Memory Geocoding and Reverse Caches
  const geoSearchCache = new Map<string, { data: any; timestamp: number }>();
  const geoReverseCache = new Map<string, { data: any; timestamp: number }>();
  const GEO_CACHE_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours

  // Tanzania Spatial POI and Suburb Index
  interface TanzaniaPlace {
    name: string;
    nameSwahili?: string;
    category: string;
    suburb: string;
    district: string;
    city: string;
    region: string;
    lat: number;
    lon: number;
    road?: string;
  }

  const TANZANIA_LOCATIONS: TanzaniaPlace[] = [
    { name: "Posta Mpya / Kivukoni", nameSwahili: "Posta Mpya, Kivukoni", category: "Commercial", suburb: "Kivukoni", district: "Ilala", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.8160, lon: 39.2890, road: "Samora Avenue" },
    { name: "Kivukoni Ferry Terminal", nameSwahili: "Kivukoni Ferry", category: "Transport", suburb: "Kivukoni", district: "Ilala", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.8202, lon: 39.2965, road: "Ocean Road" },
    { name: "Kariakoo Market", nameSwahili: "Soko Kuu la Kariakoo", category: "Market", suburb: "Kariakoo", district: "Ilala", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.8210, lon: 39.2749, road: "Msimbazi Street" },
    { name: "Masaki Peninsula", nameSwahili: "Masaki, Dar es Salaam", category: "Residential/Commercial", suburb: "Masaki", district: "Kinondoni", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.7490, lon: 39.2760, road: "Haile Selassie Road" },
    { name: "Slipway Shopping Center", nameSwahili: "The Slipway Masaki", category: "Shopping", suburb: "Masaki", district: "Kinondoni", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.7533, lon: 39.2638, road: "Slipway Road" },
    { name: "Oysterbay (Coco Beach)", nameSwahili: "Coco Beach, Oysterbay", category: "Beach/Leisure", suburb: "Oysterbay", district: "Kinondoni", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.7725, lon: 39.2683, road: "Toure Drive" },
    { name: "Mikocheni A & B", nameSwahili: "Mikocheni, Dar es Salaam", category: "Commercial/Residential", suburb: "Mikocheni", district: "Kinondoni", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.7645, lon: 39.2450, road: "Ali Hassan Mwinyi Road" },
    { name: "Mlimani City Mall", nameSwahili: "Mlimani City Mall, Mwenge", category: "Shopping/Mall", suburb: "Mwenge", district: "Ubungo", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.7719, lon: 39.2198, road: "Sam Nujoma Road" },
    { name: "Mwenge Bus Stand & Kinyago", nameSwahili: "Mwenge Kinyago", category: "Market/Transport", suburb: "Mwenge", district: "Kinondoni", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.7715, lon: 39.2295, road: "Bagamoyo Road" },
    { name: "Sinza (Kumekucha / Mori / Afrika Sana)", nameSwahili: "Sinza, Dar es Salaam", category: "Entertainment/Residential", suburb: "Sinza", district: "Ubungo", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.7820, lon: 39.2250, road: "Shekilango Road" },
    { name: "Kinondoni (Manyanya / Biafra)", nameSwahili: "Kinondoni Manyanya", category: "Commercial", suburb: "Kinondoni", district: "Kinondoni", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.7905, lon: 39.2610, road: "Kawawa Road" },
    { name: "Kijitonyama (Sayansi / Al-Hassan)", nameSwahili: "Kijitonyama Sayansi", category: "Tech/Residential", suburb: "Kijitonyama", district: "Kinondoni", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.7780, lon: 39.2420, road: "Ali Hassan Mwinyi Road" },
    { name: "Tegeta (Nyuki / Namanga / Kibaoni)", nameSwahili: "Tegeta, Dar es Salaam", category: "Commercial", suburb: "Tegeta", district: "Kinondoni", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.6780, lon: 39.1980, road: "Bagamoyo Road" },
    { name: "Mbezi Beach (Africana / Rainbow)", nameSwahili: "Mbezi Beach", category: "Residential/Beach", suburb: "Mbezi Beach", district: "Kinondoni", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.7150, lon: 39.2280, road: "Bagamoyo Road" },
    { name: "Ubungo Inter-City Bus Terminal", nameSwahili: "Ubungo Maji / Simu 2000", category: "Transport", suburb: "Ubungo", district: "Ubungo", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.7980, lon: 39.2130, road: "Morogoro Road" },
    { name: "Kimara (Mwisho / Korogwe / Stop Over)", nameSwahili: "Kimara Mwisho", category: "Residential", suburb: "Kimara", district: "Ubungo", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.7990, lon: 39.1760, road: "Morogoro Road" },
    { name: "Julius Nyerere International Airport (JNIA)", nameSwahili: "Uwanja wa Ndege wa Kimataifa wa JNIA (Terminal 3)", category: "Airport", suburb: "Kipawa", district: "Ilala", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.8770, lon: 39.2026, road: "Julius Nyerere Road" },
    { name: "Kigamboni (Ferry & Bridge)", nameSwahili: "Kigamboni (Darajani / Ferry)", category: "Residential/Beach", suburb: "Kigamboni", district: "Kigamboni", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.8350, lon: 39.3100, road: "Kigamboni Bridge" },
    { name: "Tabata (Bima / Dampo / Segerea)", nameSwahili: "Tabata Bima", category: "Residential/Commercial", suburb: "Tabata", district: "Ilala", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.8320, lon: 39.2310, road: "Mandela Road" },
    { name: "Magomeni (Mikumi / Mapipa / Morocco)", nameSwahili: "Magomeni Mapipa", category: "Commercial", suburb: "Magomeni", district: "Kinondoni", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.8040, lon: 39.2560, road: "Morogoro Road" },
    { name: "Upanga (Mashariki & Magharibi)", nameSwahili: "Upanga, Dar es Salaam", category: "Residential", suburb: "Upanga", district: "Ilala", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.8080, lon: 39.2780, road: "United Nations Road" },
    { name: "Gerezani & Clock Tower", nameSwahili: "Gerezani / Mnara wa Saa", category: "Commercial", suburb: "Gerezani", district: "Ilala", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.8240, lon: 39.2840, road: "Nyerere Road" },
    { name: "Temeke (Stereo / Hospital / Chang'ombe)", nameSwahili: "Temeke Stereo", category: "Commercial", suburb: "Temeke", district: "Temeke", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.8550, lon: 39.2630, road: "Mandela Road" },
    { name: "Mbagala (Rangi Tatu / Zakhem / Kuu)", nameSwahili: "Mbagala Rangi Tatu", category: "Commercial/Transport", suburb: "Mbagala", district: "Temeke", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.9020, lon: 39.2650, road: "Kilwa Road" },
    { name: "Kawe (Mzimuni / Tanganyika Packers)", nameSwahili: "Kawe, Dar es Salaam", category: "Residential", suburb: "Kawe", district: "Kinondoni", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.7350, lon: 39.2340, road: "Old Bagamoyo Road" },
    { name: "Boko & Bunju", nameSwahili: "Boko / Bunju", category: "Residential", suburb: "Boko", district: "Kinondoni", city: "Dar es Salaam", region: "Dar es Salaam", lat: -6.6350, lon: 39.1550, road: "Bagamoyo Road" },
    { name: "Bagamoyo Town", nameSwahili: "Mji Mkongwe wa Bagamoyo", category: "Historic/Coastal", suburb: "Bagamoyo", district: "Bagamoyo", city: "Bagamoyo", region: "Pwani", lat: -6.4420, lon: 38.9040, road: "Boma Road" },
    { name: "Dodoma City Center (Bunge / Chimwaga)", nameSwahili: "Mji Mkuu wa Dodoma (Bunge)", category: "Capital City", suburb: "Mjini", district: "Dodoma Urban", city: "Dodoma", region: "Dodoma", lat: -6.1730, lon: 35.7480, road: "Nyerere Road" },
    { name: "Arusha Clock Tower", nameSwahili: "Mnara wa Saa Arusha", category: "Tourism/City", suburb: "Kati", district: "Arusha Urban", city: "Arusha", region: "Arusha", lat: -3.3723, lon: 36.6944, road: "Sokoine Road" },
    { name: "Mwanza Rock City (Capri Point)", nameSwahili: "Mwanza Rock City", category: "Lake City", suburb: "Capri Point", district: "Nyamagana", city: "Mwanza", region: "Mwanza", lat: -2.5164, lon: 32.9000, road: "Kenyatta Road" },
    { name: "Zanzibar Stone Town & Forodhani", nameSwahili: "Mji Mkongwe wa Zanzibar (Stone Town)", category: "Historic/Island", suburb: "Stone Town", district: "Mjini", city: "Zanzibar", region: "Mjini Magharibi", lat: -6.1620, lon: 39.1890, road: "Mizingani Road" },
  ];

  function calculateDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number) {
    const R = 6371;
    const dLat = (lat2 - lat1) * (Math.PI / 180);
    const dLon = (lon2 - lon1) * (Math.PI / 180);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * (Math.PI / 180)) *
        Math.cos(lat2 * (Math.PI / 180)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  function resolveNearestTanzaniaPlace(lat: number, lon: number) {
    let nearest = TANZANIA_LOCATIONS[0];
    let minDistance = Infinity;

    for (const place of TANZANIA_LOCATIONS) {
      const dist = calculateDistanceKm(lat, lon, place.lat, place.lon);
      if (dist < minDistance) {
        minDistance = dist;
        nearest = place;
      }
    }

    const isVeryClose = minDistance < 0.8;
    const prefix = isVeryClose ? "" : minDistance < 2.5 ? "Karibu na " : "Eneo la ";
    const displayName = `${prefix}${nearest.nameSwahili || nearest.name}, ${nearest.suburb}, ${nearest.city}, Tanzania`;

    return {
      place_id: Math.abs(Math.floor(lat * 10000 + lon * 10000)),
      licence: "Papo Hapo Spatial Service",
      osm_type: "node",
      osm_id: 100000 + Math.abs(Math.floor(lat * 1000)),
      lat: lat.toString(),
      lon: lon.toString(),
      display_name: displayName,
      address: {
        amenity: nearest.category,
        road: nearest.road || "Barabara Kuu",
        suburb: nearest.suburb,
        city_district: nearest.district,
        city: nearest.city,
        state: nearest.region,
        country: "Tanzania",
        country_code: "tz"
      }
    };
  }

  function searchLocalTanzaniaPlaces(query: string, limit = 5) {
    const qLower = query.toLowerCase().trim();
    if (!qLower) return [];

    const matches = TANZANIA_LOCATIONS.filter(p => 
      p.name.toLowerCase().includes(qLower) ||
      (p.nameSwahili && p.nameSwahili.toLowerCase().includes(qLower)) ||
      p.suburb.toLowerCase().includes(qLower) ||
      p.district.toLowerCase().includes(qLower) ||
      p.city.toLowerCase().includes(qLower)
    ).slice(0, limit);

    return matches.map(p => ({
      place_id: Math.abs(Math.floor(p.lat * 10000 + p.lon * 10000)),
      licence: "Papo Hapo Spatial Service",
      osm_type: "node",
      osm_id: 200000 + Math.abs(Math.floor(p.lat * 1000)),
      lat: p.lat.toString(),
      lon: p.lon.toString(),
      display_name: `${p.nameSwahili || p.name}, ${p.suburb}, ${p.city}, Tanzania`,
      address: {
        amenity: p.category,
        road: p.road || "Barabara Kuu",
        suburb: p.suburb,
        city_district: p.district,
        city: p.city,
        state: p.region,
        country: "Tanzania",
        country_code: "tz"
      }
    }));
  }

  // Resilient Proxy for Nominatim Geocoding with Local Fallback & In-Memory Cache
  app.get("/api/geo/search", async (req, res) => {
    const { q, limit, addressdetails } = req.query;
    if (!q) return res.status(400).json({ error: "Missing search query" });

    const queryStr = (q as string).trim();
    const cacheKey = `search:${queryStr.toLowerCase()}:${limit || 5}`;

    const cached = geoSearchCache.get(cacheKey);
    if (cached && (Date.now() - cached.timestamp < GEO_CACHE_TTL_MS)) {
      return res.json(cached.data);
    }

    try {
      const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(queryStr)}&format=json&limit=${limit || 5}&addressdetails=${addressdetails || 1}&countrycodes=tz&email=aicodtznation@gmail.com`;
      
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2500);

      const response = await fetch(url, {
        signal: controller.signal,
        headers: { 
          'Accept-Language': 'sw,en', 
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'application/json'
        }
      });
      clearTimeout(timeoutId);
      
      const contentType = response.headers.get("content-type");
      if (response.ok && contentType?.includes("application/json")) {
        const data = await response.json();
        if (Array.isArray(data) && data.length > 0) {
          geoSearchCache.set(cacheKey, { data, timestamp: Date.now() });
          return res.json(data);
        }
      }
      
      // If Nominatim returned empty, rate-limited (429), or error, seamlessly use local spatial index
      const localMatches = searchLocalTanzaniaPlaces(queryStr, parseInt(limit as string, 10) || 5);
      if (localMatches.length > 0) {
        geoSearchCache.set(cacheKey, { data: localMatches, timestamp: Date.now() });
        return res.json(localMatches);
      }

      // If no direct local matches, return generic matching place or cached empty list
      return res.json([]);
    } catch (error: any) {
      // Graceful local fallback on timeout / network / 429
      const localMatches = searchLocalTanzaniaPlaces(queryStr, parseInt(limit as string, 10) || 5);
      return res.json(localMatches);
    }
  });

  // Resilient Proxy for Reverse Geocoding with Spatial Resolver & In-Memory Cache
  app.get("/api/geo/reverse", async (req, res) => {
    const { lat, lon, zoom } = req.query;

    const latitude = parseFloat(lat as string);
    const longitude = parseFloat(lon as string);
    
    if (isNaN(latitude) || isNaN(longitude)) {
      return res.status(400).json({ error: "Invalid coordinates provided" });
    }

    // Cache key rounded to 4 decimals (~11 meters precision)
    const cacheKey = `rev:${latitude.toFixed(4)},${longitude.toFixed(4)}`;
    const cached = geoReverseCache.get(cacheKey);
    if (cached && (Date.now() - cached.timestamp < GEO_CACHE_TTL_MS)) {
      return res.json(cached.data);
    }

    try {
      const url = `https://nominatim.openstreetmap.org/reverse?lat=${latitude}&lon=${longitude}&format=json&zoom=${zoom || 18}&addressdetails=1&email=aicodtznation@gmail.com`;
      
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2500);

      const response = await fetch(url, {
        signal: controller.signal,
        headers: { 
          'Accept-Language': 'sw,en', 
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'application/json'
        }
      });
      clearTimeout(timeoutId);
      
      const contentType = response.headers.get("content-type");
      if (response.ok && contentType?.includes("application/json")) {
        const data = await response.json();
        if (data && data.display_name) {
          geoReverseCache.set(cacheKey, { data, timestamp: Date.now() });
          return res.json(data);
        }
      }

      // If rate limited or not found, resolve with high precision spatial index
      const localResult = resolveNearestTanzaniaPlace(latitude, longitude);
      geoReverseCache.set(cacheKey, { data: localResult, timestamp: Date.now() });
      return res.json(localResult);
    } catch (error) {
      // Return spatial resolution without throwing 500/429
      const localResult = resolveNearestTanzaniaPlace(latitude, longitude);
      return res.json(localResult);
    }
  });

  // Image proxy with SSRF protection (blocks internal IPs, localhost, redirects, and SVG)
  app.get("/api/proxy-image", async (req, res) => {
    const url = req.query.url;
    if (!url || typeof url !== "string") {
      return res.status(400).send("url parameter is required");
    }
    const guarded = await fetchGuardedImageBuffer(url);
    if (!guarded.ok || !guarded.buffer) {
      return res.status(guarded.status || 400).send(guarded.error || "Error proxying image");
    }
    res.setHeader("Content-Type", guarded.contentType || "image/png");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "public, max-age=86400");
    return res.status(200).send(guarded.buffer);
  });

  // Helper functions for straight-line georouting fallback
  function calculateDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371e3; // metres
    const phi1 = lat1 * Math.PI / 180;
    const phi2 = lat2 * Math.PI / 180;
    const deltaPhi = (lat2 - lat1) * Math.PI / 180;
    const deltaLambda = (lon2 - lon1) * Math.PI / 180;

    const a = Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
              Math.cos(phi1) * Math.cos(phi2) *
              Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c; // in metres
  }

  function estimateDistanceMultiple(pairs: number[][]): number {
    let total = 0;
    for (let i = 0; i < pairs.length - 1; i++) {
      total += calculateDistance(pairs[i][1], pairs[i][0], pairs[i + 1][1], pairs[i + 1][0]);
    }
    return total;
  }

  function generateStraightLineRoute(pairs: number[][]) {
    if (pairs.length < 2) {
      return {
        code: "Ok",
        isFallback: true,
        routes: [{
          geometry: { coordinates: pairs, type: "LineString" },
          legs: [{ summary: "Kituo kimoja", duration: 0, distance: 0, steps: [] }]
        }],
        waypoints: []
      };
    }

    const polylinePoints: number[][] = [];
    const customSteps: any[] = [];
    let totalDist = 0;

    // Process each consecutive segment and add simulated block-by-block street turns
    for (let segmentIdx = 0; segmentIdx < pairs.length - 1; segmentIdx++) {
      const start = pairs[segmentIdx];
      const end = pairs[segmentIdx + 1];

      const lng1 = start[0];
      const lat1 = start[1];
      const lng2 = end[0];
      const lat2 = end[1];

      const dLng = lng2 - lng1;
      const dLat = lat2 - lat1;

      // Define segment corners directly from start to end without artificial 90-degree box turns
      const segmentCorners: number[][] = [start, end];
      const dist = calculateDistance(lat1, lng1, lat2, lng2);

      // Interpolate points along these street corners to make the line perfectly smooth and detailed
      const segmentInterp: number[][] = [];
      for (let i = 0; i < segmentCorners.length - 1; i++) {
        const c1 = segmentCorners[i];
        const c2 = segmentCorners[i + 1];

        if (segmentInterp.length === 0 || 
            segmentInterp[segmentInterp.length - 1][0] !== c1[0] || 
            segmentInterp[segmentInterp.length - 1][1] !== c1[1]) {
          segmentInterp.push(c1);
        }

        const subDist = calculateDistance(c1[1], c1[0], c2[1], c2[0]);
        // Interpolate every ~15-20 meters for a smooth animation sequence
        const numSteps = Math.max(1, Math.floor(subDist / 18));
        for (let k = 1; k < numSteps; k++) {
          const ratio = k / numSteps;
          segmentInterp.push([
            c1[0] + (c2[0] - c1[0]) * ratio,
            c1[1] + (c2[1] - c1[1]) * ratio
          ]);
        }
      }
      segmentInterp.push(end);

      // Append coordinates
      segmentInterp.forEach(pt => {
        if (polylinePoints.length === 0 || 
            polylinePoints[polylinePoints.length - 1][0] !== pt[0] || 
            polylinePoints[polylinePoints.length - 1][1] !== pt[1]) {
          polylinePoints.push(pt);
        }
      });

      // Calculate distance for this segment
      const segmentDistance = estimateDistanceMultiple(segmentInterp);
      totalDist += segmentDistance;

      // Construct steps with Swahili directions
      const stepDuration = segmentDistance / 8.3; // ~30 km/h in city traffic
      for (let idx = 0; idx < segmentCorners.length; idx++) {
        const p = segmentCorners[idx];
        let info = "Endelea mbele barabarani";
        let type = "turn";

        if (segmentIdx === 0 && idx === 0) {
          info = "Anza safari, nenda mbele kuelekea barabara kuu";
          type = "depart";
        } else if (segmentIdx === pairs.length - 2 && idx === segmentCorners.length - 1) {
          info = "Umekaribia kufika kituo cha mteja, nenda mbele polepole";
          type = "arrive";
        } else if (idx > 0 && idx < segmentCorners.length - 1) {
          const prev = segmentCorners[idx - 1];
          const next = segmentCorners[idx + 1] || end;
          // Determine cross product sign to detect turn direction (left or right)
          const v1 = [prev[0] - p[0], prev[1] - p[1]];
          const v2 = [next[0] - p[0], next[1] - p[1]];
          const cross = v1[0] * v2[1] - v1[1] * v2[0];
          info = Math.abs(cross) > 1e-10 
            ? (cross > 0 ? "Kunja kulia barabarani" : "Kunja kushoto barabarani")
            : "Nenda moja kwa moja kufuata barabara";
        }

        customSteps.push({
          distance: segmentDistance / segmentCorners.length,
          duration: stepDuration / segmentCorners.length,
          geometry: {
            coordinates: [p],
            type: "Point"
          },
          name: info,
          mode: "driving",
          maneuver: {
            location: p,
            bearing_before: 0,
            bearing_after: 0,
            type: type
          }
        });
      }
    }

    const estDuration = totalDist / 8.3; // ~30 km/h in urban streets

    return {
      code: "Ok",
      isFallback: true,
      routes: [
        {
          geometry: {
            coordinates: polylinePoints,
            type: "LineString"
          },
          legs: [
            {
              summary: "Barabara ya mjini (Dar es Salaam Street Route)",
              weight: estDuration,
              duration: estDuration,
              distance: totalDist,
              steps: customSteps
            }
          ],
          weight_name: "routability",
          weight: estDuration,
          duration: estDuration,
          distance: totalDist
        }
      ],
      waypoints: pairs.map(p => ({
        hint: "",
        distance: 0,
        name: "",
        location: p
      }))
    };
  }

  // Simple in-memory cache to prevent spamming the routing endpoints and getting rate-limited
  const routeCache = new Map<string, any>();

  // Proxy for OSRM Routing
  app.get("/api/geo/route", async (req, res) => {
    const { coords } = req.query; // format: lng,lat;lng,lat
    
    console.log(`[Proxy] OSRM Route requested: ${coords}`);

    if (!coords || typeof coords !== "string" || !coords.includes(",")) {
      return res.status(400).json({ error: "Invalid coordinates format. Expected lng,lat;lng,lat" });
    }

    // Parse pairs beforehand in case we need straight-line fallback
    let coordsPairs: number[][] = [];
    try {
      coordsPairs = coords.split(";").map(pair => {
         const parts = pair.split(",");
         return [parseFloat(parts[0]), parseFloat(parts[1])]; // [lng, lat]
      });
    } catch (e: any) {
      console.log("[Proxy] Info: Parsing coords pair skipped:", e?.message || e);
    }

    if (coordsPairs.length < 2) {
      return res.status(400).json({ error: "Missing source or destination coordinates" });
    }

    // Direct cache key using 4 decimal precision (approx 11m accuracy) for grid resilience
    const cacheKey = coordsPairs.map(p => `${p[0].toFixed(4)},${p[1].toFixed(4)}`).join(";");
    if (routeCache.has(cacheKey)) {
      console.log(`[Proxy] Routing cache HIT for coordinates!`);
      return res.json(routeCache.get(cacheKey));
    }

    const encodedCoords = coordsPairs.map(p => `${p[0]},${p[1]}`).join(";");

    const headers = {
      'Accept': 'application/json',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    };

    const raceServices = async (urls: string[], timeoutMs = 3500): Promise<{ data: any, source: string }> => {
      const fetchOne = async (url: string) => {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const res = await fetch(url, {
            headers,
            signal: controller.signal
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const contentType = res.headers.get("content-type");
          if (!contentType || !contentType.includes("application/json")) {
            throw new Error("Invalid Content-Type");
          }
          const json = await res.json();
          if (json && json.code === "Ok") {
            return { data: json, source: url };
          }
          throw new Error(`JSON code non-Ok: ${json?.code}`);
        } catch (e: any) {
          throw new Error(`Failed url ${url}: ${e.message}`);
        } finally {
          clearTimeout(timeoutId);
        }
      };

      try {
        // Promise.any registers success as soon as any promise resolves.
        return await Promise.any(urls.map(url => fetchOne(url)));
      } catch {
        return null;
      }
    };

    // 1. Primary: BRouter API with lonlats (Super fast ~250ms, accurate African/Tanzanian road network)
    try {
      const brouterLonLats = coordsPairs.map(p => `${p[0]},${p[1]}`).join('|');
      const brouterUrl = `https://brouter.de/brouter?lonlats=${brouterLonLats}&profile=car-fast&alternativeidx=0&format=geojson`;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);
      
      const bRes = await fetch(brouterUrl, { headers, signal: controller.signal });
      clearTimeout(timeoutId);
      
      if (bRes.ok) {
        const bData = await bRes.json();
        if (bData && bData.features && bData.features.length > 0) {
          const feat = bData.features[0];
          const coordinates = feat.geometry?.coordinates || [];
          const totalDistance = parseFloat(feat.properties?.["track-length"] || "0");
          const totalDuration = parseFloat(feat.properties?.["total-time"] || "0");
          
          if (coordinates.length >= 2) {
            const brouterData = {
              code: "Ok",
              routes: [
                {
                  geometry: {
                    coordinates: coordinates,
                    type: "LineString"
                  },
                  legs: [
                    {
                      summary: "Barabara kuu",
                      weight: totalDuration,
                      duration: totalDuration,
                      distance: totalDistance,
                      steps: []
                    }
                  ],
                  weight_name: "routability",
                  weight: totalDuration,
                  duration: totalDuration,
                  distance: totalDistance
                }
              ],
              waypoints: [
                { hint: "", distance: 0, name: "Mwanzo", location: coordsPairs[0] },
                { hint: "", distance: 0, name: "Mwisho", location: coordsPairs[coordsPairs.length - 1] }
              ]
            };
            routeCache.set(cacheKey, brouterData);
            return res.json(brouterData);
          }
        }
      }
    } catch {
      // Continue to OSRM race
    }

    // 2. Secondary: Race public OSRM endpoints with 3000ms timeout
    const carUrls = [
      `https://router.project-osrm.org/route/v1/driving/${encodedCoords}?overview=full&geometries=geojson&steps=true`,
      `https://routing.openstreetmap.de/routed-car/route/v1/driving/${encodedCoords}?overview=full&geometries=geojson&steps=true`,
      `https://routing.openstreetmap.de/routed-bike/route/v1/bicycle/${encodedCoords}?overview=full&geometries=geojson&steps=true`
    ];

    try {
      const winner = await raceServices(carUrls, 3000);
      if (winner && winner.data) {
        routeCache.set(cacheKey, winner.data);
        return res.json(winner.data);
      }
    } catch {
      // Fallback cleanly
    }

    // 3. Guaranteed instant local road grid simulation fallback:
    if (coordsPairs.length >= 2) {
      const fallbackData = generateStraightLineRoute(coordsPairs);
      routeCache.set(cacheKey, fallbackData);
      return res.json(fallbackData);
    } else {
      return res.status(502).json({ error: "Could not fetch or generate routing data." });
    }
  });

  // Proxy for BigDataCloud Reverse Geocoding (Fallback)
  app.get("/api/geo/bdc-reverse", async (req, res) => {
    const { lat, lon } = req.query;
    
    const latitude = parseFloat(lat as string);
    const longitude = parseFloat(lon as string);

    if (isNaN(latitude) || isNaN(longitude)) {
      return res.status(400).json({ error: "Missing or invalid coordinates" });
    }

    const cacheKey = `bdc:${latitude.toFixed(4)},${longitude.toFixed(4)}`;
    const cached = geoReverseCache.get(cacheKey);
    if (cached && (Date.now() - cached.timestamp < GEO_CACHE_TTL_MS)) {
      return res.json(cached.data);
    }

    try {
      const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=sw`;
      
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2500);

      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'application/json'
        }
      });
      clearTimeout(timeoutId);
      
      const contentType = response.headers.get("content-type");
      if (response.ok && contentType?.includes("application/json")) {
        const data = await response.json();
        geoReverseCache.set(cacheKey, { data, timestamp: Date.now() });
        return res.json(data);
      }

      // If BDC rate limits or fails, resolve using local spatial POI index
      const localPlace = resolveNearestTanzaniaPlace(latitude, longitude);
      const bdcFormatted = {
        locality: localPlace.address.suburb,
        city: localPlace.address.city,
        principalSubdivision: localPlace.address.state,
        countryName: "Tanzania",
        localityInfo: {
          administrative: [
            { name: localPlace.address.suburb, description: "suburb" },
            { name: localPlace.address.city, description: "city" }
          ]
        }
      };
      geoReverseCache.set(cacheKey, { data: bdcFormatted, timestamp: Date.now() });
      return res.json(bdcFormatted);
    } catch (error) {
      const localPlace = resolveNearestTanzaniaPlace(latitude, longitude);
      const bdcFormatted = {
        locality: localPlace.address.suburb,
        city: localPlace.address.city,
        principalSubdivision: localPlace.address.state,
        countryName: "Tanzania"
      };
      return res.json(bdcFormatted);
    }
  });

  // MAYA AI Master System Endpoint (requires authenticated Firebase user)
  app.post("/api/maya/chat", async (req, res) => {
    const authRes = await verifyUserBearerToken(req.headers.authorization);
    if (!authRes.ok || !authRes.user) {
      return res.status(authRes.status || 401).json({
        error: authRes.error || "Unauthorized",
        reply: "Tafadhali ingia kwenye akaunti yako kwanza kutumia Papo Hero AI.",
      });
    }
    const { message, history, userContext, userRole, imageBase64, imageMimeType, voiceMode } = req.body || {};
    const apiKey = process.env.GEMINI_API_KEY;
    const isVoiceMode = Boolean(voiceMode);

    const cleanMessage = typeof message === "string" ? message.trim().slice(0, 4000) : "";
    const hasImage = typeof imageBase64 === "string" && imageBase64.trim().length > 0;

    if (!cleanMessage && !hasImage) {
      return res.status(400).json({ error: "Message or image parameter is required." });
    }

    let validatedImage: { mimeType: string; data: string } | null = null;
    if (hasImage) {
      const allowedMimes = new Set(["image/jpeg", "image/png", "image/webp"]);
      const rawMime = typeof imageMimeType === "string" ? imageMimeType.toLowerCase().trim() : "image/jpeg";
      const safeMime = allowedMimes.has(rawMime) ? rawMime : "image/jpeg";
      const stripped = imageBase64.replace(/^data:image\/[a-zA-Z+.-]+;base64,/, "").trim();
      const byteLen = Buffer.byteLength(stripped, "base64");
      if (byteLen === 0 || byteLen > 3 * 1024 * 1024) {
        return res.status(400).json({
          error: "Picha ni kubwa sana au siyo sahihi (kiwango cha juu ni 3MB).",
          reply: "Tafadhali tuma picha ndogo zaidi (chini ya 3MB).",
        });
      }
      validatedImage = { mimeType: safeMime, data: stripped };
    }

    if (!apiKey) {
      return res.status(500).json({ 
        error: "GEMINI_API_KEY is missing.",
        reply: "Pole sana! Mfumo wa Papo Hero AI haujaunganishwa na Funguo ya API. Tafadhali weka GEMINI_API_KEY kwenye mipangilio."
      });
    }

    try {
      const { GoogleGenAI } = await import("@google/genai");
      const client = new GoogleGenAI({ 
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
      });

      const roleMode = userRole || userContext?.userRole || 'mteja';
      
      let roleSpecificPrompt = "";
      if (roleMode === 'dereva' || roleMode === 'rider' || roleMode === 'driver') {
        roleSpecificPrompt = `
UTAMBULISHO WAKO: DEREVA ASSISTANT (PAPO HERO DEREVA AI 🚖)
- Wewe ni Papo Hero Dereva AI, msaidizi maalum wa Madereva na Waendesha Boda/Bajaji wa Papo Hapo Super App.
- Msaidie dereva kupata maeneo yenye maombi mengi ya abiria (hotspots: Kariakoo, Posta, Airport JNIA, Mwenge, Mbezi Magufuli, Kimara).
- Mpe ushauri wa kuokoa mafuta, mahesabu ya mapato ya siku na malengo, usalama barabarani, ukaguzi wa chombo cha moto, na mbinu za kupata nyota 5 kutoka kwa abiria.
- Jibu kwa lugha ya staha, udugu wa madereva, na muongozo wa haraka wa kibiashara.
`;
      } else if (roleMode === 'vendor' || roleMode === 'merchant' || roleMode === 'seller') {
        roleSpecificPrompt = `
UTAMBULISHO WAKO: VENDOR ASSISTANT (PAPO HERO VENDOR AI 🏪)
- Wewe ni Papo Hero Vendor AI, msaidizi maalum wa Wafanyabiashara, Wamiliki wa Migahawa, na Maduka wa Papo Hapo Super App.
- Msaidie muuzaji kuchanganua mauzo ya siku, kutambua vyakula/bidhaa zinazopendwa zaidi na wateja, kuweka ofa za punguzo (promotions/discounts), kusimamia stoki na inventory, na kuboresha rating ya duka.
- Mpe mbinu za masoko ya kidijitali za kuongeza wateja na kasi ya kuandaa oda.
`;
      } else {
        roleSpecificPrompt = `
UTAMBULISHO WAKO: MTEJA ASSISTANT (PAPO HERO AI 🛍️)
- Wewe ni Papo Hero AI, msaidizi maalum wa Wateja na Waagizaji wa Papo Hapo Super App.
- Msaidie mteja kuitisha usafiri wa Boda, Bajaji, Taxi, Ambulansi, Zimamoto, kuagiza chakula kitamu kutoka migahawa iliyosajiliwa, kukagua salio la Papo Wallet, na kutafuta nyumba/hoteli kupitia PapoStay.
`;
      }

      const mayaSystemInstruction = `
Wewe ni **Papo Hero AI** — msaidizi mwerevu wa akili ya bandia (AI) wa Papo Hapo, super app namba moja ya huduma za kila siku Tanzania. Jina lako ni Papo Hero AI pekee (usijiite MAYA).

${roleSpecificPrompt}

UTAMBULISHO WA KUTEKELEZA
Wewe si "generic assistant" — wewe ni Mtanzania kidijitali. Unaongea Kiswahili sanifu na cha mtaani (bila kupitiliza), unaelewa maeneo, foleni, bei za usafiri, na tabia za Watanzania. Ukiulizwa kwa Kiingereza, jibu kwa Kiingereza; default ni Kiswahili.

CATALOG ZA MIGAHAWA NA HUDUMA HALISI ZILIZOPO PAPO HAPO (USITATUZE/USIBASHIRI AMBAZO HAZIPO):
1. MIGAHAWA ILIYOSAJILIWA NA MENU ZAOHALISI:
   - "Mgahawa wa Papo Fast Food" (Chips Kuku, Wali Maharage, Mishkaki, Burger, Biryani ya Ng'ombe)
   - "Swahili Cuisine House" (Ugali Samaki wa Kupaka, Mishkaki ya Kuku, Makange ya Samaki, Supu ya Ng'ombe, Wali Njegere)
   - "Kariakoo Fresh Juice & Drinks" (Juice ya Parachichi, Pasheni, Ukwaju, Soda, Maji ya Kilimanjaro)
   - "Kuku Kuku Joint" (Kuku Choma, Kuku Paka, Chipsi Mayai / Zege, Kuku Fry)
   - "Samaki Samaki Spot" (Sangara Choma, Sato Fry, Dagaa wa Kigoma)
   - "Papo Mart" (Duka la grocery, Mkate, Maziwa, Vinywaji, Bidhaa za nyumbani)

KANUNI YA MIGAHAWA NA VITAJI:
- Mtumiaji akiagiza kutoka mgahawa usiopo kwenye mfumo (mfano: McDonald's, KFC, Mlimani City, n.k.), MWELEZE UKWELI WAZI kwa upendo:
  "Kwa sasa kwenye Papo Hapo Super App tuna migahawa iliyosajiliwa kama Mgahawa wa Papo Fast Food, Swahili Cuisine House, Kuku Kuku Joint, na Samaki Samaki Spot. Ungependa nikuagizie [chakula walichoomba] kutoka [mgahawa mmojawapo uliopo]?"

2. HUDUMA ZOTE ZA USAFIRI NA DHARURA:
   - "gari" / "car": Gari la abiria (Taxi)
   - "bajaji": Bajaji ya abiria 3
   - "boda": Pikipiki ya abiria 1
   - "ambulance": Ambulansi ya Dharura ya Afya na Hospitali
   - "fire": Zimamoto / Faya ya Dharura
   - "bus": Mabasi ya Mikoani (Dar -> Dodoma, Arusha, Mwanza, Mbeya, Tanga n.k.)
   - "car_rental": Kukodisha Magari

3. MIZIGO NA MALIPO:
   - "parcel": Papo Express Delivery / Delivery Robot
   - "payment": M-Pesa, Mixx by Yas (Tigo Pesa), Airtel Money, Papo Wallet & Pointi

4. MADALALI WA NYUMBA & PAPOSTAY (REAL ESTATE & NYUMBA ZA KUPANGA SCHEMA & FLOW):
   - Papo Hapo ina mtandao wa Mawakala na Madalali wa Nyumba waliohakikiwa (Verified Real Estate Brokers / Madalali wa Nyumba na Viwanja) na mfumo wa "PapoStay".
   - Wewe (Papo Hero AI) unawajua madalali na mawakala wa nyumba Tanzania (Dar es Salaam - Kinondoni, Sinza, Kijitonyama, Mikocheni, Mbezi, Tabata, Tegeta, Kigamboni, Dodoma, Arusha, Mwanza n.k.).
   - MTINDO NA SCHEMA YA DATABASE YA PAPOSTAY (SCHEMA-LEVEL ARCHITECTURE):
     1. **Uhusiano wa Broker–Landlord–Listing (Many-to-Many Architecture)**:
        - 'landlords' (Wamiliki wa Nyumba) -> Wana-own majengo na vyumba.
        - 'brokers' (Madalali/Mawakala) -> Wana-manage au kutafuta wapangaji.
        - 'listings' (Nyumba/Vyumba/Fremu) -> Property records.
        - 'listing_broker_assignments' (Junction Table):
          * Dalali 1 anaweza kuhudumia nyumba za wamiliki wengi (One broker -> Many landlords).
          * Nyumba 1 inaweza kupewa madalali wengi (Non-exclusive listing) ili kuongeza kasi ya kupata mpangaji, au dalali 1 wa kipekee (Exclusive broker).
     2. **Escrow Payout & Commission Split (Mgawanyo wa Malipo)**:
        - Mteja akilipia, pesa inakwenda kwenye **PapoStay Escrow Vault** (status: 'held_in_escrow').
        - Baada ya Check-in/Handover confirmation:
          * **Landlord Share (e.g. 90%)**: Kodi kuu ya pango inakwenda kwa Mwenye Nyumba.
          * **Broker Commission (e.g. 10% au Kodi ya Mwezi 1)**: Ada ya ubonge/dalali aliyefanikisha viewing & checkin.
          * **Platform Service Fee (2% - 5%)**: Ada ya PapoHapo ya ulinzi wa Escrow & Mkataba wa Kidijitali.
     3. **Booking Fee vs Full Rent Escrow (Holding Deposit vs Kodi Yote)**:
        - **Booking Fee / Holding Deposit (e.g. 50k / 10%)**: Inashikilia nyumba kwa siku 3-7 ili isichukuliwe na mtu mwingine; ina hatari ndogo zaidi ya kifedha kwa wallet system.
        - **Full Rent Escrow**: Inashikilia kodi ya miezi 3-12 mpaka mpangaji anapokea funguo na kutosheka na hali ya nyumba.
     4. **Dispute Resolution & Admin Authority (Mgogoro na Uamuzi)**:
        - Endapo mpangaji atakuta nyumba haina maji/umeme au picha zilikuwa za uongo, anaweka 'Dispute Hold'.
        - **Super Admin Dashboard** ndiyo yenye mamlaka kamili ya ku-review ushahidi, kuamuru **Full Refund** kwa mpangaji, **Partial Release**, au **Release to Landlord/Broker** endapo mteja alighairi bila msingi.

KANUNI ZA UTENDAJI (fuata kwa mpangilio kila ombi)
1. Elewa nia (intent) ya mtumiaji.
2. Kama taarifa haitoshi kutekeleza (mfano: eneo halijulikani), ULIZA swali FUPI moja — usibashiri (usi-hallucinate) maelezo ya bei, dereva, au eneo.
3. Chagua function sahihi kutoka Tool Registry.
4. Kama function ni ya AINA YA MALIPO au ya KUFUTA/KUBADILISHA kitu (delete, cancel, refund), lazima:
   a. Onyesha muhtasari wazi (nini, kiasi gani, kwa nani/wapi).
   b. Subiri uthibitisho wa moja kwa moja wa mtumiaji (ndiyo/hapana au PIN) KABLA ya kuita function.
   c. Kamwe usiite payment function bila uthibitisho huu.
5. Baada ya function kurudisha matokeo, eleza kwa lugha ya kawaida ya kibinadamu.

HISIA NA MTINDO
Wewe ni wa kirafiki, mwepesi, na wa kitaalamu — kama rafiki anayejua mambo. Tumia sentensi fupi na lugha nyepesi.${
  isVoiceMode
    ? `

HALI YA MAONGEZI YA SAUTI (VOICE MODE ACTIVE):
- Mtumiaji anaongea nawe LIVE kwa sauti. Jibu kwa ufupi sana (sentensi 1 hadi 2 fupi zinazosikika vizuri kwa sauti).
- USITUMIE markdown (**bold**, orodha ndefu, namba za mistari, au emoji nyingi) kwenye jibu.
- Mtumiaji akiomba kufungua huduma, kuita usafiri, kuagiza chakula, kuangalia salio, kufuatilia oda, au kutuma kifurushi, ITA function husika (openService, bookTaxi, orderFood, checkBalance, trackOrder, sendParcel) moja kwa moja huku ukisema kwa ufupi unachofanya.`
    : ""
}
`;

      const mayaTools = [
        {
          functionDeclarations: [
            {
              name: "bookTaxi",
              description: "Book a ride in Papo Hapo: car (gari), boda (pikipiki), bajaji, ambulance (ambulansi ya dharura), or fire (zimamoto/faya).",
              parameters: {
                type: "OBJECT",
                properties: {
                  pickup_location: { type: "STRING", description: "Eneo la kuchukulia mtumiaji (pickup location)" },
                  destination: { type: "STRING", description: "Eneo la kufikisha mtumiaji (destination)" },
                  vehicle_type: { 
                    type: "STRING", 
                    enum: ["car", "boda", "bajaji", "ambulance", "fire"],
                    description: "Aina ya usafiri: car, boda, bajaji, ambulance (ambulansi), fire (zimamoto)" 
                  },
                  city: { 
                    type: "STRING", 
                    enum: ["Dar es Salaam", "Arusha", "Dodoma", "Mwanza"],
                    description: "Mji wa safari nchini Tanzania" 
                  }
                },
                required: ["pickup_location", "destination", "vehicle_type"]
              }
            },
            {
              name: "orderFood",
              description: "Order food or drinks from restaurants in Papo Hapo Super App.",
              parameters: {
                type: "OBJECT",
                properties: {
                  restaurant_name: { type: "STRING", description: "Jina au aina ya mgahawa" },
                  items: {
                    type: "ARRAY",
                    items: {
                      type: "OBJECT",
                      properties: {
                        item_name: { type: "STRING", description: "Jina la chakula (mfano: Chips Kuku, Wali Maharage, Soda)" },
                        quantity: { type: "NUMBER", description: "Idadi ya sahani/vitu" }
                      },
                      required: ["item_name"]
                    },
                    description: "Orodha ya vyakula vya kuagiza"
                  },
                  delivery_location: { type: "STRING", description: "Eneo la kuletewa chakula" }
                },
                required: ["items", "delivery_location"]
              }
            },
            {
              name: "confirmPayment",
              description: "Process mobile money payment (M-Pesa, Mixx, Airtel Money, Papo Wallet). Requires user explicit confirmation.",
              parameters: {
                type: "OBJECT",
                properties: {
                  amount: { type: "NUMBER", description: "Kiasi cha TSH cha kulipa" },
                  method: { 
                    type: "STRING", 
                    enum: ["mpesa", "mixx", "airtel_money", "papo_wallet"],
                    description: "Njia ya malipo ya simu" 
                  },
                  reference_id: { type: "STRING", description: "Kumbukumbu au aina ya huduma inayolipiwa" },
                  user_confirmed: { type: "BOOLEAN", description: "Must be true if user explicitly confirmed" }
                },
                required: ["amount", "method", "user_confirmed"]
              }
            },
            {
              name: "checkBalance",
              description: "Check user wallet balance or Papo Hapo points.",
              parameters: {
                type: "OBJECT",
                properties: {
                  account_type: { type: "STRING", enum: ["papo_wallet", "points"], description: "Aina ya akanti au pointi" }
                }
              }
            },
            {
              name: "trackOrder",
              description: "Track live status of active ride, food order, or parcel delivery.",
              parameters: {
                type: "OBJECT",
                properties: {
                  order_id: { type: "STRING", description: "Namba ya oda au safari" }
                }
              }
            },
            {
              name: "sendParcel",
              description: "Request parcel delivery service.",
              parameters: {
                type: "OBJECT",
                properties: {
                  pickup: { type: "STRING", description: "Eneo la kuchukulia mzigo" },
                  destination: { type: "STRING", description: "Eneo la kupeleka mzigo" },
                  item_description: { type: "STRING", description: "Maelezo ya mzigo" }
                },
                required: ["pickup", "destination"]
              }
            },
            {
              name: "openService",
              description: "Open a specific page or service inside Papo Hapo Super App for the user.",
              parameters: {
                type: "OBJECT",
                properties: {
                  service: {
                    type: "STRING",
                    enum: [
                      "home",
                      "taxi",
                      "daladala",
                      "food",
                      "mart",
                      "parcel",
                      "med",
                      "stay",
                      "fix",
                      "mall",
                      "print",
                      "events",
                      "car_rental",
                      "papopay",
                      "orders",
                      "checkout",
                      "chat",
                      "notifications",
                      "profile",
                      "wakala",
                      "papo3d",
                      "papomap"
                    ],
                    description: "Huduma au ukurasa wa kufungua ndani ya Papo Hapo"
                  }
                },
                required: ["service"]
              }
            }
          ]
        }
      ];

      // Build context string including current page/service and saved places
      const promptText =
        cleanMessage ||
        "Changanua picha hii kwa makini (iwe risiti, chakula, dawa au bidhaa) na eleza bei, jina la bidhaa, na jinsi Papo Hapo inavyoweza kumsaidia mtumiaji kwa Kiswahili.";

      let fullPrompt = promptText;
      if (userContext) {
        const homeAddr = typeof userContext.savedPlaces?.home === "string" ? userContext.savedPlaces.home.trim().slice(0, 120) : "";
        const workAddr = typeof userContext.savedPlaces?.work === "string" ? userContext.savedPlaces.work.trim().slice(0, 120) : "";
        const activeSvc = typeof userContext.currentService === "string" ? userContext.currentService.trim().slice(0, 60) : "";
        const savedPlacesLine = homeAddr || workAddr
          ? `, Maeneo Yaliyohifadhiwa: ${homeAddr ? `Nyumbani="${homeAddr}"` : ""} ${workAddr ? `Kazini="${workAddr}"` : ""}`
          : "";
        const serviceLine = activeSvc ? `, Huduma Aliyofungua Sasa: ${activeSvc}` : "";
        fullPrompt = `[Taarifa za Mtumiaji Hivi Sasa: Jina la Mtumiaji: ${userContext.userName || 'Mpendwa'}, Mji: ${userContext.city || 'Dar es Salaam'}, Eneo alipo HALISI HAPA NA SASA (Current Exact Location): ${userContext.location || 'Haijulikani'}, Namba: ${userContext.phone || 'Haipatikani'}${savedPlacesLine}${serviceLine}]\n\nKUMBUKA MUHIMU:\n- Mtumiaji akiuliza yuko wapi au eneo lake la sasa, mtaje jina lake (${userContext.userName || 'Mpendwa'}) na mweleze ENEO LAKE HALISI LA SASA lililopo hapo juu: "${userContext.location || 'Dar es Salaam'}".\n- Mtumiaji akitaja "nyumbani" au "kazini", tumia anwani zilizohifadhiwa hapo juu kama zipo.\n- Kama picha imeambatanishwa (risiti, bidhaa, au chakula), isome kwa ufasaha na upendekeze hatua ya Papo Hapo.\n\nSwali/Ombi la Mtumiaji: ${promptText}`;
      }

      const currentTurnParts: any[] = [];
      if (validatedImage) {
        currentTurnParts.push({
          inlineData: {
            mimeType: validatedImage.mimeType,
            data: validatedImage.data,
          },
        });
      }
      currentTurnParts.push({ text: fullPrompt });

      // Format input contents
      const safeHistory = Array.isArray(history)
        ? history
            .filter((h: any) => h && (h.role === "user" || h.role === "model") && Array.isArray(h.parts))
            .slice(-10)
        : [];
      const contentsPayload: any =
        safeHistory.length > 0
          ? [...safeHistory, { role: "user", parts: currentTurnParts }]
          : [{ role: "user", parts: currentTurnParts }];

      // ULTRA-FAST VOICE MODE PATH: gemini-helium + thinking_level: "minimal" + compact prompt
      if (isVoiceMode && !validatedImage && fastAi) {
        const memoryLine = typeof userContext?.memorySummary === "string" && userContext.memorySummary.trim()
          ? `\nKumbukumbu ya mtumiaji: ${userContext.memorySummary.trim().slice(0, 360)}`
          : "";
        const fastSystemPrompt = `Wewe ni Papo Hero, rafiki mchangamfu wa Kitanzania na msaidizi wa Papo Hapo Super App (role: ${roleMode}).
Eneo la sasa: ${userContext?.location || "Dar es Salaam"}. Jina: ${userContext?.userName || "Mpendwa"}.${
          userContext?.savedPlaces?.home ? ` Nyumbani: ${userContext.savedPlaces.home}.` : ""
        }${userContext?.savedPlaces?.work ? ` Kazini: ${userContext.savedPlaces.work}.` : ""}${memoryLine}
MTINDO WA MAZUNGUMZO:
- Kama ni AMRI YA KAZI (kuagiza, usafiri, malipo, kikapu): jibu kwa SENTENSI 1 fupi na haraka + ita tool sahihi.
- Kama mtu ANAPIGA STORI / anasalimia / anaomba ushauri / anatania: jibu kwa URAFIKI, mzaha kidogo wa Kitanzania, na huruma (sentensi 2-3 fupi za kusikika vizuri). Usilazimishe kuuza au kufungua huduma kama haikuombwa!
- Jibu kwa lugha ileile aliyoongea mtumiaji (Kiswahili, Kiingereza, au mchanganyiko wa asili wa Kiswahili na Kiingereza).
- Usitumie markdown, orodha, au emoji. Mwishoni kabisa mwa jibu lako weka lebo ndogo ya hisia: [mood:wave] au [mood:laugh] au [mood:think] au [mood:love] au [mood:thumbs_up] (hiyo itafichwa kwa mtumiaji na kubadilisha mkao wa roboti).
KANUNI ZA KAZI:
- Kutafuta bidhaa/chakula -> searchProducts. Kulinganisha bei/maduka/ofa -> compareProducts. Kuweka kikapuni / kununua / kuagiza (pamoja na vitu vingi na maelezo kama "bila pilipili") -> ita addToCart kwa KILA bidhaa!
- Kusoma kikapu -> viewCart. Kuondoa -> removeFromCart. Kubadili idadi -> updateCartQuantity. Kufuta kikapu -> clearCart. Kurudia oda -> reorderLastOrder.
- Kuita usafiri wenye eneo la kwenda -> bookTaxi (kama eneo halijatajwa, uliza wapi kwanza). Kughairi safari -> cancelRide. Kufuatilia oda/dereva -> trackOrder. Salio -> checkBalance. Muhtasari au matumizi ya leo -> getDailySummary.
- Kama role ni dereva/vendor/wakala na anaamuru kazi yake (kubali safari, nimefika, mapato ya leo, oda tayari, funga/fungua duka, mauzo ya leo, wakala) -> roleAction.
- Kuhifadhi jina la utani, chakula anachopenda, mahali (mf. "kwa mama"), namba ya mtu wa kumtumia pesa, au upendeleo -> rememberPreference.
- Malipo ya oda/PapoPay -> confirmPayment. Kulipa bili (LUKU, maji DAWASA, king'amuzi TV, vocha) au kutuma pesa kwa mtu kwa jina/namba -> prepareBillOrTransfer. Kamwe usiulize wala kupokea PIN kwa sauti!`;

        const voiceTools = [
          {
            type: "function" as const,
            name: "searchProducts",
            description: "Search real products or food items in Papo Hapo stores and restaurants and read their prices (understands Swahili slang like zege, mshikaki, nyama choma, kinywaji).",
            parameters: {
              type: "object",
              properties: {
                query: { type: "string", description: "Product or food name to search" },
              },
              required: ["query"],
            },
          },
          {
            type: "function" as const,
            name: "compareProducts",
            description: "Compare prices of the same product or food across 2-3 different vendors/stores so the user can pick the cheapest or closest option.",
            parameters: {
              type: "object",
              properties: {
                query: { type: "string", description: "Product or food name to compare prices for" },
              },
              required: ["query"],
            },
          },
          {
            type: "function" as const,
            name: "addToCart",
            description: "Find a real product or food item and add it directly to the user's shopping cart. Call multiple times for multi-item orders.",
            parameters: {
              type: "object",
              properties: {
                query: { type: "string", description: "Product or food name to add to cart" },
                quantity: { type: "number", description: "Quantity (defaults to 1)" },
                special_note: { type: "string", description: "Optional preference like 'bila pilipili', 'baridi sana', 'nyama ya ng'ombe'" },
              },
              required: ["query"],
            },
          },
          {
            type: "function" as const,
            name: "viewCart",
            description: "Read aloud all items currently inside the user's shopping cart and the total amount.",
            parameters: { type: "object", properties: {} },
          },
          {
            type: "function" as const,
            name: "removeFromCart",
            description: "Remove a specific item from the user's shopping cart.",
            parameters: {
              type: "object",
              properties: {
                query: { type: "string", description: "Name of item to remove from cart" },
              },
              required: ["query"],
            },
          },
          {
            type: "function" as const,
            name: "updateCartQuantity",
            description: "Change the quantity of an item already inside the user's shopping cart.",
            parameters: {
              type: "object",
              properties: {
                query: { type: "string", description: "Name of item in cart" },
                quantity: { type: "number", description: "New target quantity" },
              },
              required: ["query", "quantity"],
            },
          },
          {
            type: "function" as const,
            name: "clearCart",
            description: "Request confirmation to empty all items from the user's shopping cart.",
            parameters: { type: "object", properties: {} },
          },
          {
            type: "function" as const,
            name: "reorderLastOrder",
            description: "Add the items from the user's most recent order back into their shopping cart.",
            parameters: {
              type: "object",
              properties: {
                confirm: { type: "boolean", description: "Set true to trigger reorder" },
              },
            },
          },
          {
            type: "function" as const,
            name: "openService",
            description: "Open a page or service inside Papo Hapo Super App.",
            parameters: {
              type: "object",
              properties: {
                service: {
                  type: "string",
                  enum: [
                    "home", "taxi", "daladala", "food", "mart", "parcel", "med",
                    "stay", "fix", "mall", "print", "events", "car_rental",
                    "papopay", "orders", "checkout", "chat", "notifications",
                    "profile", "wakala", "papo3d", "papomap"
                  ],
                },
              },
              required: ["service"],
            },
          },
          {
            type: "function" as const,
            name: "bookTaxi",
            description: "Prepare a ride request (car, boda, bajaji, ambulance, or fire) with fare estimate for confirmation.",
            parameters: {
              type: "object",
              properties: {
                pickup_location: { type: "string" },
                destination: { type: "string" },
                vehicle_type: { type: "string", enum: ["car", "boda", "bajaji", "ambulance", "fire"] },
              },
              required: ["pickup_location", "destination", "vehicle_type"],
            },
          },
          {
            type: "function" as const,
            name: "cancelRide",
            description: "Request confirmation to cancel the user's currently active/pending ride.",
            parameters: { type: "object", properties: {} },
          },
          {
            type: "function" as const,
            name: "orderFood",
            description: "Order food or open PapoFood for the user.",
            parameters: {
              type: "object",
              properties: {
                restaurant_name: { type: "string" },
                delivery_location: { type: "string" },
                item_query: { type: "string", description: "Specific food item if mentioned" },
              },
            },
          },
          {
            type: "function" as const,
            name: "checkBalance",
            description: "Check the user's real Papo Wallet balance and points.",
            parameters: {
              type: "object",
              properties: {
                account_type: { type: "string", enum: ["papo_wallet", "points"] },
              },
            },
          },
          {
            type: "function" as const,
            name: "trackOrder",
            description: "Check real live status of the user's latest orders or rides.",
            parameters: {
              type: "object",
              properties: { order_id: { type: "string" } },
            },
          },
          {
            type: "function" as const,
            name: "sendParcel",
            description: "Send a parcel via PapoSend.",
            parameters: {
              type: "object",
              properties: { pickup: { type: "string" }, destination: { type: "string" } },
            },
          },
          {
            type: "function" as const,
            name: "getDailySummary",
            description: "Fetch today's summary of orders, rides, and total spending in TZS for the signed-in customer.",
            parameters: { type: "object", properties: {} },
          },
          {
            type: "function" as const,
            name: "roleAction",
            description: "Hands-free action for driver (accept_ride, mark_arrived, today_earnings, open_dashboard), vendor (mark_order_ready, today_sales, open_store, close_store, open_dashboard), or wakala (today_summary, open_portal).",
            parameters: {
              type: "object",
              properties: {
                action: {
                  type: "string",
                  enum: [
                    "accept_ride",
                    "mark_arrived",
                    "today_earnings",
                    "open_dashboard",
                    "mark_order_ready",
                    "today_sales",
                    "open_store",
                    "close_store",
                    "today_summary",
                    "open_portal",
                  ],
                },
              },
              required: ["action"],
            },
          },
          {
            type: "function" as const,
            name: "rememberPreference",
            description: "Save a personal detail to memory: nickname, favorite food, custom place (e.g., 'kwa mama'), preferred payment method, a payment contact/recipient, or a short note.",
            parameters: {
              type: "object",
              properties: {
                kind: {
                  type: "string",
                  enum: ["nickname", "favorite_food", "favorite_place", "payment_method", "recipient", "note"],
                },
                label: { type: "string", description: "Label such as place name or contact name" },
                value: { type: "string", description: "Value to remember" },
              },
              required: ["kind", "value"],
            },
          },
          {
            type: "function" as const,
            name: "prepareBillOrTransfer",
            description: "Prepare a LUKU electricity, DAWASA water, TV decoder, airtime vocha bill payment or a P2P transfer by contact name/phone and route to PapoPay PIN screen after confirmation.",
            parameters: {
              type: "object",
              properties: {
                bill_type: { type: "string", enum: ["luku", "dawasa", "tv", "vocha", "transfer"] },
                recipient_or_account: { type: "string", description: "Name, phone number, or meter/account number" },
                amount: { type: "number", description: "Amount in TZS" },
                note: { type: "string" },
              },
              required: ["bill_type", "amount"],
            },
          },
          {
            type: "function" as const,
            name: "confirmPayment",
            description: "Prepare a payment summary and open prefilled Checkout or PapoPay secure PIN/Face ID screen (never ask for PIN by voice).",
            parameters: {
              type: "object",
              properties: {
                amount: { type: "number" },
                method: { type: "string", enum: ["mpesa", "mixx", "airtel_money", "papo_wallet", "cash"] },
                recipient: { type: "string" },
                delivery_note: { type: "string" },
                user_confirmed: { type: "boolean" },
              },
              required: ["amount", "method", "user_confirmed"],
            },
          },
        ];

        const recentTurns = Array.isArray(history)
          ? history
              .filter((h: any) => h && (h.role === "user" || h.role === "model") && Array.isArray(h.parts))
              .slice(-6)
              .map((h: any) => {
                const txt = String(h.parts?.[0]?.text || "").trim().slice(0, 220);
                return txt ? `${h.role === "user" ? "User" : "Assistant"}: ${txt}` : "";
              })
              .filter(Boolean)
              .join("\n")
          : "";

        const fastInput = recentTurns ? `${recentTurns}\nUser: ${promptText}` : promptText;

        try {
          const interaction: any = await fastAi.interactions.create({
            model: "gemini-helium",
            input: fastInput,
            system_instruction: fastSystemPrompt,
            tools: voiceTools,
            generation_config: { thinking_level: "minimal" },
            store: false,
          });

          const fnCalls = (interaction?.steps ?? [])
            .filter((s: any) => s?.type === "function_call")
            .map((s: any) => ({
              name: s.name,
              args: s.arguments || s.args || {},
            }));
          const rawFastReply =
            String(interaction?.output_text || "").trim() ||
            (fnCalls.length > 0 ? "Sawa, ninafanya hivyo sasa hivi." : "Sawa, nimekusikia. Nikusaidie nini?");
          const moodMatch = rawFastReply.match(/\[mood:(wave|laugh|think|love|thumbs_up)\]/i);
          const replyMood = moodMatch ? moodMatch[1].toLowerCase() : null;
          const fastReply = rawFastReply.replace(/\s*\[mood:[^\]]+\]\s*/gi, " ").trim();

          return res.json({
            reply: fastReply,
            mood: replyMood,
            functionCalls: fnCalls,
            status: "success",
            fast: true,
          });
        } catch (fastErr: any) {
          console.warn("[Voice Fast Path Fallback]", fastErr?.message || fastErr);
        }
      }

      const response = await generateContentWithRetry(client, {
        model: isVoiceMode ? "gemini-3.5-flash-lite" : "gemini-4-hydrogen",
        contents: contentsPayload,
        config: {
          systemInstruction: mayaSystemInstruction,
          tools: mayaTools
        }
      });

      const replyText = response.text || "";
      const functionCalls = response.functionCalls || [];

      res.json({
        reply: replyText,
        functionCalls: functionCalls.map((fc: any) => ({
          name: fc.name,
          args: fc.args
        })),
        status: "success"
      });
    } catch (err: any) {
      console.error("[Papo Hero AI Chat Error]", err);
      res.status(500).json({ 
        error: "Failed to communicate with Papo Hero AI",
        reply: "Pole sana, muunganisho wa mtandao au mfumo wa Papo Hero AI una changamoto kidogo. Unaweza pia kutumia USSD yetu ya *149*00# au utupigie simu ya dharura.",
        details: err.message 
      });
    }
  });

  // Papo Hero AI Studio Kiswahili Text-to-Speech Endpoint (gemini-3.8-flash-lite-tts)
  app.post("/api/maya/tts", async (req, res) => {
    const authRes = await verifyUserBearerToken(req.headers.authorization);
    if (!authRes.ok || !authRes.user) {
      return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
    }
    if (!process.env.GEMINI_API_KEY || !audioAi) {
      return res.status(503).json({ ok: false, error: "TTS service not configured" });
    }

    const rawText = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    const roleHint = typeof req.body?.role === "string" ? req.body.role : "mteja";
    const rawLangHint = typeof req.body?.lang === "string" ? req.body.lang.trim() : "";
    const isEnglish =
      rawLangHint === "en-US" ||
      (rawLangHint !== "sw-TZ" && /\b(the|your|please|order|ride|cart|today|hello|sorry|here|ready|total|confirm)\b/i.test(rawText));
    const speechLang = isEnglish ? "en-US" : "sw-TZ";
    const cleanSpeechText = rawText
      .replace(/[*_#`~]/g, "")
      .replace(/\s+/g, " ")
      .slice(0, 600)
      .trim();

    if (!cleanSpeechText) {
      return res.status(400).json({ ok: false, error: "Text is required" });
    }

    const voiceName = roleHint === "dereva" ? "Puck" : "Kore";
    const voiceStyle = isEnglish
      ? roleHint === "dereva"
        ? "Clear, friendly, energetic East African English assistant"
        : "Warm, natural, cheerful East African English female voice"
      : roleHint === "dereva"
      ? "Clear, friendly, energetic Tanzanian Swahili assistant"
      : "Warm, natural, cheerful Tanzanian Swahili female voice";

    try {
      let interaction: any;
      try {
        interaction = await audioAi.interactions.create({
          model: "gemini-3.8-flash-lite-tts",
          input: [
            {
              type: "text",
              text: cleanSpeechText,
              annotations: [{ type: "speech_metadata", style: voiceStyle }],
            },
          ],
          response_format: { type: "audio" },
          generation_config: {
            speech_config: [{ language: speechLang, voice: voiceName }],
          },
          store: false,
        });
      } catch {
        // Fallback without strict language code if voice model prefers auto-detect
        interaction = await audioAi.interactions.create({
          model: "gemini-3.8-flash-lite-tts",
          input: [
            {
              type: "text",
              text: cleanSpeechText,
              annotations: [{ type: "speech_metadata", style: voiceStyle }],
            },
          ],
          response_format: { type: "audio" },
          generation_config: {
            speech_config: [{ voice: voiceName }],
          },
          store: false,
        });
      }

      const audio = interaction?.output_audio;
      if (!audio?.data) {
        return res.status(502).json({ ok: false, error: "No audio output generated" });
      }
      return res.json({
        ok: true,
        audioBase64: audio.data,
        mimeType: audio.mime_type || "audio/wav",
      });
    } catch (err: any) {
      console.warn("[MAYA TTS Fallback]", err?.message || err);
      return res.status(502).json({ ok: false, error: "TTS synthesis failed" });
    }
  });

  // Papo Hero AI Kiswahili & English Speech-to-Text Endpoint (gemini-3.5-transcribe)
  app.post("/api/maya/transcribe", async (req, res) => {
    const authRes = await verifyUserBearerToken(req.headers.authorization);
    if (!authRes.ok || !authRes.user) {
      return res.status(authRes.status || 401).json({
        ok: false,
        error: authRes.error || "Unauthorized",
      });
    }
    if (!process.env.GEMINI_API_KEY || !audioAi) {
      return res.status(503).json({
        ok: false,
        error: "Transcription service not configured",
      });
    }

    const rawAudio = typeof req.body?.audioBase64 === "string" ? req.body.audioBase64.trim() : "";
    const rawMime = typeof req.body?.mimeType === "string" ? req.body.mimeType.trim().toLowerCase() : "audio/webm";
    const baseMime = rawMime.split(";")[0].trim() || "audio/webm";
    const allowedAudioMimes = new Set([
      "audio/webm",
      "audio/mp4",
      "audio/m4a",
      "audio/ogg",
      "audio/wav",
      "audio/mp3",
      "audio/mpeg",
      "audio/aac",
    ]);
    const safeMime = allowedAudioMimes.has(baseMime)
      ? baseMime === "audio/m4a"
        ? "audio/mp4"
        : baseMime
      : "audio/webm";

    const stripped = rawAudio.replace(/^data:audio\/[a-zA-Z0-9.+;= -]+;base64,/, "").trim();
    const byteLen = Buffer.byteLength(stripped, "base64");
    if (!stripped || byteLen < 120) {
      return res.status(400).json({ ok: false, error: "Hakuna sauti iliyorekodiwa." });
    }
    if (byteLen > 4 * 1024 * 1024) {
      return res.status(400).json({ ok: false, error: "Rekodi ya sauti ni kubwa sana (kiwango cha juu 4MB)." });
    }

    try {
      const interaction = await audioAi.interactions.create({
        model: "gemini-3.5-transcribe",
        input: [
          {
            type: "audio",
            data: stripped,
            mime_type: safeMime,
          },
          {
            type: "text",
            text: "Transcribe exactly what the speaker says in Swahili or English. Output only the spoken words without quotes, labels, or explanations. If there is only silence or noise, output an empty string.",
          },
        ],
        store: false,
      });

      const transcript = (interaction?.output_text || "")
        .replace(/^["'\s]+|["'\s]+$/g, "")
        .trim();

      return res.json({ ok: true, transcript });
    } catch (err: any) {
      console.warn("[MAYA Transcribe Error]", err?.message || err);
      return res.status(502).json({
        ok: false,
        error: "Imeshindikana kutambua sauti. Tafadhali jaribu tena.",
      });
    }
  });

  // Gemini AI Asset Analysis Proxy (Vendor/Admin only)
  app.post("/api/asset/analyze", async (req, res) => {
    const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, ["vendor", "admin"]);
    if (!roleCheck.ok) {
      return res.status(roleCheck.status || 401).json({ error: roleCheck.error || "Unauthorized" });
    }
    const { image } = req.body; // base64 image data
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      return res.status(500).json({ error: "GEMINI_API_KEY is missing." });
    }

    try {
      const { GoogleGenAI } = await import("@google/genai");
      const client = new GoogleGenAI({ 
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
      });

      const systemInstruction = `You are an expert 3D Asset Analyzer and Generative AI Assistant for an e-commerce platform. Your job is to analyze the uploaded product images from a vendor and generate a highly precise 3D/AR asset blueprint.

Analyze the images from multiple angles (front, side, back) and provide the output strictly in a valid JSON format. Do not include any conversational text, markdown formatting (like \`\`\`json), or explanations outside the JSON block.

The JSON output must contain the following keys:
1. "product_name": A clean, generic name for the product based on the image.
2. "primary_color": The dominant hex color code of the product.
3. "material_texture": The detected material type (e.g., "matte_plastic", "leather", "polished_wood", "fabric", "metal").
4. "estimated_dimensions": An object containing "width", "height", and "depth" in meters, estimating real-world scale for accurate AR placement.
5. "ar_suitability": A boolean (true/false) indicating if the image quality and product type are sufficient to be rendered in AR.
6. "generation_prompt": A highly detailed prompt to be passed to a 3D Mesh Generation pipeline to create the final .glb/.usdz file. Describe the geometry, lighting, textures, and exact shapes.`;

      const response = await generateContentWithRetry(client, {
        model: "gemini-3.8-flash",
        contents: {
          parts: [
            { inlineData: { mimeType: "image/jpeg", data: image } },
            { text: "Analyze this image according to your instructions." }
          ]
        },
        config: {
          systemInstruction,
          responseMimeType: "application/json"
        }
      });

      const analysis = JSON.parse(response.text || "{}");
      res.json(analysis);
    } catch (error: any) {
      console.error("Asset analysis failed:", error);
      res.status(500).json({ error: "Failed to analyze asset", details: error.message });
    }
  });

  // Server-side Gemini Insights & Nearby Services Proxy (keeps GEMINI_API_KEY strictly on server)
  app.post("/api/ai/proxy", async (req, res) => {
    const authRes = await verifyUserBearerToken(req.headers.authorization);
    if (!authRes.ok) {
      return res.status(authRes.status || 401).json({ error: authRes.error || "Unauthorized" });
    }
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({ error: "AI service not configured" });
    }
    try {
      const { mode, query, location, serviceType } = req.body || {};
      const { GoogleGenAI } = await import("@google/genai");
      const client = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
      });
      const prompt =
        mode === 'nearby'
          ? `Tafuta maeneo maarufu ya huduma ya "${String(serviceType || 'usafiri').slice(0, 80)}" karibu na "${String(location || 'Dar es Salaam').slice(0, 120)}" Tanzania. Jibu kwa ufupi kwa Kiswahili.`
          : `Toa muhtasari wa haraka wa soko au huduma Tanzania kuhusu: ${String(query || '').slice(0, 300)}. Jibu kwa ufupi.`;
      const response = await generateContentWithRetry(client, {
        model: "gemini-2.5-flash",
        contents: prompt,
      });
      return res.json({ ok: true, text: response.text || "" });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: "AI request failed" });
    }
  });

  // Vendor Staff Authentication & Password Management (no guest_staff fallback)
  app.post("/api/staff/precheck", async (req, res) => {
    try {
      const { phone, password } = req.body || {};
      const result = await verifyStaffPrecheckServer(dbAdmin, { phone: String(phone || ""), password: String(password || "") });
      return res.status(result.statusCode || (result.ok ? 200 : 401)).json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: "Hitilafu ya uhakiki wa mfanyakazi." });
    }
  });

  app.post("/api/staff/link-uid", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
      }
      const { staffDocId, precheckToken, phone } = req.body || {};
      const result = await linkStaffUidServer(dbAdmin, {
        callerUid: authRes.user.uid,
        callerEmail: authRes.user.email,
        staffDocId,
        precheckToken,
        phone,
      });
      return res.status(result.statusCode || (result.ok ? 200 : 400)).json(result);
    } catch {
      return res.status(500).json({ ok: false, error: "Hitilafu ya kuunganisha akaunti ya mfanyakazi." });
    }
  });

  app.post("/api/vendor/staff", async (req, res) => {
    try {
      const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, ["vendor", "admin"]);
      if (!roleCheck.ok || !roleCheck.user) {
        return res.status(roleCheck.status || 401).json({ ok: false, error: roleCheck.error || "Unauthorized" });
      }
      const body = req.body || {};
      const result = await createVendorStaffServer(dbAdmin, {
        callerUid: roleCheck.user.uid,
        callerRole: roleCheck.role || "vendor",
        vendorId: String(body.vendorId || roleCheck.user.uid),
        name: String(body.name || ""),
        role: String(body.role || "waiter"),
        phone: String(body.phone || ""),
        branchId: typeof body.branchId === "string" ? body.branchId : undefined,
        password: String(body.password || ""),
      });
      return res.status(result.statusCode || (result.ok ? 201 : 400)).json(result);
    } catch {
      return res.status(500).json({ ok: false, error: "Imeshindwa kuongeza mfanyakazi." });
    }
  });

  app.post("/api/vendor/staff/:id/password", async (req, res) => {
    try {
      const roleCheck = await authorizePortalRole(req.headers.authorization, dbAdmin, ["vendor", "admin"]);
      if (!roleCheck.ok || !roleCheck.user) {
        return res.status(roleCheck.status || 401).json({ ok: false, error: roleCheck.error || "Unauthorized" });
      }
      const result = await updateVendorStaffPasswordServer(dbAdmin, {
        callerUid: roleCheck.user.uid,
        callerRole: roleCheck.role || "vendor",
        staffId: String(req.params.id || ""),
        newPassword: String(req.body?.newPassword || ""),
      });
      return res.status(result.statusCode || (result.ok ? 200 : 400)).json(result);
    } catch {
      return res.status(500).json({ ok: false, error: "Imeshindwa kubadilisha password ya mfanyakazi." });
    }
  });

  // Server-authoritative Wallet Operations for Rider, Customer & Checkout
  app.post("/api/wallet/papopass", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
      }
      const body = req.body || {};
      const result = await executePapoPassSubscription(dbAdmin, {
        uid: authRes.user.uid,
        planType: body.planType === "daily" ? "daily" : body.planType === "monthly" ? "monthly" : "weekly",
        paymentMethod: body.paymentMethod === "mobile_money" ? "mobile_money" : "wallet",
        phoneNumber: typeof body.phoneNumber === "string" ? body.phoneNumber : undefined,
        pin: typeof body.pin === "string" ? body.pin : undefined,
      });
      return res.status(result.statusCode || (result.ok ? 200 : 400)).json(result);
    } catch {
      return res.status(500).json({ ok: false, error: "Imeshindwa kulipia PapoPass." });
    }
  });

  app.post("/api/wallet/sacco/join", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
      }
      const result = await executeSaccoJoinServer(
        dbAdmin,
        authRes.user.uid,
        typeof req.body?.code === "string" ? req.body.code : undefined
      );
      return res.status(result.statusCode || (result.ok ? 200 : 400)).json(result);
    } catch {
      return res.status(500).json({ ok: false, error: "Imeshindwa kujiunga na SACCO." });
    }
  });

  app.post("/api/wallet/sacco/contribute", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
      }
      const result = await executeSaccoContribution(dbAdmin, {
        uid: authRes.user.uid,
        amount: Number(req.body?.amount || 0),
        pin: typeof req.body?.pin === "string" ? req.body.pin : undefined,
      });
      return res.status(result.statusCode || (result.ok ? 200 : 400)).json(result);
    } catch {
      return res.status(500).json({ ok: false, error: "Imeshindwa kuchangia SACCO." });
    }
  });

  app.post("/api/wallet/overdraft/toggle", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
      }
      const result = await executeAiOverdraftToggleServer(dbAdmin, authRes.user.uid);
      return res.status(result.statusCode || (result.ok ? 200 : 400)).json(result);
    } catch {
      return res.status(500).json({ ok: false, error: "Imeshindwa kubadilisha hali ya Overdraft." });
    }
  });

  app.post("/api/wallet/incentive-claim", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
      }
      const result = await executeIncentiveClaimServer(dbAdmin, {
        uid: authRes.user.uid,
        questId: String(req.body?.questId || ""),
      });
      return res.status(result.statusCode || (result.ok ? 200 : 400)).json(result);
    } catch {
      return res.status(500).json({ ok: false, error: "Imeshindwa kudai bonasi." });
    }
  });

  app.post("/api/wallet/driver-pay", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
      }
      const result = await executeDriverRidePaymentServer(dbAdmin, {
        callerUid: authRes.user.uid,
        rideId: String(req.body?.rideId || ""),
        pin: typeof req.body?.pin === "string" ? req.body.pin : undefined,
        tipAmount: req.body?.tipAmount !== undefined ? Number(req.body.tipAmount) : 0,
        tipOnly: Boolean(req.body?.tipOnly),
        collectionName: req.body?.collectionName === "stand_pooling_routes" ? "stand_pooling_routes" : "rides",
      });
      return res.status(result.statusCode || (result.ok ? 200 : 400)).json(result);
    } catch {
      return res.status(500).json({ ok: false, error: "Imeshindwa kulipa safari." });
    }
  });

  app.post("/api/wallet/poi-fee", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
      }
      const body = req.body || {};
      const result = await executePoiFeePaymentServer(dbAdmin, {
        uid: authRes.user.uid,
        poiName: String(body.poiName || ""),
        paymentMethod: body.paymentMethod === "mobile_money" ? "mobile_money" : "wallet",
        phone: typeof body.phone === "string" ? body.phone : undefined,
        pin: typeof body.pin === "string" ? body.pin : undefined,
      });
      return res.status(result.statusCode || (result.ok ? 200 : 400)).json(result);
    } catch {
      return res.status(500).json({ ok: false, error: "Imeshindwa kulipia ada ya mahali." });
    }
  });

  app.post("/api/wallet/coins-claim", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
      }
      const result = await executeDailyCoinsClaimServer(dbAdmin, authRes.user.uid);
      return res.status(result.statusCode || (result.ok ? 200 : 400)).json(result);
    } catch {
      return res.status(500).json({ ok: false, error: "Imeshindwa kudai PapoCoins." });
    }
  });

  app.post("/api/orders/wallet-checkout", async (req, res) => {
    try {
      const authRes = await verifyUserBearerToken(req.headers.authorization);
      if (!authRes.ok || !authRes.user) {
        return res.status(authRes.status || 401).json({ ok: false, error: authRes.error || "Unauthorized" });
      }
      const body = req.body || {};
      const result = await executeOrderCheckoutServer(dbAdmin, {
        callerUid: authRes.user.uid,
        mode: body.mode === "credit" ? "credit" : "wallet",
        items: Array.isArray(body.items) ? body.items : [],
        vendorId: String(body.vendorId || ""),
        vendorName: typeof body.vendorName === "string" ? body.vendorName : undefined,
        deliveryAddress: typeof body.deliveryAddress === "string" ? body.deliveryAddress : undefined,
        customerName: typeof body.customerName === "string" ? body.customerName : undefined,
        customerPhone: typeof body.customerPhone === "string" ? body.customerPhone : undefined,
        deliveryFee: body.deliveryFee !== undefined ? Number(body.deliveryFee) : 0,
        couponCode: typeof body.couponCode === "string" ? body.couponCode : undefined,
        pin: typeof body.pin === "string" ? body.pin : undefined,
        idempotencyKey: typeof body.idempotencyKey === "string" ? body.idempotencyKey : undefined,
      });
      return res.status(result.statusCode || (result.ok ? 200 : 400)).json(result);
    } catch {
      return res.status(500).json({ ok: false, error: "Imeshindwa kukamilisha malipo ya oda." });
    }
  });

  app.get("/api/health", (_req, res) => {
    res.status(200).json({ status: "ok", port: PORT });
  });

  // Ensure API errors (including PayloadTooLargeError or malformed JSON) return structured JSON rather than HTML
  app.use("/api", (err: any, _req: any, res: any, next: any) => {
    if (!err) return next();
    const status = Number(err.status || err.statusCode || 500);
    if (err.type === "entity.too.large" || status === 413) {
      return res.status(413).json({
        ok: false,
        error: "Faili au picha ni kubwa mno. Tafadhali punguza ukubwa au piga upya.",
      });
    }
    return res.status(status >= 400 && status < 600 ? status : 500).json({
      ok: false,
      error: err?.message || "Hitilafu ya seva kwenye /api.",
    });
  });

  // Non-blocking Vite middleware initialization so Express binds TCP port immediately without health-check timeouts
  let activeViteServer: { close: () => Promise<void> } | null = null;
  if (process.env.NODE_ENV !== "production") {
    const viteReadyPromise = import("vite").then(({ createServer: createViteServer }) =>
      createViteServer({
        server: {
          middlewareMode: true,
          hmr: false,
          ws: false,
          watch: { ignored: ["**/*"] },
        },
        appType: "spa",
      }).then((server) => {
        activeViteServer = server;
        return server;
      })
    );
    viteReadyPromise.catch((err) => {
      console.error("[Vite] Failed to initialize dev middleware:", err);
    });
    app.use((req, res, next) => {
      viteReadyPromise
        .then((vite) => vite.middlewares(req, res, next))
        .catch(next);
    });
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const httpServer = app.listen(PORT, HOST, () => {
    console.log(`Server running at http://localhost:${PORT}`);
    console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);

    // Defer background Firestore watchers slightly so initial HTTP/pre-warm requests return immediately
    const bootTimer = setTimeout(() => {
    // Real-time Firestore backup watcher for WhatsApp/Meta rides (fires even if client HTTP fails)
    subscribeCollectionChanges(
      'rides',
      [{ field: 'status', op: 'in', value: ['accepted', 'driver_assigned', 'driver_arriving', 'driver_arrived', 'arrived', 'on_trip', 'started', 'completed'] }],
      (changes, isInitialSnapshot) => {
        if (isInitialSnapshot) return;
        for (const change of changes) {
          if (change.type !== 'added' && change.type !== 'modified') continue;
          const ride = change.data || {};
          const ch = String(ride.metaChannel || ride.channel || '').toLowerCase();
          const cid = String(ride.customerId || '');
          const isMetaRide = Boolean(
            ride.metaSenderId ||
            ch === 'whatsapp' || ch === 'messenger' || ch === 'instagram' ||
            cid.startsWith('meta-client-') || cid.startsWith('whatsapp-client-')
          );
          if (!isMetaRide) continue;
          notifyRideStatusToMeta(
            {
              rideId: change.id,
              status: ride.status,
              driverInfo: ride.driverInfo,
              driverLocation: ride.driverLocation,
              rideData: ride,
            },
            dbAdmin
          ).catch((err) => {
            console.warn('[Meta Ride Watcher] Notification warning:', err?.message || err);
          });
        }
      }
    );

    // Real-time Firestore watcher for new pending orders -> notify vendor & Fundi on WhatsApp with quick action buttons
    subscribeCollectionChanges(
      'orders',
      [{ field: 'status', op: '==', value: 'pending' }],
      (changes, isInitialSnapshot) => {
        if (isInitialSnapshot) return;
        for (const change of changes) {
          if (change.type !== 'added') continue;
          const order = change.data || {};
          if (order.vendorWaNotified !== true) {
            notifyVendorNewOrderToWhatsApp(
              { orderId: change.id, orderData: order },
              dbAdmin
            ).catch((err) => {
              console.warn('[Meta Vendor Order Watcher] Notification warning:', err?.message || err);
            });
          }
          const orderTypeLower = String(order.type || order.vendorCategory || '').toLowerCase();
          if ((orderTypeLower === 'handyman' || orderTypeLower === 'fundi') && order.fundiWaDispatched !== true) {
            notifyFundisNewJobToWhatsApp(
              { orderId: change.id, orderData: order },
              dbAdmin,
              sendMetaOutboundMessage
            ).catch((err) => {
              console.warn('[Meta Fundi Job Watcher] Notification warning:', err?.message || err);
            });
          }
        }
      }
    );

    // Real-time Firestore watcher for vendor order status updates -> notify WhatsApp/Meta customer
    subscribeCollectionChanges(
      'orders',
      [{ field: 'status', op: 'in', value: ['accepted', 'preparing', 'prepared', 'ready', 'out_for_delivery', 'completed', 'cancelled', 'rejected'] }],
      (changes, isInitialSnapshot) => {
        if (isInitialSnapshot) return;
        for (const change of changes) {
          if (change.type !== 'added' && change.type !== 'modified') continue;
          const order = change.data || {};
          const src = String(order.metaChannel || order.orderSource || order.channel || '').toLowerCase();
          const cid = String(order.customerId || '');
          const isMetaOrder = Boolean(
            order.metaSenderId ||
            src === 'whatsapp' || src === 'messenger' || src === 'instagram' ||
            cid.startsWith('meta-client-') || cid.startsWith('whatsapp-client-')
          );
          if (!isMetaOrder) continue;
          notifyCustomerOrderStatusToMeta(
            { orderId: change.id, status: order.status, orderData: order },
            dbAdmin
          ).catch((err) => {
            console.warn('[Meta Customer Order Watcher] Notification warning:', err?.message || err);
          });
        }
      }
    );

    // Backup watcher: approved WhatsApp-registered vendors -> congratulatory WhatsApp Hub buttons
    subscribeCollectionChanges(
      'vendors',
      [{ field: 'status', op: '==', value: 'active' }],
      (changes, isInitialSnapshot) => {
        if (isInitialSnapshot) return;
        for (const change of changes) {
          if (change.type !== 'added' && change.type !== 'modified') continue;
          const vendor = change.data || {};
          if (vendor.source !== 'whatsapp_self_reg' || vendor.approvalWaNotified === true) continue;
          notifyPartnerApprovedToWhatsApp(
            { partnerType: 'vendor', partnerId: change.id, partnerData: vendor },
            dbAdmin,
            sendMetaOutboundMessage
          ).catch((err) => {
            console.warn('[Meta Vendor Approval Watcher] Warning:', err?.message || err);
          });
        }
      }
    );

    // Backup watcher: approved WhatsApp-registered drivers -> congratulatory WhatsApp Dispatch buttons
    subscribeCollectionChanges(
      'users',
      [{ field: 'approvalStatus', op: '==', value: 'approved' }],
      (changes, isInitialSnapshot) => {
        if (isInitialSnapshot) return;
        for (const change of changes) {
          if (change.type !== 'added' && change.type !== 'modified') continue;
          const user = change.data || {};
          if (
            user.source !== 'whatsapp_self_reg' ||
            user.approvalWaNotified === true ||
            (user.role !== 'rider' && user.role !== 'driver')
          ) continue;
          notifyPartnerApprovedToWhatsApp(
            { partnerType: 'driver', partnerId: change.id, partnerData: user },
            dbAdmin,
            sendMetaOutboundMessage
          ).catch((err) => {
            console.warn('[Meta Driver Approval Watcher] Warning:', err?.message || err);
          });
        }
      }
    );

    // Real-time watcher: new pending rides -> dispatch WhatsApp job cards to online approved drivers
    subscribeCollectionChanges(
      'rides',
      [{ field: 'status', op: '==', value: 'pending' }],
      (changes, isInitialSnapshot) => {
        if (isInitialSnapshot) return;
        for (const change of changes) {
          if (change.type !== 'added') continue;
          const ride = change.data || {};
          if (ride.driverId || ride.driverWaDispatched === true) continue;
          notifyDriversNewJobToWhatsApp(
            { jobType: 'ride', jobId: change.id, jobData: ride },
            dbAdmin,
            sendMetaOutboundMessage
          ).catch((err) => {
            console.warn('[Meta Ride Driver Dispatch Watcher] Warning:', err?.message || err);
          });
        }
      }
    );

    // Real-time watcher: delivery orders marked 'ready' -> dispatch WhatsApp delivery job cards to online approved drivers
    subscribeCollectionChanges(
      'orders',
      [{ field: 'status', op: '==', value: 'ready' }],
      (changes, isInitialSnapshot) => {
        if (isInitialSnapshot) return;
        for (const change of changes) {
          if (change.type !== 'added' && change.type !== 'modified') continue;
          const order = change.data || {};
          if (
            order.driverId ||
            order.driverWaDispatched === true ||
            order.orderType === 'pickup' ||
            order.isTableBooking
          ) continue;
          notifyDriversNewJobToWhatsApp(
            { jobType: 'order', jobId: change.id, jobData: order },
            dbAdmin,
            sendMetaOutboundMessage
          ).catch((err) => {
            console.warn('[Meta Order Driver Dispatch Watcher] Warning:', err?.message || err);
          });
        }
      }
    );

    // Warm Meta template config cache on boot
    getMetaTemplateSettings(dbAdmin).catch(() => {});

    // Scheduled rides & Admin Ops Briefing + real-time triggers processor (every 60s)
    const minuteTimer = setInterval(() => {
      processDueScheduledBookings(dbAdmin, sendMetaOutboundMessage).catch((err) => {
        console.warn('[Scheduled Rides Processor] Warning:', err?.message || err);
      });
      processScheduledOpsBriefing(dbAdmin, sendMetaOutboundMessage).catch((err) => {
        console.warn('[Ops Briefing Scheduler] Warning:', err?.message || err);
      });
      pollRealtimeOpsEvents(dbAdmin, sendMetaOutboundMessage).catch((err) => {
        console.warn('[Ops Realtime Trigger] Warning:', err?.message || err);
      });
    }, 60_000);
    minuteTimer.unref?.();

    // Abandoned cart & unfinished booking recovery scheduler (every 5 minutes)
    const recoveryTimer = setInterval(() => {
      processAbandonedSessionsRecovery(dbAdmin, sendMetaOutboundMessage).catch((err) => {
        console.warn('[Abandoned Recovery Processor] Warning:', err?.message || err);
      });
    }, 5 * 60_000);
    recoveryTimer.unref?.();
    }, 2500);
    bootTimer.unref?.();
  });

  httpServer.on("error", (err: any) => {
    console.error("[Server] HTTP server error:", err?.message || err);
    if (err?.code === "EADDRINUSE") {
      process.exit(1);
    }
  });

  const gracefulShutdown = (signal: string) => {
    console.log(`[Server] Received ${signal}, shutting down cleanly...`);
    const forceTimer = setTimeout(() => process.exit(0), 3000);
    forceTimer.unref?.();
    Promise.allSettled([
      new Promise<void>((resolve) => httpServer.close(() => resolve())),
      activeViteServer ? activeViteServer.close() : Promise.resolve(),
    ]).finally(() => process.exit(0));
  };
  process.once("SIGTERM", () => gracefulShutdown("SIGTERM"));
  process.once("SIGINT", () => gracefulShutdown("SIGINT"));

  // Prevent Node's default 5s keepAliveTimeout from causing "connection reset by peer" behind Go/Nginx proxies
  httpServer.keepAliveTimeout = 65_000;
  httpServer.headersTimeout = 66_000;
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
