-- FACEIT research provider metadata. Research runs on demand in admin,
-- does not overwrite PandaScore identities or professional match outcomes.
INSERT INTO public.data_sources (
  id,name,kind,status,description,requires_license,license_note,
  base_url,capabilities,priority,enabled
) VALUES (
  'faceit','FACEIT Data API','api','pending_config',
  'Consulta de jogadores e equipes da plataforma FACEIT, sob demanda e com nickname exato.',
  true,
  'Requer chave server-side FACEIT_API_KEY. Conferir permissões comerciais e de redistribuição.',
  'https://open.faceit.com/data/v4',
  ARRAY['teams','player_stats','team_stats'],85,false
) ON CONFLICT (id) DO NOTHING;
