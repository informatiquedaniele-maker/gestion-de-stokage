-- ============================================================================
-- SCRIPT SQL SUPABASE - APPLICATION DE GESTION DE STOCK (PWA)
-- À exécuter dans : Supabase Dashboard > SQL Editor > New query
-- ============================================================================

-- Extension pour générer des UUID aléatoires (déjà active sur Supabase)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 0. ADMINISTRATION & VALIDATION DES ACCÈS UTILISATEURS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.demandes_acces (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL DEFAULT 'utilisateur' CHECK (role IN ('administrateur', 'utilisateur')),
  statut text NOT NULL DEFAULT 'en_attente' CHECK (statut IN ('en_attente', 'accepte', 'refuse')),
  date_demande timestamptz NOT NULL DEFAULT now(),
  date_decision timestamptz
);

CREATE INDEX IF NOT EXISTS idx_demandes_acces_statut ON public.demandes_acces(statut, date_demande DESC);

-- Liste des administrateurs autorisés côté base de données
CREATE OR REPLACE FUNCTION public.is_admin_email(p_email text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT lower(trim(coalesce(p_email, ''))) IN (
    'bambalineservice2020@gmail.com',
    'informatiquedaniele@gmail.com'
  );
$$;

-- Vérification serveur du rôle administrateur
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    public.is_admin_email(auth.jwt() ->> 'email')
    OR EXISTS (
      SELECT 1
      FROM public.demandes_acces da
      WHERE da.user_id = auth.uid()
        AND da.role = 'administrateur'
        AND da.statut = 'accepte'
    )
  );
$$;

-- Vérification serveur que l'utilisateur courant est autorisé à utiliser l'application
CREATE OR REPLACE FUNCTION public.has_valid_access()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.demandes_acces da
      WHERE da.user_id = auth.uid()
        AND da.statut = 'accepte'
    )
  );
$$;

-- Rétrocompatibilité : tous les utilisateurs déjà existants conservent leur accès normal
INSERT INTO public.demandes_acces (user_id, email, role, statut, date_demande, date_decision)
SELECT
  u.id,
  coalesce(u.email, ''),
  CASE WHEN public.is_admin_email(u.email) THEN 'administrateur' ELSE 'utilisateur' END,
  'accepte',
  coalesce(u.created_at, now()),
  now()
FROM auth.users u
ON CONFLICT (user_id) DO UPDATE
SET
  email = EXCLUDED.email,
  role = CASE
    WHEN public.is_admin_email(EXCLUDED.email) THEN 'administrateur'
    ELSE public.demandes_acces.role
  END,
  statut = CASE
    WHEN public.is_admin_email(EXCLUDED.email) THEN 'accepte'
    ELSE public.demandes_acces.statut
  END;

-- Trigger automatique pour chaque nouvel utilisateur inscrit
CREATE OR REPLACE FUNCTION public.handle_new_user_access()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_admin boolean;
BEGIN
  v_is_admin := public.is_admin_email(NEW.email);

  INSERT INTO public.demandes_acces (user_id, email, role, statut, date_demande, date_decision)
  VALUES (
    NEW.id,
    coalesce(NEW.email, ''),
    CASE WHEN v_is_admin THEN 'administrateur' ELSE 'utilisateur' END,
    CASE WHEN v_is_admin THEN 'accepte' ELSE 'en_attente' END,
    now(),
    CASE WHEN v_is_admin THEN now() ELSE NULL END
  )
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_access ON auth.users;
CREATE TRIGGER on_auth_user_created_access
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user_access();

-- Table de partage du stock administrateur vers les utilisateurs acceptés
CREATE TABLE IF NOT EXISTS public.acces_stock_partage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  niveau text NOT NULL DEFAULT 'aucun' CHECK (niveau IN ('aucun', 'lecture_seule', 'lecture_modification')),
  date_creation timestamptz NOT NULL DEFAULT now(),
  date_modification timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_acces_stock_partage UNIQUE (admin_id, user_id),
  CONSTRAINT chk_acces_stock_partage_distinct CHECK (admin_id <> user_id)
);

CREATE INDEX IF NOT EXISTS idx_acces_stock_partage_user ON public.acces_stock_partage(user_id, niveau);
CREATE INDEX IF NOT EXISTS idx_acces_stock_partage_admin ON public.acces_stock_partage(admin_id, user_id);

