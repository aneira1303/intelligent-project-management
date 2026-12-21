import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../services/api';
import { on } from '../services/live';

/** Loads data from the API. Pass null as the URL to wait. Reloads when the named event happens. */
export default function useApi(url, { params, reloadOn } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: Boolean(url) });
  const latest = useRef(0);
  const key = JSON.stringify(params || null);

  const load = useCallback(async () => {
    if (!url) return;
    const request = ++latest.current;
    try {
      const data = await api.get(url, JSON.parse(key) || undefined);
      if (request === latest.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (request === latest.current) setState((s) => ({ ...s, error: errorMessage(error), loading: false }));
    }
  }, [url, key]);

  useEffect(() => {
    setState({ data: null, error: null, loading: Boolean(url) });
    load();
    return () => { latest.current += 1; };
  }, [load, url]);
  useEffect(() => (reloadOn ? on(reloadOn, load) : undefined), [reloadOn, load]);

  const setData = useCallback((update) => setState((s) => ({ ...s, data: typeof update === 'function' ? update(s.data) : update })), []);
  return { ...state, reload: load, setData };
}
