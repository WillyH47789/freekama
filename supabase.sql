-- FreeKama 2.0 : base de données (serveurs de jeu, prix communs, comptes, listes).
-- Tout le monde LIT les prix. Seuls les ADMINS les écrivent. Chacun ne voit que SON profil et SA liste.
-- À coller dans Supabase : SQL Editor > New query > Run. Peut être relancé sans risque.

create table if not exists public.serveurs (
  id    text primary key check (id ~ '^[a-z0-9-]{2,30}$'),
  nom   text not null check (char_length(nom) between 2 and 40),
  ordre int  not null default 100
);

create table if not exists public.prix_serveur (
  srv text    not null references public.serveurs(id) on delete cascade,
  id  integer not null,                       -- identifiant de l'objet Dofus
  p   numeric not null default 0 check (p >= 0),
  t   bigint  not null,                       -- date du relevé (millisecondes)
  k   boolean not null default false,         -- prix verrouillé
  u   timestamptz not null default now(),     -- dernière modification (serveur)
  primary key (srv, id)
);
create index if not exists prix_serveur_u on public.prix_serveur (srv, u);

create table if not exists public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  pseudo     text not null check (pseudo ~ '^[A-Za-z0-9_-]{3,20}$'),
  avatar     text check (avatar is null or char_length(avatar) < 60000),
  created_at timestamptz not null default now()
);
create unique index if not exists profiles_pseudo on public.profiles (lower(pseudo));

create table if not exists public.user_data (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb check (pg_column_size(data) < 200000),
  updated_at timestamptz not null default now()
);

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

alter table public.serveurs     enable row level security;
alter table public.prix_serveur enable row level security;
alter table public.profiles     enable row level security;
alter table public.user_data    enable row level security;
alter table public.admins       enable row level security;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- Droits de base (en plus des règles ci-dessous)
revoke all on public.serveurs, public.prix_serveur, public.profiles, public.user_data, public.admins from anon, authenticated;
grant select on public.serveurs, public.prix_serveur to anon, authenticated;
grant insert, update, delete on public.serveurs, public.prix_serveur to authenticated;
grant select on public.profiles to authenticated;
grant update (avatar) on public.profiles to authenticated;       -- le pseudo ne se change pas
grant select, insert, update on public.user_data to authenticated;
grant select, insert, delete on public.admins to authenticated;

-- Serveurs et prix : lecture publique, écriture admin
drop policy if exists "serveurs lecture"  on public.serveurs;
drop policy if exists "serveurs ecriture" on public.serveurs;
create policy "serveurs lecture"  on public.serveurs for select to anon, authenticated using (true);
create policy "serveurs ecriture" on public.serveurs for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "prix lecture"  on public.prix_serveur;
drop policy if exists "prix ecriture" on public.prix_serveur;
create policy "prix lecture"  on public.prix_serveur for select to anon, authenticated using (true);
create policy "prix ecriture" on public.prix_serveur for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Profils : chacun voit et modifie le sien (la photo), les admins voient tout
drop policy if exists "profil lecture"  on public.profiles;
drop policy if exists "profil photo"    on public.profiles;
create policy "profil lecture" on public.profiles for select to authenticated using (id = auth.uid() or public.is_admin());
create policy "profil photo"   on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Données du compte (liste de courses, favoris, réglages) : strictement personnelles
drop policy if exists "donnees perso" on public.user_data;
create policy "donnees perso" on public.user_data for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Admins : visibles par eux-mêmes ; seuls des admins en ajoutent ; on ne peut pas se retirer soi-même
drop policy if exists "admins lecture"   on public.admins;
drop policy if exists "admins ajout"     on public.admins;
drop policy if exists "admins retrait"   on public.admins;
create policy "admins lecture" on public.admins for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy "admins ajout"   on public.admins for insert to authenticated with check (public.is_admin());
create policy "admins retrait" on public.admins for delete to authenticated using (public.is_admin() and user_id <> auth.uid());

-- Date de modification posée par le serveur
create or replace function public.prix_touch() returns trigger language plpgsql set search_path = public as $$
begin new.u := now(); return new; end $$;
drop trigger if exists prix_touch on public.prix_serveur;
create trigger prix_touch before insert or update on public.prix_serveur for each row execute function public.prix_touch();

-- À l'inscription : le profil est créé avec le pseudo choisi
create or replace function public.nouveau_profil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- compte Google : pas encore de pseudo, il est choisi ensuite avec choisir_pseudo()
  if new.raw_user_meta_data ->> 'pseudo' is not null then
    insert into public.profiles (id, pseudo) values (new.id, new.raw_user_meta_data ->> 'pseudo');
  end if;
  return new;
