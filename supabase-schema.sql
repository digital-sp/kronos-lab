CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username text NOT NULL DEFAULT 'Atleta',
  age integer,
  days_per_week integer,
  injuries jsonb NOT NULL DEFAULT '[]'::jsonb,
  diet_goal text,
  discipline jsonb NOT NULL DEFAULT '[]'::jsonb,
  coach_name text,
  coach_study_frequency integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.body_measurements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  weight_kg numeric(6,2),
  height_cm numeric(6,2),
  hip_cm numeric(6,2),
  waist_cm numeric(6,2),
  chest_cm numeric(6,2),
  arm_cm numeric(6,2),
  thigh_cm numeric(6,2),
  measured_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.routines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  exercises jsonb NOT NULL DEFAULT '[]'::jsonb,
  environment text,
  disciplines jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.workout_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  routine_id uuid REFERENCES public.routines(id) ON DELETE SET NULL,
  name text NOT NULL,
  routine_name text,
  started_at timestamptz,
  completed_at timestamptz,
  finished_at timestamptz,
  duration_seconds integer,
  exercises jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_sets integer,
  sets_completed integer,
  total_volume numeric(12,1),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS username text NOT NULL DEFAULT 'Atleta',
  ADD COLUMN IF NOT EXISTS age integer,
  ADD COLUMN IF NOT EXISTS days_per_week integer,
  ADD COLUMN IF NOT EXISTS injuries jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS diet_goal text,
  ADD COLUMN IF NOT EXISTS discipline jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS coach_name text,
  ADD COLUMN IF NOT EXISTS coach_study_frequency integer,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.body_measurements
  ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS user_id uuid,
  ADD COLUMN IF NOT EXISTS weight_kg numeric(6,2),
  ADD COLUMN IF NOT EXISTS height_cm numeric(6,2),
  ADD COLUMN IF NOT EXISTS hip_cm numeric(6,2),
  ADD COLUMN IF NOT EXISTS waist_cm numeric(6,2),
  ADD COLUMN IF NOT EXISTS chest_cm numeric(6,2),
  ADD COLUMN IF NOT EXISTS arm_cm numeric(6,2),
  ADD COLUMN IF NOT EXISTS thigh_cm numeric(6,2),
  ADD COLUMN IF NOT EXISTS measured_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.routines
  ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS user_id uuid,
  ADD COLUMN IF NOT EXISTS name text NOT NULL DEFAULT 'Rutina',
  ADD COLUMN IF NOT EXISTS exercises jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS environment text,
  ADD COLUMN IF NOT EXISTS disciplines jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.workout_logs
  ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS user_id uuid,
  ADD COLUMN IF NOT EXISTS routine_id uuid,
  ADD COLUMN IF NOT EXISTS name text NOT NULL DEFAULT 'Entrenamiento',
  ADD COLUMN IF NOT EXISTS routine_name text,
  ADD COLUMN IF NOT EXISTS started_at timestamptz,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS finished_at timestamptz,
  ADD COLUMN IF NOT EXISTS duration_seconds integer,
  ADD COLUMN IF NOT EXISTS exercises jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS total_sets integer,
  ADD COLUMN IF NOT EXISTS sets_completed integer,
  ADD COLUMN IF NOT EXISTS total_volume numeric(12,1),
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.profiles ALTER COLUMN id DROP DEFAULT;
ALTER TABLE public.body_measurements ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.routines ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.workout_logs ALTER COLUMN id SET DEFAULT gen_random_uuid();

DO $$
DECLARE
  constraint_row record;
BEGIN
  FOR constraint_row IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_attribute attr
      ON attr.attrelid = con.conrelid
     AND attr.attnum = ANY (con.conkey)
    WHERE con.contype = 'f'
      AND con.conrelid = 'public.profiles'::regclass
      AND con.confrelid = 'auth.users'::regclass
      AND attr.attname = 'id'
  LOOP
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT %I', constraint_row.conname);
  END LOOP;

  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id)
    REFERENCES auth.users(id) ON DELETE CASCADE;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.body_measurements'::regclass
      AND conname = 'body_measurements_user_id_fkey'
  ) THEN
    ALTER TABLE public.body_measurements
      ADD CONSTRAINT body_measurements_user_id_fkey FOREIGN KEY (user_id)
      REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.routines'::regclass
      AND conname = 'routines_user_id_fkey'
  ) THEN
    ALTER TABLE public.routines
      ADD CONSTRAINT routines_user_id_fkey FOREIGN KEY (user_id)
      REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.workout_logs'::regclass
      AND conname = 'workout_logs_user_id_fkey'
  ) THEN
    ALTER TABLE public.workout_logs
      ADD CONSTRAINT workout_logs_user_id_fkey FOREIGN KEY (user_id)
      REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.workout_logs'::regclass
      AND conname = 'workout_logs_routine_id_fkey'
  ) THEN
    ALTER TABLE public.workout_logs
      ADD CONSTRAINT workout_logs_routine_id_fkey FOREIGN KEY (routine_id)
      REFERENCES public.routines(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint con
    WHERE con.contype = 'p'
      AND con.conrelid = 'public.profiles'::regclass
      AND con.conkey = ARRAY[(
        SELECT attnum FROM pg_attribute
        WHERE attrelid = 'public.profiles'::regclass AND attname = 'id'
      )]::smallint[]
  ) THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint con
    WHERE con.contype = 'p'
      AND con.conrelid = 'public.body_measurements'::regclass
  ) THEN
    ALTER TABLE public.body_measurements ADD CONSTRAINT body_measurements_pkey PRIMARY KEY (id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint con
    WHERE con.contype = 'p'
      AND con.conrelid = 'public.routines'::regclass
  ) THEN
    ALTER TABLE public.routines ADD CONSTRAINT routines_pkey PRIMARY KEY (id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint con
    WHERE con.contype = 'p'
      AND con.conrelid = 'public.workout_logs'::regclass
  ) THEN
    ALTER TABLE public.workout_logs ADD CONSTRAINT workout_logs_pkey PRIMARY KEY (id);
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, username)
  VALUES (
    NEW.id,
    COALESCE(
      NULLIF(NEW.raw_user_meta_data ->> 'username', ''),
      NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
      'Atleta'
    )
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.body_measurements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.routines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workout_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS profiles_owner_policy ON public.profiles;
CREATE POLICY profiles_owner_policy ON public.profiles
  FOR ALL TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (id = (SELECT auth.uid()));

DROP POLICY IF EXISTS body_measurements_owner_policy ON public.body_measurements;
CREATE POLICY body_measurements_owner_policy ON public.body_measurements
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS routines_owner_policy ON public.routines;
CREATE POLICY routines_owner_policy ON public.routines
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS workout_logs_owner_policy ON public.workout_logs;
CREATE POLICY workout_logs_owner_policy ON public.workout_logs
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.profiles,
  public.body_measurements,
  public.routines,
  public.workout_logs
TO authenticated;

NOTIFY pgrst, 'reload schema';
