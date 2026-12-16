// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause

export interface NodeEntry {
  /** host:port, or a full http(s) URL */
  address: string;
  label: string;
  ssl: boolean;
  /** only for a node the user runs themselves */
  trusted: boolean;
  builtin?: boolean;
}

export interface NodeSettings {
  nodes: NodeEntry[];
  selected: string | null;
}

/**
 * Normalises what the user typed into host:port. Accepts "host", "host:port",
 * "http(s)://host[:port]" and bracketed IPv6. Returns null when it cannot be a node address.
 */
export function normalizeNode(input: string, defaultPort: number): { address: string; ssl: boolean } | null {
  let s = input.trim();
  if (!s || /\s/.test(s)) return null;
  let ssl = false;
  const m = /^(https?):\/\//i.exec(s);
  if (m) {
    ssl = m[1].toLowerCase() === 'https';
    s = s.slice(m[0].length);
  }
  s = s.replace(/\/+$/, '');
  if (!s || /[/?#@]/.test(s)) return null;
  let host = s;
  let port = defaultPort;
  const v6 = /^\[([0-9a-fA-F:]+)\](?::(\d{1,5}))?$/.exec(s);
  if (v6) {
    host = `[${v6[1]}]`;
    if (v6[2]) port = Number(v6[2]);
  } else {
    const parts = s.split(':');
    if (parts.length > 2) return null;
    host = parts[0];
    if (parts.length === 2) {
      if (!/^\d{1,5}$/.test(parts[1])) return null;
      port = Number(parts[1]);
    }
    if (!/^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(host)) return null;
  }
  if (port < 1 || port > 65535) return null;
  return { address: `${host.toLowerCase()}:${port}`, ssl };
}

export function isOnion(address: string): boolean {
  return /\.onion(:\d+)?$/.test(address);
}

export function initialNodes(defaults: readonly string[], defaultPort: number): NodeSettings {
  const nodes: NodeEntry[] = [];
  for (const d of defaults) {
    const n = normalizeNode(d, defaultPort);
    if (n && !nodes.some((x) => x.address === n.address))
      nodes.push({ address: n.address, label: 'Veylorah public node', ssl: n.ssl, trusted: false, builtin: true });
  }
  return { nodes, selected: nodes[0]?.address ?? null };
}

export function addNode(s: NodeSettings, entry: NodeEntry): NodeSettings {
  if (s.nodes.some((n) => n.address === entry.address)) return { ...s, selected: entry.address };
  return { nodes: [...s.nodes, entry], selected: entry.address };
}

export function removeNode(s: NodeSettings, address: string): NodeSettings {
  const nodes = s.nodes.filter((n) => n.address !== address);
  return { nodes, selected: s.selected === address ? (nodes[0]?.address ?? null) : s.selected };
}

export function selectedNode(s: NodeSettings): NodeEntry | null {
  return s.nodes.find((n) => n.address === s.selected) ?? null;
}
