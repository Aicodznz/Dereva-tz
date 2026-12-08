export function formatLocationText(loc: unknown, fallback = ''): string {
  if (typeof loc === 'string') {
    const trimmed = loc.trim();
    return trimmed || fallback;
  }
  if (loc && typeof loc === 'object') {
    const obj = loc as Record<string, unknown>;
    const textCandidate = [obj.address, obj.name, obj.label, obj.city, obj.region].find(
      (v) => typeof v === 'string' && v.trim().length > 0
    );
    if (typeof textCandidate === 'string') {
      return textCandidate.trim();
    }
    const lat = Number(obj.lat ?? obj.latitude);
    const lng = Number(obj.lng ?? obj.lon ?? obj.longitude);
    if (Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)) {
      return fallback || `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    }
  }
  return fallback;
}
