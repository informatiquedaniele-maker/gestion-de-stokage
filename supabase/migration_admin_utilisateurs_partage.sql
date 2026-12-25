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

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'on_auth_user_created_access'
  ) THEN
    CREATE TRIGGER on_auth_user_created_access
      AFTER INSERT ON auth.users
      FOR EACH ROW
      EXECUTE FUNCTION public.handle_new_user_access();
  END IF;
END $$;

INSERT INTO public.demandes_acces (user_id, email, role, statut, date_demande, date_decision)
SELECT
  u.id,
  coalesce(u.email, ''),
  CASE WHEN public.is_admin_email(u.email) THEN 'administrateur' ELSE 'utilisateur' END,
  CASE WHEN public.is_admin_email(u.email) THEN 'accepte' ELSE 'en_attente' END,
  coalesce(u.created_at, now()),
  CASE WHEN public.is_admin_email(u.email) THEN now() ELSE NULL END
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
  END,
  date_decision = CASE
    WHEN public.is_admin_email(EXCLUDED.email) THEN coalesce(public.demandes_acces.date_decision, now())
    ELSE public.demandes_acces.date_decision
  END;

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

ALTER TABLE public.acces_stock_partage ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'acces_stock_partage' AND policyname = 'acces_stock_partage_select'
  ) THEN
    CREATE POLICY "acces_stock_partage_select"
      ON public.acces_stock_partage FOR SELECT
      USING (auth.uid() = admin_id OR (auth.uid() = user_id AND public.has_valid_access()));
  ELSE
    ALTER POLICY "acces_stock_partage_select"
      ON public.acces_stock_partage
      USING (auth.uid() = admin_id OR (auth.uid() = user_id AND public.has_valid_access()));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'acces_stock_partage' AND policyname = 'acces_stock_partage_insert_admin'
  ) THEN
    CREATE POLICY "acces_stock_partage_insert_admin"
      ON public.acces_stock_partage FOR INSERT
      WITH CHECK (public.is_admin() AND auth.uid() = admin_id AND admin_id <> user_id);
  ELSE
    ALTER POLICY "acces_stock_partage_insert_admin"
      ON public.acces_stock_partage
      WITH CHECK (public.is_admin() AND auth.uid() = admin_id AND admin_id <> user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'acces_stock_partage' AND policyname = 'acces_stock_partage_update_admin'
  ) THEN
    CREATE POLICY "acces_stock_partage_update_admin"
      ON public.acces_stock_partage FOR UPDATE
      USING (public.is_admin() AND auth.uid() = admin_id)
      WITH CHECK (public.is_admin() AND auth.uid() = admin_id AND admin_id <> user_id);
  ELSE
    ALTER POLICY "acces_stock_partage_update_admin"
      ON public.acces_stock_partage
      USING (public.is_admin() AND auth.uid() = admin_id)
      WITH CHECK (public.is_admin() AND auth.uid() = admin_id AND admin_id <> user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'demandes_acces' AND policyname = 'demandes_acces_update_admin'
  ) THEN
    CREATE POLICY "demandes_acces_update_admin"
      ON public.demandes_acces FOR UPDATE
      USING (public.is_admin() AND user_id <> auth.uid() AND role <> 'administrateur' AND NOT public.is_admin_email(email))
      WITH CHECK (public.is_admin() AND user_id <> auth.uid() AND role <> 'administrateur' AND NOT public.is_admin_email(email));
  ELSE
    ALTER POLICY "demandes_acces_update_admin"
      ON public.demandes_acces
      USING (public.is_admin() AND user_id <> auth.uid() AND role <> 'administrateur' AND NOT public.is_admin_email(email))
      WITH CHECK (public.is_admin() AND user_id <> auth.uid() AND role <> 'administrateur' AND NOT public.is_admin_email(email));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'produits' AND policyname = 'produits_select_own'
  ) THEN
    CREATE POLICY "produits_select_own"
      ON public.produits FOR SELECT
      USING (public.has_valid_access() AND (auth.uid() = user_id OR public.can_read_shared_stock(user_id)));
  ELSE
    ALTER POLICY "produits_select_own"
      ON public.produits
      USING (public.has_valid_access() AND (auth.uid() = user_id OR public.can_read_shared_stock(user_id)));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'produits' AND policyname = 'produits_insert_own'
  ) THEN
    CREATE POLICY "produits_insert_own"
      ON public.produits FOR INSERT
      WITH CHECK (public.has_valid_access() AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id)));
  ELSE
    ALTER POLICY "produits_insert_own"
      ON public.produits
      WITH CHECK (public.has_valid_access() AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id)));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'produits' AND policyname = 'produits_update_own'
  ) THEN
    CREATE POLICY "produits_update_own"
      ON public.produits FOR UPDATE
      USING (public.has_valid_access() AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id)))
      WITH CHECK (public.has_valid_access() AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id)));
  ELSE
    ALTER POLICY "produits_update_own"
      ON public.produits
      USING (public.has_valid_access() AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id)))
      WITH CHECK (public.has_valid_access() AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id)));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'produits' AND policyname = 'produits_delete_own'
  ) THEN
    CREATE POLICY "produits_delete_own"
      ON public.produits FOR DELETE
      USING (public.has_valid_access() AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id)));
  ELSE
    ALTER POLICY "produits_delete_own"
      ON public.produits
      USING (public.has_valid_access() AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id)));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mouvements' AND policyname = 'mouvements_select_own'
  ) THEN
    CREATE POLICY "mouvements_select_own"
      ON public.mouvements FOR SELECT
      USING (public.has_valid_access() AND (auth.uid() = user_id OR public.can_read_shared_stock(user_id)));
  ELSE
    ALTER POLICY "mouvements_select_own"
      ON public.mouvements
      USING (public.has_valid_access() AND (auth.uid() = user_id OR public.can_read_shared_stock(user_id)));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mouvements' AND policyname = 'mouvements_insert_own'
  ) THEN
    CREATE POLICY "mouvements_insert_own"
      ON public.mouvements FOR INSERT
      WITH CHECK (
        public.has_valid_access()
        AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id))
        AND EXISTS (SELECT 1 FROM public.produits p WHERE p.id = produit_id AND p.user_id = mouvements.user_id)
      );
  ELSE
    ALTER POLICY "mouvements_insert_own"
      ON public.mouvements
      WITH CHECK (
        public.has_valid_access()
        AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id))
        AND EXISTS (SELECT 1 FROM public.produits p WHERE p.id = produit_id AND p.user_id = mouvements.user_id)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mouvements' AND policyname = 'mouvements_update_own'
  ) THEN
    CREATE POLICY "mouvements_update_own"
      ON public.mouvements FOR UPDATE
      USING (public.has_valid_access() AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id)))
      WITH CHECK (
        public.has_valid_access()
        AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id))
        AND EXISTS (SELECT 1 FROM public.produits p WHERE p.id = produit_id AND p.user_id = mouvements.user_id)
      );
  ELSE
    ALTER POLICY "mouvements_update_own"
      ON public.mouvements
      USING (public.has_valid_access() AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id)))
      WITH CHECK (
        public.has_valid_access()
        AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id))
        AND EXISTS (SELECT 1 FROM public.produits p WHERE p.id = produit_id AND p.user_id = mouvements.user_id)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mouvements' AND policyname = 'mouvements_delete_own'
  ) THEN
    CREATE POLICY "mouvements_delete_own"
      ON public.mouvements FOR DELETE
      USING (public.has_valid_access() AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id)));
  ELSE
    ALTER POLICY "mouvements_delete_own"
      ON public.mouvements
      USING (public.has_valid_access() AND (auth.uid() = user_id OR public.can_edit_shared_stock(user_id)));
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'acces_stock_partage'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.acces_stock_partage;
  END IF;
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