end $$;
-- Choix du pseudo, une seule fois, par la personne connectée
create or replace function public.choisir_pseudo(p text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'compte requis'; end if;
  insert into public.profiles (id, pseudo) values (auth.uid(), btrim(p));
end $$;
revoke all on function public.choisir_pseudo(text) from public, anon;
grant execute on function public.choisir_pseudo(text) to authenticated;
revoke all on function public.nouveau_profil() from public, anon, authenticated;
drop trigger if exists nouveau_profil on auth.users;
create trigger nouveau_profil after insert on auth.users for each row execute function public.nouveau_profil();

-- Serveurs de départ (les admins peuvent en ajouter ou retirer dans l'application)
insert into public.serveurs (id, nom, ordre) values
  ('salar','Salar',10), ('brial','Brial',20), ('rafal','Rafal',30), ('dakal','Dakal',40), ('kourial','Kourial',50),
  ('mikhal','Mikhal',60), ('hell-mina','Hell Mina',70), ('tylezia','Tylezia',80), ('imagiro','Imagiro',90), ('draconiros','Draconiros',100)
on conflict (id) do update set nom = excluded.nom, ordre = excluded.ordre;
-- retire les anciens serveurs de test qui n'ont aucun prix
delete from public.serveurs s where s.id in ('tal-kasha','mikhal-1','mikhal-2','ombre')
  and not exists (select 1 from public.prix_serveur p where p.srv = s.id);

-- Chat par serveur (3.0) : tout le monde lit, il faut un compte pour écrire.
-- Pseudo et date sont posés par la base. Chacun retire ses messages, les admins retirent tout et bloquent un pseudo.
create table if not exists public.messages (
  id         bigint generated always as identity primary key,
  srv        text not null references public.serveurs(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  pseudo     text not null,
  txt        text not null default '' check (char_length(txt) <= 300),
  objets     integer[] not null default '{}' check (cardinality(objets) <= 5),
  created_at timestamptz not null default now(),
  check (char_length(txt) > 0 or cardinality(objets) > 0)
);
create index if not exists messages_srv  on public.messages (srv, id desc);
create index if not exists messages_user on public.messages (user_id, created_at);
create table if not exists public.chat_muets (pseudo text primary key check (pseudo = lower(pseudo)));
alter table public.messages   enable row level security;
alter table public.chat_muets enable row level security;
revoke all on public.messages, public.chat_muets from anon, authenticated;
grant select (id, srv, pseudo, txt, objets, created_at) on public.messages to anon, authenticated;
grant insert (srv, txt, objets) on public.messages to authenticated;
grant delete on public.messages to authenticated;
grant select, insert, delete on public.chat_muets to authenticated;
drop policy if exists "chat lecture" on public.messages;
drop policy if exists "chat envoi"   on public.messages;
drop policy if exists "chat retrait" on public.messages;
drop policy if exists "muets admin"  on public.chat_muets;
create policy "chat lecture" on public.messages for select to anon, authenticated using (true);
create policy "chat envoi"   on public.messages for insert to authenticated with check (user_id = auth.uid());
create policy "chat retrait" on public.messages for delete to authenticated using (user_id = auth.uid() or public.is_admin());
create policy "muets admin"  on public.chat_muets for all to authenticated using (public.is_admin()) with check (public.is_admin());
create or replace function public.message_avant() returns trigger language plpgsql security definer set search_path = public as $$
declare ps text;
begin
  select pseudo into ps from public.profiles where id = auth.uid();
  if ps is null then raise exception 'chat compte requis'; end if;
  if exists (select 1 from public.chat_muets where pseudo = lower(ps)) then raise exception 'chat bloque'; end if;
  if (select count(*) from public.messages where user_id = auth.uid() and created_at > now() - interval '1 minute') >= 8 then raise exception 'chat trop vite'; end if;
  new.user_id := auth.uid(); new.pseudo := ps; new.created_at := now(); new.txt := btrim(new.txt);
  return new;
end $$;
revoke all on function public.message_avant() from public, anon, authenticated;
drop trigger if exists message_avant on public.messages;
create trigger message_avant before insert on public.messages for each row execute function public.message_avant();
-- ÉTAPE FINALE : devenir administrateur.
-- 1) Crée ton compte sur le site (bouton « Connexion » > « Créer un compte »).
-- 2) Remplace TONPSEUDO ci-dessous, puis exécute cette ligne seule :
-- insert into public.admins (user_id) select id from public.profiles where lower(pseudo) = lower('TONPSEUDO');
