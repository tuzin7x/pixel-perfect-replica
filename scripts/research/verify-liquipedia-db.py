#!/usr/bin/env python3
"""Verify Liquipedia SQL in an owned, disposable PostgreSQL 17 Docker container.

No database URL, host, credential, or container selector is accepted. Uses only
local /var/run/docker.sock, a unique container, network=none and no host ports.
Foundation data is synthetic and confined to the disposable container. The
container is removed in finally, including when a test fails.

Run from any directory: python3 scripts/research/verify-liquipedia-db.py
Requires Docker access; postgres:17-alpine is pulled if not already available.
"""
import concurrent.futures
import datetime
import json
import os
import pathlib
import subprocess
import sys
import time
import uuid

DOCKER = ["docker", "--host=unix:///var/run/docker.sock"]
IMAGE = "postgres:17-alpine"


def verify(container, foundation_path, migration_path, report_path):
    env=os.environ.copy()
    for k in ['DOCKER_HOST','DOCKER_CONTEXT','DOCKER_TLS','DOCKER_TLS_VERIFY','DOCKER_CERT_PATH']: env.pop(k,None)
    base=['docker','--host=unix:///var/run/docker.sock','exec','-i',container,'psql','-U','postgres','-d','liquipedia_test','-qAt','-v','ON_ERROR_STOP=1']
    checks=[]
    def raw(sql):
        return subprocess.run(base,input=sql,text=True,capture_output=True,env=env)
    def sql(q,role=None,admin=False):
        pre="SET request.jwt.claim.role='service_role';"
        if role: pre=f"SET ROLE {role}; SET request.jwt.claim.role='{role}'; SET test.admin='{str(admin).lower()}';"
        result=raw(pre+q)
        if result.returncode: raise AssertionError(result.stderr)
        return result.stdout.strip()
    def j(q): return json.loads(sql(q))
    def lit(v): return "'"+str(v).replace("'","''")+"'"
    def job(): return j('SELECT public.start_liquipedia_roster_job(NULL);')
    def finish(token,status='success'): return j(f"SELECT public.finish_liquipedia_roster_job('{token}','{status}','{{}}',NULL);")
    def expect_error(q,needle,role=None):
        pre="SET request.jwt.claim.role='service_role';" if not role else f"SET ROLE {role}; SET request.jwt.claim.role='{role}';"
        r=raw(pre+q)
        assert r.returncode!=0 and needle.lower() in r.stderr.lower(),(q,r.stdout,r.stderr)
    def ok(name): checks.append(name);print('PASS',name,flush=True)

    for i in range(30):
        r=raw('SELECT 1;')
        if r.returncode==0:break
        time.sleep(0.2)
    else: raise AssertionError('test postgres did not start')
    reset=base.copy();reset[reset.index('liquipedia_test')]='postgres'
    for command in ['DROP DATABASE IF EXISTS liquipedia_test WITH (FORCE);','CREATE DATABASE liquipedia_test;']:
        r=subprocess.run(reset,input=command,text=True,capture_output=True,env=env);assert r.returncode==0,r.stderr
    for f in [foundation_path,migration_path]:
        # The canonical migration has no wrapper: Lovable supplies its own.
        # Reproduce that transaction only inside this disposable test database.
        content=pathlib.Path(f).read_text()
        if f == migration_path: content="BEGIN;\n"+content+"\nCOMMIT;"
        r=raw(content);assert r.returncode==0,(str(f),r.stderr)
    ok('PostgreSQL17 migration compiles/applies with minimal real foundation')

    jobs=list(concurrent.futures.ThreadPoolExecutor(5).map(lambda _:job(),range(5)))
    assert sum(x['acquired'] for x in jobs)==1,jobs
    one=next(x for x in jobs if x['acquired']); tok=one['token']
    assert j(f"SELECT finish_liquipedia_roster_job('{uuid.uuid4()}','success','{{}}',NULL);")['finished']==False
    assert not job()['acquired']
    assert finish(tok)['finished']
    two=job();assert two['acquired'] and two['token']!=tok
    assert not finish(tok)['finished'] and not job()['acquired']
    tok=two['token']
    ok('atomic exclusive job acquisition; stale finisher cannot clear newer lease')

    tokens=[str(uuid.uuid4()) for _ in range(5)]
    gates=list(concurrent.futures.ThreadPoolExecutor(5).map(lambda t:j(f"SELECT acquire_liquipedia_request('{t}');"),tokens))
    assert sum(x['allowed'] for x in gates)==1,gates
    allowed=tokens[next(i for i,g in enumerate(gates) if g['allowed'])]
    assert not j(f"SELECT release_liquipedia_request('{uuid.uuid4()}',0);")['released']
    assert j(f"SELECT release_liquipedia_request('{allowed}',0);")['released']
    g=j(f"SELECT acquire_liquipedia_request('{uuid.uuid4()}');")
    assert not g['allowed'] and 1500<=g['wait_ms']<=2000,g
    time.sleep(2.1)
    next_token=str(uuid.uuid4());assert j(f"SELECT acquire_liquipedia_request('{next_token}');")['allowed']
    assert j(f"SELECT release_liquipedia_request('{next_token}',120);")['released']
    g=j(f"SELECT acquire_liquipedia_request('{uuid.uuid4()}');");assert not g['allowed'] and g['wait_ms']>119000,g
    ok('concurrent requests excluded; post-response2s enforced;120s429 cooldown persists')

    old=str(uuid.uuid4());new=str(uuid.uuid4())
    sql(f"UPDATE liquipedia_roster_control SET api_token='{old}',api_lease_until=clock_timestamp()-interval '1 second',next_request_at='-infinity';")
    g=j(f"SELECT acquire_liquipedia_request('{new}');");assert not g['allowed'] and 500<g['wait_ms']<=1000,g
    sql(f"UPDATE liquipedia_roster_control SET api_token='{old}',api_lease_until=clock_timestamp()-interval '10 seconds',next_request_at='-infinity';")
    assert j(f"SELECT acquire_liquipedia_request('{new}');")['allowed']
    assert not j(f"SELECT release_liquipedia_request('{old}',0);")['released']
    assert sql('SELECT api_token FROM liquipedia_roster_control;')==new
    sql("UPDATE liquipedia_roster_control SET api_token=NULL,api_lease_until=NULL,next_request_at='-infinity';")
    ok('expired request takeover is fenced from delayed old-token release')

    big=str(uuid.uuid4());assert j(f"SELECT acquire_liquipedia_request('{big}');")['allowed']
    assert j(f"SELECT release_liquipedia_request('{big}',172800);")['released']
    g=j(f"SELECT acquire_liquipedia_request('{uuid.uuid4()}');");assert not g['allowed'] and g['wait_ms']>172799000,g
    sql("UPDATE liquipedia_roster_control SET next_request_at='-infinity';")
    inf=str(uuid.uuid4());assert j(f"SELECT acquire_liquipedia_request('{inf}');")['allowed']
    expect_error(f"SELECT release_liquipedia_request('{inf}',-1);",'Invalid request cooldown')
    assert j(f"SELECT release_liquipedia_request('{inf}',2147483647);")['released']
    g=j(f"SELECT acquire_liquipedia_request('{uuid.uuid4()}');");assert g==dict(allowed=False,wait_ms=2147483647000,manual_review=True),g
    assert sql('SELECT next_request_at FROM liquipedia_roster_control;')=='infinity'
    sql("UPDATE liquipedia_roster_control SET next_request_at='-infinity';")
    ok('Retry-After172800 retained;integer sentinel produces safe manual-review infinity;negative rejected')


    team='11111111-1111-4111-8111-111111111111';otherteam='22222222-2222-4222-8222-222222222222'
    panda='33333333-3333-4333-8333-333333333333'
    sql(f"INSERT INTO data_sources(id) VALUES('pandascore'); INSERT INTO teams(id,name) VALUES('{team}','Fixture Team'),('{otherteam}','Other Team'); INSERT INTO players(id,slug,nickname,source_id) VALUES('{panda}','panda-same-nick','Same Nick','pandascore'); INSERT INTO external_ids(source_id,entity_type,external_id,entity_id) VALUES('liquipedia','team','101','{team}');")
    def datefields(key,day=None,precision=None,rawval=None):
        return {key+'_at':day,key+'_precision':precision or ('day' if day else 'unknown'),key+'_raw':rawval if rawval is not None else day}
    entry=dict(entry_index=0,player_page_id='301',player_title='Same Nick',role='Player',roster_status='active',date_issues=[])
    entry.update(datefields('joined','2024-02-29'));entry.update(datefields('left'));entry.update(datefields('inactive'))
    entry2=dict(entry,entry_index=1,player_page_id=None,player_title='Unmapped Coach',role='Coach',roster_status='former')
    entry2.update(datefields('joined',precision='year',rawval='2020'))
    now=datetime.datetime.now(datetime.timezone.utc)
    payload=dict(team_page_id='101',page_title='Fixture Team',revision_id='201',revision_at=(now-datetime.timedelta(days=1)).isoformat(),fetched_at=now.isoformat(),source_url='https://liquipedia.net/counterstrike/index.php?curid=101&oldid=201',content_hash='a'*64,parser_version='squad-person-v1',parse_status='ok',entries=[entry,entry2])
    def store(p,token=tok,t=team):return j(f"SELECT store_liquipedia_roster_snapshot('{token}','{t}',{lit(json.dumps(p))}::jsonb);")
    def store_query(p,token=tok,t=team):return f"SELECT store_liquipedia_roster_snapshot('{token}','{t}',{lit(json.dumps(p))}::jsonb);"
    r=store(payload)
    assert r['entries_inserted']==2 and r['players_created']==1 and r['unmapped_players']==1 and r['duplicate']==False,r
    native=sql("SELECT entity_id FROM external_ids WHERE source_id='liquipedia' AND entity_type='player' AND external_id='301';")
    assert native and native!=panda
    assert sql("SELECT count(*) FROM players WHERE nickname='Same Nick';")=='2'
    assert sql("SELECT player_id IS NULL FROM liquipedia_roster_entries WHERE player_page_id IS NULL;")=='t'
    assert sql("SELECT count(*) FROM liquipedia_roster_entries e JOIN liquipedia_roster_snapshots s ON s.id=e.snapshot_id WHERE e.source_id=s.source_id AND e.source_url=s.source_url AND e.fetched_at=s.fetched_at;")=='2'
    ok('atomic snapshot stores dated/unmapped rows;source-nativeplayer+externalid never merges by nickname')

    stored=sql('SELECT fetched_at FROM liquipedia_roster_snapshots;')
    refresh=dict(payload,fetched_at=datetime.datetime.now(datetime.timezone.utc).isoformat())
    r=store(refresh);assert r['duplicate'] and r['entries_inserted']==0 and r['players_created']==0,r
    assert sql('SELECT fetched_at FROM liquipedia_roster_snapshots;')==stored
    assert sql('SELECT count(*) FROM liquipedia_roster_entries;')=='2'
    ok('same revision idempotent; refreshed fetch only advances cache, immutable original preserved')

    correction=json.loads(json.dumps(refresh));correction.update(revision_id='202',source_url='https://liquipedia.net/counterstrike/index.php?curid=101&oldid=202',content_hash='b'*64)
    correction['entries'][0].update(datefields('left','2025-01-20'))
    r=store(correction);assert r['entries_inserted']==2 and r['players_created']==0 and not r['duplicate']
    assert sql('SELECT count(*) FROM liquipedia_roster_snapshots;')=='2'
    assert sql('SELECT count(*) FROM liquipedia_roster_entries;')=='4'
    assert sql('SELECT count(*) FROM liquipedia_roster_entries e JOIN liquipedia_roster_snapshots s ON s.id=e.snapshot_id WHERE s.revision_id=201 AND e.entry_index=0 AND e.left_at IS NULL;')=='1'
    expect_error('UPDATE liquipedia_roster_entries SET role=role;','immutable')
    expect_error('DELETE FROM liquipedia_roster_snapshots;','immutable')
    ok('corrected revision appends; old intervals and all snapshots reject update/delete')

    cache_before=sql('SELECT last_checked_at FROM liquipedia_roster_cache;')
    bad=dict(refresh,content_hash='c'*64);expect_error(store_query(bad),'Revision content mismatch')
    assert sql('SELECT last_checked_at FROM liquipedia_roster_cache;')==cache_before
    bad=json.loads(json.dumps(correction));bad.update(revision_id='203',source_url='https://liquipedia.net/counterstrike/index.php?curid=101&oldid=203',content_hash='c'*64)
    bad['entries'][0]['player_page_id']='302';bad['entries'][1].update(datefields('joined','2020-01-01','year','2020'))
    expect_error(store_query(bad),'Only exact day precision')
    assert sql('SELECT count(*) FROM liquipedia_roster_snapshots;')=='2'
    assert sql("SELECT count(*) FROM players WHERE slug='liquipedia-cs-302';")=='0'
    assert sql('SELECT last_checked_at FROM liquipedia_roster_cache;')==cache_before
    expect_error(store_query(refresh,t=otherteam),'Explicit Liquipedia team mapping')
    bad=dict(refresh,revision_id='204',source_url='https://untrusted.example/path')
    expect_error(store_query(bad),'Pinned canonical Liquipedia revision URL required')
    ok('content mismatch, invalid precision, wrongmapping,wrongURL rollback player/snapshot/cache atomically')

    assert sql('SELECT count(*) FROM liquipedia_roster_entries;',role='authenticated')=='0'
    assert sql('SELECT count(*) FROM liquipedia_roster_entries;',role='authenticated',admin=True)=='4'
    expect_error('SELECT * FROM liquipedia_roster_entries;','permission denied',role='anon')
    expect_error('SELECT * FROM liquipedia_roster_control;','permission denied',role='authenticated')
    expect_error('SELECT start_liquipedia_roster_job(NULL);','permission denied',role='authenticated')
    expect_error('SELECT acquire_liquipedia_request(gen_random_uuid());','permission denied',role='anon')
    expect_error("INSERT INTO liquipedia_roster_cache(team_page_id)VALUES(999);",'permission denied',role='authenticated')
    ok('RLS+privileges: anon denied;nonadmin0rows;adminread;RPC/control/writes service-only')

    sql("UPDATE liquipedia_roster_control SET job_lease_until=clock_timestamp()-interval '1 second';")
    expect_error(store_query(refresh),'Job lease unavailable')
    assert finish(tok)['status']=='error'
    fresh=job();assert fresh['acquired']
    assert not finish(tok)['finished']
    finish(fresh['token'])
    ok('expired job cannot store;expired owner closes error;stale owner cannot affect new job')

    admin='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';nonadmin='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    review=dict(page_title='Reviewed Fixture',revision_id='401',content_hash='d'*64,fetched_at=datetime.datetime.now(datetime.timezone.utc).isoformat(),source_url='https://liquipedia.net/counterstrike/index.php?curid=402&oldid=401')
    def bind_query(t=otherteam,page='402',actor=admin,p=review):return f"SELECT bind_liquipedia_team('{t}',{lit(page)},'{actor}',{lit(json.dumps(p))}::jsonb);"
    expect_error(bind_query(actor=nonadmin),'Administrator review required')
    expect_error(bind_query(),'permission denied',role='authenticated')
    bad=dict(review,source_url='https://untrusted.example/')
    expect_error(bind_query(p=bad),'Pinned canonical Liquipedia revision URL required')
    bad=dict(review,content_hash='broken');expect_error(bind_query(p=bad),'Invalid identity review proof')
    r=j(bind_query());assert r==dict(linked=True,existing=False),r
    r=j(bind_query());assert r==dict(linked=True,existing=True),r
    assert sql("SELECT count(*) FROM data_sync_logs WHERE job_type='liquipedia_team_identity_review';")=='1'
    assert sql(f"SELECT count(*) FROM external_ids WHERE entity_id='{otherteam}' AND source_id='liquipedia' AND external_id='402';")=='1'
    assert sql("SELECT details->'review'->>'content_hash' FROM data_sync_logs WHERE job_type='liquipedia_team_identity_review';")=='d'*64
    bad=dict(review,source_url='https://liquipedia.net/counterstrike/index.php?curid=403&oldid=401')
    expect_error(bind_query(page='403',p=bad),'Conflicting Liquipedia team mapping')
    expect_error(bind_query(t=team),'Conflicting Liquipedia team mapping')
    ok('bind RPC requiresadmin+validproof;atomiccanonicalmapping/audit;repeatidempotent;conflictsreject')

    third='44444444-4444-4444-8444-444444444444';fourth='55555555-5555-4555-8555-555555555555'
    sql(f"INSERT INTO teams(id,name)VALUES('{third}','Concurrent Fixture'),('{fourth}','Rollback Fixture');")
    concurrent_review=dict(review,source_url='https://liquipedia.net/counterstrike/index.php?curid=404&oldid=401')
    reviews=list(concurrent.futures.ThreadPoolExecutor(4).map(lambda _:j(bind_query(t=third,page='404',p=concurrent_review)),range(4)))
    assert sum(not x['existing'] for x in reviews)==1 and all(x['linked'] for x in reviews),reviews
    assert sql("SELECT count(*) FROM data_sync_logs WHERE job_type='liquipedia_team_identity_review';")=='2'
    sql("CREATE FUNCTION test_fail_review_log()RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'test audit unavailable';END$$; CREATE TRIGGER test_review_failure BEFORE INSERT ON data_sync_logs FOR EACH ROW WHEN(NEW.job_type='liquipedia_team_identity_review')EXECUTE FUNCTION test_fail_review_log();")
    rollback_review=dict(review,source_url='https://liquipedia.net/counterstrike/index.php?curid=405&oldid=401')
    expect_error(bind_query(t=fourth,page='405',p=rollback_review),'test audit unavailable')
    assert sql(f"SELECT count(*) FROM external_ids WHERE entity_id='{fourth}' AND source_id='liquipedia';")=='0'
    sql('DROP TRIGGER test_review_failure ON data_sync_logs;DROP FUNCTION test_fail_review_log();')
    ok('concurrentbind createsoneaudit;failedauditrollsbackidentitybinding atomically')

    sql("UPDATE data_sources SET status='pending_config',enabled=false,last_sync_at=NULL,last_error=NULL WHERE id='liquipedia';")
    z=job();assert j(f"SELECT finish_liquipedia_roster_job('{z['token']}','success',{lit(json.dumps(dict(resolvedEntriesStored=0)))},NULL);")['finished']
    assert sql("SELECT status||':'||enabled::text||':'||(last_sync_at IS NULL)::text FROM data_sources WHERE id='liquipedia';")=='pending_config:false:true'
    pjob=job();assert j(f"SELECT finish_liquipedia_roster_job('{pjob['token']}','partial',{lit(json.dumps(dict(resolvedEntriesStored=3)))},'One unresolved team');")['finished']
    assert sql("SELECT status||':'||enabled::text||':'||(last_sync_at IS NOT NULL)::text FROM data_sources WHERE id='liquipedia';")=='connected:false:true'
    assert sql(f"SELECT status FROM data_sync_logs WHERE id='{pjob['log_id']}';")=='partial'
    sql("UPDATE data_sources SET status='pending_config' WHERE id='liquipedia';")
    e=job();assert j(f"SELECT finish_liquipedia_roster_job('{e['token']}','error',{lit(json.dumps(dict(resolvedEntriesStored=5)))},'Provider failed');")['status']=='error'
    assert sql("SELECT status||':'||enabled::text FROM data_sources WHERE id='liquipedia';")=='pending_config:false'
    assert sql("SELECT last_error FROM data_sources WHERE id='liquipedia';")=='Provider failed'
    ok('source connects only nonerror+positive resolvedcount;zero/unresolved/error do not connect;enabled remainsfalse')

    a=job()
    sql("CREATE FUNCTION test_fail_source_health()RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'test source health unavailable';END$$;CREATE TRIGGER test_source_failure BEFORE UPDATE ON data_sources FOR EACH ROW WHEN(NEW.id='liquipedia')EXECUTE FUNCTION test_fail_source_health();")
    expect_error(f"SELECT finish_liquipedia_roster_job('{a['token']}','success',{lit(json.dumps(dict(resolvedEntriesStored=1)))},NULL);",'test source health unavailable')
    assert sql(f"SELECT status FROM data_sync_logs WHERE id='{a['log_id']}';")=='running'
    assert sql('SELECT job_token FROM liquipedia_roster_control;')==a['token']
    assert sql("SELECT status||':'||enabled::text FROM data_sources WHERE id='liquipedia';")=='pending_config:false'
    sql('DROP TRIGGER test_source_failure ON data_sources;DROP FUNCTION test_fail_source_health();')
    finish(a['token'])
    ok('source-health failure rollsbacklog+lease finalization atomically')


    # Compile/execute the operational report against empty test fixtures only.
    # READ ONLY in the report must remain valid; this never queries production.
    r=raw("CREATE TABLE public.matches(id uuid PRIMARY KEY,status text,scheduled_at timestamptz,team1_id uuid,team2_id uuid);")
    assert r.returncode==0,r.stderr
    r=raw(pathlib.Path(report_path).read_text())
    assert r.returncode==0,r.stderr
    assert sql("SELECT count(*) FROM public.matches;")=='0'
    ok('read-only48h operational report executes against empty isolated fixtures')
    print(json.dumps(dict(passed=len(checks),checks=checks),indent=2))