CREATE OR REPLACE FUNCTION public.can_read_shared_stock(p_owner_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_valid_access()
    AND EXISTS (
      SELECT 1
      FROM public.acces_stock_partage asp
      WHERE asp.admin_id = p_owner_id
        AND asp.user_id = auth.uid()
        AND asp.niveau IN ('lecture_seule', 'lecture_modification')
    );
$$;

CREATE OR REPLACE FUNCTION public.can_edit_shared_stock(p_owner_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_valid_access()
    AND EXISTS (
      SELECT 1
      FROM public.acces_stock_partage asp
      WHERE asp.admin_id = p_owner_id
        AND asp.user_id = auth.uid()
        AND asp.niveau = 'lecture_modification'
    );
$$;

ALTER TABLE public.acces_stock_partage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "acces_stock_partage_select" ON public.acces_stock_partage;
CREATE POLICY "acces_stock_partage_select"
  ON public.acces_stock_partage FOR SELECT
  USING (auth.uid() = admin_id OR (auth.uid() = user_id AND public.has_valid_access()));

DROP POLICY IF EXISTS "acces_stock_partage_insert_admin" ON public.acces_stock_partage;
CREATE POLICY "acces_stock_partage_insert_admin"
  ON public.acces_stock_partage FOR INSERT
  WITH CHECK (
    public.is_admin()
    AND auth.uid() = admin_id
    AND admin_id <> user_id
  );

DROP POLICY IF EXISTS "acces_stock_partage_update_admin" ON public.acces_stock_partage;
CREATE POLICY "acces_stock_partage_update_admin"
  ON public.acces_stock_partage FOR UPDATE
  USING (public.is_admin() AND auth.uid() = admin_id)
  WITH CHECK (
    public.is_admin()
    AND auth.uid() = admin_id
    AND admin_id <> user_id
  );

-- RLS sur demandes_acces
ALTER TABLE public.demandes_acces ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "demandes_acces_select" ON public.demandes_acces;
CREATE POLICY "demandes_acces_select"
  ON public.demandes_acces FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "demandes_acces_insert_own" ON public.demandes_acces;
CREATE POLICY "demandes_acces_insert_own"
  ON public.demandes_acces FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND (
      (public.is_admin_email(auth.jwt() ->> 'email') AND role = 'administrateur' AND statut = 'accepte')
      OR (NOT public.is_admin_email(auth.jwt() ->> 'email') AND role = 'utilisateur' AND statut = 'en_attente')
    )
  );

DROP POLICY IF EXISTS "demandes_acces_update_admin" ON public.demandes_acces;
CREATE POLICY "demandes_acces_update_admin"
  ON public.demandes_acces FOR UPDATE
  USING (
    public.is_admin()
    AND user_id <> auth.uid()
    AND role <> 'administrateur'
    AND NOT public.is_admin_email(email)
  )
  WITH CHECK (
    public.is_admin()
    AND user_id <> auth.uid()
    AND role <> 'administrateur'
    AND NOT public.is_admin_email(email)
  );

DROP POLICY IF EXISTS "demandes_acces_delete_admin" ON public.demandes_acces;
CREATE POLICY "demandes_acces_delete_admin"
  ON public.demandes_acces FOR DELETE
  USING (public.is_admin());

-- RPC : retourne (et crée si absente) la fiche d'accès de l'utilisateur connecté
CREATE OR REPLACE FUNCTION public.verifier_mon_acces()
RETURNS public.demandes_acces
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := coalesce(auth.jwt() ->> 'email', '');
  v_is_admin boolean;
  v_row public.demandes_acces;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;

  v_is_admin := public.is_admin_email(v_email);

  SELECT * INTO v_row FROM public.demandes_acces WHERE user_id = v_uid;

  IF NOT FOUND THEN
    INSERT INTO public.demandes_acces (user_id, email, role, statut, date_demande, date_decision)
    VALUES (
      v_uid,
      v_email,
      CASE WHEN v_is_admin THEN 'administrateur' ELSE 'utilisateur' END,
      CASE WHEN v_is_admin THEN 'accepte' ELSE 'en_attente' END,
      now(),
      CASE WHEN v_is_admin THEN now() ELSE NULL END
    )
    RETURNING * INTO v_row;
  ELSIF v_is_admin AND (v_row.role <> 'administrateur' OR v_row.statut <> 'accepte') THEN
    UPDATE public.demandes_acces
    SET role = 'administrateur', statut = 'accepte', date_decision = coalesce(date_decision, now())
    WHERE user_id = v_uid
    RETURNING * INTO v_row;
  END IF;

  RETURN v_row;
END;
$$;

-- RPC administrateur : lister les demandes d'accès
CREATE OR REPLACE FUNCTION public.lister_demandes_acces()
RETURNS SETOF public.demandes_acces
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Accès refusé : droits administrateur requis.';
  END IF;

  RETURN QUERY
  SELECT *
  FROM public.demandes_acces
  ORDER BY date_demande DESC;
END;
$$;

-- RPC administrateur : accepter ou refuser un utilisateur
CREATE OR REPLACE FUNCTION public.decider_demande_acces(p_user_id uuid, p_statut text)
RETURNS public.demandes_acces
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.demandes_acces;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Accès refusé : droits administrateur requis.';
  END IF;

  IF p_statut NOT IN ('accepte', 'refuse') THEN
    RAISE EXCEPTION 'Statut invalide : %', p_statut;
  END IF;

  SELECT * INTO v_row FROM public.demandes_acces WHERE user_id = p_user_id;
  IF NOT FOUND THEN
    INSERT INTO public.demandes_acces (user_id, email, role, statut, date_demande)
    SELECT
      u.id,
      coalesce(u.email, ''),
      CASE WHEN public.is_admin_email(u.email) THEN 'administrateur' ELSE 'utilisateur' END,
      CASE WHEN public.is_admin_email(u.email) THEN 'accepte' ELSE 'en_attente' END,
      coalesce(u.created_at, now())
    FROM auth.users u
    WHERE u.id = p_user_id
    ON CONFLICT (user_id) DO NOTHING;

    SELECT * INTO v_row FROM public.demandes_acces WHERE user_id = p_user_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Demande introuvable.';
    END IF;
  END IF;

  IF p_statut = 'refuse' AND (
    v_row.user_id = auth.uid()
    OR v_row.role = 'administrateur'
    OR public.is_admin_email(v_row.email)
  ) THEN
    RAISE EXCEPTION 'Impossible de retirer l''accès à un administrateur ou à vous-même.';
  END IF;

  UPDATE public.demandes_acces
  SET statut = p_statut, date_decision = now()
  WHERE user_id = p_user_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- RPC administrateur : lister tous les utilisateurs et leur accès au stock partagé
CREATE OR REPLACE FUNCTION public.lister_utilisateurs_admin()
RETURNS TABLE (
  user_id uuid,
  email text,
  role text,
  statut text,
  date_inscription timestamptz,
  date_demande timestamptz,
  date_decision timestamptz,
  niveau_acces_stock text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Accès refusé : droits administrateur requis.';
  END IF;

  RETURN QUERY
  SELECT
    u.id AS user_id,
    coalesce(nullif(da.email, ''), u.email, '')::text AS email,
    CASE
      WHEN public.is_admin_email(coalesce(nullif(da.email, ''), u.email)) THEN 'administrateur'
      ELSE coalesce(da.role, 'utilisateur')
    END::text AS role,
    CASE
      WHEN public.is_admin_email(coalesce(nullif(da.email, ''), u.email)) THEN 'accepte'
      ELSE coalesce(da.statut, 'en_attente')
    END::text AS statut,
    coalesce(u.created_at, da.date_demande, now()) AS date_inscription,
    coalesce(da.date_demande, u.created_at, now()) AS date_demande,
    da.date_decision,
    coalesce(asp.niveau, 'aucun')::text AS niveau_acces_stock
  FROM auth.users u
  LEFT JOIN public.demandes_acces da ON da.user_id = u.id
  LEFT JOIN public.acces_stock_partage asp
    ON asp.admin_id = auth.uid()
    AND asp.user_id = u.id
  ORDER BY coalesce(u.created_at, da.date_demande) DESC;
END;
$$;

-- RPC administrateur : définir le niveau de partage de son stock pour un utilisateur accepté
CREATE OR REPLACE FUNCTION public.definir_acces_stock_partage(p_user_id uuid, p_niveau text)
RETURNS public.acces_stock_partage
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target public.demandes_acces;
  v_row public.acces_stock_partage;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Accès refusé : droits administrateur requis.';
  END IF;

  IF p_niveau NOT IN ('aucun', 'lecture_seule', 'lecture_modification') THEN
    RAISE EXCEPTION 'Niveau d''accès invalide : %', p_niveau;
  END IF;

  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'Action non autorisée sur votre propre compte.';
  END IF;

  SELECT * INTO v_target FROM public.demandes_acces WHERE user_id = p_user_id;
  IF NOT FOUND THEN
    INSERT INTO public.demandes_acces (user_id, email, role, statut, date_demande)
    SELECT
      u.id,
      coalesce(u.email, ''),
      CASE WHEN public.is_admin_email(u.email) THEN 'administrateur' ELSE 'utilisateur' END,
      CASE WHEN public.is_admin_email(u.email) THEN 'accepte' ELSE 'en_attente' END,
      coalesce(u.created_at, now())
    FROM auth.users u
    WHERE u.id = p_user_id
    ON CONFLICT (user_id) DO NOTHING;

    SELECT * INTO v_target FROM public.demandes_acces WHERE user_id = p_user_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Utilisateur introuvable.';
    END IF;
  END IF;

  IF p_niveau <> 'aucun' AND v_target.statut <> 'accepte' THEN
    RAISE EXCEPTION 'Seul un utilisateur accepté peut accéder au stock partagé.';
  END IF;

  INSERT INTO public.acces_stock_partage (admin_id, user_id, niveau, date_creation, date_modification)
  VALUES (auth.uid(), p_user_id, p_niveau, now(), now())
  ON CONFLICT (admin_id, user_id) DO UPDATE
  SET niveau = EXCLUDED.niveau, date_modification = now()
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- RPC utilisateur : consulter la liste des stocks administrateur partagés avec lui
CREATE OR REPLACE FUNCTION public.mes_acces_stocks_partages()
RETURNS TABLE (
  admin_id uuid,
  admin_email text,
  niveau text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_valid_access() THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    asp.admin_id,
    coalesce(da.email, 'Administrateur') AS admin_email,
    asp.niveau
  FROM public.acces_stock_partage asp
  LEFT JOIN public.demandes_acces da ON da.user_id = asp.admin_id
  WHERE asp.user_id = auth.uid()
    AND asp.niveau IN ('lecture_seule', 'lecture_modification')
  ORDER BY asp.date_creation ASC;
END;
$$;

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
  USING (
    public.has_valid_access()
    AND (auth.uid() = user_id OR public.can_read_shared_stock(user_id))
  );

DROP POLICY IF EXISTS "produits_insert_own" ON public.produits;
CREATE POLICY "produits_insert_own"
  ON public.produits FOR INSERT
  WITH CHECK (
    public.has_valid_access()
    AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id))
  );

DROP POLICY IF EXISTS "produits_update_own" ON public.produits;
CREATE POLICY "produits_update_own"
  ON public.produits FOR UPDATE
  USING (
    public.has_valid_access()
    AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id))
  )
  WITH CHECK (
    public.has_valid_access()
    AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id))
  );

