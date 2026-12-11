-- =============================================
-- Plan de salle : choix de la place par le client
-- À exécuter UNE FOIS dans Supabase > SQL Editor
-- =============================================

-- 1) Plan de salle de l'événement (null = placement libre, comme avant)
alter table public.events
    add column if not exists seat_map jsonb;

-- 2) Places bloquées (10 min pendant l'achat) ou vendues
create table if not exists public.seat_reservations (
    event_id    uuid not null references public.events on delete cascade,
    seat_id     text not null,                       -- ex: "A-12"
    status      text not null default 'held' check (status in ('held', 'sold')),
    hold_token  text not null,                       -- identifie le client qui a bloqué la place
    expires_at  timestamptz,                         -- null une fois vendue
    created_at  timestamptz not null default now(),
    primary key (event_id, seat_id)                  -- une place ne peut exister qu'une seule fois
);

create index if not exists seat_reservations_expiry_idx
    on public.seat_reservations (event_id, status, expires_at);

-- Accès réservé au serveur (clé service role) : aucune politique publique
alter table public.seat_reservations enable row level security;

-- 3) Droits explicites pour la clé serveur (service_role). Sans danger si déjà accordés.
grant usage on schema public to service_role;
grant select, insert, update, delete on public.seat_reservations to service_role;
