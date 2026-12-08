import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  validateMovementInput,
  filterMovements,
  createMovement,
} from '../src/services/movements.js';

describe('Étape 4 — Mouvements & Historique', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('empêche une sortie supérieure à la quantité disponible', () => {
    expect(() =>
      validateMovementInput(
        {
          produit_id: 'p1',
          type: 'sortie',
          quantite: 8,
          prix_unitaire: 5,
          date_mouvement: '2026-12-01',
        },
        5
      )
    ).toThrow('Sortie impossible');

    const valid = validateMovementInput(
      {
        produit_id: 'p1',
        type: 'sortie',
        quantite: 5,
        prix_unitaire: 5,
        date_mouvement: '2026-12-01',
      },
      5
    );
    expect(valid.quantite).toBe(5);
    expect(valid.type).toBe('sortie');
  });

  it('rejette les quantités nulles ou négatives', () => {
    expect(() =>
      validateMovementInput({ produit_id: 'p1', type: 'entree', quantite: 0, prix_unitaire: 1 }, 0)
    ).toThrow('strictement supérieure à 0');
  });

  it('filtre l’historique par produit, type et période', () => {
    const movements = [
      { id: '1', produit_id: 'p1', type: 'entree', date_mouvement: '2026-10-15T10:00:00Z' },
      { id: '2', produit_id: 'p1', type: 'sortie', date_mouvement: '2026-12-02T10:00:00Z' },
      { id: '3', produit_id: 'p2', type: 'entree', date_mouvement: '2026-12-05T10:00:00Z' },
    ];

    expect(filterMovements(movements, { produitId: 'p1' })).toHaveLength(2);
    expect(filterMovements(movements, { type: 'entree' })).toHaveLength(2);
    expect(
      filterMovements(movements, {
        produitId: 'p1',
        type: 'sortie',
        startDate: '2026-12-01',
        endDate: '2026-12-31',
      })
    ).toHaveLength(1);
  });

  it('enregistre un mouvement en ligne via Supabase', async () => {
    const single = vi.fn().mockResolvedValue({
      data: { id: 'm1', produit_id: 'p1', type: 'entree', quantite: 10 },
      error: null,
    });
    const client = {
      from: () => ({
        insert: () => ({
          select: () => ({ single }),
        }),
      }),
    };

    const res = await createMovement(
      client,
      'user-1',
      {
        produit_id: 'p1',
        type: 'entree',
        quantite: 10,
        prix_unitaire: 12,
        date_mouvement: '2026-12-08',
      },
      0
    );

    expect(res.queued).toBe(false);
    expect(res.record.id).toBe('m1');
  });
});
