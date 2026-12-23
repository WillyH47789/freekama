-- FreeKama : base de données des prix.
-- Tout le monde peut LIRE les prix. Seul l'administrateur peut les ÉCRIRE.
-- À coller dans Supabase : SQL Editor > New query > Run.

create table if not exists public.prix (
  id  integer primary key,                 -- identifiant de l'objet Dofus
  p   numeric not null default 0,          -- prix en kamas
  t   bigint  not null,                    -- date du relevé (millisecondes)
  k   boolean not null default false,      -- prix verrouillé (« Garder mon prix »)
  u   timestamptz not null default now()   -- dernière modification côté serveur
);

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

alter table public.prix   enable row level security;
alter table public.admins enable row level security;

-- Savoir si la personne connectée est administrateur
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- Prix : lecture publique, écriture réservée à l'administrateur
drop policy if exists "lecture publique" on public.prix;
drop policy if exists "admin insere"     on public.prix;
drop policy if exists "admin modifie"    on public.prix;
drop policy if exists "admin supprime"   on public.prix;
create policy "lecture publique" on public.prix for select to anon, authenticated using (true);
create policy "admin insere"     on public.prix for insert to authenticated with check (public.is_admin());
create policy "admin modifie"    on public.prix for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin supprime"   on public.prix for delete to authenticated using (public.is_admin());

-- Admins : chacun peut seulement voir sa propre ligne. Personne ne peut en ajouter via le site.
drop policy if exists "voir son statut" on public.admins;
create policy "voir son statut" on public.admins for select to authenticated using (user_id = auth.uid());

-- Date de modification mise à jour par le serveur (jamais par le navigateur)
create or replace function public.prix_touch() returns trigger language plpgsql as $$
begin new.u := now(); return new; end $$;
drop trigger if exists prix_touch on public.prix;
create trigger prix_touch before insert or update on public.prix for each row execute function public.prix_touch();

create index if not exists prix_u on public.prix (u);

-- ÉTAPE FINALE (après avoir créé ton utilisateur dans Authentication > Users) :
-- remplace l'adresse par la tienne, puis exécute cette ligne seule.
-- insert into public.admins (user_id) select id from auth.users where email = 'TON-ADRESSE@exemple.com';
