import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  validateProductInput,
  computeStockProducts,
  isLowStock,
  createProduct,
} from '../src/services/products.js';

describe('Étape 3 — Produits', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('valide les champs obligatoires et les valeurs numériques d’un produit', () => {
    expect(() => validateProductInput({ nom: '   ', prix_unitaire: 10 })).toThrow('nom');
    expect(() => validateProductInput({ nom: 'Café', prix_unitaire: -5 })).toThrow('prix');
    expect(() => validateProductInput({ nom: 'Café', prix_unitaire: 4.5, seuil_alerte: -1 })).toThrow('seuil');

    const clean = validateProductInput({
      nom: '  Café Arabica  ',
      categorie: 'Boissons',
      prix_unitaire: 12.345,
      unite: 'kg',
      seuil_alerte: 3,
    });
    expect(clean).toEqual({
      nom: 'Café Arabica',
      categorie: 'Boissons',
      unite: 'kg',
      prix_unitaire: 12.35,
      seuil_alerte: 3,
    });
  });

  it('calcule correctement la quantité restante, valeur en stock et alerte', () => {
    const produits = [
      { id: 'p1', nom: 'Savon', categorie: 'Hygiène', prix_unitaire: 2.5, unite: 'pièce', seuil_alerte: 5 },
      { id: 'p2', nom: 'Huile', categorie: 'Alimentation', prix_unitaire: 10, unite: 'litre', seuil_alerte: 2 },
    ];
    const mouvements = [
      { produit_id: 'p1', type: 'entree', quantite: 10 },
      { produit_id: 'p1', type: 'sortie', quantite: 6 },
      { produit_id: 'p2', type: 'entree', quantite: 8 },
      { produit_id: 'p2', type: 'sortie', quantite: 2 },
    ];

    const stock = computeStockProducts(produits, mouvements);
    expect(stock[0].quantite_restante).toBe(4);
    expect(stock[0].valeur_stock).toBe(10);
    expect(isLowStock(stock[0])).toBe(true);

    expect(stock[1].quantite_restante).toBe(6);
    expect(stock[1].valeur_stock).toBe(60);
    expect(isLowStock(stock[1])).toBe(false);
  });

  it('met en file d’attente un produit créé hors ligne', async () => {
    const failingClient = {
      from: () => ({
        insert: () => ({
          select: () => ({
            single: vi.fn().mockRejectedValue(new Error('Failed to fetch')),
          }),
        }),
      }),
    };

    const res = await createProduct(failingClient, 'user-1', {
      nom: 'Riz Basmati',
      categorie: 'Alimentation',
      prix_unitaire: 3.2,
      unite: 'kg',
      seuil_alerte: 5,
    });

    expect(res.queued).toBe(true);
    expect(res.record.nom).toBe('Riz Basmati');
  });
});
