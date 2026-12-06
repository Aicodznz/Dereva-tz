import { auth } from '../firebase';

async function callServerAiProxy(payload: {
  mode: 'insights' | 'nearby';
  query?: string;
  location?: string;
  serviceType?: string;
}): Promise<string> {
  const idToken = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
  const response = await fetch('/api/ai/proxy', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(`AI proxy request failed (${response.status})`);
  }

  const data = await response.json().catch(() => ({}));
  return String(data?.text || '');
}

export async function getMarketplaceInsights(query: string) {
  try {
    const text = await callServerAiProxy({
      mode: 'insights',
      query,
    });
    return text || "I couldn't fetch real-time data at the moment.";
  } catch (error) {
    console.error('Gemini Search error:', error);
    return "I couldn't fetch real-time data at the moment.";
  }
}

export async function getNearbyServiceInfo(location: string, serviceType: string) {
  try {
    const text = await callServerAiProxy({
      mode: 'nearby',
      location,
      serviceType,
    });
    return text || "I couldn't find local map data at the moment.";
  } catch (error) {
    console.error('Gemini Maps error:', error);
    return "I couldn't find local map data at the moment.";
  }
}
