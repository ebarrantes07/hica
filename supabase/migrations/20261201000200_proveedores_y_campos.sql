-- HICA · catálogo de proveedores (farmacias, hospitales, laboratorios…) y limpieza de campos que no se usan.

-- ---------------------------------------------------------------------------
-- Proveedores
-- ---------------------------------------------------------------------------
create type public.provider_kind as enum ('farmacia', 'hospital', 'clinica', 'laboratorio', 'consultorio', 'otro');

create table public.providers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  kind public.provider_kind not null default 'otro',
  -- Cédula física o jurídica del emisor (viene en la clave de la factura electrónica).
  tax_id text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index providers_owner_idx on public.providers (owner_id, name);

create trigger providers_updated_at before update on public.providers
  for each row execute function public.set_updated_at();

alter table public.providers enable row level security;
create policy "propio: leer" on public.providers for select to authenticated using (owner_id = (select auth.uid()));
create policy "propio: crear" on public.providers for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "propio: editar" on public.providers for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "propio: borrar" on public.providers for delete to authenticated using (owner_id = (select auth.uid()));
revoke all on public.providers from anon;

alter table public.claim_items add column provider_id uuid references public.providers (id) on delete set null;
create index claim_items_provider_idx on public.claim_items (provider_id);

-- El proveedor de una línea debe ser del mismo dueño.
create function public.check_item_provider() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.provider_id is not null
     and not exists (select 1 from public.providers p where p.id = new.provider_id and p.owner_id = new.owner_id) then
    raise exception 'Proveedor no válido' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.check_item_provider() from public, anon, authenticated;

create trigger claim_items_provider before insert or update of provider_id, owner_id on public.claim_items
  for each row execute function public.check_item_provider();

-- Pasar el texto libre que ya existía a filas del catálogo (una por dueño y nombre).
insert into public.providers (owner_id, name, kind)
select distinct on (i.owner_id, lower(trim(i.provider)))
  i.owner_id, trim(i.provider),
  case
    when i.provider ilike '%farmac%' then 'farmacia'
    when i.provider ilike '%hospital%' then 'hospital'
    when i.provider ilike '%laborator%' then 'laboratorio'
    when i.provider ilike '%clínica%' or i.provider ilike '%clinica%' then 'clinica'
    else 'otro'
  end::public.provider_kind
from public.claim_items i
where length(trim(coalesce(i.provider, ''))) > 0
order by i.owner_id, lower(trim(i.provider)), i.created_at;

update public.claim_items i
   set provider_id = p.id
  from public.providers p
 where p.owner_id = i.owner_id and lower(p.name) = lower(trim(i.provider));

alter table public.claim_items drop column provider;

-- ---------------------------------------------------------------------------
-- Campos que no se usan
-- ---------------------------------------------------------------------------
alter table public.patients drop column birth_date, drop column policy_number;
alter table public.doctors drop column phone;
alter table public.insurers drop column policy_number;
