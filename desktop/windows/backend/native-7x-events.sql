BEGIN;
CREATE OR REPLACE FUNCTION native_7x.publish_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  -- Only a dataset name crosses this channel. Clients re-read through the audited authenticated API.
  PERFORM pg_notify('sevenx_native_change', TG_TABLE_NAME);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION native_7x.publish_change() FROM PUBLIC;

DO $$
DECLARE dataset text;
BEGIN
  FOREACH dataset IN ARRAY ARRAY['matches','match_maps','liquipedia_map_results','teams','tournaments','pregame_opinions','predictions',
    'ml_model_versions','ml_runs','shadow_forecasts','fix_snapshots','fix_paper_entries','wallet_addresses',
    'wallet_positions','wallet_trades','shared_cache'] LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER sevenx_native_event AFTER INSERT OR UPDATE OR DELETE ON public.%I
      FOR EACH STATEMENT EXECUTE FUNCTION native_7x.publish_change()', dataset);
  END LOOP;
END;
$$;
COMMIT;
