import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { User as FirebaseUser, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, signInAnonymously, GoogleAuthProvider, signInWithPopup, updatePassword } from 'firebase/auth';
import { doc, getDoc, setDoc, updateDoc, serverTimestamp, collection, query, where, getDocs, limit, onSnapshot } from 'firebase/firestore';
import { toast } from 'sonner';
import { UserProfile, UserRole } from './types';
import { logUserActivity, markUserOffline } from './utils/userActivityTracker';
import { emitHeroMood } from './lib/heroMascotEvents';

interface AuthContextType {
  user: FirebaseUser | null;
  profile: UserProfile | null;
  staffProfile: any | null;
  loading: boolean;
  signIn: () => Promise<void>;
  login: (email: string, pass: string) => Promise<void>;
  signUp: (
    email: string,
    pass: string,
    role: UserRole,
    extraData?: any,
    options?: {
      beforeProfileWrite?: (userCredential: any) => Promise<Record<string, any> | void>;
    }
  ) => Promise<any>;
  logout: () => Promise<void>;
  updateRole: (role: UserRole) => Promise<void>;
  updateProfileData: (data: Partial<UserProfile>) => Promise<void>;
  signInGuest: () => Promise<void>;
  staffLogin: (phone: string, pass: string) => Promise<void>;
  changePassword: (newPass: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function recoverEffectiveRole(rawData: Record<string, any> | null | undefined, authEmail?: string | null): UserRole {
  const data = rawData || {};
  const emailLower = String(data.email || authEmail || '').toLowerCase();
  const rawRole = String(data.role || '').toLowerCase();

  if (rawRole === 'admin') return 'admin';
  if (rawRole === 'driver' || rawRole === 'rider') return 'rider';
  if (rawRole === 'wakala' || rawRole === 'agent') return 'wakala';
  if (rawRole === 'merchant_pos' || rawRole === 'merchant') return 'merchant_pos';
  if (rawRole === 'vendor') return 'vendor';
  if (rawRole === 'fundi' || rawRole === 'handyman') return rawRole as UserRole;

  // Recover specific portal roles if role field is missing or was inadvertently reset to 'customer'
  if (
    emailLower.endsWith('@wakala.papo.tz') ||
    Boolean(data.wakalaId || data.wakalaStationId || data.wakalaCode || data.agentName || data.wakalaBusinessName) ||
    typeof data.wakalaFloatBalance === 'number' ||
    typeof data.wakalaCommissionBalance === 'number'
  ) {
    return 'wakala';
  }
  if (
    emailLower.endsWith('@merchant.papo.tz') ||
    Boolean(data.posTerminalId || data.merchantStationId || data.merchantStoreName) ||
    typeof data.merchantUnsettledBalance === 'number' ||
    typeof data.merchantSalesTotal === 'number'
  ) {
    return 'merchant_pos';
  }
  if (data.driverType || data.vehicleType || data.licensePlate || data.licenseNumber) {
    return 'rider';
  }

  return (rawData?.role as UserRole) || 'customer';
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [staffProfile, setStaffProfile] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const sessionStartedAtRef = useRef<number>(Date.now());
  const explicitLoginAtRef = useRef<number>(0);
  const isSigningUpRef = useRef<boolean>(false);
  const hydratedBioUidRef = useRef<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      if (currentUser) {
        sessionStartedAtRef.current = Date.now();
        setLoading(true);
        setUser(currentUser);
      } else {
        setUser(null);
        setProfile(null);
        setStaffProfile(null);
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) return;

    setLoading(true);
    const path = `users/${user.uid}`;
    
    // 1. Subscribe to staff updates for this user UID (never override dedicated Wakala accounts)
    const isWakalaEmail = String(user.email || '').toLowerCase().endsWith('@wakala.papo.tz');
    const staffQ = query(collection(db, 'staff'), where('uid', '==', user.uid), limit(1));
    const unsubStaff = onSnapshot(staffQ, (staffSnap) => {
      if (!staffSnap.empty && !isWakalaEmail) {
        const staffDoc = staffSnap.docs[0];
        const staffData = staffDoc.data();
        setStaffProfile({ id: staffDoc.id, ...staffData });
        setProfile({
          uid: user.uid,
          role: 'vendor',
          email: '',
          fullName: staffData.name,
          displayName: staffData.name
        } as any);
        setLoading(false);
      }
    }, (error) => {
      console.warn("Live staff profile sync warning:", error);
    });

    // Helper: recover Wakala profile from /wakalas/{uid}, UID-bound localStorage, or /api/wakala/profile
    const tryRecoverWakalaMetadata = async (): Promise<Record<string, any> | null> => {
      try {
        const wakalaSnap = await getDoc(doc(db, 'wakalas', user.uid)).catch(() => null);
        if (wakalaSnap?.exists()) {
          return wakalaSnap.data() || {};
        }
      } catch {}

      let localWakala: Record<string, any> | null = null;
      let hasWakalaHint =
        String(user.email || '').toLowerCase().endsWith('@wakala.papo.tz') ||
        (typeof window !== 'undefined' && window.location.pathname.startsWith('/wakala'));
      try {
        const rawLocal = localStorage.getItem('papopay_current_wakala');
        if (rawLocal) {
          const parsed = JSON.parse(rawLocal);
          if (parsed && parsed.ownerUid && parsed.ownerUid === user.uid) {
            localWakala = parsed;
            hasWakalaHint = true;
          }
        }
      } catch {}

      if (hasWakalaHint) {
        try {
          const idToken = await user.getIdToken();
          const resp = await fetch('/api/wakala/profile', {
            headers: { Authorization: `Bearer ${idToken}` },
            cache: 'no-store',
          });
          if (resp.ok) {
            const json = await resp.json().catch(() => null);
            if (json?.ok && json?.profile) {
              return {
                wakalaId: json.profile.wakalaId,
                wakalaStationId: json.profile.wakalaId,
                businessName: json.profile.businessName,
                location: json.profile.location,
                phone: json.profile.phone,
                wakalaFloatBalance: json.profile.floatBalance,
                wakalaCommissionBalance: json.profile.commissionBalance,
                role: 'wakala',
              };
            }
          }
        } catch {}
      }

      return localWakala ? { ...localWakala, role: 'wakala' } : null;
    };

    // 2. Subscribe to user profile with live updates & role self-healing
    let hasSeenInitialProfileSnap = false;
    let initialForceLogoutAt: number | null = null;
    const unsubProfile = onSnapshot(doc(db, 'users', user.uid), async (docSnap) => {
      try {
        try {
          if (!isWakalaEmail) {
            const activeStaffQ = query(collection(db, 'staff'), where('uid', '==', user.uid), limit(1));
            const activeStaffSnap = await getDocs(activeStaffQ);

            if (!activeStaffSnap.empty) {
              // Keep staff profile active
              const staffDoc = activeStaffSnap.docs[0];
              const staffData = staffDoc.data();
              setStaffProfile({ id: staffDoc.id, ...staffData });
              setProfile({
                uid: user.uid,
                role: 'vendor',
                email: '',
                fullName: staffData.name,
                displayName: staffData.name
              } as any);
              setLoading(false);
              return;
            }
          }
        } catch (staffErr) {
          console.warn('Staff lookup skipped:', staffErr);
        }

        if (docSnap.exists()) {
          let rawData: Record<string, any> = docSnap.data() || {};

          const rawForceLogoutAt = typeof rawData.forceLogoutAt === 'number' ? rawData.forceLogoutAt : null;
          if (!hasSeenInitialProfileSnap) {
            hasSeenInitialProfileSnap = true;
            initialForceLogoutAt = rawForceLogoutAt;
          }

          const forceLogoutChangedLive =
            rawForceLogoutAt !== null && rawForceLogoutAt !== initialForceLogoutAt;
          const lastLoginMs = typeof rawData.lastLoginAtMs === 'number' ? rawData.lastLoginAtMs : 0;
          const loginFloorMs = Math.max(sessionStartedAtRef.current, explicitLoginAtRef.current, lastLoginMs);
          const isStrictlyAfterLogin = rawForceLogoutAt !== null && rawForceLogoutAt > loginFloorMs + 2000;

          const isBlocked =
            rawData.status === 'blocked' &&
            (rawData.email || user.email) !== 'aicodtznation@gmail.com';
          const isForceLoggedOut =
            rawForceLogoutAt !== null &&
            (rawData.email || user.email) !== 'aicodtznation@gmail.com' &&
            isStrictlyAfterLogin &&
            forceLogoutChangedLive;

          if (isBlocked || isForceLoggedOut) {
            toast.error(
              isBlocked
                ? 'Akaunti yako imefungiwa na Admin.'
                : 'Kikao chako kimefungwa na Admin. Tafadhali ingia tena.',
              { duration: 9000 }
            );
            await markUserOffline(
              user.uid,
              isBlocked ? 'Akaunti imefungiwa na Admin' : 'Force logout na Admin'
            );
            await signOut(auth);
            setProfile(null);
            setStaffProfile(null);
            setLoading(false);
            return;
          }
          
          let effectiveRole = recoverEffectiveRole(rawData, user.email);
          if (effectiveRole === 'customer') {
            const recoveredWakala = await tryRecoverWakalaMetadata();
            if (recoveredWakala) {
              rawData = {
                ...recoveredWakala,
                ...rawData,
                wakalaId: rawData.wakalaId || recoveredWakala.wakalaId,
                wakalaStationId: rawData.wakalaStationId || recoveredWakala.wakalaStationId || recoveredWakala.wakalaId,
                businessName: rawData.businessName || recoveredWakala.businessName,
                role: 'wakala',
              };
              effectiveRole = 'wakala';
            }
          }

          // Self-heal Firestore role field if it was missing or drifted back to customer
          const storedRole = String(rawData.role || '').toLowerCase();
          if (effectiveRole !== 'customer' && storedRole !== effectiveRole) {
            const healPatch: Record<string, any> = {
              role: effectiveRole,
              updatedAt: serverTimestamp(),
            };
            if (effectiveRole === 'wakala') {
              if (rawData.wakalaId) healPatch.wakalaId = rawData.wakalaId;
              if (rawData.wakalaStationId) healPatch.wakalaStationId = rawData.wakalaStationId;
              if (rawData.businessName) healPatch.businessName = rawData.businessName;
            }
            updateDoc(doc(db, 'users', user.uid), healPatch).catch(() => {});
          }

          const normalizedProfile: UserProfile = {
            ...(rawData as any),
            uid: rawData.uid || user.uid,
            email: rawData.email || user.email || '',
            role: effectiveRole
          };

          setProfile(normalizedProfile);
          setStaffProfile(null);
          setLoading(false);
        } else {
          if (isSigningUpRef.current || (docSnap as any)?.metadata?.fromCache) {
            // Wait for signUp() or authoritative server snapshot before auto-creating fallback profile
            return;
          }
          // Check if driver or wakala document exists before falling back to customer
          const [driverSnap, recoveredWakala] = await Promise.all([
            getDoc(doc(db, 'drivers', user.uid)).catch(() => null),
            tryRecoverWakalaMetadata(),
          ]);

          const currentUser = auth.currentUser;
          if (currentUser) {
            const isAdminEmail = currentUser.email === 'aicodtznation@gmail.com';
            const emailLower = String(currentUser.email || '').toLowerCase();
            
            if (driverSnap?.exists()) {
              const driverData = driverSnap.data();
              const driverProfile: any = {
                uid: currentUser.uid,
                email: currentUser.email || driverData.email || '',
                displayName: driverData.fullName || driverData.displayName || currentUser.displayName || 'Dereva',
                fullName: driverData.fullName || driverData.displayName || currentUser.displayName || 'Dereva',
                photoURL: currentUser.photoURL || '',
                role: 'rider',
                phoneNumber: driverData.phoneNumber || '',
                driverType: driverData.driverType || 'taxi',
                vehicleType: driverData.vehicleType || '',
                vehicleBrand: driverData.vehicleBrand || '',
                vehicleModel: driverData.vehicleModel || '',
                licensePlate: driverData.licensePlate || '',
                approvalStatus: driverData.approvalStatus || 'approved',
                status: driverData.status || 'offline',
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              };

              await setDoc(doc(db, 'users', currentUser.uid), driverProfile, { merge: true });
              setProfile(driverProfile);
              setStaffProfile(null);
              setLoading(false);
              return;
            }

            if (recoveredWakala || emailLower.endsWith('@wakala.papo.tz')) {
              const wk = recoveredWakala || {};
              const wakalaProfileDoc: any = {
                uid: currentUser.uid,
                ownerUid: currentUser.uid,
                email: currentUser.email || wk.email || '',
                displayName: wk.agentName || wk.fullName || wk.businessName || currentUser.displayName || 'Wakala wa PapoPay',
                fullName: wk.fullName || wk.agentName || wk.businessName || currentUser.displayName || 'Wakala wa PapoPay',
                photoURL: currentUser.photoURL || '',
                role: 'wakala',
                ...(wk.wakalaId ? { wakalaId: wk.wakalaId, wakalaStationId: wk.wakalaStationId || wk.wakalaId } : {}),
                ...(wk.businessName ? { businessName: wk.businessName } : {}),
                ...(wk.phone ? { phone: wk.phone, phoneNumber: wk.phone } : {}),
                ...(wk.location ? { location: wk.location } : {}),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              };
              await setDoc(doc(db, 'users', currentUser.uid), wakalaProfileDoc, { merge: true });
              setProfile({
                ...wakalaProfileDoc,
                ...(typeof wk.wakalaFloatBalance === 'number' ? { wakalaFloatBalance: wk.wakalaFloatBalance } : {}),
              });
              setStaffProfile(null);
              setLoading(false);
              return;
            }

            const inferredRole: UserRole = isAdminEmail
              ? 'admin'
              : emailLower.endsWith('@merchant.papo.tz')
              ? 'merchant_pos'
              : 'customer';

            const newProfile: any = {
              uid: currentUser.uid,
              email: currentUser.email || '',
              displayName: currentUser.displayName || (isAdminEmail ? 'Super Admin' : ''),
              fullName: currentUser.displayName || (isAdminEmail ? 'Super Admin' : ''),
              photoURL: currentUser.photoURL || '',
              role: inferredRole,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };

            await setDoc(doc(db, 'users', currentUser.uid), newProfile, { merge: true });
            setProfile(newProfile);
            setStaffProfile(null);
          }
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, path);
      } finally {
        setLoading(false);
      }
    }, (error) => {
      const errMsg = error?.message || String(error);
      if (errMsg.includes('offline') || errMsg.includes('unavailable') || errMsg.includes('network')) {
        console.warn("Live profile sync warning (offline):", error);
      } else {
        console.error("Live profile sync error:", error);
      }
      setLoading(false);
    });

    return () => {
      unsubStaff();
      unsubProfile();
    };
  }, [user]);

