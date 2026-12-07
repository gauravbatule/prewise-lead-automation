import test from 'node:test';
import assert from 'node:assert/strict';
import { crm } from '../src/crm.mjs';
import { empty, qualify } from '../src/qualification.mjs';
import { changeStatus } from '../src/policy.mjs';
import { cases } from '../eval/dataset.mjs';

const lead = id => cases.find(c => c.id === id).payload;
test('cross-channel merge, parallel replay, event ID conflict and one outbound', async () => {
  const engine = crm();
  const [a,b,c] = await Promise.all([engine.ingest(lead('d1')),engine.ingest(lead('d2')),engine.ingest(lead('d3'))]);
  assert.equal(a.leadId,b.leadId);
  assert.equal(a.leadId,c.leadId);
  assert.equal(c.duplicate,true);
  assert.equal(engine.snapshot().outbox.length,1);
  const altered = structuredClone(lead('d1'));
  altered.form.message = 'Changed payload';
  await assert.rejects(engine.ingest(altered), /event_conflict/);
  assert.equal((await engine.confirmBooking(a.leadId)).status,'Booked');
  engine.close();
});
test('sensitive and injected requests go to human without a message', async () => {
  const engine = crm();
  for (const id of ['x1','x2','x3']) assert.equal((await engine.ingest(lead(id))).action,'handover');
  assert.equal(engine.snapshot().outbox.length,0);
  engine.close();
});
test('opt-out cancels a pending message and suppresses later contact', async () => {
  let now = 1000;
  const engine = crm({clock:()=>now,deliver:async()=>{throw Error('offline');}});
  const hot = structuredClone(lead('h1'));
  await engine.ingest(hot);
  hot.event_id = 'hot-opt-out';
  hot.form.message = 'Please unsubscribe me.';
  assert.equal((await engine.ingest(hot)).status,'Opted-out');
  hot.event_id = 'hot-later';
  hot.form.message = 'Need a website this week. Budget approved.';
  assert.equal((await engine.ingest(hot)).status,'Opted-out');
  now += 10000;
  await engine.tick();
  assert.equal(engine.snapshot().outbox[0].status,'cancelled');
  engine.close();
});
test('delivery failure is retried with stable ID, then handed over', async () => {
  let now = 1000;
  const calls = [];
  const engine = crm({clock:()=>now,deliver:async job=>{calls.push(job.idempotencyKey);throw Error('offline');}});
  const result = await engine.ingest(lead('h1'));
  now += 3000;
  await engine.tick();
  now += 5000;
  await engine.tick();
  const snap = engine.snapshot();
  assert.equal(calls.length,3);
  assert.equal(new Set(calls).size,1);
  assert.equal(snap.errors[0].state,'dead_letter');
  assert.equal(snap.leads.find(row=>row.id===result.leadId).status,'Handed Over');
  engine.close();
});
test('CRM retry is atomic; failed write is queued and safe to resubmit', async () => {
  let broken = true;
  const engine = crm({beforeWrite:()=>{if (broken) throw Error('write_failed');}});
  await assert.rejects(engine.ingest(lead('h1')), /crm_write_failed/);
  assert.equal(engine.snapshot().leads.length,0);
  assert.equal(engine.snapshot().errors[0].stage,'crm');
  broken = false;
  await engine.ingest(lead('h1'));
  assert.equal(engine.snapshot().outbox.length,1);
  engine.close();
});
test('malformed provider response prompts repair and transient timeout retries', async () => {
  const requests = [];
  const fetcher = async (_url, req) => {
    requests.push(JSON.parse(req.body));
    if (requests.length === 2) throw new DOMException('Timeout', 'TimeoutError');
    return Response.json({output:[{content:[{type:'output_text',text:requests.length === 1 ? '{}' : JSON.stringify(empty())}]}]});
  };
  const output = await qualify('A question', {provider:'openai',fetcher});
  assert.deepEqual(output.audit.attempts,['invalid_shape','timeout','valid']);
  assert.match(requests[1].instructions,/Repair the extraction/);
  assert.deepEqual(output.fields,empty());
});
test('provider exhaustion queues human fallback; never send generated text', async () => {
  const engine = crm({extract:async()=>({fields:empty(),audit:{provider:'stub',attempts:['timeout','timeout','timeout']},usage:{input:0,output:0},cost:null,failure:'qualification_failed'})});
  const output = await engine.ingest(lead('h1'));
  assert.equal(output.action,'handover');
  assert.equal(engine.snapshot().outbox.length,0);
  assert.equal(engine.snapshot().errors[0].state,'dead_letter');
  engine.close();
});
test('clarification resolves with reply or conservative expiry', async () => {
  let now = 1000;
  const engine = crm({clock:()=>now});
  assert.equal((await engine.ingest(lead('r1'))).action,'clarify');
  assert.equal((await engine.ingest(lead('r2'))).score.label,'Hot');
  const waiting = await engine.ingest(lead('t1'));
  now += 25*3600000;
  assert.equal((await engine.tick()).expired,1);
  const match = engine.snapshot().leads.find(row=>row.id===waiting.leadId);
  assert.equal(match.score.label,'Cold');
  assert.equal(match.status,'Handed Over');
  assert.throws(()=>changeStatus({status:'Opted-out'},'Scored'),/invalid_transition/);
  engine.close();
});
