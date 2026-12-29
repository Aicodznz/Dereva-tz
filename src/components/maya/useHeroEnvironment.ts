import { useEffect, useState } from 'react';

export interface HeroEnvironmentState {
  isPageHidden: boolean;
  isScrolling: boolean;
  isKeyboardOpen: boolean;
  isOverlayOpen: boolean;
}

function isElementVisiblyCoveringViewport(el: Element): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.closest('[data-maya-fab="true"]') || el.closest('[data-maya-drawer="true"]')) {
    return false;
  }
  const style = window.getComputedStyle(el);
  if (
    style.display === 'none' ||
    style.visibility === 'hidden' ||
    style.opacity === '0' ||
    style.pointerEvents === 'none'
  ) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width >= 160 && rect.height >= 120;
}

function detectOpenOverlay(): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;
  if (document.body.classList.contains('whatsapp-ai-modal-open')) return true;

  // Explicit ARIA dialogs / modals anywhere in DOM
  const dialogs = document.querySelectorAll('[role="dialog"], [aria-modal="true"]');
  for (let i = 0; i < dialogs.length; i++) {
    if (isElementVisiblyCoveringViewport(dialogs[i])) return true;
  }

  // Portaled full-screen backdrops / bottom sheets (e.g., Profile modals at z-[300])
  const bodyChildren = document.body.children;
  const minW = window.innerWidth * 0.72;
  const minH = window.innerHeight * 0.45;
  for (let i = 0; i < bodyChildren.length; i++) {
    const child = bodyChildren[i];
    if (!(child instanceof HTMLElement)) continue;
    if (
      child.id === 'root' ||
      child.dataset.mayaFab === 'true' ||
      child.dataset.mayaDrawer === 'true' ||
      child.hasAttribute('data-sonner-toaster')
    ) {
      continue;
    }
    const style = window.getComputedStyle(child);
    if (style.position !== 'fixed' && style.position !== 'absolute') continue;
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.opacity === '0' ||
      style.pointerEvents === 'none'
    ) {
      continue;
    }
    const zIndex = Number.parseInt(style.zIndex || '0', 10);
    if (!Number.isFinite(zIndex) || zIndex < 200) continue;
    const rect = child.getBoundingClientRect();
    if (rect.width >= minW && rect.height >= minH) return true;
  }

  return false;
}

/**
 * Tracks page visibility, active scrolling, mobile virtual keyboard, and open
 * modal/bottom-sheet overlays so Papo Hero can pause idle animations and
 * auto-hide cleanly without blocking user content.
 */
export function useHeroEnvironment(): HeroEnvironmentState {
  const [isPageHidden, setIsPageHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.hidden : false
  );
  const [isScrolling, setIsScrolling] = useState(false);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  const [isOverlayOpen, setIsOverlayOpen] = useState(false);

  // Page visibility (pause pose cycling & animations when tab/app is backgrounded)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibility = () => setIsPageHidden(document.hidden);
    handleVisibility();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  // Scroll activity (pause idle bubble & pose transitions while actively scrolling)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let scrollTimer: ReturnType<typeof setTimeout> | null = null;

    const handleScroll = () => {
      setIsScrolling(true);
      if (scrollTimer) clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        setIsScrolling(false);
      }, 450);
    };

    window.addEventListener('scroll', handleScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener('scroll', handleScroll, { capture: true } as EventListenerOptions);
      if (scrollTimer) clearTimeout(scrollTimer);
    };
  }, []);

  // Mobile virtual keyboard detection via visualViewport
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const vv = window.visualViewport;
    if (!vv) return;

    const updateKeyboard = () => {
      const activeTag = document.activeElement?.tagName?.toLowerCase();
      const isTextFocused =
        activeTag === 'input' ||
        activeTag === 'textarea' ||
        (document.activeElement as HTMLElement | null)?.isContentEditable === true;
      const heightDiff = window.innerHeight - vv.height;
      setIsKeyboardOpen(heightDiff > 150 && (isTextFocused || heightDiff > 200));
    };

    updateKeyboard();
    vv.addEventListener('resize', updateKeyboard);
    window.addEventListener('focusin', updateKeyboard);
    window.addEventListener('focusout', updateKeyboard);
    return () => {
      vv.removeEventListener('resize', updateKeyboard);
      window.removeEventListener('focusin', updateKeyboard);
      window.removeEventListener('focusout', updateKeyboard);
    };
  }, []);

  // Modal / bottom-sheet overlay detection (debounced via rAF to avoid thrashing)
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    let rafId = 0;

    const scheduleCheck = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        setIsOverlayOpen(detectOpenOverlay());
      });
    };

    scheduleCheck();
    const observer = new MutationObserver(scheduleCheck);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'aria-hidden', 'aria-modal', 'role'],
    });

    return () => {
      observer.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  return { isPageHidden, isScrolling, isKeyboardOpen, isOverlayOpen };
}
