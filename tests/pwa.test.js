import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Étape 7 — Configuration PWA', () => {
  it('fournit un manifest.webmanifest valide avec icônes 192 et 512 et mode standalone', () => {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'public', 'manifest.webmanifest'), 'utf-8');
    const manifest = JSON.parse(raw);

    expect(manifest.display).toBe('standalone');
    expect(manifest.lang).toBe('fr');
    expect(manifest.theme_color).toBeTruthy();
    const sizes = manifest.icons.map((i) => i.sizes);
    expect(sizes).toContain('192x192');
    expect(sizes).toContain('512x512');

    expect(fs.existsSync(path.resolve(process.cwd(), 'public', 'icons', 'icon-192.png'))).toBe(true);
    expect(fs.existsSync(path.resolve(process.cwd(), 'public', 'icons', 'icon-512.png'))).toBe(true);
  });

  it('fournit un service worker qui gère le cache et la navigation hors ligne', () => {
    const sw = fs.readFileSync(path.resolve(process.cwd(), 'public', 'sw.js'), 'utf-8');
    expect(sw).toContain('caches.open');
    expect(sw).toContain("request.mode === 'navigate'");
    expect(sw).toContain('supabase.co');
  });
});
