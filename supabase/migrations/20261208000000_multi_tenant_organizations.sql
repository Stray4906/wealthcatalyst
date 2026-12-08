-- Multi-tenant organizations, memberships (owner / accountant / ca), invitations,
-- schema alignment with types.ts, and org-scoped RLS policies.

-- 1. Align schema drift with src/integrations/supabase/types.ts
ALTER TABLE public.business_profiles
  ADD COLUMN IF NOT EXISTS opening_cash_balance numeric(14,2) NOT NULL DEFAULT 0;

ALTER TABLE public.incomes
  ADD COLUMN IF NOT EXISTS invoice_id uuid REFERENCES public.invoices(id) ON DELETE SET NULL;

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS invoice_id uuid REFERENCES public.invoices(id) ON DELETE SET NULL;

-- 2. Organizations & memberships
CREATE TABLE IF NOT EXISTS public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL DEFAULT 'My Business',
  owner_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.organizations TO authenticated;
GRANT ALL ON public.organizations TO service_role;
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS t_organizations_upd ON public.organizations;
CREATE TRIGGER t_organizations_upd
  BEFORE UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.organization_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  role public.app_role NOT NULL DEFAULT 'owner',
  invited_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, user_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_members TO authenticated;
GRANT ALL ON public.organization_members TO service_role;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.organization_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  email text NOT NULL,
  role public.app_role NOT NULL DEFAULT 'accountant',
  invited_by uuid NOT NULL,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, email)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_invitations TO authenticated;
GRANT ALL ON public.organization_invitations TO service_role;
ALTER TABLE public.organization_invitations ENABLE ROW LEVEL SECURITY;

-- 3. Add organization_id to tenant tables & default user_id to auth.uid()
ALTER TABLE public.business_profiles
  ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE public.suppliers
  ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE public.incomes
  ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE public.inventory_items
  ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE;

ALTER TABLE public.business_profiles ALTER COLUMN user_id SET DEFAULT auth.uid();
ALTER TABLE public.customers ALTER COLUMN user_id SET DEFAULT auth.uid();
ALTER TABLE public.suppliers ALTER COLUMN user_id SET DEFAULT auth.uid();
ALTER TABLE public.incomes ALTER COLUMN user_id SET DEFAULT auth.uid();
ALTER TABLE public.expenses ALTER COLUMN user_id SET DEFAULT auth.uid();
ALTER TABLE public.invoices ALTER COLUMN user_id SET DEFAULT auth.uid();
ALTER TABLE public.inventory_items ALTER COLUMN user_id SET DEFAULT auth.uid();
ALTER TABLE public.notifications ALTER COLUMN user_id SET DEFAULT auth.uid();

-- Drop legacy UNIQUE (user_id) on business_profiles so a user can manage multiple orgs
DO $$
DECLARE
  c_name text;
BEGIN
  SELECT conname INTO c_name
  FROM pg_constraint
  WHERE conrelid = 'public.business_profiles'::regclass
    AND contype = 'u'
    AND array_length(conkey, 1) = 1
    AND conkey[1] = (
      SELECT attnum FROM pg_attribute
      WHERE attrelid = 'public.business_profiles'::regclass AND attname = 'user_id'
    );
  IF c_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.business_profiles DROP CONSTRAINT %I', c_name);
  END IF;
END $$;

-- 4. Backfill existing single-user data into default organizations
DO $$
DECLARE
  u_rec record;
  v_org_id uuid;
  v_org_name text;
