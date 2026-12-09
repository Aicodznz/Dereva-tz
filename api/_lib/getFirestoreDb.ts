import fs from 'fs';
import path from 'path';
import {
  cert,
  applicationDefault,
  getApps as getAdminApps,
  initializeApp as initializeAdminApp,
  type App as AdminApp,
} from 'firebase-admin/app';
import { getAuth as getAdminAuth, type Auth as AdminAuth } from 'firebase-admin/auth';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getFirestore,
  initializeFirestore,
  setLogLevel,
  collection as firestoreCollection,
  doc as firestoreDoc,
  getDoc as firestoreGetDoc,
  getDocs as firestoreGetDocs,
  setDoc as firestoreSetDoc,
  updateDoc as firestoreUpdateDoc,
  deleteDoc as firestoreDeleteDoc,
  addDoc as firestoreAddDoc,
  writeBatch as firestoreWriteBatch,
  runTransaction as firestoreRunTransaction,
  query as firestoreQuery,
  where as firestoreWhere,
  orderBy as firestoreOrderBy,
  limit as firestoreLimit,
} from 'firebase/firestore';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';

// Fallback in-memory store
const memoryStore = new Map<string, Map<string, any>>();

export function cleanUndefined(obj: any): any {
  if (obj === null || obj === undefined || typeof obj !== 'object') {
    return obj;
  }
  if (obj instanceof Date) {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(cleanUndefined).filter((v) => v !== undefined);
  }
  const clean: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      clean[k] = cleanUndefined(v);
    }
  }
  return clean;
}

async function withTimeout<T>(promise: Promise<T>, ms = 2500, label = 'Operation'): Promise<T> {
  let timer: any;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

let adminApp: AdminApp | null = null;
let adminAuth: AdminAuth | null = null;
let adminRealDb: any = null;
let realDb: any = null;
let appInstance: any = null;
let authPromise: Promise<any> | null = null;
let realDbAuthenticated = false;

try {
  const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
  const firebaseConfig = fs.existsSync(configPath)
    ? JSON.parse(fs.readFileSync(configPath, 'utf8'))
    : null;

  // 1. Prefer Firebase Admin SDK whenever Service Account JSON or ADC is configured
  const rawSaJson = String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  const hasGac = Boolean(String(process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim());
  if (rawSaJson || hasGac) {
    try {
      if (getAdminApps().length > 0) {
        adminApp = getAdminApps()[0];
      } else if (rawSaJson) {
        const parsedSa = JSON.parse(rawSaJson);
        adminApp = initializeAdminApp({
          credential: cert(parsedSa),
          projectId: parsedSa.project_id || firebaseConfig?.projectId,
        });
      } else {
        adminApp = initializeAdminApp({
          credential: applicationDefault(),
          projectId: firebaseConfig?.projectId,
        });
      }

      if (adminApp) {
        adminAuth = getAdminAuth(adminApp);
        const dbId = firebaseConfig?.firestoreDatabaseId;
        adminRealDb =
          dbId && dbId !== '(default)'
            ? getAdminFirestore(adminApp, dbId)
            : getAdminFirestore(adminApp);
        try {
          adminRealDb.settings({ ignoreUndefinedProperties: true });
        } catch {}
        console.log('[getFirestoreDb] Firebase Admin SDK initialized successfully on server-side.');
      }
    } catch (adminErr: any) {
      console.warn('[getFirestoreDb] Firebase Admin SDK init skipped:', adminErr?.message || adminErr);
      adminApp = null;
      adminAuth = null;
      adminRealDb = null;
    }
  }

  // 2. Fallback / Companion JS Client Firestore when Admin SDK is not provisioned in container
  setLogLevel('error');
  if (firebaseConfig && !adminRealDb) {
    appInstance = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
    try {
      realDb = initializeFirestore(
        appInstance,
        { ignoreUndefinedProperties: true },
        firebaseConfig.firestoreDatabaseId || '(default)'
      );
    } catch {
      realDb = getFirestore(appInstance);
    }

    const workerEmail = String(process.env.FIREBASE_SERVER_WORKER_EMAIL || '').trim();
    const workerPass = String(process.env.FIREBASE_SERVER_WORKER_PASSWORD || '').trim();
    if (workerEmail && workerPass) {
      const auth = getAuth(appInstance);
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Auth timeout')), 1500)
      );
      authPromise = Promise.race([
        signInWithEmailAndPassword(auth, workerEmail, workerPass)
          .then((userCred) => {
            realDbAuthenticated = Boolean(userCred?.user?.uid);
            console.log(
              `[getFirestoreDb] Server worker authenticated (UID: ${userCred.user.uid})`
            );
            return userCred;
          }),
        timeoutPromise,
      ]).catch((err) => {
        realDbAuthenticated = false;
        console.warn('[getFirestoreDb] Server worker auth skipped/timed out:', err?.message || err);
        return null;
      });
    }
  }
} catch (e) {
  console.warn('[getFirestoreDb] Failed to initialize Firestore:', e);
}

export function getFirebaseAdminAuth(): AdminAuth | null {
  return adminAuth;
}

export function isFirebaseAdminSdkReady(): boolean {
  return Boolean(adminRealDb && adminAuth);
}

interface QueryRule {
  field: string;
  op: string;
  value: any;
}

interface OrderRule {
  field: string;
  direction: 'asc' | 'desc';
}

function isConnectivityError(err: any): boolean {
  const msg = String(err?.message || err || '').toLowerCase();
  const code = String(err?.code || '').toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    msg.includes('timed out') ||
    msg.includes('unavailable') ||
    msg.includes('offline') ||
    msg.includes('network') ||
    msg.includes('econnreset') ||
    msg.includes('fetch failed')
  );
}

