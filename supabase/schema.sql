-- ============================================================================
-- SCRIPT SQL SUPABASE - APPLICATION DE GESTION DE STOCK (PWA)
-- À exécuter dans : Supabase Dashboard > SQL Editor > New query
-- ============================================================================

-- Extension pour générer des UUID aléatoires (déjà active sur Supabase)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. TABLE : produits
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.produits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  nom text NOT NULL CHECK (char_length(trim(nom)) > 0),
  categorie text NOT NULL DEFAULT 'Autre',
  prix_unitaire numeric(12, 2) NOT NULL DEFAULT 0 CHECK (prix_unitaire >= 0),
  unite text NOT NULL DEFAULT 'pièce',
  seuil_alerte numeric(12, 2) NOT NULL DEFAULT 0 CHECK (seuil_alerte >= 0),
  date_creation timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_produits_user_id ON public.produits(user_id);
CREATE INDEX IF NOT EXISTS idx_produits_categorie ON public.produits(user_id, categorie);

-- ----------------------------------------------------------------------------
-- 2. TABLE : mouvements
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mouvements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  produit_id uuid NOT NULL REFERENCES public.produits(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('entree', 'sortie')),
  quantite numeric(12, 2) NOT NULL CHECK (quantite > 0),
  prix_unitaire numeric(12, 2) NOT NULL DEFAULT 0 CHECK (prix_unitaire >= 0),
  date_mouvement timestamptz NOT NULL DEFAULT now(),
  note text NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_mouvements_user_id ON public.mouvements(user_id);
CREATE INDEX IF NOT EXISTS idx_mouvements_produit_id ON public.mouvements(produit_id);
CREATE INDEX IF NOT EXISTS idx_mouvements_date ON public.mouvements(user_id, date_mouvement DESC);

-- ----------------------------------------------------------------------------
-- 3. SÉCURITÉ AU NIVEAU DES LIGNES (Row Level Security)
-- ----------------------------------------------------------------------------
ALTER TABLE public.produits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mouvements ENABLE ROW LEVEL SECURITY;

-- Politiques pour la table produits
DROP POLICY IF EXISTS "produits_select_own" ON public.produits;
CREATE POLICY "produits_select_own"
  ON public.produits FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "produits_insert_own" ON public.produits;
CREATE POLICY "produits_insert_own"
  ON public.produits FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "produits_update_own" ON public.produits;
CREATE POLICY "produits_update_own"
  ON public.produits FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "produits_delete_own" ON public.produits;
CREATE POLICY "produits_delete_own"
  ON public.produits FOR DELETE
  USING (auth.uid() = user_id);

-- Politiques pour la table mouvements
DROP POLICY IF EXISTS "mouvements_select_own" ON public.mouvements;
CREATE POLICY "mouvements_select_own"
  ON public.mouvements FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "mouvements_insert_own" ON public.mouvements;
CREATE POLICY "mouvements_insert_own"
  ON public.mouvements FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.produits p
      WHERE p.id = produit_id AND p.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "mouvements_update_own" ON public.mouvements;
CREATE POLICY "mouvements_update_own"
  ON public.mouvements FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.produits p
      WHERE p.id = produit_id AND p.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "mouvements_delete_own" ON public.mouvements;
CREATE POLICY "mouvements_delete_own"
  ON public.mouvements FOR DELETE
  USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 4. VUE & FONCTION : Calcul de la quantité restante par produit
-- ----------------------------------------------------------------------------
-- Vue sécurisée (security_invoker = true respecte la RLS de l'utilisateur)
CREATE OR REPLACE VIEW public.stock_produits
WITH (security_invoker = true) AS
SELECT
  p.id,
  p.user_id,
  p.nom,
  p.categorie,
  p.prix_unitaire,
  p.unite,
  p.seuil_alerte,
  p.date_creation,
  COALESCE(SUM(CASE WHEN m.type = 'entree' THEN m.quantite ELSE 0 END), 0) AS total_entrees,
  COALESCE(SUM(CASE WHEN m.type = 'sortie' THEN m.quantite ELSE 0 END), 0) AS total_sorties,
  COALESCE(SUM(CASE WHEN m.type = 'entree' THEN m.quantite ELSE -m.quantite END), 0) AS quantite_restante,
  COALESCE(SUM(CASE WHEN m.type = 'entree' THEN m.quantite ELSE -m.quantite END), 0) * p.prix_unitaire AS valeur_stock
FROM public.produits p
LEFT JOIN public.mouvements m ON m.produit_id = p.id
GROUP BY
  p.id, p.user_id, p.nom, p.categorie, p.prix_unitaire, p.unite, p.seuil_alerte, p.date_creation;

-- Fonction utilitaire pour obtenir la quantité restante d'un produit donné
CREATE OR REPLACE FUNCTION public.get_quantite_restante(p_produit_id uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT COALESCE(
    SUM(CASE WHEN type = 'entree' THEN quantite ELSE -quantite END),
    0
  )
  FROM public.mouvements
  WHERE produit_id = p_produit_id
    AND user_id = auth.uid();
$$;

-- Trigger serveur : empêche toute sortie supérieure au stock disponible
CREATE OR REPLACE FUNCTION public.verifier_stock_avant_mouvement()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  stock_actuel numeric;
BEGIN
  IF NEW.type = 'sortie' THEN
    SELECT COALESCE(SUM(CASE WHEN type = 'entree' THEN quantite ELSE -quantite END), 0)
    INTO stock_actuel
    FROM public.mouvements
    WHERE produit_id = NEW.produit_id
      AND user_id = NEW.user_id
      AND (TG_OP = 'INSERT' OR id <> NEW.id);

    IF NEW.quantite > stock_actuel THEN
      RAISE EXCEPTION 'Stock insuffisant : quantité disponible (%), sortie demandée (%)',
        stock_actuel, NEW.quantite;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_verifier_stock_mouvement ON public.mouvements;
CREATE TRIGGER trg_verifier_stock_mouvement
  BEFORE INSERT OR UPDATE ON public.mouvements
  FOR EACH ROW
  EXECUTE FUNCTION public.verifier_stock_avant_mouvement();

-- ----------------------------------------------------------------------------
-- 5. SYNCHRONISATION TEMPS RÉEL (Realtime)
-- ----------------------------------------------------------------------------
-- Permet à l'application de se synchroniser en direct entre téléphone et ordinateur
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'produits'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.produits;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'mouvements'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.mouvements;
  END IF;
END $$;
