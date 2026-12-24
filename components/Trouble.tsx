"use client";

import { CloudAlert, Loader2, WifiOff } from "lucide-react";
import { useEffect, useRef, useSyncExternalStore, useTransition } from "react";

const subscribe = (changed: () => void) => {
  addEventListener("online", changed);
  addEventListener("offline", changed);
  return () => {
    removeEventListener("online", changed);
    removeEventListener("offline", changed);
  };
};

/** In place of a page that couldn't be shown: no connection, or a problem on the server. Tries again by itself once there's a connection. */
export function Trouble({ retry }: { retry: () => void }) {
  const online = useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
  const [trying, start] = useTransition();
  const again = useRef(retry);
  useEffect(() => {
    again.current = retry;
  });
  const was = useRef(online);
  useEffect(() => {
    if (online && !was.current) start(() => again.current());
    was.current = online;
  }, [online]);
  const Icon = online ? CloudAlert : WifiOff;
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center gap-4 px-6 pt-[calc(env(safe-area-inset-top)+6rem)] text-center">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-surface-2 text-ink-2">
        <Icon size={26} aria-hidden />
      </span>
      <h1 className="text-title">{online ? "That didn’t load" : "No connection"}</h1>
      <p className="text-ink-2" role="status">
        {online ? "Something went wrong getting this page. Try again in a moment." : "This page comes back by itself once you’re online. You can still add a receipt: it waits on this phone until then."}
      </p>
      <button type="button" className="btn-primary mt-2 h-auto min-h-12 w-full py-2" disabled={trying} onClick={() => start(() => retry())}>
        {trying && <Loader2 size={17} className="animate-spin" aria-hidden />} Try again
      </button>
      {/* A whole page load, not a <Link>: with no connection, the service worker has this page's last copy. */}
      <button
        type="button"
        className="btn-secondary h-auto min-h-12 w-full py-2"
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- see above
        onClick={() => location.assign("/scan")}
      >
        Add a receipt
      </button>
    </div>
  );
}
