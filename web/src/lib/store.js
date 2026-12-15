// Tiny localStorage-backed stores: the holder's wallet and each issuer's issuance records.
import { useEffect, useState, useCallback } from "react";

const listeners = new Map();
function emit(key) {
  (listeners.get(key) || []).forEach((fn) => fn());
}

export function read(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}
export function write(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
  emit(key);
}

export function useStored(key, fallback) {
  const [value, setValue] = useState(() => read(key, fallback));
  useEffect(() => {
    const fn = () => setValue(read(key, fallback));
    const arr = listeners.get(key) || [];
    listeners.set(key, [...arr, fn]);
    const onStorage = (e) => e.key === key && fn();
    window.addEventListener("storage", onStorage);
    fn();
    return () => {
      listeners.set(key, (listeners.get(key) || []).filter((f) => f !== fn));
      window.removeEventListener("storage", onStorage);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const set = useCallback((v) => write(key, typeof v === "function" ? v(read(key, fallback)) : v), [key]); // eslint-disable-line
  return [value, set];
}

export const WALLET_KEY = "credseal:wallet";
export function addToWallet(docs) {
  const cur = read(WALLET_KEY, []);
  const ids = new Set(cur.map((d) => d.id));
  const fresh = docs.filter((d) => !ids.has(d.id));
  write(WALLET_KEY, [...cur, ...fresh]);
  return fresh.length;
}

export const issuerRecordsKey = (address) => `credseal:issued:${address?.toLowerCase()}`;
