import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { crm } from './crm.mjs';

const provider = process.env.MODEL_PROVIDER || 'offline';
if (!['offline','openai'].includes(provider) || provider === 'openai' && !process.env.OPENAI_API_KEY) throw Error('Configure MODEL_PROVIDER and its required credentials.');
const engine = crm({ path:process.env.CRM_PATH || 'data/prewise.sqlite', provider,
  version:process.env.PROMPT_VERSION || 'v2', bookingUrl:process.env.BOOKING_URL });
const html = readFileSync(new URL('./demo.html', import.meta.url));
const publicErrors = { invalid_event:400,invalid_message:400,invalid_json:400,too_large:413,
  event_conflict:409,booking_not_offered:409,crm_write_failed:503 };
const reply = (res, status, obj) => {
  res.writeHead(status, { 'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store' });
  res.end(JSON.stringify(obj));
};

async function json(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16000) throw Error('too_large');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks)); } catch { throw Error('invalid_json'); }
}

const server = createServer(async (req,res) => {
  try {
    const method = req.method;
    const route = new URL(req.url,'http://localhost').pathname;
    if (method === 'GET' && route === '/') {
      res.writeHead(200, { 'Content-Type':'text/html; charset=utf-8' });
      return res.end(html);
    }
    if (method === 'GET' && route === '/health') return reply(res,200,{ ok:true, provider, prompt:process.env.PROMPT_VERSION || 'v2' });
    if (method === 'GET' && route === '/api/crm') return reply(res,200,engine.snapshot());
    if (method === 'POST' && route === '/api/leads') return reply(res,200,await engine.ingest(await json(req)));
    if (method === 'POST' && route === '/api/tick') return reply(res,200,await engine.tick());
    if (method === 'POST' && route === '/api/demo-booking') {
      const { leadId } = await json(req);
      if (typeof leadId !== 'string') throw Error('invalid_event');
      return reply(res,200,await engine.confirmBooking(leadId));
    }
    return reply(res,404,{ error:'not_found' });
  } catch (error) {
    return reply(res,publicErrors[error.message] ?? 500,{ error:publicErrors[error.message] ? error.message : 'unexpected_error' });
  }
});

const timer = setInterval(() => engine.tick().catch(() => process.stderr.write('Background CRM tick failed\n')), 15000);
timer.unref();
server.listen(Number(process.env.PORT || 8787),'127.0.0.1', () => {
  console.log('Prewise demo at http://127.0.0.1:' + server.address().port);
});