  // Hydrate server biometric vault on login/session load so duplicate & Wakala checks recognize existing users
  useEffect(() => {
    if (!user || user.isAnonymous || !profile || isSigningUpRef.current) return;
    if (hydratedBioUidRef.current === user.uid) return;
    hydratedBioUidRef.current = user.uid;

    let cancelled = false;
    (async () => {
      try {
        const idToken = await user.getIdToken().catch(() => '');
        if (!idToken || cancelled) return;
        const resp = await fetch('/api/biometrics/me', {
          headers: { Authorization: `Bearer ${idToken}` },
          cache: 'no-store',
        });
        if (!resp.ok || cancelled) return;
        const json = await resp.json().catch(() => null);
        const refPhoto = String(json?.rehydrationPhotoUrl || profile.facePhotoUrl || '').trim();
        if (json?.needsVaultHydration && refPhoto && !cancelled) {
          const { extractFaceBiometrics } = await import('./lib/faceBiometrics');
          const extracted = await extractFaceBiometrics(refPhoto, {
            isReferencePortrait: true,
            mirrored: false,
            enforceQuality: false,
          }).catch(() => null);
          if (extracted?.ok && extracted.descriptor && !cancelled) {
            const rehydResp = await fetch('/api/wakala/biometrics-rehydrate', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({
                uid: user.uid,
                phone: profile.phoneNumber || profile.phone || '',
                faceDescriptor: extracted.descriptor,
              }),
            }).catch(() => null);
            if ((!rehydResp || !rehydResp.ok) && !cancelled) {
              await fetch('/api/wakala/face-enroll', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${idToken}`,
                },
                body: JSON.stringify({
                  uid: user.uid,
                  name: profile.fullName || profile.displayName || 'Mteja wa PapoPay',
                  phone: profile.phoneNumber || profile.phone || '',
                  faceDescriptor: extracted.descriptor,
                  photoUrl: refPhoto,
                  embeddingId: profile.faceEmbeddingId || `EMB-TZ-${user.uid.slice(0, 6)}`,
                  nidaNumber: profile.nidaNumber,
                }),
              }).catch(() => {});
            }
          }
        }
      } catch {}
    })();

    return () => {
      cancelled = true;
    };
  }, [user, profile?.uid, profile?.facePhotoUrl]);

  const signIn = async () => {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      explicitLoginAtRef.current = Date.now();
      const cred = await signInWithPopup(auth, provider);
      if (cred?.user) {
        const nowMs = Date.now();
        updateDoc(doc(db, 'users', cred.user.uid), {
          lastLoginAt: serverTimestamp(),
          lastLoginAtMs: nowMs,
          forceLogoutAt: null,
        }).catch(() => {});
        setDoc(
          doc(db, 'user_presence', cred.user.uid),
          {
            uid: cred.user.uid,
            adminCommand: {
              id: `login-clear-${nowMs}`,
              type: 'cleared_on_login',
              acknowledgedAtMs: nowMs,
              issuedAtMs: nowMs,
            },
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        ).catch(() => {});
        logUserActivity({
          uid: cred.user.uid,
          userName: cred.user.displayName || '',
          userEmail: cred.user.email || '',
          role: 'customer',
          action: 'LOGIN_GOOGLE',
          title: 'Ameingia kwa Google Account',
          category: 'auth',
        });
      }
    } catch (error: any) {
      const code = error?.code || '';
      if (
        code === 'auth/unauthorized-domain' ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/popup-blocked'
      ) {
        console.warn('Google sign-in notice:', code, error?.message);
      } else {
        console.error('Sign in error:', error);
      }
      throw error;
    }
  };

  const logout = async () => {
    try {
      const activeUid = auth.currentUser?.uid || user?.uid;
      if (activeUid) {
        await logUserActivity({
          uid: activeUid,
          userName: profile?.displayName || profile?.fullName || user?.displayName || '',
          userEmail: profile?.email || user?.email || '',
          userPhone: profile?.phoneNumber || profile?.phone || '',
          role: profile?.role || 'customer',
          action: 'LOGOUT',
          title: 'Ametoka kwenye mfumo (Logout)',
          category: 'auth',
        });
        await markUserOffline(activeUid, 'Ametoka kwenye mfumo (Logout)');
      }
      emitHeroMood('goodbye', 'Tutaonana tena! 👋', 4000);
      await signOut(auth);
    } catch (error) {
      console.error('Logout error:', error);
    }
  };

  const updateRole = async (role: UserRole) => {
    if (!user) return;
    try {
      const targetRole = (role === 'driver' as any) ? 'rider' : role;
      const docRef = doc(db, 'users', user.uid);
      await updateDoc(docRef, { role: targetRole });

      if (targetRole === 'rider') {
        const driverRef = doc(db, 'drivers', user.uid);
        await setDoc(driverRef, {
          uid: user.uid,
          id: user.uid,
          displayName: profile?.displayName || profile?.fullName || user.displayName || 'Dereva',
          fullName: profile?.fullName || profile?.displayName || user.displayName || 'Dereva',
          email: profile?.email || user.email || '',
          phoneNumber: profile?.phoneNumber || '',
          role: 'rider',
          driverType: profile?.driverType || 'taxi',
          vehicleType: profile?.vehicleType || '',
          vehicleBrand: profile?.vehicleBrand || '',
          licensePlate: profile?.licensePlate || '',
          approvalStatus: profile?.approvalStatus || 'approved',
          status: profile?.status || 'offline',
          updatedAt: serverTimestamp(),
        }, { merge: true });
      }

      logUserActivity({
        uid: user.uid,
        userName: profile?.displayName || profile?.fullName || user.displayName || '',
        userEmail: profile?.email || user.email || '',
        userPhone: profile?.phoneNumber || profile?.phone || '',
        role: targetRole,
        action: 'ROLE_CHANGED',
        title: `Amebadili jukumu kuwa: ${targetRole}`,
        details: `Kutoka ${profile?.role || 'customer'} -> ${targetRole}`,
        category: 'profile',
      });

      setProfile(prev => prev ? { ...prev, role: targetRole } : null);
    } catch (error) {
      console.error('Update role error:', error);
    }
  };

  const updateProfileData = async (data: Partial<UserProfile>) => {
    if (!user) return;
    try {
      const docRef = doc(db, 'users', user.uid);
      await updateDoc(docRef, data as any);
      const changedKeys = Object.keys(data).filter((k) => k !== 'updatedAt').join(', ');
      if (changedKeys) {
        logUserActivity({
          uid: user.uid,
          userName: (data.displayName || data.fullName || profile?.displayName || profile?.fullName || '') as string,
          userEmail: profile?.email || user.email || '',
          userPhone: (data.phoneNumber || data.phone || profile?.phoneNumber || profile?.phone || '') as string,
          role: profile?.role || 'customer',
          action: 'PROFILE_UPDATED',
          title: 'Amesasisha taarifa za wasifu',
          details: `Sehemu: ${changedKeys}`,
          category: 'profile',
        });
      }
      setProfile(prev => prev ? { ...prev, ...data } : null);
    } catch (error) {
      console.error('Update profile error:', error);
    }
  };

  const signUp = async (
    email: string,
    pass: string,
    role: UserRole,
    extraData?: any,
    options?: {
      beforeProfileWrite?: (userCredential: any) => Promise<Record<string, any> | void>;
    }
  ) => {
    const cleanEmail = email.trim().toLowerCase();
    
    if (!cleanEmail || !cleanEmail.includes('@') || cleanEmail.length < 5) {
      throw new Error("Tafadhali weka barua pepe sahihi (mfano: jina@gmail.com)");
    }

    try {
      explicitLoginAtRef.current = Date.now();
      isSigningUpRef.current = true;
      const userCredential = await createUserWithEmailAndPassword(auth, cleanEmail, pass);
      const newUser = userCredential.user;

      let committedExtra: Record<string, any> = {};
      if (options?.beforeProfileWrite) {
        try {
          const hookRes = await options.beforeProfileWrite(userCredential);
          if (hookRes && typeof hookRes === 'object') {
            committedExtra = hookRes;
          }
        } catch (hookErr) {
          // Server finalization failed before writing /users/{uid}: roll back Auth user so no orphan account remains
          try {
            await newUser.delete();
          } catch {}
          throw hookErr;
        }
      }

      const mergedExtra = { ...(extraData || {}), ...committedExtra };

      const newProfile: any = {
        uid: newUser.uid,
        ownerUid: newUser.uid,
        email: newUser.email || cleanEmail,
        displayName: mergedExtra?.fullName || '',
        fullName: mergedExtra?.fullName || '',
        photoURL: mergedExtra?.photoURL || '',
        role: role,
        lastLoginAtMs: Date.now(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      
      const dbFields = [
        'ownerUid',
        'phoneNumber', 'phone', 'normalizedPhone', 'gender', 'city', 'address', 'approvalStatus', 'status', 
        'driverType', 'vehicleType', 'vehicleBrand', 'vehicleModel', 'vehicleColor', 
        'licensePlate', 'vehicleYear', 'carryingCapacity', 'category', 'businessName', 
        'tinNumber', 'hotelDescription', 'location', 'nidaNumber', 'licenseNumber',
        'wakalaId', 'wakalaStationId', 'wakalaCode', 'wakalaBusinessName', 'agentName',
        'posTerminalId', 'merchantStationId', 'merchantCategory', 'merchantStoreName',
        'ownerName', 'settlementAccount',
        'facePhotoUrl', 'faceRegisteredAt',
        'palmPhotoUrl', 'palmRegisteredAt',
        'walletActivated', 'activationDepositedTotalTzs', 'walletBalance'
      ];
      Object.keys(mergedExtra).forEach(key => {
        if ((dbFields.includes(key) || key === 'gender') && mergedExtra[key] !== undefined) {
          newProfile[key] = mergedExtra[key];
        }
      });
      
      await setDoc(doc(db, 'users', newUser.uid), newProfile, { merge: true });
      
      // If rider/driver, also sync to drivers collection
      if ((role === 'rider' || (role as string) === 'driver') && extraData) {
        await setDoc(doc(db, 'drivers', newUser.uid), {
          ...extraData,
          uid: newUser.uid,
          id: newUser.uid,
          ownerUid: newUser.uid,
          displayName: extraData.fullName || '',
          fullName: extraData.fullName || '',
          email: cleanEmail,
          phoneNumber: extraData.phone || extraData.phoneNumber || '',
          gender: extraData.gender || '',
          driverType: extraData.driverType || 'taxi',
          vehicleType: extraData.vehicleType || '',
          licensePlate: extraData.licensePlate || '',
          approvalStatus: extraData.approvalStatus || 'pending',
          status: 'offline',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }, { merge: true });
      }

      // If vendor, also create a vendor profile
      if (role === 'vendor' && extraData) {
        const rawVendorPhone = String(
          extraData.whatsappNumber ||
            extraData.socialLinks?.whatsapp ||
            extraData.ownerInfo?.whatsapp ||
            extraData.phoneNumber ||
            extraData.phone ||
            ''
        ).trim();
        const digitsOnly = rawVendorPhone.replace(/\D/g, '');
        const normalizedWa =
          digitsOnly.startsWith('0') && digitsOnly.length === 10
            ? `255${digitsOnly.slice(1)}`
            : digitsOnly.length === 9 && (digitsOnly.startsWith('6') || digitsOnly.startsWith('7'))
            ? `255${digitsOnly}`
            : digitsOnly;

        await setDoc(doc(db, 'vendors', newUser.uid), {
          ...extraData,
          id: newUser.uid,
          ownerUid: newUser.uid,
          email: cleanEmail,
          phoneNumber: extraData.phoneNumber || extraData.phone || rawVendorPhone,
          whatsappNumber: normalizedWa || rawVendorPhone,
          socialLinks: {
            ...(extraData.socialLinks || {}),
            whatsapp: extraData.socialLinks?.whatsapp || normalizedWa || rawVendorPhone,
          },
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          rating: 0,
          ratingCount: 0,
          status: 'pending'
        });
      }

      setProfile(newProfile);
      logUserActivity({
        uid: newUser.uid,
        userName: extraData?.fullName || cleanEmail,
        userEmail: cleanEmail,
        userPhone: extraData?.phoneNumber || extraData?.phone || '',
        role: String(role),
        action: 'REGISTER',
        title: `Amejisajili akaunti mpya (${role})`,
        details: `Email: ${cleanEmail}`,
        category: 'auth',
      });
      return userCredential;
    } catch (error: any) {
      console.error('Signup error:', error);
      if (error.code === 'auth/configuration-not-found') {
        toast.error("Firebase Authentication haijawezeshwa kule Console.", {
          description: "Tafadhali washa 'Email/Password' kwenye mradi wako mpya wa Firebase.",
          duration: 10000
        });
      }
      throw error;
    } finally {
      isSigningUpRef.current = false;
    }
  };

  const login = async (email: string, pass: string) => {
    const cleanEmail = email.trim().toLowerCase();
    try {
      explicitLoginAtRef.current = Date.now();
      const cred = await signInWithEmailAndPassword(auth, cleanEmail, pass);
      if (cred?.user) {
        const nowMs = Date.now();
        sessionStartedAtRef.current = nowMs;
        explicitLoginAtRef.current = nowMs;
        await updateDoc(doc(db, 'users', cred.user.uid), {
          lastLoginAt: serverTimestamp(),
          lastLoginAtMs: nowMs,
          forceLogoutAt: null,
        }).catch(() =>
          setDoc(
            doc(db, 'users', cred.user.uid),
            {
              uid: cred.user.uid,
              email: cleanEmail,
              lastLoginAt: serverTimestamp(),
              lastLoginAtMs: nowMs,
              forceLogoutAt: null,
            },
            { merge: true }
          ).catch(() => {})
        );
        await setDoc(
          doc(db, 'user_presence', cred.user.uid),
          {
            uid: cred.user.uid,
            adminCommand: {
              id: `login-clear-${nowMs}`,
              type: 'cleared_on_login',
              acknowledgedAtMs: nowMs,
              issuedAtMs: nowMs,
            },
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        ).catch(() => {});
        const inferredActivityRole = cleanEmail.endsWith('@wakala.papo.tz')
          ? 'wakala'
          : cleanEmail.endsWith('@merchant.papo.tz')
          ? 'merchant_pos'
          : 'customer';
        logUserActivity({
          uid: cred.user.uid,
          userName: cred.user.displayName || cleanEmail.split('@')[0],
          userEmail: cleanEmail,
          role: inferredActivityRole,
          action: 'LOGIN_EMAIL',
          title: 'Ameingia kwenye mfumo (Login)',
          details: `Email: ${cleanEmail}`,
          category: 'auth',
        });
      }
    } catch (error: any) {
      const errorCode = error.code || '';
      if (errorCode === 'auth/invalid-credential' || errorCode === 'auth/wrong-password' || errorCode === 'auth/user-not-found') {
        console.warn('Login Auth Warning:', error.message || error);
      } else {
        console.error('Login error:', error);
      }
      if (error.code === 'auth/configuration-not-found') {
        toast.error("Firebase Auth haijaanzishwa.", {
          description: "Washa 'Email/Password' auth kwenye Firebase Console.",
          duration: 10000
        });
      }
      throw error;
    }
  };

  const staffLogin = async (phone: string, pass: string) => {
    try {
      const digits = phone.replace(/\D/g, '');
      if (!digits || digits.length < 5) {
        throw new Error("Samahani, tafadhali weka namba sahihi ya simu.");
      }
      const staffEmail = `staff_${digits}@mabasi.com`;

      // Generate normalized phone variations to support both international and local inputs in East Africa
      const variations: string[] = [phone, phone.trim()];
      if (digits) {
        variations.push(digits);
        let base9 = digits;
        if (digits.startsWith('255') && digits.length === 12) {
          base9 = digits.slice(3);
        } else if (digits.startsWith('0') && digits.length === 10) {
          base9 = digits.slice(1);
        }
        if (base9.length === 9) {
          variations.push(base9);
          variations.push(`0${base9}`);
          variations.push(`255${base9}`);
          variations.push(`+255${base9}`);
        }
      }
      const uniqueVariations = Array.from(new Set(variations));

      let userCredential = null;
      let loginSuccess = false;

      // 1. Try signing in directly to check if they already have an email/password account
      try {
        userCredential = await signInWithEmailAndPassword(auth, staffEmail, pass);
        loginSuccess = true;
      } catch (loginError: any) {
        const errCode = loginError.code;
        // If wrong password, throw immediately so they can correct it
        if (errCode === 'auth/wrong-password') {
          throw new Error("Samahani, Namba ya simu au Password si sahihi.");
        }
        
        // If user not found (not registered yet in Auth, only in Firestore), we proceed with registration flow
        if (errCode === 'auth/user-not-found' || errCode === 'auth/invalid-credential') {
          // Continue to register on-demand
        } else {
          throw loginError;
        }
      }

      // 2. If Firebase Auth account doesn't exist yet, verify via secure server precheck (zero shared guest account)
      if (!loginSuccess) {
        const precheckRes = await fetch('/api/staff/precheck', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone, password: pass }),
        });
        const precheckJson = await precheckRes.json().catch(() => ({}));
        if (!precheckRes.ok || !precheckJson?.ok || !precheckJson?.precheckToken) {
          throw new Error(precheckJson?.error || "Samahani, Namba ya simu au Password si sahihi.");
        }

        // Create the dedicated Auth user dynamically and bind UID securely via server
        try {
          userCredential = await createUserWithEmailAndPassword(auth, staffEmail, pass);
          const idToken = await userCredential.user.getIdToken();
          const linkRes = await fetch('/api/staff/link-uid', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              staffDocId: precheckJson.staffDocId,
              precheckToken: precheckJson.precheckToken,
              phone,
            }),
          });
          const linkJson = await linkRes.json().catch(() => ({}));
          if (!linkRes.ok || !linkJson?.ok) {
            await auth.signOut().catch(() => {});
            throw new Error(linkJson?.error || "Imeshindikana kuunganisha akaunti ya mfanyakazi.");
          }
          const linkedStaff = linkJson.staff || precheckJson.staff || {};

          setStaffProfile(linkedStaff);
          setProfile({
            uid: userCredential.user.uid,
            role: 'vendor',
            email: '',
            fullName: linkedStaff.name,
            displayName: linkedStaff.name
          } as any);

          toast.success(`Karibu ${linkedStaff.name}!`);
          logUserActivity({
            uid: userCredential.user.uid,
            userName: linkedStaff.name || 'Staff',
            userPhone: phone,
            role: 'vendor',
            action: 'LOGIN_STAFF',
            title: 'Staff ameingia kwenye mfumo',
            details: `Simu: ${phone}`,
            category: 'auth',
          });
          return;
        } catch (createErr: any) {
          if (createErr.code === 'auth/email-already-in-use') {
            throw new Error("Samahani, Namba ya simu au Password si sahihi.");
          } else {
            throw createErr;
          }
        }
      }

      // 3. Direct Sign-in Succeeded, now recover and load their profile
      if (userCredential && userCredential.user) {
        let staffSnap = null;
        try {
          const staffQ = query(
            collection(db, 'staff'),
            where('uid', '==', userCredential.user.uid),
            limit(1)
          );
          staffSnap = await getDocs(staffQ);
        } catch (e) {
          console.error("Failed fetching staff by UID:", e);
        }

        if (staffSnap && !staffSnap.empty) {
          const staffDoc = staffSnap.docs[0];
          const staffData = staffDoc.data();
          setStaffProfile({ id: staffDoc.id, ...staffData });
          setProfile({
            uid: userCredential.user.uid,
            role: 'vendor',
            email: '',
            fullName: staffData.name,
            displayName: staffData.name
          } as any);
          toast.success(`Karibu ${staffData.name}!`);
          logUserActivity({
            uid: userCredential.user.uid,
            userName: staffData.name || 'Staff',
            userPhone: phone,
            role: 'vendor',
            action: 'LOGIN_STAFF',
            title: 'Staff ameingia kwenye mfumo',
            details: `Simu: ${phone}`,
            category: 'auth',
          });
        } else {
          // Sync recovery: Search by phone to re-link UID
          const staffQ = query(
            collection(db, 'staff'),
            where('phone', 'in', uniqueVariations),
            limit(1)
          );
          const fallbackSnap = await getDocs(staffQ);
          if (!fallbackSnap.empty) {
            const staffDoc = fallbackSnap.docs[0];
            const staffData = staffDoc.data();
            await updateDoc(doc(db, 'staff', staffDoc.id), {
              uid: userCredential.user.uid
            });
            setStaffProfile({ id: staffDoc.id, ...staffData, uid: userCredential.user.uid });
            setProfile({
              uid: userCredential.user.uid,
              role: 'vendor',
              email: '',
              fullName: staffData.name,
              displayName: staffData.name
            } as any);
            toast.success(`Karibu ${staffData.name}!`);
            logUserActivity({
              uid: userCredential.user.uid,
              userName: staffData.name || 'Staff',
              userPhone: phone,
              role: 'vendor',
              action: 'LOGIN_STAFF',
              title: 'Staff ameingia kwenye mfumo',
              details: `Simu: ${phone}`,
              category: 'auth',
            });
          } else {
            throw new Error("Hujasajiliwa kama staff wa restaurant hii.");
          }
        }
      }
    } catch (error: any) {
      console.error('Staff login error:', error);
      throw error;
    }
  };

  const signInGuest = async () => {
    try {
      const cred = await signInAnonymously(auth);
      if (cred?.user) {
        logUserActivity({
          uid: cred.user.uid,
          userName: 'Mgeni (Guest)',
          role: 'customer',
          action: 'LOGIN_GUEST',
          title: 'Ameingia kama Mgeni (Guest)',
          category: 'auth',
        });
      }
    } catch (error: any) {
      console.error('Guest sign in error:', error);
      if (error.code === 'auth/admin-restricted-operation' || error.code === 'auth/operation-not-allowed') {
        toast.error("Anonymous Authentication haijawezeshwa.", {
          description: "Washa 'Anonymous' auth kwenye mradi wako wa Firebase kule Console.",
          duration: 10000
        });
      }
      throw error;
    }
  };

  const changePasswordMethod = async (newPass: string) => {
    if (!auth.currentUser) throw new Error("No user logged in");
    try {
      await updatePassword(auth.currentUser, newPass);
    } catch (error: any) {
      console.error('Change password error:', error);
      throw error;
    }
  };

  const value = React.useMemo(() => ({
    user,
    profile,
    staffProfile,
    loading,
    signIn,
    login,
    signUp,
    logout,
    updateRole,
    updateProfileData,
    signInGuest,
    staffLogin,
    changePassword: changePasswordMethod
  }), [user, profile, staffProfile, loading]);

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
