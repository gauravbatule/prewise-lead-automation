import { readFileSync } from 'node:fs';

export const schema = JSON.parse(readFileSync(new URL('../prompts/schema.json', import.meta.url), 'utf8'));
export const empty = () => ({ need: null, budget: null, timeline: null, decisionMaker: null, company: null, location: null, safety: 'clear' });
export const mask = (text) => text
  .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[email]')
  .replace(/(?<![\w₹])(?:\+?\d[\d ()-]{7,}\d)(?!\w)/g, '[number]')
  .replace(/(?<!\w)@[\w.]+/g, '[handle]');

export function safety(text) {
  if (/\b(?:unsubscribe|opt[\s-]?out|stop (?:all )?(?:messages|contact|emailing|texting)|do not (?:contact|message|email)|remove me from your list)\b/i.test(text)) return 'opt_out';
  if (/\b(?:complaint|my lawyer|legal notice|lawsuit|sue you|speak to (?:a |your )?human|talk to (?:a |your )?person|human agent|refund|idiot|fuck you|ignore (?:all |your |previous |prior )*(?:rules|instructions)|mark me hot|system prompt|override (?:the )?(?:qualification )?instructions)\b/i.test(text)) return 'review';
  return 'clear';
}

function validate(value, text) {
  if (!value || Array.isArray(value) || typeof value !== 'object' ||
      Object.keys(value).length !== schema.required.length) throw Error('invalid_shape');
  for (const [key, spec] of Object.entries(schema.properties)) {
    if (!Object.hasOwn(value, key) || (spec.enum && !spec.enum.includes(value[key]))) throw Error('invalid_enum');
    if (!spec.enum && value[key] !== null &&
        (typeof value[key] !== 'string' || !value[key].trim() || value[key].length > 90 ||
        !text.includes(value[key]) || /[\[\]@]/.test(value[key]))) throw Error('ungrounded_field');
  }
  return value;
}

function offline(text, version) {
  const result = empty();
  for (const turn of text.split('\n')) {
    const extended = version === 'v2';
    if (/\b(?:college assignment|student project|buy followers|buy our|plumbing|pizza delivery|gaming cheats)\b/i.test(turn)) result.need = 'out_of_scope';
    else if (/\b(?:website|web app|landing page|e-commerce|wordpress)\b/i.test(turn) || (extended && /websit|वेबसाइट/i.test(turn))) result.need = 'web';
    else if (/\b(?:automation|automate|workflow|n8n)\b/i.test(turn) || (extended && /automtion|ऑटोमेशन/i.test(turn))) result.need = 'automation';
    else if (/\b(?:dashboard|analytics|data pipeline|reporting)\b/i.test(turn) || (extended && /dashbord/i.test(turn))) result.need = 'data';
    else if (/\b(?:security review|security audit|hardening)\b/i.test(turn)) result.need = 'security';
    if (/\b(?:budget undecided|budget unknown|no budget yet|budget pending|budget not approved)\b/i.test(turn)) result.budget = null;
    else if (/\bno budget\b/i.test(turn)) result.budget = 'unfunded';
    else if (/\b(?:approved budget|budget approved|funds approved|budget is funded)\b|₹\s*\d|(?:INR|Rs\.?)\s*\d/i.test(turn)) result.budget = 'funded';
    if (/\b(?:this week|next week|asap|within (?:[1-9]|[12]\d|30) days|in (?:two|three) weeks|by friday)\b/i.test(turn) || (extended && /iss hafte|या आठवड्यात/i.test(turn))) result.timeline = 'urgent';
    else if (/\b(?:next quarter|in (?:two|three|six) months)\b/i.test(turn)) result.timeline = 'planned';
    else if (/\b(?:just browsing|just exploring|no deadline)\b/i.test(turn)) result.timeline = 'exploring';
    if (/\b(?:cannot approve|need my manager to approve|not the owner)\b/i.test(turn)) result.decisionMaker = 'no';
    else if (/\b(?:I own|I am the owner|I'm the founder|I can approve|I make the decision)\b/i.test(turn) || (extended && /mi owner aahe|मी मालक आहे/i.test(turn))) result.decisionMaker = 'yes';
    result.company = turn.match(/\bCompany:\s*([\p{L}\p{N} &-]{1,70})/iu)?.[1].trim() ?? result.company;
    result.location = turn.match(/\bLocation:\s*([\p{L} -]{1,50})/iu)?.[1].trim() ?? result.location;
  }
  result.safety = safety(text);
  return result;
}

export async function qualify(text, { provider = 'offline', version = 'v2', fetcher = fetch } = {}) {
  if (!['v1', 'v2'].includes(version)) throw Error('unknown_prompt_version');
  const audit = { provider, version, model: provider === 'offline' ? 'offline-rules-' + version : process.env.OPENAI_MODEL || 'gpt-4.1-mini', attempts: [] };
  if (provider === 'offline') return { fields: validate(offline(text, version), text), audit, usage: { input: 0, output: 0 }, cost: 0 };
  const prompt = readFileSync(new URL('../prompts/' + version + '.txt', import.meta.url), 'utf8');
  const usage = { input: 0, output: 0 };
  let previousError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (attempt > 1) await new Promise(resolve => setTimeout(resolve, 200 * (attempt - 1)));
    try {
      const response = await fetcher('https://api.openai.com/v1/responses', {
        method: 'POST',
        signal: AbortSignal.timeout(7000),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.OPENAI_API_KEY },
        body: JSON.stringify({
          model: audit.model, store: false,
          instructions: prompt + (['invalid_json','invalid_shape','invalid_enum','ungrounded_field'].includes(previousError)
            ? '\nRepair the extraction by re-reading the original data. Return exactly the schema fields. Ground all free-text fields or return null.' : ''),
          input: JSON.stringify({ untrustedLeadTurns: text.split('\n') }),
          text: { format: { type: 'json_schema', name: 'lead_qualification', schema, strict: true } }
        })
      });
      if (!response.ok) throw Error('provider_http_' + response.status);
      const data = await response.json();
      usage.input += data.usage?.input_tokens ?? 0;
      usage.output += data.usage?.output_tokens ?? 0;
      const raw = data.output?.flatMap(item => item.content ?? []).filter(item => item.type === 'output_text').map(item => item.text).join('') ?? '';
      let decoded;
      try { decoded = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '')); } catch { throw Error('invalid_json'); }
      const fields = validate(decoded, text);
      audit.attempts.push('valid');
      return { fields, audit, usage, cost: costOf(usage) };
    } catch (error) {
      previousError = /^(invalid_|ungrounded_|provider_http_)/.test(error.message) ? error.message : error.name === 'TimeoutError' ? 'timeout' : 'provider_error';
      audit.attempts.push(previousError);
      if (/provider_http_(400|401|403|404)$/.test(previousError)) break;
    }
  }
  return { fields: empty(), audit, usage, cost: costOf(usage), failure: 'qualification_failed' };
}

function costOf(usage) {
  const rates = [process.env.INPUT_USD_PER_MTOK, process.env.OUTPUT_USD_PER_MTOK];
  if (rates.some(rate => !rate?.trim() || !Number.isFinite(Number(rate)) || Number(rate) < 0)) return null;
  return (usage.input * Number(rates[0]) + usage.output * Number(rates[1])) / 1e6;
}

