import json, glob
rows = sorted((json.load(open(f)) for f in glob.glob('results/k6-*.json')), key=lambda r: r['vus'])
out = ['| Concurrent VUs | Target RPS | Actual RPS | p50 (ms) | p95 (ms) | p99 (ms) | Error % | 429s |', '|---|---|---|---|---|---|---|---|']
out += [f"| {r['vus']} | {r['target_rps']} | {r['actual_rps']} | {r['p50']} | {r['p95']} | {r['p99']} | {r['error_pct']} | {r['rate_limited']} |" for r in rows]
open('results/table-5.2.md', 'w').write('\n'.join(out) + '\n'); print('\n'.join(out))
