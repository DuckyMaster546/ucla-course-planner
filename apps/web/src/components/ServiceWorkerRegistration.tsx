"use client";

import { useEffect } from "react";

/**
 * Registers the hand-rolled service worker (public/sw.js) so the planner
 * is installable and works offline after first load. Production only —
 * a service worker in dev would serve stale bundles.
 */
export default function ServiceWorkerRegistration() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    const register = () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
        /* offline support is a progressive enhancement; never break the app */
      });
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }, []);
  return null;
}
