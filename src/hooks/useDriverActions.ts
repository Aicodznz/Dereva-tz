import { db } from '../firebase';
import { doc, getDoc, updateDoc, addDoc, collection, serverTimestamp, runTransaction } from 'firebase/firestore';
import { DriverInfo, RideStatus } from '../types/ride.types';
import { getAuthHeaders } from '../lib/authHeaders';

async function notifyMetaRideStatus(payload: {
  rideId: string;
  status: RideStatus;
  driverInfo?: DriverInfo;
  driverLocation?: { lat: number; lng: number };
  rideData?: any;
}) {
  const attemptSend = async () => {
    const resp = await fetch('/api/meta/ride-status-notify', {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    return resp.json().catch(() => ({}));
  };

  try {
    await attemptSend();
  } catch {
    setTimeout(() => {
      attemptSend().catch((err) => {
        console.warn('[notifyMetaRideStatus] Retry failed:', err?.message || err);
      });
    }, 1200);
  }
}

export function useDriverActions(rideId: string | null) {
  const acceptRide = async (targetRideId: string, driverId: string, driverInfo: DriverInfo, currentLoc: { lat: number, lng: number }, rideSnapshot?: any) => {
    try {
      let capturedRideData: any = rideSnapshot || null;
      await runTransaction(db, async (transaction) => {
        const rideRef = doc(db, 'rides', targetRideId);
        const rideDoc = await transaction.get(rideRef);
        
        if (!rideDoc.exists()) {
          throw new Error('Safari haipo');
        }
        
        const rideData = rideDoc.data();
        if (rideData.status !== 'pending') {
          throw new Error('Ombi hili limechukuliwa na dereva mwingine');
        }
        capturedRideData = rideData;

        transaction.update(rideRef, {
          status: 'accepted' as RideStatus,
          driverId,
          driverInfo,
          driverLocation: currentLoc,
          acceptedAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });

        // Set driver to not receiving new requests
        const driverRef = doc(db, 'drivers', driverId);
        transaction.update(driverRef, {
          receiving: false,
          status: 'busy',
          updatedAt: serverTimestamp()
        });
      });

      notifyMetaRideStatus({
        rideId: targetRideId,
        status: 'accepted',
        driverInfo,
        driverLocation: currentLoc,
        rideData: capturedRideData,
      });
    } catch (error) {
      console.error("Accept ride transaction failed:", error);
      throw error;
    }
  };

  const arrivedAtPickup = async (rideSnapshot?: any) => {
    if (!rideId) return;
    try {
      const rideRef = doc(db, 'rides', rideId);
      let resolvedRide = rideSnapshot || null;
      if (!resolvedRide) {
        const snap = await getDoc(rideRef).catch(() => null);
        if (snap?.exists()) resolvedRide = snap.data();
      }
      await updateDoc(rideRef, {
        status: 'driver_arrived' as RideStatus,
        arrivedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      notifyMetaRideStatus({
        rideId,
        status: 'driver_arrived',
        driverInfo: resolvedRide?.driverInfo,
        driverLocation: resolvedRide?.driverLocation,
        rideData: resolvedRide,
      });
    } catch (error) {
      console.error(error);
      throw error;
    }
  };

  const startTrip = async (rideSnapshot?: any) => {
    if (!rideId) return;
    try {
      const rideRef = doc(db, 'rides', rideId);
      let resolvedRide = rideSnapshot || null;
      if (!resolvedRide) {
        const snap = await getDoc(rideRef).catch(() => null);
        if (snap?.exists()) resolvedRide = snap.data();
      }
      await updateDoc(rideRef, {
        status: 'on_trip' as RideStatus,
        startedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      notifyMetaRideStatus({
        rideId,
        status: 'on_trip',
        driverInfo: resolvedRide?.driverInfo,
        driverLocation: resolvedRide?.driverLocation,
        rideData: resolvedRide,
      });
    } catch (error) {
      console.error(error);
      throw error;
    }
  };

  const completeTrip = async (customerId: string, driverId: string, amount: number, rideSnapshot?: any) => {
    if (!rideId) return;

    try {
      const rideRef = doc(db, 'rides', rideId);
      const rideSnap = await getDoc(rideRef).catch(() => null);
      const resolvedRide = rideSnap?.exists() ? rideSnap.data() : (rideSnapshot || null);
      const rideMethod = resolvedRide?.paymentMethod || 'cash';

      await updateDoc(rideRef, {
        status: 'completed' as RideStatus,
        completedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });

      await addDoc(collection(db, 'payments'), {
        rideId,
        customerId,
        driverId,
        amount,
        method: rideMethod,
        status: rideMethod === 'cash' ? 'cash_collected' : 'pending_confirmation',
        createdAt: serverTimestamp()
      });

      // Set driver back to receiving requests
      await updateDoc(doc(db, 'drivers', driverId), {
        receiving: true,
        status: 'online',
        updatedAt: serverTimestamp()
      });

      notifyMetaRideStatus({
        rideId,
        status: 'completed',
        driverInfo: resolvedRide?.driverInfo,
        driverLocation: resolvedRide?.driverLocation,
        rideData: resolvedRide,
      });
    } catch (error) {
      console.error(error);
      throw error;
    }
  };

  const updateDriverLocation = async (lat: number, lng: number, heading?: number) => {
    if (!rideId) return;
    try {
      await updateDoc(doc(db, 'rides', rideId), {
        driverLocation: { lat, lng, heading, timestamp: new Date().toISOString() },
        updatedAt: serverTimestamp()
      });
    } catch (error) {
      console.error(error);
      throw error;
    }
  };

  return { acceptRide, arrivedAtPickup, startTrip, completeTrip, updateDriverLocation };
}
