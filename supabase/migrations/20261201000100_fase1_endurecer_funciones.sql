-- Las funciones de trigger no deben exponerse como RPC ni depender del search_path
-- (avisos del asesor de seguridad de Supabase al aplicar la fase 1).
alter function public.set_updated_at() set search_path = '';
revoke execute on function public.set_updated_at(), public.check_claim_owner(), public.check_claim_refs(),
  public.refresh_claim_total(), public.track_claim_status(), public.log_claim_status()
  from public, anon, authenticated;