BEGIN
  FOR u_rec IN
    SELECT DISTINCT user_id FROM (
      SELECT user_id FROM public.profiles
      UNION SELECT user_id FROM public.business_profiles
      UNION SELECT user_id FROM public.customers
      UNION SELECT user_id FROM public.suppliers
      UNION SELECT user_id FROM public.incomes
      UNION SELECT user_id FROM public.expenses
      UNION SELECT user_id FROM public.invoices
      UNION SELECT user_id FROM public.inventory_items
      UNION SELECT user_id FROM public.notifications
    ) all_users
    WHERE user_id IS NOT NULL
  LOOP
    SELECT id INTO v_org_id
    FROM public.organizations
    WHERE owner_id = u_rec.user_id
    ORDER BY created_at ASC
    LIMIT 1;

    IF v_org_id IS NULL THEN
      SELECT COALESCE(
        NULLIF(trim(bp.name), ''),
        NULLIF(trim(p.full_name), '') || '''s Workspace',
        'My Business'
      ) INTO v_org_name
      FROM (SELECT u_rec.user_id AS uid) u
      LEFT JOIN public.business_profiles bp ON bp.user_id = u.uid
      LEFT JOIN public.profiles p ON p.user_id = u.uid
      LIMIT 1;

      INSERT INTO public.organizations (name, owner_id)
      VALUES (COALESCE(v_org_name, 'My Business'), u_rec.user_id)
      RETURNING id INTO v_org_id;
    END IF;

    INSERT INTO public.organization_members (organization_id, user_id, role)
    VALUES (v_org_id, u_rec.user_id, 'owner')
    ON CONFLICT (organization_id, user_id) DO NOTHING;

    UPDATE public.business_profiles SET organization_id = v_org_id WHERE user_id = u_rec.user_id AND organization_id IS NULL;
    UPDATE public.customers SET organization_id = v_org_id WHERE user_id = u_rec.user_id AND organization_id IS NULL;
    UPDATE public.suppliers SET organization_id = v_org_id WHERE user_id = u_rec.user_id AND organization_id IS NULL;
    UPDATE public.incomes SET organization_id = v_org_id WHERE user_id = u_rec.user_id AND organization_id IS NULL;
    UPDATE public.expenses SET organization_id = v_org_id WHERE user_id = u_rec.user_id AND organization_id IS NULL;
    UPDATE public.invoices SET organization_id = v_org_id WHERE user_id = u_rec.user_id AND organization_id IS NULL;
    UPDATE public.inventory_items SET organization_id = v_org_id WHERE user_id = u_rec.user_id AND organization_id IS NULL;
    UPDATE public.notifications SET organization_id = v_org_id WHERE user_id = u_rec.user_id AND organization_id IS NULL;
  END LOOP;
END $$;

ALTER TABLE public.business_profiles ALTER COLUMN organization_id SET NOT NULL;
ALTER TABLE public.customers ALTER COLUMN organization_id SET NOT NULL;
ALTER TABLE public.suppliers ALTER COLUMN organization_id SET NOT NULL;
ALTER TABLE public.incomes ALTER COLUMN organization_id SET NOT NULL;
ALTER TABLE public.expenses ALTER COLUMN organization_id SET NOT NULL;
ALTER TABLE public.invoices ALTER COLUMN organization_id SET NOT NULL;
ALTER TABLE public.inventory_items ALTER COLUMN organization_id SET NOT NULL;
ALTER TABLE public.notifications ALTER COLUMN organization_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'business_profiles_organization_id_key'
  ) THEN
    ALTER TABLE public.business_profiles
      ADD CONSTRAINT business_profiles_organization_id_key UNIQUE (organization_id);
  END IF;
END $$;

-- 5. Indexes for multi-tenant queries
CREATE INDEX IF NOT EXISTS idx_org_members_user ON public.organization_members(user_id);
CREATE INDEX IF NOT EXISTS idx_org_members_org ON public.organization_members(organization_id);
CREATE INDEX IF NOT EXISTS idx_org_invites_email ON public.organization_invitations(lower(email)) WHERE accepted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_incomes_org_date ON public.incomes(organization_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_org_date ON public.expenses(organization_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_org_due ON public.invoices(organization_id, due_date ASC);
CREATE INDEX IF NOT EXISTS idx_customers_org ON public.customers(organization_id);
CREATE INDEX IF NOT EXISTS idx_suppliers_org ON public.suppliers(organization_id);
CREATE INDEX IF NOT EXISTS idx_inventory_org ON public.inventory_items(organization_id);
CREATE INDEX IF NOT EXISTS idx_notifications_org_created ON public.notifications(organization_id, created_at DESC);

-- 6. SECURITY DEFINER RLS helper functions (avoiding self-referential policy recursion)
CREATE OR REPLACE FUNCTION public.is_org_member(_org_id uuid, _user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE organization_id = _org_id AND user_id = _user_id
  );
$$;

CREATE OR REPLACE FUNCTION public.has_org_role(_org_id uuid, _roles public.app_role[], _user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE organization_id = _org_id AND user_id = _user_id AND role = ANY(_roles)
  );
$$;

CREATE OR REPLACE FUNCTION public.get_org_role(_org_id uuid, _user_id uuid DEFAULT auth.uid())
RETURNS public.app_role
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM public.organization_members
  WHERE organization_id = _org_id AND user_id = _user_id
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.shares_organization(_other_user_id uuid, _user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_members m1
    JOIN public.organization_members m2 ON m1.organization_id = m2.organization_id
    WHERE m1.user_id = _user_id AND m2.user_id = _other_user_id
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_org_member(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.has_org_role(uuid, public.app_role[], uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_org_role(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.shares_organization(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_org_member(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_org_role(uuid, public.app_role[], uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_org_role(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.shares_organization(uuid, uuid) TO authenticated, service_role;

-- 7. Replace single-user RLS policies with multi-role org-scoped policies
DROP POLICY IF EXISTS "own business" ON public.business_profiles;
DROP POLICY IF EXISTS "own customers" ON public.customers;
DROP POLICY IF EXISTS "own suppliers" ON public.suppliers;
DROP POLICY IF EXISTS "own incomes" ON public.incomes;
DROP POLICY IF EXISTS "own expenses" ON public.expenses;
DROP POLICY IF EXISTS "own invoices" ON public.invoices;
DROP POLICY IF EXISTS "own inventory" ON public.inventory_items;
DROP POLICY IF EXISTS "own notifications" ON public.notifications;

-- Profiles: own profile + co-member read access for team roster
CREATE POLICY "org co-members read profiles"
  ON public.profiles FOR SELECT TO authenticated
  USING (public.shares_organization(user_id));

-- Organizations
CREATE POLICY "org members select organizations"
  ON public.organizations FOR SELECT TO authenticated
  USING (public.is_org_member(id));
CREATE POLICY "authenticated create organization"
  ON public.organizations FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "owners update organization"
  ON public.organizations FOR UPDATE TO authenticated
  USING (public.has_org_role(id, ARRAY['owner']::public.app_role[]))
  WITH CHECK (public.has_org_role(id, ARRAY['owner']::public.app_role[]));
CREATE POLICY "owners delete organization"
  ON public.organizations FOR DELETE TO authenticated
  USING (public.has_org_role(id, ARRAY['owner']::public.app_role[]));

-- Organization members
CREATE POLICY "org members select members"
  ON public.organization_members FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id));
CREATE POLICY "owners insert members"
  ON public.organization_members FOR INSERT TO authenticated
  WITH CHECK (public.has_org_role(organization_id, ARRAY['owner']::public.app_role[]));
CREATE POLICY "owners update members"
  ON public.organization_members FOR UPDATE TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['owner']::public.app_role[]))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['owner']::public.app_role[]));
CREATE POLICY "owners delete members"
  ON public.organization_members FOR DELETE TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['owner']::public.app_role[]) AND user_id <> auth.uid());

-- Organization invitations
CREATE POLICY "owners or invitee select invitations"
  ON public.organization_invitations FOR SELECT TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['owner']::public.app_role[])
    OR lower(email) = lower(COALESCE(auth.jwt()->>'email', ''))
  );
CREATE POLICY "owners insert invitations"
  ON public.organization_invitations FOR INSERT TO authenticated
  WITH CHECK (public.has_org_role(organization_id, ARRAY['owner']::public.app_role[]));
CREATE POLICY "owners update invitations"
  ON public.organization_invitations FOR UPDATE TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['owner']::public.app_role[]))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['owner']::public.app_role[]));
CREATE POLICY "owners delete invitations"
  ON public.organization_invitations FOR DELETE TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['owner']::public.app_role[]));

-- Business profiles (Owner manages; Accountant & CA read)
CREATE POLICY "org members read business_profiles"
  ON public.business_profiles FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id));
CREATE POLICY "owners insert business_profiles"
  ON public.business_profiles FOR INSERT TO authenticated
  WITH CHECK (public.has_org_role(organization_id, ARRAY['owner']::public.app_role[]));
CREATE POLICY "owners update business_profiles"
  ON public.business_profiles FOR UPDATE TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['owner']::public.app_role[]))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['owner']::public.app_role[]));
CREATE POLICY "owners delete business_profiles"
  ON public.business_profiles FOR DELETE TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['owner']::public.app_role[]));

-- Ledger tables (Owner + Accountant write; Owner + Accountant + CA read)
CREATE POLICY "org members read customers" ON public.customers FOR SELECT TO authenticated USING (public.is_org_member(organization_id));
CREATE POLICY "org writers insert customers" ON public.customers FOR INSERT TO authenticated WITH CHECK (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[]));
CREATE POLICY "org writers update customers" ON public.customers FOR UPDATE TO authenticated USING (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[])) WITH CHECK (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[]));
CREATE POLICY "org writers delete customers" ON public.customers FOR DELETE TO authenticated USING (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[]));

CREATE POLICY "org members read suppliers" ON public.suppliers FOR SELECT TO authenticated USING (public.is_org_member(organization_id));
CREATE POLICY "org writers insert suppliers" ON public.suppliers FOR INSERT TO authenticated WITH CHECK (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[]));
CREATE POLICY "org writers update suppliers" ON public.suppliers FOR UPDATE TO authenticated USING (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[])) WITH CHECK (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[]));
CREATE POLICY "org writers delete suppliers" ON public.suppliers FOR DELETE TO authenticated USING (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[]));

CREATE POLICY "org members read incomes" ON public.incomes FOR SELECT TO authenticated USING (public.is_org_member(organization_id));
CREATE POLICY "org writers insert incomes" ON public.incomes FOR INSERT TO authenticated WITH CHECK (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[]));
CREATE POLICY "org writers update incomes" ON public.incomes FOR UPDATE TO authenticated USING (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[])) WITH CHECK (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[]));
CREATE POLICY "org writers delete incomes" ON public.incomes FOR DELETE TO authenticated USING (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[]));

CREATE POLICY "org members read expenses" ON public.expenses FOR SELECT TO authenticated USING (public.is_org_member(organization_id));
CREATE POLICY "org writers insert expenses" ON public.expenses FOR INSERT TO authenticated WITH CHECK (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[]));
CREATE POLICY "org writers update expenses" ON public.expenses FOR UPDATE TO authenticated USING (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[])) WITH CHECK (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[]));
CREATE POLICY "org writers delete expenses" ON public.expenses FOR DELETE TO authenticated USING (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[]));

CREATE POLICY "org members read invoices" ON public.invoices FOR SELECT TO authenticated USING (public.is_org_member(organization_id));
CREATE POLICY "org writers insert invoices" ON public.invoices FOR INSERT TO authenticated WITH CHECK (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[]));
CREATE POLICY "org writers update invoices" ON public.invoices FOR UPDATE TO authenticated USING (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[])) WITH CHECK (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[]));
CREATE POLICY "org writers delete invoices" ON public.invoices FOR DELETE TO authenticated USING (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[]));

CREATE POLICY "org members read inventory_items" ON public.inventory_items FOR SELECT TO authenticated USING (public.is_org_member(organization_id));
CREATE POLICY "org writers insert inventory_items" ON public.inventory_items FOR INSERT TO authenticated WITH CHECK (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[]));
CREATE POLICY "org writers update inventory_items" ON public.inventory_items FOR UPDATE TO authenticated USING (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[])) WITH CHECK (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[]));
CREATE POLICY "org writers delete inventory_items" ON public.inventory_items FOR DELETE TO authenticated USING (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[]));

CREATE POLICY "org members read notifications" ON public.notifications FOR SELECT TO authenticated USING (public.is_org_member(organization_id));
CREATE POLICY "org writers insert notifications" ON public.notifications FOR INSERT TO authenticated WITH CHECK (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[]));
CREATE POLICY "org writers update notifications" ON public.notifications FOR UPDATE TO authenticated USING (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[])) WITH CHECK (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[]));
CREATE POLICY "org writers delete notifications" ON public.notifications FOR DELETE TO authenticated USING (public.has_org_role(organization_id, ARRAY['owner','accountant']::public.app_role[]));

-- 8. Onboarding, Invitation & New-User Provisioning RPCs / Trigger
CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_raw_role text;
  v_role public.app_role;
  v_org_id uuid;
  v_org_name text;
  v_inv record;
BEGIN
  INSERT INTO public.profiles (user_id, full_name, email, avatar_url)
  VALUES (
    NEW.id,
    NEW.raw_user_meta_data->>'full_name',
    NEW.email,
    NEW.raw_user_meta_data->>'avatar_url'
  )
  ON CONFLICT (user_id) DO UPDATE
    SET full_name = COALESCE(EXCLUDED.full_name, public.profiles.full_name),
        email = COALESCE(EXCLUDED.email, public.profiles.email),
        avatar_url = COALESCE(EXCLUDED.avatar_url, public.profiles.avatar_url);

  v_raw_role := lower(COALESCE(NEW.raw_user_meta_data->>'role', 'owner'));
  v_role := CASE
    WHEN v_raw_role = 'accountant' THEN 'accountant'::public.app_role
    WHEN v_raw_role = 'ca' THEN 'ca'::public.app_role
    ELSE 'owner'::public.app_role
  END;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, v_role)
  ON CONFLICT DO NOTHING;

  -- Auto-accept any pending invitations for this verified email
  IF NEW.email IS NOT NULL THEN
    FOR v_inv IN
      SELECT id, organization_id, role, invited_by
      FROM public.organization_invitations
      WHERE lower(email) = lower(NEW.email)
        AND accepted_at IS NULL
    LOOP
      INSERT INTO public.organization_members (organization_id, user_id, role, invited_by)
      VALUES (v_inv.organization_id, NEW.id, v_inv.role, v_inv.invited_by)
      ON CONFLICT (organization_id, user_id) DO NOTHING;

      UPDATE public.organization_invitations
      SET accepted_at = now()
      WHERE id = v_inv.id;
    END LOOP;
  END IF;

  -- Provision a personal workspace when registering as an owner
  IF v_role = 'owner' THEN
    v_org_name := COALESCE(
      NULLIF(trim(NEW.raw_user_meta_data->>'business_name'), ''),
      NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), '') || '''s Workspace',
      'My Business'
    );

    INSERT INTO public.organizations (name, owner_id)
    VALUES (v_org_name, NEW.id)
    RETURNING id INTO v_org_id;

    INSERT INTO public.organization_members (organization_id, user_id, role)
    VALUES (v_org_id, NEW.id, 'owner')
    ON CONFLICT (organization_id, user_id) DO NOTHING;

    INSERT INTO public.business_profiles (organization_id, user_id, name)
    VALUES (v_org_id, NEW.id, v_org_name)
    ON CONFLICT (organization_id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_organization(p_name text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_name text := COALESCE(NULLIF(trim(p_name), ''), 'My Business');
  v_org_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '28000';
  END IF;

  INSERT INTO public.organizations (name, owner_id)
  VALUES (v_name, v_uid)
  RETURNING id INTO v_org_id;

  INSERT INTO public.organization_members (organization_id, user_id, role)
  VALUES (v_org_id, v_uid, 'owner')
  ON CONFLICT (organization_id, user_id) DO NOTHING;

  INSERT INTO public.business_profiles (organization_id, user_id, name)
  VALUES (v_org_id, v_uid, v_name)
  ON CONFLICT (organization_id) DO NOTHING;

  RETURN v_org_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.invite_organization_member(
  p_org_id uuid,
  p_email text,
  p_role public.app_role
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(trim(COALESCE(p_email, '')));
  v_target_user_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '28000';
  END IF;
  IF NOT public.has_org_role(p_org_id, ARRAY['owner']::public.app_role[], v_uid) THEN
    RAISE EXCEPTION 'Only organization owners can invite members' USING ERRCODE = '42501';
  END IF;
  IF v_email = '' OR position('@' in v_email) = 0 THEN
    RAISE EXCEPTION 'Valid email address is required' USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_target_user_id
  FROM auth.users
  WHERE lower(email) = v_email
  LIMIT 1;

  IF v_target_user_id IS NOT NULL THEN
    IF v_target_user_id = v_uid THEN
      RAISE EXCEPTION 'You are already the owner of this workspace' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.organization_members (organization_id, user_id, role, invited_by)
    VALUES (p_org_id, v_target_user_id, p_role, v_uid)
    ON CONFLICT (organization_id, user_id) DO UPDATE
      SET role = EXCLUDED.role,
          invited_by = EXCLUDED.invited_by;

    UPDATE public.organization_invitations
    SET accepted_at = now()
    WHERE organization_id = p_org_id AND lower(email) = v_email AND accepted_at IS NULL;

    RETURN jsonb_build_object(
      'status', 'added',
      'user_id', v_target_user_id,
      'email', v_email,
      'role', p_role
    );
  END IF;

  INSERT INTO public.organization_invitations (organization_id, email, role, invited_by, accepted_at)
  VALUES (p_org_id, v_email, p_role, v_uid, NULL)
  ON CONFLICT (organization_id, email) DO UPDATE
    SET role = EXCLUDED.role,
        invited_by = EXCLUDED.invited_by,
        accepted_at = NULL;

  RETURN jsonb_build_object(
    'status', 'invited',
    'email', v_email,
    'role', p_role
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_pending_invitations()
RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_inv record;
  v_count int := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN 0;
  END IF;

  SELECT lower(email) INTO v_email FROM auth.users WHERE id = v_uid;
  IF v_email IS NULL THEN
    RETURN 0;
  END IF;

  FOR v_inv IN
    SELECT id, organization_id, role, invited_by
    FROM public.organization_invitations
    WHERE lower(email) = v_email
      AND accepted_at IS NULL
  LOOP
    INSERT INTO public.organization_members (organization_id, user_id, role, invited_by)
    VALUES (v_inv.organization_id, v_uid, v_inv.role, v_inv.invited_by)
    ON CONFLICT (organization_id, user_id) DO NOTHING;

    UPDATE public.organization_invitations
    SET accepted_at = now()
    WHERE id = v_inv.id;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_organization(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.invite_organization_member(uuid, text, public.app_role) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.accept_pending_invitations() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_organization(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.invite_organization_member(uuid, text, public.app_role) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.accept_pending_invitations() TO authenticated, service_role;
