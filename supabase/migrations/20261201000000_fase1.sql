-- HICA · fase 1: catálogos, reclamos, líneas de detalle, páginas, historial de estados y envíos.
-- Cada fila pertenece a un usuario (owner_id) y la seguridad por fila (RLS) solo deja ver lo propio.

create extension if not exists unaccent with schema extensions;

-- ---------------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------------
create type public.claim_status as enum ('borrador', 'presentado', 'en_tramite', 'pagado', 'rechazado');
create type public.item_kind as enum ('consulta', 'medicamento', 'examen', 'otro');
create type public.page_category as enum ('formulario', 'factura', 'resultado', 'receta', 'otro');
create type public.page_kind as enum ('image', 'pdf');
create type public.page_source as enum ('camara', 'archivo');
create type public.export_channel as enum ('compartir', 'descarga', 'correo', 'drive', 'onedrive');

-- ---------------------------------------------------------------------------
-- Catálogos
-- ---------------------------------------------------------------------------
create table public.patients (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  relationship text,
  birth_date date,
  policy_number text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.doctors (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  specialty text,
  medical_code text,
  clinic text,
  phone text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.insurers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  claims_email text,
  policy_number text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Reclamos
-- ---------------------------------------------------------------------------
create table public.claims (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null default '',
  patient_id uuid references public.patients (id) on delete set null,
  doctor_id uuid references public.doctors (id) on delete set null,
  insurer_id uuid references public.insurers (id) on delete set null,
  service_date date,
  currency char(3) not null default 'CRC' check (currency in ('CRC', 'USD')),
  -- Se calcula con un trigger a partir de claim_items.
  total_amount numeric(12, 2) not null default 0,
  insurer_ref text,
  status public.claim_status not null default 'borrador',
  submitted_at date,
  paid_amount numeric(12, 2) check (paid_amount is null or paid_amount >= 0),
  paid_at date,
  rejection_reason text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index claims_owner_date_idx on public.claims (owner_id, service_date desc);
create index claims_status_idx on public.claims (owner_id, status);
create index claims_patient_idx on public.claims (patient_id);
create index claims_doctor_idx on public.claims (doctor_id);
create index claims_insurer_idx on public.claims (insurer_id);

create table public.claim_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  claim_id uuid not null references public.claims (id) on delete cascade,
  kind public.item_kind not null default 'consulta',
  description text,
  provider text,
  invoice_number text,
  item_date date,
  amount numeric(12, 2) not null default 0 check (amount >= 0),
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index claim_items_claim_idx on public.claim_items (claim_id, position);

create table public.claim_pages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  claim_id uuid not null references public.claims (id) on delete cascade,
  item_id uuid references public.claim_items (id) on delete set null,
  kind public.page_kind not null,
  category public.page_category not null default 'otro',
  source public.page_source not null default 'archivo',
  name text not null default '',
  position integer not null default 0,
  -- Rutas dentro del bucket "claims": <owner_id>/<claim_id>/<page_id>/...
  original_path text not null,
  processed_path text,
  thumb_path text,
  -- Ajustes aplicados (esquinas del recorte, rotación, filtro, brillo, contraste).
  edit jsonb,
  pdf_page_count integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index claim_pages_claim_idx on public.claim_pages (claim_id, position);

create table public.claim_status_history (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  claim_id uuid not null references public.claims (id) on delete cascade,
  old_status public.claim_status,
  new_status public.claim_status not null,
  changed_at timestamptz not null default now(),
  note text
);
create index claim_status_history_claim_idx on public.claim_status_history (claim_id, changed_at);

create table public.claim_exports (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  claim_id uuid not null references public.claims (id) on delete cascade,
  channel public.export_channel not null,
  destination text,
  file_path text,
  file_name text,
  file_size integer,
  sha256 text,
  page_count integer,
  created_at timestamptz not null default now()
);
create index claim_exports_claim_idx on public.claim_exports (claim_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
create function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger patients_updated_at before update on public.patients for each row execute function public.set_updated_at();
create trigger doctors_updated_at before update on public.doctors for each row execute function public.set_updated_at();
create trigger insurers_updated_at before update on public.insurers for each row execute function public.set_updated_at();
create trigger claims_updated_at before update on public.claims for each row execute function public.set_updated_at();
create trigger claim_pages_updated_at before update on public.claim_pages for each row execute function public.set_updated_at();

-- Una fila hija debe pertenecer al mismo dueño que su reclamo (evita colgar filas en reclamos ajenos).
create function public.check_claim_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.claims c where c.id = new.claim_id and c.owner_id = new.owner_id) then
    raise exception 'El reclamo no existe o no te pertenece' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger claim_items_owner before insert or update of claim_id, owner_id on public.claim_items
  for each row execute function public.check_claim_owner();
create trigger claim_pages_owner before insert or update of claim_id, owner_id on public.claim_pages
  for each row execute function public.check_claim_owner();
create trigger claim_exports_owner before insert or update of claim_id, owner_id on public.claim_exports
  for each row execute function public.check_claim_owner();

-- Los catálogos referenciados deben ser del mismo dueño que el reclamo.
create function public.check_claim_refs() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.patient_id is not null and not exists (select 1 from public.patients p where p.id = new.patient_id and p.owner_id = new.owner_id)
     or new.doctor_id is not null and not exists (select 1 from public.doctors d where d.id = new.doctor_id and d.owner_id = new.owner_id)
     or new.insurer_id is not null and not exists (select 1 from public.insurers i where i.id = new.insurer_id and i.owner_id = new.owner_id) then
    raise exception 'Paciente, doctor o aseguradora no válidos' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger claims_refs before insert or update of patient_id, doctor_id, insurer_id, owner_id on public.claims
  for each row execute function public.check_claim_refs();

-- Monto total = suma de las líneas de detalle.
create function public.refresh_claim_total() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ids uuid[];
begin
  if tg_op = 'DELETE' then ids := array[old.claim_id];
  elsif tg_op = 'UPDATE' then ids := array[old.claim_id, new.claim_id];
  else ids := array[new.claim_id];
  end if;
  update public.claims c
     set total_amount = coalesce((select sum(i.amount) from public.claim_items i where i.claim_id = c.id), 0)
   where c.id = any (ids);
  return null;
end $$;

create trigger claim_items_total after insert or update of amount, claim_id or delete on public.claim_items
  for each row execute function public.refresh_claim_total();

-- Historial de estados y fechas automáticas.
create function public.track_claim_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    if new.status in ('presentado', 'en_tramite', 'pagado', 'rechazado') and new.submitted_at is null then
      new.submitted_at := current_date;
    end if;
    if new.status = 'pagado' and new.paid_at is null then
      new.paid_at := current_date;
    end if;
  end if;
  return new;
end $$;

create trigger claims_status_dates before insert or update of status on public.claims
  for each row execute function public.track_claim_status();

create function public.log_claim_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.claim_status_history (owner_id, claim_id, old_status, new_status)
    values (new.owner_id, new.id, case when tg_op = 'UPDATE' then old.status end, new.status);
  end if;
  return null;
end $$;

create trigger claims_status_log after insert or update of status on public.claims
  for each row execute function public.log_claim_status();

-- ---------------------------------------------------------------------------
-- Vista para la lista (nombres de catálogos y conteos), respeta RLS del que consulta.
-- ---------------------------------------------------------------------------
create view public.claims_overview with (security_invoker = true) as
select
  c.*,
  p.name as patient_name,
  d.name as doctor_name,
  d.specialty as doctor_specialty,
  i.name as insurer_name,
  (select count(*) from public.claim_pages pg where pg.claim_id = c.id)::int as page_count,
  (select pg.thumb_path from public.claim_pages pg where pg.claim_id = c.id and pg.thumb_path is not null
    order by pg.position limit 1) as cover_thumb_path
from public.claims c
left join public.patients p on p.id = c.patient_id
left join public.doctors d on d.id = c.doctor_id
left join public.insurers i on i.id = c.insurer_id;

-- ---------------------------------------------------------------------------
-- Seguridad por fila
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['patients', 'doctors', 'insurers', 'claims', 'claim_items', 'claim_pages', 'claim_exports']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format($p$create policy "propio: leer" on public.%I for select to authenticated using (owner_id = (select auth.uid()))$p$, t);
    execute format($p$create policy "propio: crear" on public.%I for insert to authenticated with check (owner_id = (select auth.uid()))$p$, t);
    execute format($p$create policy "propio: editar" on public.%I for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))$p$, t);
    execute format($p$create policy "propio: borrar" on public.%I for delete to authenticated using (owner_id = (select auth.uid()))$p$, t);
  end loop;
end $$;

-- El historial lo escriben solo los triggers; el usuario puede leerlo y anotar.
alter table public.claim_status_history enable row level security;
create policy "propio: leer" on public.claim_status_history for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "propio: anotar" on public.claim_status_history for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

revoke all on public.claim_status_history from anon;
revoke insert, delete on public.claim_status_history from authenticated;
revoke all on public.claims_overview from anon;
revoke all on public.patients, public.doctors, public.insurers, public.claims, public.claim_items,
  public.claim_pages, public.claim_exports from anon;

-- ---------------------------------------------------------------------------
-- Almacenamiento: bucket privado; cada usuario solo toca su carpeta <uid>/...
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('claims', 'claims', false, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

create policy "claims: leer lo propio" on storage.objects for select to authenticated
  using (bucket_id = 'claims' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "claims: subir a lo propio" on storage.objects for insert to authenticated
  with check (bucket_id = 'claims' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "claims: reemplazar lo propio" on storage.objects for update to authenticated
  using (bucket_id = 'claims' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'claims' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "claims: borrar lo propio" on storage.objects for delete to authenticated
  using (bucket_id = 'claims' and (storage.foldername(name))[1] = (select auth.uid())::text);
