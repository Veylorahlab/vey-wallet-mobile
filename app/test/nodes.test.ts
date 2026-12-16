import { describe, expect, it } from 'vitest';
import network from '../src/config/network.json';
import { addNode, initialNodes, isOnion, normalizeNode, removeNode, selectedNode } from '../src/lib/nodes';

describe('nodes', () => {
  it('normalises addresses', () => {
    expect(normalizeNode('Node.Example.org', 58081)).toEqual({ address: 'node.example.org:58081', ssl: false });
    expect(normalizeNode('https://node.example.org:443/', 58081)).toEqual({ address: 'node.example.org:443', ssl: true });
    expect(normalizeNode('http://192.0.2.10:58081', 58081)).toEqual({ address: '192.0.2.10:58081', ssl: false });
    expect(normalizeNode('[2001:db8::1]:58081', 58081)).toEqual({ address: '[2001:db8::1]:58081', ssl: false });
    expect(normalizeNode('abcdefexample.onion', 58081)?.address).toBe('abcdefexample.onion:58081');
  });
  it('rejects things that are not node addresses', () => {
    for (const bad of ['', ' ', 'a b', 'host:port', 'host:99999', 'host:0', 'user@host', 'host/path', 'a:b:c', '-host'])
      expect(normalizeNode(bad, 58081), bad).toBeNull();
  });
  it('manages the list', () => {
    let s = initialNodes(['node.example.org'], 58081);
    expect(selectedNode(s)?.builtin).toBe(true);
    s = addNode(s, { address: 'mine.example.org:58081', label: 'Mine', ssl: false, trusted: true });
    expect(s.selected).toBe('mine.example.org:58081');
    s = addNode(s, { address: 'mine.example.org:58081', label: 'dup', ssl: false, trusted: true });
    expect(s.nodes).toHaveLength(2);
    s = removeNode(s, 'mine.example.org:58081');
    expect(s.selected).toBe('node.example.org:58081');
    expect(isOnion('abc.onion:58081')).toBe(true);
    expect(isOnion('node.example.org:58081')).toBe(false);
  });
  it('ships no hardcoded server addresses', () => {
    for (const n of network.defaultNodes as string[]) expect(n).not.toMatch(/^\d+\.\d+\.\d+\.\d+/);
    expect(initialNodes([], 58081)).toEqual({ nodes: [], selected: null });
  });
});
