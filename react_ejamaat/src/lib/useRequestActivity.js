import { useEffect, useRef, useState } from 'react';
import { apiFetch } from './apiClient';

const activityEvent = 'request-inbox-changed';

export function useRequestActivity(enabled) {
  const [counts, setCounts] = useState(null);
  useEffect(() => {
    if (!enabled) {
      setCounts(null);
      return undefined;
    }
    let active = true;
    const accept = state => {
      if (!active || !state) return;
      setCounts(state.counts);
      window.dispatchEvent(new CustomEvent(activityEvent, { detail: state.changed }));
    };
    if (window.requestActivity) {
      let receivedEvent = false;
      const unsubscribe = window.requestActivity.onChange(state => {
        receivedEvent = true;
        accept(state);
      });
      window.requestActivity.status().then(state => { if (!receivedEvent) accept(state); }).catch(() => {});
      return () => { active = false; unsubscribe(); };
    }

    let timer;
    let previous = {};
    const controller = new AbortController();
    const check = async () => {
      try {
        const response = await apiFetch('/user/update-requests/activity', { signal: controller.signal, cache: 'no-store' });
        const data = response.ok ? await response.json() : null;
        if (data?.success && active) {
          const snapshot = data.activity;
          const keys = Object.keys(snapshot);
          const changed = keys.filter(key => JSON.stringify(previous[key]) !== JSON.stringify(snapshot[key]));
          previous = snapshot;
          if (changed.length) accept({ counts: Object.fromEntries(keys.map(key => [key, snapshot[key].pendingIds.length])), changed });
        }
      } catch {
        // Keep the last received badge counts until the server is reachable again.
      } finally {
        if (active) timer = setTimeout(check, 5000);
      }
    };
    check();
    return () => { active = false; controller.abort(); clearTimeout(timer); };
  }, [enabled]);
  return enabled ? counts : null;
}

export function useInboxActivity(refresh, decisionInFlight, processing, module) {
  const pending = useRef(new Set());
  useEffect(() => {
    const flush = () => {
      if (processing || decisionInFlight.current || !pending.current.size) return;
      const changed = [...pending.current];
      pending.current.clear();
      refresh(changed);
    };
    const receive = event => {
      for (const source of event.detail) {
        if (!module || module === source) pending.current.add(source);
      }
      flush();
    };
    window.addEventListener(activityEvent, receive);
    flush();
    return () => window.removeEventListener(activityEvent, receive);
  }, [refresh, decisionInFlight, processing, module]);
}
