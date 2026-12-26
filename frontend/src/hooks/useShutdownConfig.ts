import { useCallback, useEffect, useState } from 'react';
import { apiGet, getErrorMessage } from '../lib/api';
import type { Automation, Meta, Settings, SwarmNode } from '../pages/settings/types';

export interface ShutdownConfig {
  nodes: SwarmNode[];
  automations: Automation[];
  settings: Settings;
  meta: Meta;
}

/** Loads the machines and what Mira does with them during an outage. */
export function useShutdownConfig() {
  const [config, setConfig] = useState<ShutdownConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => Promise.all([
    apiGet<SwarmNode[]>('/api/nodes'), apiGet<Automation[]>('/api/automations'), apiGet<Settings>('/api/settings'), apiGet<Meta>('/api/meta'),
  ]).then(
    ([nodes, automations, settings, meta]) => { setError(null); setConfig({ nodes, automations, settings, meta }); },
    reason => setError(getErrorMessage(reason)),
  ), []);
  useEffect(() => { void reload(); }, [reload]);
  return { config, error, reload };
}