def main():
    if len(sys.argv) != 1:
        raise SystemExit("This verifier accepts no database or Docker arguments.")
    location = pathlib.Path(__file__).resolve()
    repository = location.parents[2]
    foundation = location.parent / "fixtures" / "liquipedia-foundation.sql"
    report = location.parent / "liquipedia-pending-teams.sql"
    migrations = repository / "drizzle" / "migrations"
    canonical = "0020_liquipedia_roster_research"
    migration = migrations / (canonical + ".sql")
    if not foundation.is_file() or not migration.is_file() or not report.is_file():
        raise SystemExit("Liquipedia test fixture or migration file is missing.")
    journal = json.loads((migrations / "meta" / "_journal.json").read_text())
    if sum(entry["tag"] == canonical for entry in journal["entries"]) != 1:
        raise SystemExit("The canonical Liquipedia migration must be journaled exactly once.")
    if list(migrations.glob("*_liquipedia_roster_research.sql")) != [migration]:
        raise SystemExit("Duplicate executable Liquipedia roster migration; do not replay it.")
    archive = repository / "docs" / "research" / "archive" / "0024_liquipedia_roster_research.sql.txt"
    original_body = "\n".join(line for line in archive.read_text().splitlines() if line.strip() not in {"BEGIN;", "COMMIT;"})
    if original_body.strip() != migration.read_text().strip():
        raise SystemExit("The applied migration differs from its reviewed historical source.")
    environment = os.environ.copy()
    for key in ("DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_TLS", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"):
        environment.pop(key, None)
    container = "liquipedia-db-check-" + uuid.uuid4().hex[:16]
    try:
        subprocess.run(DOCKER + ["run", "--rm", "-d", "--name", container,
            "--network", "none", "-e", "POSTGRES_HOST_AUTH_METHOD=trust",
            "-e", "POSTGRES_DB=liquipedia_test", IMAGE],
            env=environment, check=True, stdout=subprocess.DEVNULL, timeout=120)
        verify(container, foundation, migration, report)
    finally:
        try:
            subprocess.run(DOCKER + ["rm", "-f", container], env=environment,
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=30, check=False)
        except (OSError, subprocess.SubprocessError):
            print("Cleanup could not reach the local Docker daemon for " + container, file=sys.stderr)


if __name__ == "__main__":
    main()
