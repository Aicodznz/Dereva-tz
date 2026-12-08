function sanitizeVehicle(v: any) {
  if (!v || typeof v !== 'object') return undefined;
  return {
    model: v.model || undefined,
    plate: v.plate || undefined,
    color: v.color || undefined,
  };
}

function sanitizeDriverInfo(d: any, rawData: any) {
  if (d && typeof d === 'object') {
    return {
      name: d.name || rawData?.driverName || undefined,
      phone: d.phone || rawData?.driverPhone || undefined,
      photo: d.photo || undefined,
      rating: typeof d.rating === 'number' ? d.rating : Number(rawData?.driverRating || 5.0),
      vehicle: sanitizeVehicle(d.vehicle) || {
        model: rawData?.vehicleModel || undefined,
        plate: rawData?.vehiclePlate || undefined,
        color: rawData?.vehicleColor || undefined,
      },
    };
  }
  if (rawData?.driverName || rawData?.driverPhone || rawData?.vehiclePlate) {
    return {
      name: rawData.driverName || undefined,
      phone: rawData.driverPhone || undefined,
      rating: Number(rawData.driverRating || 5.0),
      vehicle: {
        model: rawData.vehicleModel || undefined,
        plate: rawData.vehiclePlate || undefined,
        color: rawData.vehicleColor || undefined,
      },
    };
  }
  return null;
}

export function sanitizePublicRideDoc(id: string, raw: any, sourceCollection: string) {
  if (!raw || typeof raw !== 'object') return null;

  if (sourceCollection === 'stand_pooling_routes') {
    return {
      id,
      bookingId: raw.bookingId || raw.bookingCode || undefined,
      status:
        raw.status === 'started'
          ? 'on_trip'
          : raw.status === 'completed'
          ? 'completed'
          : raw.status === 'cancelled'
          ? 'cancelled'
          : 'accepted',
      pickup: {
        name: raw.standLocation?.name || 'Stendi',
        lat: raw.standLocation?.lat ?? -6.7924,
        lng: raw.standLocation?.lng ?? 39.2083,
        address: raw.standLocation?.name || 'Stendi',
      },
      destination: {
        name: raw.destination?.name || 'Kituo cha Mwisho',
        lat: raw.destination?.lat ?? -6.7724,
        lng: raw.destination?.lng ?? 39.2383,
        address: raw.destination?.name || 'Kituo cha Mwisho',
      },
      driverId: raw.driverId || null,
      driverName: raw.driverName || undefined,
      driverPhone: raw.driverPhone || undefined,
      driverRating: raw.driverRating || 4.9,
      vehicleModel: raw.vehicleModel || 'Toyota Ist',
      vehiclePlate: raw.vehiclePlate || 'T 256 CUP',
      vehicleType: raw.vehicleType || 'taxi',
      driverInfo: sanitizeDriverInfo(raw.driverInfo, raw),
      driverLocation: raw.driverLocation || null,
      routeCoords: Array.isArray(raw.routeCoords) ? raw.routeCoords : undefined,
      fare: raw.fixedPricePerSeat || raw.fare || 1500,
      serviceType: 'stendi',
      viewers: raw.viewers || undefined,
      createdAt: raw.createdAt || undefined,
      sourceCollection,
    };
  }

  return {
    id,
    bookingId: raw.bookingId || raw.bookingCode || undefined,
    bookingCode: raw.bookingCode || raw.bookingId || undefined,
    status: raw.status || 'pending',
    pickup: raw.pickup || (raw.pickupAddress ? { address: raw.pickupAddress } : undefined),
    destination: raw.destination || (raw.destinationAddress ? { address: raw.destinationAddress } : undefined),
    pickupAddress: raw.pickupAddress || raw.pickup?.address || raw.pickup?.name || undefined,
    destinationAddress: raw.destinationAddress || raw.destination?.address || raw.destination?.name || undefined,
    vehicleType: raw.vehicleType || 'car',
    fare: Number(raw.fare ?? raw.totalAmount ?? raw.total ?? 0),
    originalFare: raw.originalFare ? Number(raw.originalFare) : undefined,
    distance: typeof raw.distance === 'number' ? raw.distance : undefined,
    duration: typeof raw.duration === 'number' ? raw.duration : undefined,
    paymentMethodLabel: raw.paymentMethodLabel || undefined,
    routeCoords: Array.isArray(raw.routeCoords) ? raw.routeCoords : undefined,
    driverId: raw.driverId || null,
    driverInfo: sanitizeDriverInfo(raw.driverInfo, raw),
    driverLocation: raw.driverLocation || null,
    preferredDriverName: raw.preferredDriverName || undefined,
    preferredDriverPhone: raw.preferredDriverPhone || undefined,
    preferredDriverPlate: raw.preferredDriverPlate || undefined,
    scheduledForLabel: raw.scheduledForLabel || undefined,
    expiresAt: raw.expiresAt || undefined,
    viewers: raw.viewers || undefined,
    createdAt: raw.createdAt || undefined,
    sourceCollection,
  };
}

