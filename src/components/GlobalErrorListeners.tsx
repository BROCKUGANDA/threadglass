import React, { useEffect, useRef, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { toFriendlyError } from '../lib/errors';

/**
 * Captures unhandled browser errors and rejected promises, maps them to
 * customer-friendly copy, and surfaces an offline banner. Mounted once inside
 * the workspace provider.
 */
export const GlobalErrorListeners: React.FC = () => {
  const { showToast } = useWorkspace();
  const [offline, setOffline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine === false : false,
  );
  const lastToastRef = useRef<{ message: string; at: number }>({ message: '', at: 0 });

  useEffect(() => {
    const notify = (error: unknown) => {
      const friendly = toFriendlyError(error);
      const now = Date.now();
      // Deduplicate noisy repeated rejections within 4 seconds.
      if (
        lastToastRef.current.message === friendly.message &&
        now - lastToastRef.current.at < 4000
      ) {
        return;
      }
      lastToastRef.current = { message: friendly.message, at: now };
      showToast('error', friendly.message);
    };

    const onError = (event: ErrorEvent) => {
      if (!event.error) return;
      console.error('[tg-global-error]', event.error);
      notify(event.error);
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      if (event.reason && (event.reason as { name?: string }).name === 'AbortError') return;
      console.error('[tg-unhandled-rejection]', event.reason);
      notify(event.reason);
    };
    const onOffline = () => {
      setOffline(true);
      showToast('info', 'You are offline. Changes stay on this device until the connection returns.');
    };
    const onOnline = () => {
      setOffline(false);
      showToast('success', 'Connection restored.');
    };

    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [showToast]);

  if (!offline) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[65] inline-flex items-center gap-2 rounded-full border border-[#E8BF73]/40 bg-[#11191B] px-4 py-2 text-xs text-[#E8BF73] shadow-2xl"
    >
      <WifiOff className="w-3.5 h-3.5" />
      Offline — local changes are kept on this device
    </div>
  );
};
