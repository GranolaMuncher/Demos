import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { makeStaticAssets, resolvePath, contentType } from '../worker/static.js';
import { collectFiles, assetsModuleSource } from '../scripts/embed-assets.mjs';

const FILES = {
  'index.html': '<!doctype html><title>office</title>',
  'admin/index.html': '<!doctype html><title>admin</title>',
  'admin/admin.js': 'export const x = 1;',
  'ui.css': 'body{}',
};
const assets = makeStaticAssets(FILES);
const get = (p, init) => assets.fetch(new Request(`https://hire.nick.day${p}`, init));

describe('resolvePath', () => {
  it('maps the root, folders and files', () => {
    expect(resolvePath(FILES, '/')).toBe('index.html');
    expect(resolvePath(FILES, '/admin')).toBe('admin/index.html');
    expect(resolvePath(FILES, '/admin/')).toBe('admin/index.html');
    expect(resolvePath(FILES, '/admin/admin.js')).toBe('admin/admin.js');
  });
  it('refuses traversal, config files and unknown paths', () => {
    expect(resolvePath(FILES, '/../secret')).toBeNull();
    expect(resolvePath(FILES, '/admin/%2e%2e/index.html')).toBeNull();
    expect(resolvePath({ ...FILES, _headers: 'x' }, '/_headers')).toBeNull();
    expect(resolvePath(FILES, '/nope.js')).toBeNull();
    expect(resolvePath(FILES, '/%E0%A4%A')).toBeNull();
    expect(resolvePath(FILES, '/constructor')).toBeNull();
  });
});

describe('makeStaticAssets', () => {
  it('serves files with the right content type', async () => {
    const r = await get('/');
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toMatch(/^text\/html/);
    expect(await r.text()).toContain('office');
    expect((await get('/admin/admin.js')).headers.get('content-type')).toMatch(/^text\/javascript/);
    expect((await get('/ui.css')).headers.get('content-type')).toMatch(/^text\/css/);
    expect(contentType('x.unknown')).toBe('application/octet-stream');
  });
  it('serves base64-bundled binary files as bytes', async () => {
    const png = makeStaticAssets({ 'og.png': { b64: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 255]).toString('base64') } });
    const r = await png.fetch(new Request('https://hire.nick.day/og.png'));
    expect(r.headers.get('content-type')).toBe('image/png');
    expect([...new Uint8Array(await r.arrayBuffer())]).toEqual([0x89, 0x50, 0x4e, 0x47, 0, 255]);
  });
  it('404s unknown paths and 405s writes', async () => {
    expect((await get('/missing.js')).status).toBe(404);
    expect((await get('/', { method: 'POST' })).status).toBe(405);
  });
  it('answers HEAD without a body and revalidates with ETag', async () => {
    const head = await get('/ui.css', { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    const etag = head.headers.get('etag');
    expect(etag).toBeTruthy();
    expect((await get('/ui.css', { headers: { 'If-None-Match': etag } })).status).toBe(304);
  });
});

describe('embed-assets', () => {
  it('bundles every public/ file except _headers, as an importable module', async () => {
    const files = collectFiles(path.resolve('public'));
    expect(Object.keys(files)).toContain('index.html');
    expect(Object.keys(files)).toContain('admin/index.html');
    expect(Object.keys(files)).toContain('world/props.js');
    expect(Object.keys(files).some((k) => k.startsWith('_'))).toBe(false);
    expect(typeof files['og-v2.png'].b64).toBe('string');
    expect(Buffer.from(files['og-v2.png'].b64, 'base64').subarray(1, 4).toString()).toBe('PNG');
    const src = assetsModuleSource(files);
    const mod = await import(`data:text/javascript;base64,${Buffer.from(src).toString('base64')}`);
    expect(mod.FILES['index.html']).toBe(files['index.html']);
  });
});
