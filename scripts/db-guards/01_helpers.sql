CREATE TABLE test_log (label text, expected boolean, ok boolean, err text, pass boolean);
CREATE OR REPLACE FUNCTION expect_sql(label text, stmt text, expect_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
DECLARE e text; st text;
BEGIN
  BEGIN
    EXECUTE stmt;
    INSERT INTO test_log VALUES (label, expect_ok, true, NULL, expect_ok);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS e = MESSAGE_TEXT, st = RETURNED_SQLSTATE;
    INSERT INTO test_log VALUES (label, expect_ok, false, st || ' ' || e, NOT expect_ok);
  END;
END $$;
CREATE OR REPLACE FUNCTION expect_paper(label text, stmt text, expect_ok boolean) RETURNS void LANGUAGE sql AS $$ SELECT expect_sql(label, stmt, expect_ok) $$;
