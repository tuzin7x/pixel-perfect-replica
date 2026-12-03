import json
import os
import urllib.request
from datetime import datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

zone = ZoneInfo('America/Sao_Paulo')
today = datetime.now(zone).date()
yesterday = today - timedelta(days=1)
payload = {'day': yesterday.isoformat(),
           'from': int(datetime.combine(yesterday, time.min, zone).timestamp()*1000),
           'through': int(datetime.combine(today, time.min, zone).timestamp()*1000)}
key = (Path(os.environ['CREDENTIALS_DIRECTORY'])/'bank-key').read_text().strip()
request = urllib.request.Request('http://127.0.0.1:17656/internal/bank/daily',
    data=json.dumps(payload).encode('utf-8'),headers={'Authorization':'Bearer '+key,'Content-Type':'application/json'})
with urllib.request.urlopen(request,timeout=30) as response:
    state = json.load(response).get('status')
    if state not in ('delivered','already_claimed'):
        raise SystemExit('Telegram não confirmou o fechamento')
    print(json.dumps({'day':yesterday.isoformat(),'status':state}))
