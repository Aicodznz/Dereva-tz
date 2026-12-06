import { auth } from '../firebase';

export async function getAuthHeaders(
  extraHeaders: Record<string, string> = {},
  includeJsonContentType = true
): Promise<Record<string, string>> {
  let token = '';
  try {
    if (auth.currentUser) {
      token = await auth.currentUser.getIdToken();
    }
  } catch {
    token = '';
  }

  return {
    ...(includeJsonContentType ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extraHeaders,
  };
}