DROP POLICY IF EXISTS "produits_delete_own" ON public.produits;
CREATE POLICY "produits_delete_own"
  ON public.produits FOR DELETE
  USING (
    public.has_valid_access()
    AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id))
  );

-- Politiques pour la table mouvements
DROP POLICY IF EXISTS "mouvements_select_own" ON public.mouvements;
CREATE POLICY "mouvements_select_own"
  ON public.mouvements FOR SELECT
  USING (
    public.has_valid_access()
    AND (auth.uid() = user_id OR public.can_read_shared_stock(user_id))
  );

DROP POLICY IF EXISTS "mouvements_insert_own" ON public.mouvements;
CREATE POLICY "mouvements_insert_own"
  ON public.mouvements FOR INSERT
  WITH CHECK (
    public.has_valid_access()
    AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id))
    AND EXISTS (
      SELECT 1 FROM public.produits p
      WHERE p.id = produit_id AND p.user_id = mouvements.user_id
    )
  );

DROP POLICY IF EXISTS "mouvements_update_own" ON public.mouvements;
CREATE POLICY "mouvements_update_own"
  ON public.mouvements FOR UPDATE
  USING (
    public.has_valid_access()
    AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id))
  )
  WITH CHECK (
    public.has_valid_access()
    AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id))
    AND EXISTS (
      SELECT 1 FROM public.produits p
      WHERE p.id = produit_id AND p.user_id = mouvements.user_id
    )
  );

DROP POLICY IF EXISTS "mouvements_delete_own" ON public.mouvements;
CREATE POLICY "mouvements_delete_own"
  ON public.mouvements FOR DELETE
  USING (
    public.has_valid_access()
    AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id))
  );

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

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'demandes_acces'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.demandes_acces;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'acces_stock_partage'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.acces_stock_partage;
  END IF;
END $$;

ALTER TABLE public.acces_stock_partage REPLICA IDENTITY FULL;
ALTER TABLE public.produits REPLICA IDENTITY FULL;
ALTER TABLE public.mouvements REPLICA IDENTITY FULL;

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.acces_stock_partage TO authenticated;
GRANT SELECT ON public.stock_produits TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_read_shared_stock(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_edit_shared_stock(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.lister_utilisateurs_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.definir_acces_stock_partage(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mes_acces_stocks_partages() TO authenticated;