function matchesCodeCandidate(docId: string, data: any, normalizedUpper: string): boolean {
  if (!normalizedUpper) return false;
  const compactTarget = normalizedUpper.replace(/[^A-Z0-9]/g, '');
  const fields = [
    docId,
    data?.bookingId,
    data?.bookingCode,
    data?.bookingRef,
    data?.code,
    docId.slice(-6),
  ];
  for (const f of fields) {
    if (!f) continue;
    const up = String(f).trim().replace(/^#/, '').toUpperCase();
    if (up === normalizedUpper) return true;
    const compact = up.replace(/[^A-Z0-9]/g, '');
    if (compactTarget.length >= 4 && compact === compactTarget) return true;
  }
  return false;
}

export async function lookupPublicRideByIdOrCode(
  dbAdmin: any,
  rideOrCode: string
): Promise<{ found: boolean; ride: any | null }> {
  const raw = String(rideOrCode || '').trim().replace(/^#/, '');
  if (!dbAdmin || !raw) {
    return { found: false, ride: null };
  }

  const normalizedUpper = raw.toUpperCase();
  const collections = ['rides', 'taxi_rides', 'stand_pooling_routes'] as const;

  // 1. Direct document ID lookup across primary collections
  for (const col of collections) {
    try {
      const snap = await dbAdmin.collection(col).doc(raw).get();
      if (snap?.exists) {
        return {
          found: true,
          ride: sanitizePublicRideDoc(snap.id, snap.data(), col),
        };
      }
    } catch {
      // continue to next lookup strategy
    }
  }

  // 2. Indexed field lookup by bookingId / bookingCode (with & without # prefix)
  const codeVariants = Array.from(new Set([normalizedUpper, raw, `#${normalizedUpper}`]));
  const queryCols = ['rides', 'taxi_rides'] as const;
  for (const col of queryCols) {
    for (const field of ['bookingId', 'bookingCode']) {
      for (const variant of codeVariants) {
        try {
          const snap = await dbAdmin.collection(col).where(field, '==', variant).limit(3).get();
          if (snap?.docs?.length > 0) {
            const first = snap.docs[0];
            return {
              found: true,
              ride: sanitizePublicRideDoc(first.id, first.data(), col),
            };
          }
        } catch {
          // continue
        }
      }
    }
  }

  // 3. Bounded recent scan across rides/taxi_rides/stand_pooling_routes for suffix/case-insensitive match
  for (const col of ['rides', 'taxi_rides', 'stand_pooling_routes'] as const) {
    try {
      const snap = await dbAdmin.collection(col).limit(120).get();
      for (const d of snap?.docs || []) {
        const data = d.data() || {};
        if (matchesCodeCandidate(d.id, data, normalizedUpper)) {
          return {
            found: true,
            ride: sanitizePublicRideDoc(d.id, data, col),
          };
        }
      }
    } catch {
      // ignore scan error
    }
  }

  return { found: false, ride: null };
}

export async function pingPublicRideViewer(
  dbAdmin: any,
  rideOrCode: string,
  viewerId: string,
  remove = false
): Promise<boolean> {
  const raw = String(rideOrCode || '').trim();
  const cleanViewer = String(viewerId || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48);
  if (!dbAdmin || !raw || !cleanViewer) return false;

  const lookup = await lookupPublicRideByIdOrCode(dbAdmin, raw);
  if (!lookup.found || !lookup.ride?.id) return false;
  const col = lookup.ride.sourceCollection || 'rides';
  if (col !== 'rides' && col !== 'taxi_rides') return false;

  try {
    const ref = dbAdmin.collection(col).doc(lookup.ride.id);
    const snap = await ref.get();
    if (!snap?.exists) return false;
    const prevViewers = { ...(snap.data()?.viewers || {}) };
    if (remove) {
      delete prevViewers[cleanViewer];
    } else {
      prevViewers[cleanViewer] = {
        lastActive: Date.now(),
        name: 'Mshiriki wa Safari',
      };
    }
    await ref.update({ viewers: prevViewers });
    return true;
  } catch {
    return false;
  }
}
