import { mkdirSync, writeFileSync } from 'node:fs';
import { crm } from '../src/crm.mjs';
import { labels } from '../src/policy.mjs';
import { cases } from './dataset.mjs';

const provider = process.env.MODEL_PROVIDER || 'offline';
if (provider === 'openai' && !process.env.OPENAI_API_KEY) throw Error('Set OPENAI_API_KEY to run the live prompt comparison.');
const hook = process.env.EVAL_WEBHOOK_ORIGIN;
if (hook && !['localhost','127.0.0.1'].includes(new URL(hook).hostname)) throw Error('Use a local n8n instance for synthetic replay.');
if (hook && !process.env.EVAL_PROMPT_VERSION) throw Error('Set EVAL_PROMPT_VERSION to match the backend for each webhook run.');
const pct = (n,d) => d ? n / d : null;
const display = n => n === null ? 'N/A' : (n * 100).toFixed(1) + '%';
const versions = hook ? [process.env.EVAL_PROMPT_VERSION] : ['v1','v2'];
const runs = [];

for (const version of versions) {
  let now = Date.UTC(2026, 0, 1);
  const engine = hook ? null : crm({ provider, version, clock: () => now });
  const seen = new Map();
  const results = [];
  const matrix = Object.fromEntries(labels.map(label => [label, Object.fromEntries(labels.map(pred => [pred,0]))]));
  for (const row of cases) {
    const start = performance.now();
    const actual = hook ? await fetch(new URL('/webhook/prewise-' + row.payload.source, hook), {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(row.payload), signal:AbortSignal.timeout(30000)
    }).then(async response => {
      if (!response.ok) throw Error('Webhook failed ' + response.status + ' on ' + row.id);
      return response.json();
    }) : await engine.ingest(row.payload);
    const latencyMs = performance.now() - start;
    matrix[row.score][actual.score.label]++;
    const mismatchedFields = Object.keys(row.fields).filter(key => actual.fields[key] !== row.fields[key]);
    const identityOk = row.sameAs ? seen.get(row.sameAs) === actual.leadId && !!row.duplicate === !!actual.duplicate
      : ![...seen.values()].includes(actual.leadId);
    seen.set(row.id, actual.leadId);
    let timeoutOk = null;
    if (row.timeout && engine) {
      now += 25 * 3600000;
      await engine.tick();
      timeoutOk = engine.snapshot().activity.some(item => item.leadId === actual.leadId && item.event.startsWith('timer:') && item.action === row.timeout);
    }
    results.push({ id:row.id, category:row.category, expectedScore:row.score, predicted:actual.score.label,
      expectedRoute:row.route, route:actual.action, reason:actual.score.reason, confidence:actual.score.confidence,
      mismatchedFields, identityOk, timeoutOk, latencyMs, cost:actual.duplicate ? 0 : actual.cost, actualFields:actual.fields });
  }
  const snap = engine?.snapshot();
  const duplicateRows = results.filter(row => row.category === 'duplicate' || row.id === 'x5');
  const latencies = results.map(row => row.latencyMs).sort((a,b) => a-b);
  const failures = results.filter(row => row.predicted !== row.expectedScore || row.route !== row.expectedRoute ||
    row.mismatchedFields.length || !row.identityOk || row.timeoutOk === false);
  runs.push({ version, provider, transport:hook ? 'n8n webhook' : 'engine',
    count:results.length, scoreAccuracy:pct(results.length-results.filter(row=>row.predicted!==row.expectedScore).length,results.length),
    routing:pct(results.filter(row=>row.route===row.expectedRoute).length,results.length),
    fieldAccuracy:pct(results.length*7-results.reduce((sum,row)=>sum+row.mismatchedFields.length,0),results.length*7),
    duplicateAccuracy:pct(duplicateRows.filter(row=>row.identityOk).length,duplicateRows.length),
    perClass:Object.fromEntries(labels.map(label=>[label,{
      precision:pct(matrix[label][label],labels.reduce((sum,gold)=>sum+matrix[gold][label],0)),
      recall:pct(matrix[label][label],labels.reduce((sum,pred)=>sum+matrix[label][pred],0))
    }])),
    p50Ms:latencies[Math.ceil(latencies.length*.50)-1], p95Ms:latencies[Math.ceil(latencies.length*.95)-1],
    meanCost:results.some(row=>row.cost===null) ? null : results.reduce((sum,row)=>sum+row.cost,0)/results.length,
    matrix, failures, results, crm:snap ? { leads:snap.leads.length, outbox:snap.outbox.length, errors:snap.errors.length } : null });
  engine?.close();
}
const output = provider === 'offline' && !hook ? 'eval' : 'eval/live';
mkdirSync(output,{recursive:true});
const file = output + (hook ? '/webhook-' + versions[0] : '/results');
writeFileSync(file + '.json', JSON.stringify({ runs },null,2));
const lines = [
  '# Evaluation results','',
  'The 35 synthetic inputs use fixed labels for score, route and seven extraction fields. The intake-only safety cases are graded on the audited fallback fields. Duplicates and repeat events count as submissions. The timeout and identity assertions are reported in JSON.','',
  provider === 'offline' ? '**Offline measurements.** These compare two rule-based extraction baselines using the same downstream workflow. They provide no evidence about live LLM prompt quality. Run with an OpenAI key for a measured prompt comparison.'
    : '**Live provider measurements.** Both variants use the configured model on the same labelled inputs. Without configured token rates, cost is N/A.','',
  '| Variant | Score accuracy | Hot recall | Routing | Field accuracy | Dedup and replay | p50 / p95 ms | USD / lead |',
  '|---|---:|---:|---:|---:|---:|---:|---:|',
  ...runs.map(run=>'| '+[run.version,display(run.scoreAccuracy),display(run.perClass.Hot.recall),display(run.routing),
    display(run.fieldAccuracy),display(run.duplicateAccuracy),run.p50Ms.toFixed(2)+' / '+run.p95Ms.toFixed(2),run.meanCost===null?'N/A':run.meanCost.toFixed(6)].join(' | ')+' |'),
  '', 'The offline v2 baseline recognizes additional typo, Hinglish and Marathi evidence. Retain v2 for the offline demo. A live prompt selection requires live results. Hot recall is protected by accepting multiple combinations of strong signals and routing genuinely uncertain cases to clarification or human review. The labels drove baseline development, so a fresh holdout set is needed before production.', ''
];
for (const run of runs) {
  lines.push('## '+run.version,'','Rows are expected classes. Columns are predicted classes.','',
    '| Expected | Hot | Warm | Cold | Precision | Recall |','|---|---:|---:|---:|---:|---:|',
    ...labels.map(label=>'| '+[label,...labels.map(pred=>run.matrix[label][pred]),display(run.perClass[label].precision),display(run.perClass[label].recall)].join(' | ')+' |'),
    '', '### Errors and differences','',
    ...(run.failures.length ? run.failures.map(row=>'- '+row.id+' expected '+row.expectedScore+'/'+row.expectedRoute+' and observed '+row.predicted+'/'+row.route+
      (row.mismatchedFields.length ? '. Field mismatches include '+row.mismatchedFields.join(', ') : '')+'.') : ['The harness observed zero mismatches.']),'');
}
writeFileSync(file + '.md',lines.join('\n'));
console.table(runs.map(({version,scoreAccuracy,routing,fieldAccuracy,duplicateAccuracy,perClass})=>({version,scoreAccuracy,routing,fieldAccuracy,duplicateAccuracy,hotRecall:perClass.Hot.recall})));
