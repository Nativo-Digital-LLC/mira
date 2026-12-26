export interface SwarmNode {
  id: number;
  ups_id: number;
  name: string;
  host: string;
  port: number;
  user: string;
  private_key: string | null;
  password: string | null;
  shutdown_cmd: string;
  ups_cmd: string | null;
  node_order: number;
  enabled: number;
  mac: string | null;
  /** SSH fingerprint, as `ssh-keygen -l` shows it */
  host_key: string | null;
  runs_mira: number;
}

export interface Automation {
  id: number;
  ups_id: number;
  enabled: number;
  action: 'command' | 'shutdown_sequence';
  command: string;
  trigger_type: 'time_since_outage' | 'battery_time_remaining' | 'battery_percentage';
  trigger_value: number;
  node_id: number | null;
  notify: number;
}

export interface Meta {
  inDocker: boolean;
  publicUrlFromEnv: boolean;
  hasPublicUrl: boolean;
}

export type Settings = Record<string, string>;

/** Props shared by the edit dialogs. */
export interface DialogProps {
  onClose: () => void;
  onSaved: () => void;
}
