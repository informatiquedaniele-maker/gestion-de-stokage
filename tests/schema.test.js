import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Étape 1 — Script SQL Supabase', () => {
  const sqlPath = path.resolve(process.cwd(), 'supabase', 'schema.sql');
  const sql = fs.readFileSync(sqlPath, 'utf-8');

  it('définit les tables produits et mouvements avec les colonnes requises', () => {
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.produits/i);
    for (const col of ['id', 'user_id', 'nom', 'categorie', 'prix_unitaire', 'unite', 'seuil_alerte', 'date_creation']) {
      expect(sql).toContain(col);
    }

    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.mouvements/i);
    for (const col of ['id', 'user_id', 'produit_id', 'type', 'quantite', 'prix_unitaire', 'date_mouvement', 'note']) {
      expect(sql).toContain(col);
    }
  });

  it('active Row Level Security sur les deux tables avec les politiques user_id', () => {
    expect(sql).toContain('ALTER TABLE public.produits ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('ALTER TABLE public.mouvements ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('auth.uid() = user_id');
  });

  it('crée une vue et une fonction de calcul de quantité restante', () => {
    expect(sql).toMatch(/CREATE OR REPLACE VIEW public\.stock_produits/i);
    expect(sql).toContain('quantite_restante');
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.get_quantite_restante/i);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.verifier_stock_avant_mouvement/i);
  });
});
