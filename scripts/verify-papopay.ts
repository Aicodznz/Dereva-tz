import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Always force isolated in-memory DB BEFORE importing Firestore modules
process.env.TEST_FORCE_MEMORY_DB = '1';

type TestCase = {
  name: string;
  fn: () => Promise<void> | void;
};

const tests: TestCase[] = [];
function test(name: string, fn: () => Promise<void> | void) {
  tests.push({ name, fn });
}

function walkFiles(dir: string, exts: Set<string>, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, exts, out);
    } else if (exts.has(path.extname(entry.name))) {
      out.push(full);
    }
  }
  return out;
}

async function run() {
  const { createIsolatedMemoryDb } = await import('../api/_lib/getFirestoreDb.js');
  const { validatePinFormat } = await import('../api/_lib/userAuth.js');
  const { findAllLinkedWalletUsers, getPapoWalletSummaryAndStatement } = await import(
    '../api/_lib/papoWalletSettlement.js'
  );
  const {
    assertWalletOnboardingUnlocked,
    updateWalletSecurityProfile,
    verifyAndConsumePinAttempt,
    executeSecureP2PTransfer,
    executeSecureMobileWithdrawal,
    releaseReservedPayoutFunds,
    adminProcessPayoutAction,
  } = await import('../api/_lib/walletEngine.js');
  const { verifySnippeWebhookSignature, processSnippeWebhookEvent } = await import(
    '../api/_lib/snippe.js'
  );
  const { getAdminParticipantDossier } = await import('../api/_lib/participantDossier.js');
  const {
    computeMobileWithdrawalBreakdown,
    computeWakalaCashInBreakdown,
    computeWakalaCashOutBreakdown,
  } = await import('../src/lib/papopayFees.js');

  // ---------------------------------------------------------------------------
  // 1. PIN Security, Change Flow & 5-Attempt Lockout
  // ---------------------------------------------------------------------------
  test('PIN format validation rejects short/alpha/long PINs and accepts 4-6 digits', () => {
    assert.equal(validatePinFormat('12').valid, false);
    assert.equal(validatePinFormat('abcd').valid, false);
    assert.equal(validatePinFormat('1234567').valid, false);
    assert.equal(validatePinFormat('2580').valid, true);
    assert.equal(validatePinFormat('482619').valid, true);
  });

  test('PIN setup stores salted scrypt hash (no plaintext), supports change, and enforces 5-try lockout', async () => {
    const db = createIsolatedMemoryDb();
    await db.collection('users').doc('uid-pin-user').set({
      uid: 'uid-pin-user',
      displayName: 'Asha Juma',
      phoneNumber: '+255712345678',
      phone: '+255712345678',
      normalizedPhone: '255712345678',
      walletBalance: 20000,
    });

    const setRes = await updateWalletSecurityProfile(db, {
      uid: 'uid-pin-user',
      newPin: '2580',
    });
    assert.equal(setRes.ok, true, setRes.error);
    assert.equal(setRes.hasPinSet, true);

    const savedSnap = await db.collection('users').doc('uid-pin-user').get();
    const saved = savedSnap.data();
    assert.ok(saved.walletPinHash && saved.walletPinSalt, 'Hashed PIN and salt must be persisted');
    assert.equal(saved.walletPin ?? null, null, 'Plaintext walletPin must never remain stored');

    const okCheck = await verifyAndConsumePinAttempt(db, 'uid-pin-user', '2580');
    assert.equal(okCheck.ok, true);

    // Changing PIN without valid currentPin must fail
    const badChange = await updateWalletSecurityProfile(db, {
      uid: 'uid-pin-user',
      currentPin: '9999',
      newPin: '4826',
    });
    assert.equal(badChange.ok, false);

    // Changing PIN with valid currentPin must succeed
    const goodChange = await updateWalletSecurityProfile(db, {
      uid: 'uid-pin-user',
      currentPin: '2580',
      newPin: '4826',
    });
    assert.equal(goodChange.ok, true, goodChange.error);

    const oldPinCheck = await verifyAndConsumePinAttempt(db, 'uid-pin-user', '2580');
    assert.equal(oldPinCheck.ok, false);
    const newPinCheck = await verifyAndConsumePinAttempt(db, 'uid-pin-user', '4826');
    assert.equal(newPinCheck.ok, true);

    // 5 consecutive wrong attempts must lock the account
    for (let i = 1; i <= 4; i++) {
      const attempt = await verifyAndConsumePinAttempt(db, 'uid-pin-user', '0000');
      assert.equal(attempt.ok, false);
      assert.equal(attempt.code, 'INVALID_PIN');
    }
    const fifth = await verifyAndConsumePinAttempt(db, 'uid-pin-user', '0000');
    assert.equal(fifth.ok, false);
    assert.equal(fifth.code, 'LOCKED');

    // Even valid PIN must be rejected while locked
    const lockedAttempt = await verifyAndConsumePinAttempt(db, 'uid-pin-user', '4826');
    assert.equal(lockedAttempt.ok, false);
    assert.equal(lockedAttempt.code, 'LOCKED');
  });

  // ---------------------------------------------------------------------------
  // 2. Linked Account Consistency & 1-Phone-1-Account Conflict Guard
  // ---------------------------------------------------------------------------
  test('Linked UID + meta-whatsapp stub share summary cleanly without false phone conflict, while blocking distinct real users', async () => {
    const db = createIsolatedMemoryDb();
    await db.collection('users').doc('uid-mwamba').set({
      uid: 'uid-mwamba',
      displayName: 'Mwamba',
      phoneNumber: '+255764225358',
      phone: '+255764225358',
      normalizedPhone: '255764225358',
      walletBalance: 0,
      points: 10,
      hasFaceEnrolled: true,
    });
    await db.collection('users').doc('meta-whatsapp-255764225358').set({
      uid: 'meta-whatsapp-255764225358',
      phoneNumber: '+255764225358',
      phone: '+255764225358',
      normalizedPhone: '255764225358',
      walletBalance: 25000,
      points: 120,
      walletActivated: true,
    });

    // Updating PIN with allowPhoneUpdate for own linked phone must succeed
    const updateRes = await updateWalletSecurityProfile(db, {
      uid: 'uid-mwamba',
      phone: '0764225358',
      allowPhoneUpdate: true,
      newPin: '7410',
    });
    assert.equal(updateRes.ok, true, updateRes.error);
    assert.equal(updateRes.hasPinSet, true);

    const linked = await findAllLinkedWalletUsers(db, { uid: 'uid-mwamba', phone: '0764225358' });
    assert.ok(linked, 'Linked wallet users should resolve');
    assert.ok(linked.linkedUids.includes('uid-mwamba'));
    assert.ok(linked.linkedUids.includes('meta-whatsapp-255764225358'));

    const summary = await getPapoWalletSummaryAndStatement(db, '0764225358', 'uid-mwamba');
    assert.equal(summary.found, true);
    assert.equal(summary.hasPinSet, true);
    assert.equal(summary.hasFaceEnrolled, true);
    assert.equal(summary.walletBalance, 25000);
    assert.equal(summary.points, 130);
    assert.equal(summary.walletId, 'PP4225358');

    // A completely separate real UID trying to claim the same phone MUST be rejected
    await db.collection('users').doc('uid-intruder').set({
      uid: 'uid-intruder',
      displayName: 'Intruder',
      walletBalance: 0,
    });
    const conflictRes = await updateWalletSecurityProfile(db, {
      uid: 'uid-intruder',
      phone: '0764225358',
      allowPhoneUpdate: true,
    });
    assert.equal(conflictRes.ok, false);
    assert.equal(conflictRes.code, 'PHONE_ALREADY_REGISTERED');
  });

  // ---------------------------------------------------------------------------
  // 3. Atomic P2P Transfers, Insufficient Balance Guard & Idempotency
  // ---------------------------------------------------------------------------
  test('Atomic P2P transfer verifies PIN, preserves balance conservation, enforces idempotency, and blocks overdraft/self-send', async () => {
    const db = createIsolatedMemoryDb();
    await db.collection('users').doc('uid-sender').set({
      uid: 'uid-sender',
      displayName: 'Juma Sender',
      username: 'juma_tz',
      usernameLower: 'juma_tz',
      phoneNumber: '+255754000111',
      phone: '+255754000111',
      normalizedPhone: '255754000111',
      walletBalance: 50000,
      reservedBalance: 0,
      walletActivated: true,
      hasFaceEnrolled: true,
    });
    await db.collection('users').doc('uid-recipient').set({
      uid: 'uid-recipient',
      displayName: 'Neema Recipient',
      username: 'neema_shop',
      usernameLower: 'neema_shop',
      phoneNumber: '+255713999888',
      phone: '+255713999888',
      normalizedPhone: '255713999888',
      walletBalance: 10000,
      reservedBalance: 0,
      walletActivated: true,
      hasFaceEnrolled: true,
    });
    await updateWalletSecurityProfile(db, { uid: 'uid-sender', newPin: '3690' });

    // Self-transfer rejected
    const selfRes = await executeSecureP2PTransfer(db, {
      senderUid: 'uid-sender',
      recipientQuery: '@juma_tz',
      amount: 5000,
      pin: '3690',
    });
    assert.equal(selfRes.ok, false);
    assert.equal(selfRes.code, 'SELF_TRANSFER');

    // Insufficient funds rejected cleanly without modifying balances
    const overRes = await executeSecureP2PTransfer(db, {
      senderUid: 'uid-sender',
      recipientQuery: '@neema_shop',
      amount: 60000,
      pin: '3690',
    });
    assert.equal(overRes.ok, false);
    assert.equal(overRes.code, 'INSUFFICIENT_BALANCE');

    // Valid transfer
    const trfRes = await executeSecureP2PTransfer(db, {
      senderUid: 'uid-sender',
      recipientQuery: '@neema_shop',
      amount: 10000,
      pin: '3690',
      idempotencyKey: 'test-trf-001',
      note: 'Malipo ya chakula',
    });
    assert.equal(trfRes.ok, true, trfRes.reason);
    assert.equal(trfRes.duplicate, false);
    assert.equal(trfRes.amount, 10000);
    const expectedFee = trfRes.fee ?? 0;
    assert.equal(trfRes.newSenderBalance, 50000 - (10000 + expectedFee));

    const senderAfter = (await db.collection('users').doc('uid-sender').get()).data();
    const recipientAfter = (await db.collection('users').doc('uid-recipient').get()).data();
    assert.equal(senderAfter.walletBalance, 50000 - (10000 + expectedFee));
    assert.equal(recipientAfter.walletBalance, 20000);

    // Idempotent retry must NOT debit or credit a second time
    const replayRes = await executeSecureP2PTransfer(db, {
      senderUid: 'uid-sender',
      recipientQuery: '@neema_shop',
      amount: 10000,
      pin: '3690',
      idempotencyKey: 'test-trf-001',
    });
    assert.equal(replayRes.ok, true);
    assert.equal(replayRes.duplicate, true);
    assert.equal(replayRes.refCode, trfRes.refCode);

    const senderReplay = (await db.collection('users').doc('uid-sender').get()).data();
    const recipientReplay = (await db.collection('users').doc('uid-recipient').get()).data();
    assert.equal(senderReplay.walletBalance, 50000 - (10000 + expectedFee));
    assert.equal(recipientReplay.walletBalance, 20000);
  });

  // ---------------------------------------------------------------------------
  // 4. Mobile Money Withdrawal Fees, Escrow Reservation & Safe Refund
  // ---------------------------------------------------------------------------
  test('Mobile withdrawal computes zero-loss fee, reserves escrow atomically, prevents duplicate charge, and refunds cleanly on release', async () => {
    const feeBreakdown = computeMobileWithdrawalBreakdown(10000);
    assert.ok(feeBreakdown.totalFee >= feeBreakdown.gatewayCost, 'Withdrawal fee must cover gateway cost');
    assert.ok(feeBreakdown.platformProfit >= 0, 'Platform profit cannot be negative');

    const db = createIsolatedMemoryDb();
    await db.collection('config').doc('papopay_settings').set({
      b2cProvider: 'manual_settlement',
      daliPayDisbursementApiDisabled: true,
      withdrawalMinAmount: 2500,
      withdrawalMaxAmount: 5000000,
    });
    await db.collection('users').doc('uid-wth').set({
      uid: 'uid-wth',
      displayName: 'Khadija User',
      phoneNumber: '+255754333444',
      phone: '+255754333444',
      normalizedPhone: '255754333444',
      walletBalance: 30000,
      reservedBalance: 0,
      walletActivated: true,
      hasPalmEnrolled: true,
    });
    await updateWalletSecurityProfile(db, { uid: 'uid-wth', newPin: '6420' });

    // Below minimum withdrawal amount rejected
    const tooSmall = await executeSecureMobileWithdrawal(db, {
      senderUid: 'uid-wth',
      network: 'MPESA',
      recipientPhone: '0754333444',
      amount: 1000,
      pin: '6420',
    });
    assert.equal(tooSmall.ok, false);
    assert.equal(tooSmall.code, 'INVALID_AMOUNT');

    // Valid withdrawal moves funds from walletBalance -> reservedBalance
    const wth = await executeSecureMobileWithdrawal(db, {
      senderUid: 'uid-wth',
      network: 'MPESA',
      recipientPhone: '0754333444',
      amount: 10000,
      pin: '6420',
      idempotencyKey: 'test-wth-001',
    });
    assert.equal(wth.ok, true, wth.reason);
    assert.equal(wth.status, 'pending');
    assert.ok(wth.refCode);
    const totalDebit = Number(wth.totalDebit || 0);
    assert.equal(wth.newAvailableBalance, 30000 - totalDebit);
    assert.equal(wth.newReservedBalance, totalDebit);

    // Idempotent retry returns cached result without reserving twice
    const wthReplay = await executeSecureMobileWithdrawal(db, {
      senderUid: 'uid-wth',
      network: 'MPESA',
      recipientPhone: '0754333444',
      amount: 10000,
      pin: '6420',
      idempotencyKey: 'test-wth-001',
    });
    assert.equal(wthReplay.ok, true);
    assert.equal(wthReplay.duplicate, true);

    const midUser = (await db.collection('users').doc('uid-wth').get()).data();
    assert.equal(midUser.walletBalance, 30000 - totalDebit);
    assert.equal(midUser.reservedBalance, totalDebit);

    // Release reserved funds restores exact original balance
    const rel = await releaseReservedPayoutFunds(db, {
      refCode: wth.refCode!,
      reason: 'Automated test reversal',
      actorUid: 'test-runner',
    });
    assert.equal(rel.ok, true, rel.error);
    assert.equal(rel.newAvailableBalance, 30000);
    assert.equal(rel.newReservedBalance, 0);
  });

  // ---------------------------------------------------------------------------
  // 5. Security & Privacy Hygiene Checks (Rules + Client Secret Exposure + Branding)
  // ---------------------------------------------------------------------------
  test('Firestore security rules lock financial/PIN/biometric fields and ledger mutations', () => {
    const rules = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');
    const requiredProtected = [
      "'walletBalance'",
      "'reservedBalance'",
      "'walletPinHash'",
      "'walletPinSalt'",
      "'hasFaceEnrolled'",
      "'kycVerified'",
    ];
    for (const field of requiredProtected) {
      assert.ok(rules.includes(field), `firestore.rules missing protected field guard: ${field}`);
    }
    assert.ok(
      rules.includes('allow update, delete: if false;'),
      'wallet_transactions ledger must remain strictly immutable'
    );
  });

  test('Client source files never access server-only secret env keys or revert Papo Hero AI identity', () => {
    const srcFiles = walkFiles(path.join(process.cwd(), 'src'), new Set(['.ts', '.tsx']));
    const secretNames = [
      'FIREBASE_SERVICE_ACCOUNT_JSON',
      'GEMINI_API_KEY',
      'CLICKPESA_API_KEY',
      'SNIPPE_API_KEY',
      'SNIPPE_WEBHOOK_SECRET',
      'PAPOPAY_WA_TOKEN_SECRET',
      'DALIPAY_CALLBACK_SECRET',
      'DALIPAY_SECRET_KEY',
    ];
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      assert.ok(
        !/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(content),
        `Private key literal found in client file ${file}`
      );
      for (const name of secretNames) {
        const envReadPattern = new RegExp(`(?:process\\.env|import\\.meta\\.env)\\s*\\.?\\s*(?:VITE_)?${name}\\b`);
        assert.ok(!envReadPattern.test(content), `Server secret "${name}" read in client file ${file}`);
      }
    }

    const mayaUi = fs.readFileSync(path.join(process.cwd(), 'src/components/MayaAIChat.tsx'), 'utf8');
    const mayaUiWithoutMigration = mayaUi.replace(/\.replace\(\/Mimi ni MAYA\/g[^)]+\)/g, '');
    assert.ok(
      !/Wewe ni MAYA|Mimi ni MAYA/i.test(mayaUiWithoutMigration),
      'MayaAIChat must identify as Papo Hero AI'
    );
    const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    assert.ok(
      serverSrc.includes('Jina lako ni Papo Hero AI pekee'),
      'server.ts AI prompt must enforce Papo Hero AI identity'
    );
  });

  // ---------------------------------------------------------------------------
  // 6. Snippe Webhook HMAC Security, Auto-Refund, Retry & Admin Block Controls
  // ---------------------------------------------------------------------------
  test('Snippe webhook HMAC verification fails closed when secret missing, forged, or replayed outside 5m', () => {
    const prevSecret = process.env.SNIPPE_WEBHOOK_SECRET;
    try {
      const payload = JSON.stringify({ event: 'payment.completed', data: { reference: 'SNDEP-1' } });
      delete process.env.SNIPPE_WEBHOOK_SECRET;
      assert.equal(verifySnippeWebhookSignature(payload, 'deadbeef'), false);

      process.env.SNIPPE_WEBHOOK_SECRET = 'test_snippe_wh_secret_12345';
      const validHex = crypto
        .createHmac('sha256', process.env.SNIPPE_WEBHOOK_SECRET)
        .update(payload)
        .digest('hex');

      assert.equal(verifySnippeWebhookSignature(payload, validHex), true);
      assert.equal(verifySnippeWebhookSignature(payload, `sha256=${validHex}`), true);
      assert.equal(verifySnippeWebhookSignature(payload, 'deadbeefdeadbeef'), false);

      const staleTs = String(Math.floor((Date.now() - 10 * 60 * 1000) / 1000));
      assert.equal(verifySnippeWebhookSignature(payload, validHex, staleTs), false);
    } finally {
      if (prevSecret === undefined) delete process.env.SNIPPE_WEBHOOK_SECRET;
      else process.env.SNIPPE_WEBHOOK_SECRET = prevSecret;
    }
  });

  test('Snippe payout.failed (-R1) auto-refunds balance and Admin retry_auto_payout & block_and_refund enforce strict guards', async () => {
    const prevApiKey = process.env.SNIPPE_API_KEY;
    const prevFetch = globalThis.fetch;
    try {
      const db = createIsolatedMemoryDb();
      await db.collection('config').doc('papopay_settings').set({
        b2cProvider: 'manual_settlement',
        daliPayDisbursementApiDisabled: true,
        withdrawalMinAmount: 2500,
        withdrawalMaxAmount: 5000000,
      });
      await db.collection('users').doc('uid-sn-user').set({
        uid: 'uid-sn-user',
        displayName: 'Salma Snippe',
        phoneNumber: '+255715000222',
        phone: '+255715000222',
        normalizedPhone: '255715000222',
        walletBalance: 40000,
        reservedBalance: 0,
        walletActivated: true,
        hasFaceEnrolled: true,
      });
      await updateWalletSecurityProfile(db, { uid: 'uid-sn-user', newPin: '5190' });

      const wth1 = await executeSecureMobileWithdrawal(db, {
        senderUid: 'uid-sn-user',
        network: 'MPESA',
        recipientPhone: '0715000222',
        amount: 10000,
        pin: '5190',
        idempotencyKey: 'sn-retry-001',
      });
      assert.equal(wth1.ok, true, wth1.reason);
      const ref1 = wth1.refCode!;
      const holdAmt = Number(wth1.totalDebit || 0);
      assert.equal(wth1.newAvailableBalance, 40000 - holdAmt);
      assert.equal(wth1.newReservedBalance, holdAmt);

      // Simulate Snippe webhook payout.failed carrying retry suffix -R1
      const failEvt = await processSnippeWebhookEvent(db, {
        event: 'payout.failed',
        data: {
          reference: `${ref1}-R1`,
          status: 'failed',
          failure_reason: 'Network timeout at operator',
        },
      });
      assert.equal(failEvt.ok, true);
      assert.equal(failEvt.status, 'failed');
      assert.equal(failEvt.reference, ref1);

      const userAfterFail = (await db.collection('users').doc('uid-sn-user').get()).data();
      assert.equal(userAfterFail.walletBalance, 40000, 'Customer balance must auto-refund on payout.failed');
      assert.equal(userAfterFail.reservedBalance, 0, 'Reserved balance must clear on payout.failed');

      // Insufficient balance guard when customer spent refunded funds before retry
      await db.collection('users').doc('uid-sn-user').set({ walletBalance: 100 }, { merge: true });
      process.env.SNIPPE_API_KEY = 'snk_test_live_mock';
      const insufficientRetry = await adminProcessPayoutAction(db, {
        refCode: ref1,
        action: 'retry_auto_payout',
        providerOverride: 'snippe_api',
        actorUid: 'admin-1',
      });
      assert.equal(insufficientRetry.ok, false);

      // Restore balance and mock Snippe API returning completed payout
      await db.collection('users').doc('uid-sn-user').set({ walletBalance: 40000 }, { merge: true });
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            status: 'completed',
            data: { reference: `${ref1}-R1`, status: 'completed', fee: 350 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as typeof fetch;

      const okRetry = await adminProcessPayoutAction(db, {
        refCode: ref1,
        action: 'retry_auto_payout',
        providerOverride: 'snippe_api',
        actorUid: 'admin-1',
      });
      assert.equal(okRetry.ok, true, okRetry.error);
      assert.equal(okRetry.status, 'completed');

      const userAfterRetry = (await db.collection('users').doc('uid-sn-user').get()).data();
      assert.equal(userAfterRetry.walletBalance, 40000 - holdAmt);
      assert.equal(userAfterRetry.reservedBalance, 0);

      // Test block_and_refund locks disbursement permanently against retry or completion
      const wth2 = await executeSecureMobileWithdrawal(db, {
        senderUid: 'uid-sn-user',
        network: 'TIGO',
        recipientPhone: '0715000222',
        amount: 5000,
        pin: '5190',
        idempotencyKey: 'sn-block-002',
      });
      assert.equal(wth2.ok, true, wth2.reason);
      const ref2 = wth2.refCode!;

      const blk = await adminProcessPayoutAction(db, {
        refCode: ref2,
        action: 'block_and_refund',
        reason: 'Suspected duplicate claim',
        actorUid: 'admin-1',
      });
      assert.equal(blk.ok, true, blk.error);

      const disb2 = (await db.collection('disbursements').doc(ref2).get()).data();
      assert.equal(disb2.blockedByAdmin, true);

      const retryBlocked = await adminProcessPayoutAction(db, {
        refCode: ref2,
        action: 'retry_auto_payout',
        providerOverride: 'snippe_api',
        actorUid: 'admin-1',
      });
      assert.equal(retryBlocked.ok, false);

      const completeBlocked = await adminProcessPayoutAction(db, {
        refCode: ref2,
        action: 'approve_complete',
        actorUid: 'admin-1',
      });
      assert.equal(completeBlocked.ok, false);
    } finally {
      globalThis.fetch = prevFetch;
      if (prevApiKey === undefined) delete process.env.SNIPPE_API_KEY;
      else process.env.SNIPPE_API_KEY = prevApiKey;
    }
  });

  // ---------------------------------------------------------------------------
  // 7. Wakala Zero-Loss Fee Math & Onboarding Lock Gate
  // ---------------------------------------------------------------------------
  test('Wakala cash-in/cash-out fee math prevents platform loss and onboarding gate enforces 10,500 TZS / biometric lock', () => {
    const cashIn = computeWakalaCashInBreakdown(20000);
    assert.ok(cashIn.customerFee >= cashIn.wakalaCommission, 'Cash-in fee must cover Wakala commission');
    assert.ok(cashIn.platformProfit >= 0, 'Cash-in platform profit cannot be negative');
    assert.equal(cashIn.netCreditedToCustomer, 20000 - cashIn.customerFee);

    const cashOut = computeWakalaCashOutBreakdown(20000);
    assert.ok(cashOut.customerFee >= cashOut.wakalaCommission, 'Cash-out fee must cover Wakala commission');
    assert.ok(cashOut.platformProfit >= 0, 'Cash-out platform profit cannot be negative');
    assert.equal(cashOut.totalCustomerDebit, 20000 + cashOut.customerFee);

    const lockedRes = assertWalletOnboardingUnlocked({
      walletBalance: 0,
      activationDepositedTotalTzs: 0,
      walletActivated: false,
      hasFaceEnrolled: false,
      hasPalmEnrolled: false,
    });
    assert.equal(lockedRes.ok, false);

    const unlockedRes = assertWalletOnboardingUnlocked({
      walletBalance: 15000,
      activationDepositedTotalTzs: 15000,
      walletActivated: true,
      hasFaceEnrolled: true,
    });
    assert.equal(unlockedRes.ok, true);
  });

  // ---------------------------------------------------------------------------
  // 7b. Admin Participant Dossier Aggregation & Secret Redaction
  // ---------------------------------------------------------------------------
  test('Admin participant dossier resolves order parties & records while redacting credential hashes', async () => {
    const db = createIsolatedMemoryDb();
    await db.collection('users').doc('cust-dossier-1').set({
      uid: 'cust-dossier-1',
      displayName: 'Neema Hassan',
      phone: '+255711223344',
      role: 'customer',
      walletBalance: 45000,
      reservedBalance: 5000,
      walletPinHash: 'secret-scrypt-hash',
      walletPinSalt: 'secret-salt',
      faceDescriptor: [0.11, 0.22, 0.33],
      hasFaceEnrolled: true,
      nidaNumber: '19940101-12345-00001-11',
    });
    await db.collection('users').doc('vend-owner-1').set({
      uid: 'vend-owner-1',
      displayName: 'Musa Kariakoo',
      phone: '+255722334455',
      role: 'vendor',
    });
    await db.collection('vendors').doc('vend-1').set({
      ownerUid: 'vend-owner-1',
      businessName: 'Kariakoo Electronics',
      category: 'ecommerce',
      tin: '123-456-789',
      status: 'active',
    });
    await db.collection('orders').doc('ord-dossier-1').set({
      bookingCode: 'ORD-901',
      customerId: 'cust-dossier-1',
      customerName: 'Neema Hassan',
      vendorId: 'vend-1',
      totalAmount: 25000,
      status: 'pending',
      paymentStatus: 'paid',
    });
    await db.collection('wallet_transactions').doc('tx-dossier-1').set({
      uid: 'cust-dossier-1',
      type: 'order_payment',
      amount: 25000,
      status: 'completed',
    });

    const userDossier = await getAdminParticipantDossier(db, { uid: 'cust-dossier-1' });
    assert.equal(userDossier.ok, true, userDossier.error);
    assert.equal(userDossier.participant?.displayName, 'Neema Hassan');
    assert.equal(userDossier.participant?.walletPinHash, undefined, 'PIN hash must never leak');
    assert.equal(userDossier.participant?.walletPinSalt, undefined, 'PIN salt must never leak');
    assert.equal(userDossier.participant?.faceDescriptor, undefined, 'Face vector must never leak');
    assert.equal(userDossier.participant?.walletPinSet, true);
    assert.equal(userDossier.walletSummary.availableBalance, 40000);
    assert.equal(userDossier.orders.length, 1);
    assert.equal(userDossier.walletTransactions.length, 1);

    const orderDossier = await getAdminParticipantDossier(db, { orderId: 'ord-dossier-1' });
    assert.equal(orderDossier.ok, true, orderDossier.error);
    assert.equal(orderDossier.mode, 'order');
    assert.equal(orderDossier.orderParties?.customer?.displayName, 'Neema Hassan');
    assert.equal(orderDossier.orderParties?.vendor?.businessName, 'Kariakoo Electronics');
    assert.equal(orderDossier.orderParties?.vendorOwner?.displayName, 'Musa Kariakoo');
  });

  // ---------------------------------------------------------------------------
  // 8. Live Server Auth & Webhook Signature Guard Verification
  // ---------------------------------------------------------------------------
  test('Live protected wallet, Snippe webhook & AI routes reject unauthenticated/forged requests with HTTP 401', async () => {
    const baseUrl = process.env.VERIFY_BASE_URL || 'http://127.0.0.1:3000';
    let serverUp = false;
    try {
      const res = await fetch(`${baseUrl}/api/wallet/settings`);
      if (res.ok) {
        const json = (await res.json()) as any;
        assert.equal(json.ok, true);
        assert.equal(
          typeof json.settings?.snippeConfigured,
          'boolean',
          '/api/wallet/settings must expose boolean snippeConfigured'
        );
        serverUp = true;
      }
    } catch {
      serverUp = false;
    }

    if (!serverUp) {
      if (process.argv.includes('--live')) {
        assert.fail(`Live server not reachable at ${baseUrl}`);
      }
      console.log('   [info] Dev server not reachable on port 3000; skipping live HTTP auth guard check.');
      return;
    }

    const getCheck = await fetch(`${baseUrl}/api/payments/papopay-wallet-balance?phone=255764225358`);
    assert.equal(getCheck.status, 401, 'Unauthenticated wallet balance lookup must return 401');

    const adminDossierCheck = await fetch(`${baseUrl}/api/admin/participant-dossier?uid=cust-dossier-1`);
    assert.equal(adminDossierCheck.status, 401, 'Unauthenticated admin dossier lookup must return 401');

    const forgedWebhook = await fetch(`${baseUrl}/webhooks/snippe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-snippe-signature': 'deadbeef0000',
      },
      body: JSON.stringify({ event: 'payment.completed', data: { reference: 'SNDEP-FAKE' } }),
    });
    assert.equal(forgedWebhook.status, 401, 'Forged POST /webhooks/snippe must return 401');

    const postRoutes = [
      '/api/wallet/profile',
      '/api/wallet/transfer',
      '/api/wallet/withdraw',
      '/api/maya/chat',
      '/api/maya/tts',
    ];
    for (const route of postRoutes) {
      const resp = await fetch(`${baseUrl}${route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(resp.status, 401, `Unauthenticated POST ${route} must return 401 (got ${resp.status})`);
    }
  });

  // Execute all tests sequentially with clean output
  let passed = 0;
  let failed = 0;
  for (const t of tests) {
    try {
      await t.fn();
      console.log(`PASS  ${t.name}`);
      passed++;
    } catch (err: any) {
      console.error(`FAIL  ${t.name}`);
      console.error('      ', err?.stack || err?.message || err);
      failed++;
    }
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed (total ${tests.length}).`);
  if (failed > 0) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error('Verification harness crashed:', err);
  process.exit(1);
});
