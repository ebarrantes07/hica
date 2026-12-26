-- Correo que recibe copia (CC) de los reclamos enviados a la aseguradora.
alter table public.insurers add column cc_email text;
