import { mask, safety } from './qualification.mjs';

const emailPattern = /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i;
const phonePattern = /^\+[1-9]\d{7,14}$/;

export function normalize(payload) {
  const { source, event_id: eventId } = payload ?? {};
  if (!['instagram','website'].includes(source) || typeof eventId !== 'string' || !/^[\w.-]{1,100}$/.test(eventId)) throw Error('invalid_event');
  const fromInstagram = source === 'instagram';
  const contact = fromInstagram ? payload.sender ?? {} : payload.form ?? {};
  const message = fromInstagram ? payload.dm?.text : payload.form?.message;
  if (typeof message !== 'string' || !message.trim() || message.length > 4000) throw Error('invalid_message');
  const string = value => typeof value === 'string' ? value.trim() : '';
  const email = string(contact.email || message.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i)?.[0]).toLowerCase();
  const phone = string(contact.phone).replace(/[\s()-]/g, '');
  const handle = fromInstagram ? string(contact.handle).replace(/^@/, '').toLowerCase() : '';
  const name = string(contact.name).slice(0, 80) || null;
  const identities = {
    email: email.length <= 254 && emailPattern.test(email) ? email : null,
    phone: phonePattern.test(phone) ? phone : null,
    instagram: /^[a-z0-9_.]{1,30}$/.test(handle) ? handle : null
  };
  const control = contact.opt_out === true ? 'opt_out' : safety(message);
  return { source, eventId, name, identities, text: mask(message), control };
}

const transitions = {
  New: ['Qualifying','Opted-out'], Qualifying: ['Scored','Handed Over','Opted-out'],
  Scored: ['Awaiting Reply','Follow-up Sent','Booking Offered','Parked','Handed Over','Opted-out'],
  'Awaiting Reply': ['Qualifying','Opted-out'], 'Follow-up Sent': ['Qualifying','Opted-out'],
  'Booking Offered': ['Qualifying','Opted-out','Booked'], Parked: ['Qualifying','Opted-out'],
  'Handed Over': ['Opted-out','Closed'], Booked: ['Opted-out','Closed'],
  'Opted-out': [], Closed: ['Opted-out']
};
export function changeStatus(lead, next) {
  if (lead.status === next) return;
  if (!transitions[lead.status]?.includes(next)) throw Error('invalid_transition');
  lead.status = next;
}

export const labels = ['Hot','Warm','Cold'];
export const HUMAN = 'sales-review';
export const CAP = 3;

export function score(fields, hasContact) {
  const weights = {
    in_scope: fields.need && fields.need !== 'out_of_scope' ? 35 : 0,
    funded: fields.budget === 'funded' ? 25 : 0,
    urgent: fields.timeline === 'urgent' ? 25 : fields.timeline === 'planned' ? 10 : 0,
    authority: fields.decisionMaker === 'yes' ? 15 : 0
  };
  const signals = Object.entries(weights).filter(([, points]) => points > 0).map(([key, points]) => key + '=' + points);
  const points = Object.values(weights).reduce((sum, weight) => sum + weight, 0);
  const excluded = fields.need === 'out_of_scope' || fields.timeline === 'exploring' && fields.budget !== 'funded' && fields.decisionMaker !== 'yes';
  const label = excluded ? 'Cold' : weights.in_scope && points >= 75 ? 'Hot' : weights.in_scope ? 'Warm' : 'Cold';
  const detailCount = [fields.budget, fields.timeline, fields.decisionMaker].filter(Boolean).length;
  const confidence = fields.need === 'out_of_scope' ? 0.95 : !fields.need ? 0.25
    : Math.round((0.52 + 0.12 * detailCount + 0.07 * Number(hasContact)) * 100) / 100;
  return { label, points, confidence, signals, reason: excluded ? 'Explicit exclusion or exploratory intent' : signals.join(', ') || 'Service need unconfirmed' };
}

const service = { web: 'website project', automation: 'workflow automation project', data: 'data and analytics project', security: 'security review' };
export function actionFor(lead, { control, timeout, failed, hasContact, now, bookingUrl }) {
  if (control === 'opt_out') return ['opt_out','Opted-out'];
  if (lead.status === 'Handed Over' || lead.status === 'Closed' || lead.status === 'Booked') return ['held', lead.status];
  if (control === 'review' || failed || !hasContact) return ['handover','Handed Over'];
  if (lead.score.label === 'Cold' && lead.fields.need && lead.score.confidence >= 0.5) return ['park','Parked'];
  if (lead.sent.length >= CAP) return ['handover','Handed Over'];
  const { need, budget, timeline } = lead.fields;
  if (!timeout && !lead.sent.includes('clarify') && lead.score.label !== 'Hot') {
    const questions = [
      !need && 'What service or project do you need help with?',
      !budget && 'What budget range should we plan around?',
      !timeline && 'When would you like the work to start?'
    ].filter(Boolean).slice(0, 2);
    if (questions.length) return ['clarify','Awaiting Reply','Thanks for reaching out. ' + questions.join(' ')];
  }
  if (lead.score.confidence < 0.58) return ['handover','Handed Over'];
  if (lead.lastSentAt && now - lead.lastSentAt < 3600000 && lead.score.label !== 'Hot' && !lead.replying) return ['cooldown','Parked'];
  if (lead.score.label === 'Hot') {
    if (lead.sent.includes('book')) return ['booking_pending','Booking Offered'];
    const link = bookingUrl ? ' Choose an available time here: ' + bookingUrl : ' Reply with your preferred times and time zone. This demo records requests without reserving a calendar slot.';
    return ['book','Booking Offered','Thanks for sharing your ' + service[need] + ' requirements. Would you like a Google Meet consultation?' + link];
  }
  if (lead.score.label === 'Warm' && !lead.sent.includes('warm')) {
    return ['warm','Follow-up Sent','Thanks for your interest in a ' + service[need] + '. If you would like us to review the scope, please reply with the outcome you want to achieve.'];
  }
  return ['park','Parked'];
}

