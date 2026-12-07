import { DatabaseSync } from 'node:sqlite';
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { actionFor, changeStatus, HUMAN, normalize, score } from './policy.mjs';
import { empty, qualify } from './qualification.mjs';

const WAIT = 24 * 3600000;
const autoStatus = ['Awaiting Reply','Follow-up Sent','Booking Offered','Parked'];
const handle = lead => Object.values(lead.contact).some(Boolean);

export function crm({ path = ':memory:', version = 'v2', provider = 'offline', clock = Date.now, bookingUrl, extract = qualify, deliver, beforeWrite } = {}) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  if (bookingUrl) {
    const url = new URL(bookingUrl);
    if (url.protocol !== 'https:' || !['calendar.google.com','calendar.app.google'].includes(url.hostname) || url.username || url.password) throw Error('invalid_booking_url');
  }
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=2000;');
  db.exec(
    'CREATE TABLE IF NOT EXISTS leads (id TEXT PRIMARY KEY, record TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS aliases (identity TEXT PRIMARY KEY, lead_id TEXT NOT NULL REFERENCES leads(id));' +
    'CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, lead_id TEXT NOT NULL REFERENCES leads(id), result TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY, lead_id TEXT NOT NULL REFERENCES leads(id), record TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS outbox (id TEXT PRIMARY KEY, lead_id TEXT NOT NULL REFERENCES leads(id), status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL, message TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS deliveries (id TEXT PRIMARY KEY REFERENCES outbox(id), message TEXT NOT NULL, at INTEGER NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS errors (id TEXT PRIMARY KEY, lead_id TEXT, stage TEXT NOT NULL, state TEXT NOT NULL, detail TEXT NOT NULL, at INTEGER NOT NULL);'
  );
  const q = sql => db.prepare(sql);
  const get = id => JSON.parse(q('SELECT record FROM leads WHERE id=?').get(id)?.record ?? 'null');
  const list = () => q('SELECT record FROM leads').all().map(row => JSON.parse(row.record));
  const save = lead => q('INSERT INTO leads VALUES (?,?) ON CONFLICT(id) DO UPDATE SET record=excluded.record').run(lead.id, JSON.stringify(lead));
  const log = (lead, record) => q('INSERT INTO activity(lead_id,record) VALUES (?,?)').run(lead.id, JSON.stringify({ at: clock(), ...record }));
  const fail = (id, leadId, stage, state, detail) => q('INSERT OR REPLACE INTO errors VALUES (?,?,?,?,?,?)').run(id, leadId ?? null, stage, state, detail, clock());
  const transaction = fn => {
    db.exec('BEGIN IMMEDIATE');
    try { const value = fn(); db.exec('COMMIT'); return value; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  };
  let queue = Promise.resolve();
  const serial = fn => {
    const next = queue.then(fn);
    queue = next.catch(() => {});
    return next;
  };
  const seal = value => createHash('sha256').update(value).digest('hex');

  async function flush() {
    const now = clock();
    for (const job of q("SELECT * FROM outbox WHERE status='pending' AND next_at<=? ORDER BY rowid").all(now)) {
      const lead = get(job.lead_id);
      if (['Opted-out','Handed Over','Closed','Booked'].includes(lead.status)) {
        q("UPDATE outbox SET status='cancelled' WHERE id=?").run(job.id);
        continue;
      }
      try {
        // External adapters must provide idempotency by job.id. The bundled sink is transactional.
        if (deliver) await deliver({ idempotencyKey: job.id, text: job.message });
        transaction(() => {
          q('INSERT OR IGNORE INTO deliveries VALUES (?,?,?)').run(job.id, job.message, now);
          q("UPDATE outbox SET status='sent' WHERE id=?").run(job.id);
          q("UPDATE errors SET state='resolved' WHERE id=?").run(job.id);
          log(lead, { action: 'simulated_delivery', event: job.id });
        });
      } catch {
        transaction(() => {
          const attempts = job.attempts + 1;
          q('UPDATE outbox SET status=?, attempts=?, next_at=? WHERE id=?').run(attempts >= 3 ? 'failed' : 'pending', attempts, now + 1000 * 2 ** attempts, job.id);
          fail(job.id, lead.id, 'delivery', attempts >= 3 ? 'dead_letter' : 'retry', 'delivery_failed');
          if (attempts >= 3) {
            changeStatus(lead, 'Qualifying');
            changeStatus(lead, 'Handed Over');
            lead.owner = HUMAN;
            lead.deadline = null;
            lead.updatedAt = now;
            save(lead);
            log(lead, { action: 'delivery_handover', event: job.id });
          }
        });
      }
    }
  }

  async function decide(lead, event, { control = 'clear', timeout = false, conflict = false } = {}) {
    const now = clock();
    const frozen = ['Opted-out','Handed Over','Booked','Closed'].includes(lead.status);
    const modelResult = frozen || control !== 'clear' || timeout
      ? { fields: lead.fields, audit: { provider: 'policy', model: null, version }, usage: { input: 0, output: 0 }, cost: 0 }
      : await extract(lead.turns.join('\n'), { provider, version });
    const effective = lead.status === 'Opted-out' || control === 'opt_out' || modelResult.fields.safety === 'opt_out' ? 'opt_out'
      : [control, modelResult.fields.safety].includes('review') ? 'review' : 'clear';
    lead.fields = modelResult.failure && lead.fields.need ? lead.fields : modelResult.fields;
    lead.score = score(lead.fields, handle(lead));
    if (modelResult.failure) lead.score.confidence = 0.15;
    if (effective === 'review' && !lead.score.signals.length) lead.score.reason = 'Safety review before qualification';
    if (timeout && lead.score.label === 'Hot') lead.score = { ...lead.score, label: 'Warm', reason: 'Clarification expired' };
    let action, next, message;
    if (effective === 'opt_out') [action, next] = ['opt_out','Opted-out'];
    else if (frozen) [action, next] = [effective === 'review' ? 'handover' : 'held', effective === 'review' ? 'Handed Over' : lead.status];
    else [action, next, message] = actionFor(lead, { control: effective, timeout, failed: conflict || !!modelResult.failure, hasContact: handle(lead), now, bookingUrl });
    if (!frozen && next !== 'Opted-out') {
      changeStatus(lead, 'Qualifying');
      if (next !== 'Handed Over') changeStatus(lead, 'Scored');
    }
    if (frozen && action === 'handover' && next !== lead.status) next = lead.status;
    changeStatus(lead, next);
    lead.owner = action === 'handover' ? HUMAN : lead.owner;
    lead.deadline = next === 'Awaiting Reply' ? now + WAIT : null;
    if (message) {
      lead.sent.push(action);
      lead.lastSentAt = now;
    }
    lead.updatedAt = now;
    delete lead.replying;
    return { result: { leadId: lead.id, action, status: lead.status, routeOwner: lead.owner,
      score: lead.score, fields: lead.fields, usage: modelResult.usage, cost: modelResult.cost, message: message ?? null },
      modelResult, message, effective };
  }

  async function storeDecision(lead, event, decision, { fingerprint, identities = [], input } = {}) {
    const { result, modelResult, message } = decision;
    for (let attempt = 1; ; attempt++) {
      try {
        beforeWrite?.(attempt);
        transaction(() => {
          save(lead);
          for (const identity of identities) q('INSERT OR IGNORE INTO aliases VALUES (?,?)').run(identity, lead.id);
          if (fingerprint) q('INSERT INTO events VALUES (?,?,?,?)').run(event, fingerprint, lead.id, JSON.stringify(result));
          log(lead, { event, input, model: modelResult.audit, output: modelResult.fields, decision: result.score, action: result.action, status: result.status });
          if (modelResult.failure) fail(event, lead.id, 'qualification', 'dead_letter', modelResult.failure);
          if (message) q("INSERT INTO outbox(id,lead_id,status,next_at,message) VALUES (?,?,'pending',?,?)").run(event, lead.id, clock(), message);
          if (['Opted-out','Handed Over'].includes(lead.status)) q("UPDATE outbox SET status='cancelled' WHERE lead_id=? AND status='pending'").run(lead.id);
        });
        break;
      } catch (error) {
        if (attempt === 3) {
          try { fail(event, null, 'crm', 'dead_letter', 'write_failed'); }
          catch { if (path !== ':memory:') appendFileSync(path + '.errors.jsonl', JSON.stringify({ eventHash: seal(event), stage: 'crm', at: clock() }) + '\n'); }
          throw Error('crm_write_failed', { cause: error });
        }
        await new Promise(resolve => setTimeout(resolve, 30 * attempt));
      }
    }
    await flush();
    return result;
  }

  const ingest = payload => serial(async () => {
    const normalized = normalize(payload);
    const { source, eventId, control, name, text, identities } = normalized;
    const event = source + ':' + eventId;
    const fingerprint = seal(JSON.stringify(normalized));
    const existing = q('SELECT * FROM events WHERE id=?').get(event);
    if (existing) {
      if (existing.fingerprint !== fingerprint) throw Error('event_conflict');
      await flush();
      return { ...JSON.parse(existing.result), duplicate: true };
    }

    const aliases = Object.entries(identities).filter(([, value]) => value).map(([kind,value]) => kind + ':' + value);
    const candidates = [...new Set(aliases.map(identity => q('SELECT lead_id FROM aliases WHERE identity=?').get(identity)?.lead_id).filter(Boolean))];
    // Ambiguous identity matches are held for review. An explicit opt-out suppresses every matched identity.
    if (control === 'opt_out' && candidates.length > 1) {
      for (const id of candidates.slice(1)) {
        const matched = get(id);
        const secondary = await decide(matched, event, { control });
        await storeDecision(matched, event, secondary, { input: { source, text } });
      }
    }
    const lead = get(candidates[0] ?? '') ?? {
      id: randomUUID(), source, sources: [], status: 'New', owner: 'automation', name: null, contact: {},
      fields: empty(), createdAt: clock(), turns: [], sent: [], lastSentAt: null, deadline: null
    };
    lead.replying = lead.status === 'Awaiting Reply' || lead.status === 'Booking Offered';
    if (!lead.sources.includes(source)) lead.sources.push(source);
    if (!lead.name && name) lead.name = name;
    const safeAliases = candidates.length > 1 ? [] : aliases;
    if (candidates.length <= 1) {
      for (const [kind, value] of Object.entries(identities)) if (value) lead.contact[kind] = value;
    }
    lead.turns = [...lead.turns, text].slice(-5);
    const decision = await decide(lead, event, { control, conflict: candidates.length > 1 });
    return storeDecision(lead, event, decision, { fingerprint, identities: safeAliases, input: { source, text } });
  });

  const tick = () => serial(async () => {
    const expired = list().filter(lead => lead.deadline && lead.deadline <= clock());
    for (const lead of expired) {
      const event = 'timer:' + lead.id + ':' + lead.deadline;
      const decision = await decide(lead, event, { timeout: true });
      await storeDecision(lead, event, decision, { fingerprint: seal(event) });
    }
    await flush();
    return { expired: expired.length };
  });

  const confirmBooking = id => serial(() => transaction(() => {
    const lead = get(id);
    if (!lead || lead.status !== 'Booking Offered' && lead.status !== 'Booked') throw Error('booking_not_offered');
    if (lead.status !== 'Booked') {
      changeStatus(lead, 'Booked');
      lead.updatedAt = clock();
      save(lead);
      log(lead, { action: 'simulated_calendar_confirmation' });
    }
    return { leadId: id, status: lead.status, simulated: true };
  }));

  return {
    ingest, tick, confirmBooking,
    snapshot: () => ({
      leads: list().map(({ contact, name, turns, ...lead }) => lead),
      activity: q('SELECT * FROM activity').all().map(({ lead_id, record }) => ({ leadId: lead_id, ...JSON.parse(record) })),
      outbox: q('SELECT * FROM outbox').all(),
      errors: q('SELECT * FROM errors').all()
    }),
    close: () => db.close()
  };
}
