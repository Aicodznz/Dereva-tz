# Papo Hapo Engineering Rules

Practical engineering guidelines distilled from classic software engineering books (*Clean Code*, *A Philosophy of Software Design*, *Refactoring*, *Clean Architecture*, *Designing Data-Intensive Applications*, *Release It!*, and *The Pragmatic Programmer*), tailored for this repository.

## 1. Deep, Cohesive Modules
- Keep React components focused on orchestration and UI rendering.
- Extract pure domain rules, formatting, persistence adapters, and large static tables into focused helper modules (e.g. `src/lib/`, `src/utils/`, or feature subfolders like `src/components/maya/`).
- Avoid adding more logic to oversized files (`VendorDashboard.tsx`, `TaxiBooking.tsx`, `AdminDashboard.tsx`, `MayaAIChat.tsx`). Extract cohesive pieces whenever making substantial edits.

## 2. Clean Naming & Single Source of Truth
- Name helpers and flags after business intent (e.g. `shouldShowVendorInDiscovery`, `computeOrderCommission`, `resolveAIRole`).
- Never duplicate mode rules (`Single Vendor`, `Hybrid`, `Multi-Vendor`), fee calculations, or service-hiding logic across Web and WhatsApp bot handlers—import the shared helpers.

## 3. Safe Refactoring
- Separate structural refactoring from behavioral changes when possible.
- Preserve existing public props, routes, storage keys, and API contracts while moving internals.
- Run `npm run lint` (`tsc --noEmit`) and a full production build after every refactoring pass.

## 4. Resilience & Data Integrity
- Guard `localStorage` and `JSON.parse` calls with safe fallbacks so corrupted client state never crashes the UI.
- Treat payments, wallet balances, commissions, and orders as critical paths: validate inputs server-side, keep calculations deterministic, and preserve idempotency guards.
- Clean up timers, event listeners, `requestAnimationFrame` handles, and Firestore subscriptions in `useEffect` return callbacks.

## 5. Motion, Accessibility & Mobile UX
- Respect `prefers-reduced-motion` for all animated elements.
- Animate compositor-only properties (`transform`, `opacity`) and keep interactive mobile targets comfortable to tap.
- Keep user-facing Kiswahili copy concise, natural, and consistent across Web and WhatsApp.

## 6. Security Baseline
- Never hardcode secrets or private API keys in client code; route sensitive calls through server endpoints.
- Enforce role and authentication checks before exposing Driver, Vendor, Wakala, Merchant POS, or Admin flows.