function getStoreCollection(store: Map<string, Map<string, any>>, colPath: string): Map<string, any> {
  let col = store.get(colPath);
  if (!col) {
    col = new Map<string, any>();
    store.set(colPath, col);
  }
  return col;
}

export function syncInMemoryFirestoreDoc(
  colPath: string,
  docId: string,
  data: Record<string, any>,
  merge = true
) {
  const cleanCol = String(colPath || '').replace(/^\/+|\/+$/g, '');
  const cleanId = String(docId || '').trim();
  if (!cleanCol || !cleanId) return;
  const col = getStoreCollection(memoryStore, cleanCol);
  const cleanData = cleanUndefined(data);
  if (merge && col.has(cleanId)) {
    col.set(cleanId, { ...col.get(cleanId), ...cleanData });
  } else {
    col.set(cleanId, { ...cleanData });
  }
}

export function deleteInMemoryFirestoreDoc(colPath: string, docId: string) {
  const cleanCol = String(colPath || '').replace(/^\/+|\/+$/g, '');
  const cleanId = String(docId || '').trim();
  if (!cleanCol || !cleanId) return;
  const col = memoryStore.get(cleanCol);
  if (col) {
    col.delete(cleanId);
  }
}

function createDbClient(
  store: Map<string, Map<string, any>>,
  activeRealDb: any,
  activeAuthPromise: Promise<any> | null,
  isAdminSdk = false,
  canUseClientRealDb: () => boolean = () => realDbAuthenticated
) {
  const hasRealDbAccess = () => Boolean(activeRealDb && (isAdminSdk || canUseClientRealDb()));
  let txMutex: Promise<void> = Promise.resolve();

  const enqueueMutex = <T>(work: () => Promise<T>): Promise<T> => {
    const run = txMutex.then(work, work);
    txMutex = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  };

  const applyMemoryOp = (
    targetStore: Map<string, Map<string, any>>,
    op: { type: 'set' | 'update' | 'delete'; ref: any; data?: any; options?: any }
  ) => {
    const segs: string[] | undefined = op.ref?._pathSegments;
    if (!Array.isArray(segs) || segs.length < 2) return;
    const docId = segs[segs.length - 1];
    const parentColPath = segs.slice(0, -1).join('/');
    const col = getStoreCollection(targetStore, parentColPath);
    if (op.type === 'delete') {
      col.delete(docId);
    } else if (op.type === 'set') {
      const cleanData = cleanUndefined(op.data);
      if (op.options?.merge && col.has(docId)) {
        col.set(docId, { ...col.get(docId), ...cleanData });
      } else {
        col.set(docId, { ...cleanData });
      }
    } else if (op.type === 'update') {
      const cleanData = cleanUndefined(op.data);
      col.set(docId, { ...(col.get(docId) || {}), ...cleanData });
    }
  };

  const buildAdminQuery = (
    colPath: string,
    whereRules: QueryRule[],
    orderRules: OrderRule[],
    limitNum: number | null
  ) => {
    let q: any = activeRealDb.collection(colPath);
    for (const r of whereRules) {
      q = q.where(r.field, r.op, r.value);
    }
    for (const o of orderRules) {
      q = q.orderBy(o.field, o.direction);
    }
    if (limitNum !== null) {
      q = q.limit(limitNum);
    }
    return q;
  };

  const buildRef = (
    pathSegments: string[],
    whereRules: QueryRule[] = [],
    orderRules: OrderRule[] = [],
    limitNum: number | null = null
  ): any => {
    const colPath = pathSegments.join('/');
    const isCollection = pathSegments.length % 2 === 1;

    const getInMemory = () => {
      if (isCollection) {
        const col = getStoreCollection(store, colPath);
        let docs = Array.from(col.entries()).map(([id, data]) => ({
          id,
          ref: buildRef([...pathSegments, id]),
          data: () => ({ ...data }),
        }));

        for (const rule of whereRules) {
          docs = docs.filter((docObj) => {
            const val = docObj.data()?.[rule.field];
            if (rule.op === '==') return val === rule.value;
            if (rule.op === '!=') return val !== rule.value;
            if (rule.op === 'in') return Array.isArray(rule.value) && rule.value.includes(val);
            if (rule.op === 'array-contains') return Array.isArray(val) && val.includes(rule.value);
            return true;
          });
        }

        if (orderRules.length > 0) {
          docs.sort((a, b) => {
            for (const o of orderRules) {
              const valA = a.data()?.[o.field];
              const valB = b.data()?.[o.field];
              if (valA < valB) return o.direction === 'desc' ? 1 : -1;
              if (valA > valB) return o.direction === 'desc' ? -1 : 1;
            }
            return 0;
          });
        }

        if (limitNum !== null && limitNum > 0) {
          docs = docs.slice(0, limitNum);
        }

        return {
          empty: docs.length === 0,
          exists: docs.length > 0,
          docs,
          forEach: (cb: (doc: any) => void) => docs.forEach(cb),
          data: () => ({ chats: docs.map((d) => d.data()) }),
        };
      } else {
        const docId = pathSegments[pathSegments.length - 1];
        const parentColPath = pathSegments.slice(0, -1).join('/');
        const col = getStoreCollection(store, parentColPath);
        const data = col.get(docId);
        const exists = data !== undefined;

        return {
          id: docId,
          exists,
          data: () => (exists ? { ...data } : null),
        };
      }
    };

    return {
      doc: (docId: string) => buildRef([...pathSegments, docId], whereRules, orderRules, limitNum),
      collection: (colName: string) =>
        buildRef([...pathSegments, colName], whereRules, orderRules, limitNum),

      where: (field: string, op: string, value: any) =>
        buildRef(pathSegments, [...whereRules, { field, op, value }], orderRules, limitNum),

      orderBy: (field: string, direction: 'asc' | 'desc' = 'asc') =>
        buildRef(pathSegments, whereRules, [...orderRules, { field, direction }], limitNum),

      limit: (n: number) => buildRef(pathSegments, whereRules, orderRules, n),

      get: async () => {
        if (activeAuthPromise) {
          try {
            await activeAuthPromise;
          } catch {}
        }
        if (hasRealDbAccess()) {
          try {
            if (isAdminSdk) {
              if (isCollection) {
                const q = buildAdminQuery(colPath, whereRules, orderRules, limitNum);
                const snap = await withTimeout<any>(q.get(), 3000, `admin.getDocs(${colPath})`);
                const docs = snap.docs.map((doc: any) => ({
                  id: doc.id,
                  ref: buildRef([...pathSegments, doc.id]),
                  data: () => doc.data(),
                }));
                return {
                  empty: snap.empty,
                  exists: !snap.empty,
                  docs,
                  forEach: (cb: (doc: any) => void) => docs.forEach(cb),
                  data: () => ({ chats: docs.map((d: any) => d.data()) }),
                };
              } else {
                const snap = await withTimeout<any>(
                  activeRealDb.doc(colPath).get(),
                  3000,
                  `admin.getDoc(${colPath})`
                );
                return {
                  id: snap.id,
                  exists: snap.exists,
                  data: () => snap.data(),
                };
              }
            }

            if (isCollection) {
              const colRef = firestoreCollection(activeRealDb, colPath);
              const queryParams = [];
              for (const r of whereRules) {
                queryParams.push(firestoreWhere(r.field, r.op as any, r.value));
              }
              for (const o of orderRules) {
                queryParams.push(firestoreOrderBy(o.field, o.direction));
              }
              if (limitNum !== null) {
                queryParams.push(firestoreLimit(limitNum));
              }

              const q = queryParams.length > 0 ? firestoreQuery(colRef, ...queryParams) : colRef;
              const snap = await withTimeout(firestoreGetDocs(q), 2500, `getDocs(${colPath})`);
              const docs = snap.docs.map((doc: any) => ({
                id: doc.id,
                ref: buildRef([...pathSegments, doc.id]),
                data: () => doc.data(),
              }));
              return {
                empty: snap.empty,
                exists: !snap.empty,
                docs,
                forEach: (cb: (doc: any) => void) => docs.forEach(cb),
                data: () => ({ chats: docs.map((d) => d.data()) }),
              };
            } else {
              const docRef = firestoreDoc(activeRealDb, colPath);
              const snap = await withTimeout(firestoreGetDoc(docRef), 2500, `getDoc(${colPath})`);
              return {
                id: snap.id,
                exists: snap.exists(),
                data: () => snap.data(),
              };
            }
          } catch (err: any) {
            console.warn(`[getFirestoreDb] Real DB get() fallback for ${colPath}:`, err?.message || err);
            return getInMemory();
          }
        }
        return getInMemory();
      },

      set: async (data: any, options?: any) => {
        const cleanData = cleanUndefined(data);
        const docId = pathSegments[pathSegments.length - 1];
        const parentColPath = pathSegments.slice(0, -1).join('/');
        const col = getStoreCollection(store, parentColPath);
        if (options && options.merge && col.has(docId)) {
          col.set(docId, { ...col.get(docId), ...cleanData });
        } else {
          col.set(docId, { ...cleanData });
        }

        if (activeAuthPromise) {
          try {
            await activeAuthPromise;
          } catch {}
        }
        if (hasRealDbAccess()) {
          try {
            if (isAdminSdk) {
              await withTimeout(
                options?.merge
                  ? activeRealDb.doc(colPath).set(cleanData, { merge: true })
                  : activeRealDb.doc(colPath).set(cleanData),
                3000,
                `admin.setDoc(${colPath})`
              );
            } else {
              const docRef = firestoreDoc(activeRealDb, colPath);
              await withTimeout(firestoreSetDoc(docRef, cleanData, options), 2500, `setDoc(${colPath})`);
            }
          } catch (err: any) {
            console.warn(`[getFirestoreDb] Real DB set() failed for ${colPath}:`, err?.message || err);
          }
        }
      },

      update: async (data: any) => {
        const cleanData = cleanUndefined(data);
        const docId = pathSegments[pathSegments.length - 1];
        const parentColPath = pathSegments.slice(0, -1).join('/');
        const col = getStoreCollection(store, parentColPath);
        const current = col.get(docId) || {};
        col.set(docId, { ...current, ...cleanData });

        if (activeAuthPromise) {
          try {
            await activeAuthPromise;
          } catch {}
        }
        if (hasRealDbAccess()) {
          try {
            if (isAdminSdk) {
              await withTimeout(
                activeRealDb.doc(colPath).update(cleanData),
                3000,
                `admin.updateDoc(${colPath})`
              );
            } else {
              const docRef = firestoreDoc(activeRealDb, colPath);
              await withTimeout(firestoreUpdateDoc(docRef, cleanData), 2500, `updateDoc(${colPath})`);
            }
          } catch (err: any) {
            console.warn(`[getFirestoreDb] Real DB update() failed for ${colPath}:`, err?.message || err);
          }
        }
      },

      add: async (data: any) => {
        const cleanData = cleanUndefined(data);
        const autoId = `m-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

        const col = getStoreCollection(store, colPath);
        col.set(autoId, { id: autoId, ...cleanData });

        let finalId = autoId;

        if (activeAuthPromise) {
          try {
            await activeAuthPromise;
          } catch {}
        }
        if (hasRealDbAccess()) {
          try {
            const docRef: any = isAdminSdk
              ? await withTimeout(activeRealDb.collection(colPath).add(cleanData), 3000, `admin.addDoc(${colPath})`)
              : await withTimeout(firestoreAddDoc(firestoreCollection(activeRealDb, colPath), cleanData), 2500, `addDoc(${colPath})`);
            finalId = docRef.id;
            col.delete(autoId);
            col.set(finalId, { id: finalId, ...cleanData });
          } catch (err: any) {
            console.warn(`[getFirestoreDb] Real DB add() failed for ${colPath}:`, err?.message || err);
          }
        }

        return {
          id: finalId,
          get: async () => ({
            id: finalId,
            exists: true,
            data: () => col.get(finalId) || data,
          }),
        };
      },

      delete: async () => {
        if (isCollection) {
          throw new Error(`Cannot delete a collection reference directly: ${colPath}`);
        }
        const docId = pathSegments[pathSegments.length - 1];
        const parentColPath = pathSegments.slice(0, -1).join('/');
        const col = getStoreCollection(store, parentColPath);
        col.delete(docId);

        if (activeAuthPromise) {
          try {
            await activeAuthPromise;
          } catch {}
        }
        if (hasRealDbAccess()) {
          try {
            if (isAdminSdk) {
              await withTimeout(activeRealDb.doc(colPath).delete(), 3000, `admin.deleteDoc(${colPath})`);
            } else {
              const docRef = firestoreDoc(activeRealDb, colPath);
              await withTimeout(firestoreDeleteDoc(docRef), 2500, `deleteDoc(${colPath})`);
            }
          } catch (err: any) {
            console.warn(`[getFirestoreDb] Real DB delete() failed for ${colPath}:`, err?.message || err);
          }
        }
      },

      _pathSegments: pathSegments,
      _colPath: colPath,
    };
  };

  return {
    collection: (colName: string) => buildRef([colName]),

    runTransaction: async <T>(updateFn: (tx: any) => Promise<T>): Promise<T> => {
      return enqueueMutex(async () => {
        if (activeAuthPromise) {
          try {
            await activeAuthPromise;
          } catch {}
        }

        const runMemoryTx = async (): Promise<T> => {
          const stagedOps: Array<{ type: 'set' | 'update' | 'delete'; ref: any; data?: any; options?: any }> = [];
          const txObj = {
            get: async (ref: any) => {
              const docPath = String(ref?._colPath || '');
              const segs: string[] = Array.isArray(ref?._pathSegments)
                ? ref._pathSegments
                : docPath.split('/').filter(Boolean);
              const docId = segs[segs.length - 1];
              const parentColPath = segs.slice(0, -1).join('/');
              const col = getStoreCollection(store, parentColPath);
              const existingVal = col.get(docId);
              const exists = existingVal !== undefined;
              return {
                id: docId,
                exists,
                data: () => (exists ? { ...existingVal } : null),
              };
            },
            set: (ref: any, data: any, options?: any) => {
              stagedOps.push({ type: 'set', ref, data, options });
            },
            update: (ref: any, data: any) => {
              stagedOps.push({ type: 'update', ref, data });
            },
            delete: (ref: any) => {
              stagedOps.push({ type: 'delete', ref });
            },
          };

          const result = await updateFn(txObj);
          for (const op of stagedOps) {
            applyMemoryOp(store, op);
          }
          return result;
        };

        if (hasRealDbAccess()) {
          let latestStagedOps: Array<{ type: 'set' | 'update' | 'delete'; ref: any; data?: any; options?: any }> = [];
          try {
            const txResult = isAdminSdk
              ? await withTimeout<T>(
                  activeRealDb.runTransaction(async (realTx: any) => {
                    latestStagedOps = [];
                    const txWrapper = {
                      get: async (ref: any) => {
                        const docRef = activeRealDb.doc(String(ref?._colPath || ''));
                        const snap = await realTx.get(docRef);
                        return {
                          id: snap.id,
                          exists: snap.exists,
                          data: () => snap.data(),
                        };
                      },
                      set: (ref: any, data: any, options?: any) => {
                        const cleanData = cleanUndefined(data);
                        const docRef = activeRealDb.doc(String(ref?._colPath || ''));
                        if (options?.merge) {
                          realTx.set(docRef, cleanData, { merge: true });
                        } else {
                          realTx.set(docRef, cleanData);
                        }
                        latestStagedOps.push({ type: 'set', ref, data: cleanData, options });
                      },
                      update: (ref: any, data: any) => {
                        const cleanData = cleanUndefined(data);
                        const docRef = activeRealDb.doc(String(ref?._colPath || ''));
                        realTx.update(docRef, cleanData);
                        latestStagedOps.push({ type: 'update', ref, data: cleanData });
                      },
                      delete: (ref: any) => {
                        const docRef = activeRealDb.doc(String(ref?._colPath || ''));
                        realTx.delete(docRef);
                        latestStagedOps.push({ type: 'delete', ref });
                      },
                    };
                    return await updateFn(txWrapper);
                  }),
                  5000,
                  'admin.runTransaction'
                )
              : await withTimeout(
                  firestoreRunTransaction(activeRealDb, async (realTx) => {
                    latestStagedOps = [];
                    const txWrapper = {
                      get: async (ref: any) => {
                        const docPath = String(ref?._colPath || '');
                        const docRef = firestoreDoc(activeRealDb, docPath);
                        const snap = await realTx.get(docRef);
                        return {
                          id: snap.id,
                          exists: snap.exists(),
                          data: () => snap.data(),
                        };
                      },
                      set: (ref: any, data: any, options?: any) => {
                        const cleanData = cleanUndefined(data);
                        const docRef = firestoreDoc(activeRealDb, String(ref?._colPath || ''));
                        if (options?.merge) {
                          realTx.set(docRef, cleanData, { merge: true });
                        } else {
                          realTx.set(docRef, cleanData);
                        }
                        latestStagedOps.push({ type: 'set', ref, data: cleanData, options });
                      },
                      update: (ref: any, data: any) => {
                        const cleanData = cleanUndefined(data);
                        const docRef = firestoreDoc(activeRealDb, String(ref?._colPath || ''));
                        realTx.update(docRef, cleanData);
                        latestStagedOps.push({ type: 'update', ref, data: cleanData });
                      },
                      delete: (ref: any) => {
                        const docRef = firestoreDoc(activeRealDb, String(ref?._colPath || ''));
                        realTx.delete(docRef);
                        latestStagedOps.push({ type: 'delete', ref });
                      },
                    };
                    return await updateFn(txWrapper);
                  }),
                  5000,
                  'runTransaction'
                );

            for (const op of latestStagedOps) {
              applyMemoryOp(store, op);
            }
            return txResult;
          } catch (err: any) {
            if (!isConnectivityError(err)) {
              throw err;
            }
            console.warn('[getFirestoreDb] Real DB runTransaction offline fallback:', err?.message || err);
            return await runMemoryTx();
          }
        }

        return await runMemoryTx();
      });
    },

    batch: () => {
      const ops: Array<{ type: 'set' | 'update' | 'delete'; ref: any; data?: any; options?: any }> = [];
      return {
        set: (ref: any, data: any, options?: any) => {
          ops.push({ type: 'set', ref, data, options });
        },
        update: (ref: any, data: any) => {
          ops.push({ type: 'update', ref, data });
        },
        delete: (ref: any) => {
          ops.push({ type: 'delete', ref });
        },
        commit: async () => {
          for (const op of ops) {
            applyMemoryOp(store, op);
          }

          if (activeAuthPromise) {
            try {
              await activeAuthPromise;
            } catch {}
          }
          if (hasRealDbAccess() && ops.length > 0) {
            try {
              if (isAdminSdk) {
                const b = activeRealDb.batch();
                for (const op of ops) {
                  const docPath = op.ref?._colPath;
                  if (!docPath) continue;
                  const docRef = activeRealDb.doc(docPath);
                  if (op.type === 'delete') b.delete(docRef);
                  else if (op.type === 'set') b.set(docRef, cleanUndefined(op.data), op.options);
                  else if (op.type === 'update') b.update(docRef, cleanUndefined(op.data));
                }
                await withTimeout(b.commit(), 3000, 'admin.batch.commit()');
              } else {
                const b = firestoreWriteBatch(activeRealDb);
                for (const op of ops) {
                  const docPath = op.ref?._colPath;
                  if (!docPath) continue;
                  const docRef = firestoreDoc(activeRealDb, docPath);
                  if (op.type === 'delete') b.delete(docRef);
                  else if (op.type === 'set') b.set(docRef, cleanUndefined(op.data), op.options);
                  else if (op.type === 'update') b.update(docRef, cleanUndefined(op.data));
                }
                await withTimeout(b.commit(), 3000, 'batch.commit()');
              }
            } catch (err: any) {
              console.warn('[getFirestoreDb] Real DB batch.commit() warning:', err?.message || err);
            }
          }
        },
      };
    },
  };
}

let cachedDefaultClient: any = null;

export function getFirestoreDb() {
  if (process.env.TEST_FORCE_MEMORY_DB === '1') {
    if (!cachedDefaultClient) {
      cachedDefaultClient = createDbClient(memoryStore, null, null, false);
    }
    return cachedDefaultClient;
  }
  if (!cachedDefaultClient) {
    if (adminRealDb) {
      cachedDefaultClient = createDbClient(memoryStore, adminRealDb, null, true);
    } else {
      cachedDefaultClient = createDbClient(memoryStore, realDb, authPromise, false);
    }
  }
  return cachedDefaultClient;
}

export function createIsolatedMemoryDb() {
  return createDbClient(new Map<string, Map<string, any>>(), null, null, false);
}

export function subscribeCollectionChanges(
  colPath: string,
  whereRules: QueryRule[],
  onChanges: (changes: Array<{ type: 'added' | 'modified' | 'removed'; id: string; data: any }>, isInitialSnapshot: boolean) => void
): () => void {
  if (!adminRealDb && !realDb) {
    return () => {};
  }
  let isInitialSnapshot = true;
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const knownDocs = new Map<string, string>();
  const POLL_INTERVAL_MS = 45000;

  const signatureFor = (data: any): string => {
    try {
      return JSON.stringify({
        status: data?.status ?? null,
        paymentStatus: data?.paymentStatus ?? null,
        vendorWaNotified: data?.vendorWaNotified ?? null,
        driverId: data?.driverId ?? data?.driverInfo?.id ?? null,
        updatedAt: data?.updatedAt ?? null,
      });
    } catch {
      return String(data?.status || '');
    }
  };

  const pollOnce = async () => {
    if (cancelled) return;
    try {
      if (authPromise) {
        try {
          await authPromise;
        } catch {}
      }
      if (cancelled) return;

      let snapDocs: any[] = [];
      if (adminRealDb) {
        let q: any = adminRealDb.collection(colPath);
        for (const r of whereRules) {
          q = q.where(r.field, r.op, r.value);
        }
        q = q.limit(35);
        const snap = await withTimeout<any>(q.get(), 5000, `admin.poll(${colPath})`);
        snapDocs = snap?.docs || [];
      } else if (realDb && realDbAuthenticated) {
        const colRef = firestoreCollection(realDb, colPath);
        const queryParams: any[] = whereRules.map((r) => firestoreWhere(r.field, r.op as any, r.value));
        queryParams.push(firestoreLimit(35));
        const q = firestoreQuery(colRef, ...queryParams);
        const snap = await withTimeout(firestoreGetDocs(q), 5000, `poll(${colPath})`);
        snapDocs = snap?.docs || [];
      } else {
        return;
      }
      if (cancelled) return;

      const changes: Array<{ type: 'added' | 'modified' | 'removed'; id: string; data: any }> = [];
      const seenIds = new Set<string>();

      for (const docSnap of snapDocs) {
        const id = docSnap.id;
        const data = docSnap.data();
        const sig = signatureFor(data);
        seenIds.add(id);

        if (!knownDocs.has(id)) {
          knownDocs.set(id, sig);
          changes.push({ type: 'added', id, data });
        } else if (knownDocs.get(id) !== sig) {
          knownDocs.set(id, sig);
          changes.push({ type: 'modified', id, data });
        }
      }

      for (const oldId of Array.from(knownDocs.keys())) {
        if (!seenIds.has(oldId)) {
          knownDocs.delete(oldId);
          changes.push({ type: 'removed', id: oldId, data: {} });
        }
      }

      const initial = isInitialSnapshot;
      isInitialSnapshot = false;
      if (changes.length > 0) {
        onChanges(changes, initial);
      }
    } catch (err: any) {
      const msg = String(err?.message || err || '');
      if (!msg.includes('timed out') && !msg.includes('ECONNRESET') && !msg.includes('UNAVAILABLE')) {
        console.warn(`[getFirestoreDb] Backup poll notice for ${colPath}:`, msg);
      }
    } finally {
      if (!cancelled) {
        timer = setTimeout(pollOnce, POLL_INTERVAL_MS);
      }
    }
  };

  timer = setTimeout(pollOnce, 2000);

  return () => {
    cancelled = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
}
