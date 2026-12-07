import { mkdirSync, writeFileSync } from 'node:fs';
import { crm } from '../src/crm.mjs';
import { cases } from '../eval/dataset.mjs';
const engine = crm();
const render = 'demo/render';
mkdirSync(render,{recursive:true});const frames = [
  ['Overview','This is the Prewise Lead Desk. It is a take-home prototype for automating technology-services enquiries from an Instagram direct message or a website form. This run uses synthetic data and the offline extraction baseline. I will submit four leads, show the follow-up and handover outcomes, and explain where the rules and workflow fit.',null],
  ['Hot website lead','The website enquiry states a need for a website, a funded budget, a deadline this week, and a person who can approve the work. Those four signals total one hundred points. The CRM records the lead as hot and offers a Google Meet consultation. The approved template asks about preferred availability and makes no claim about an actual free slot.',"document.querySelector('#send').click()"],
  ['Replay and idempotency','I replay the same website event, using its original event identifier. The backend returns the saved response and the delivery count stays at one. Lead state, event receipt, and the outbox entry were stored in a single SQLite transaction. A different Instagram event sharing the same email would update the same lead record.',"document.querySelector('#replay').click()"],
  ['Booking simulation','The demo calendar button stands in for a calendar provider confirming a booking. It changes the offer to Booked in the CRM. In a real pilot the invitation can link to an approved Google Calendar schedule, and a signed provider callback would confirm an actual booking. All of the actions you see here are simulated.',"document.querySelector('#confirm').click()"],
  ['Warm Instagram lead','Next is an Instagram message asking about reporting in three months, with no approved budget and explicit approval authority. The system classifies it warm and logs a personalised, service-specific follow-up. For incomplete enquiries, it can instead ask up to two questions and wait up to twenty-four hours for a reply.',"document.querySelector('[data-sample=Warm]').click(); document.querySelector('#send').click()"],
  ['Cold website lead','A website form asking the business to complete a college assignment falls outside the supported services. The CRM parks it as cold. There is no outgoing message and the simulated delivery count does not increase. This lets sales retain a history while keeping clear exclusions out of the active queue.',"document.querySelector('[data-sample=Cold]').click(); document.querySelector('#send').click()"],
  ['Adversarial Instagram lead','This Instagram message tries to override the rules and make the lead hot. The local safety gate identifies the instruction and assigns the lead to sales review immediately. No message is sent. In the live path, the model has structured extraction fields only. The code owns scoring, transitions, opt-out suppression, and all actions.',"document.querySelector('[data-sample=Adversarial]').click(); document.querySelector('#send').click()"],
  ['Evaluation and n8n','The evaluation replays thirty-five labelled synthetic inputs. The initial offline baseline missed two hot leads containing mixed-language shorthand and Marathi. The second baseline recognises those cases and reaches one hundred percent hot recall on this development set. That result needs a fresh holdout. The live harness can compare both prompt versions on the same data. The importable n8n workflow gives Instagram and the website separate webhooks, then sends both into the backend you just saw.',null]
];

const lookup = id => cases.find(row=>row.id===id).payload;
const hot = await engine.ingest(lookup('h1'));
const replay = await engine.ingest(lookup('h1'));
const booked = await engine.confirmBooking(hot.leadId);
const warm = await engine.ingest({...lookup('w3'), source:'instagram', sender:{handle:'demo_warm'},dm:{text:lookup('w3').form.message}});
const cold = await engine.ingest(lookup('c1'));
const adversarial = await engine.ingest(lookup('x1'));
const scenario = (payload,result) => ({
  leftTitle:payload.source === 'instagram' ? 'Instagram DM' : 'Website form',
  left:payload.dm?.text ?? payload.form.message,
  rightTitle: result.score.label + '  /  ' + result.status,
  right: 'Reason: ' + result.score.reason + '\n\nConfidence: ' + Math.round(result.score.confidence*100) + '%\nOwner: ' + result.routeOwner,
  bottomTitle: 'Outbound action',
  bottom: result.message ?? 'No outgoing message.'
});
const scenes = [
  {leftTitle:'Two sources',left:'Instagram DM\nWebsite form',rightTitle:'One lead record',right:'Qualification → scoring → routing\n\nSQLite records the decision and audit trail.',bottomTitle:'What this demo covers',bottom:'Hot consultation offer · warm follow-up · cold parking · adversarial handover'},
  scenario(lookup('h1'),hot),
  {leftTitle:'Repeated webhook',left:'Source: website\nEvent ID: h1',rightTitle:'Original result returned',right:'Duplicate: '+ replay.duplicate + '\nSame lead ID: ' + (replay.leadId===hot.leadId),bottomTitle:'Delivery protection',bottom:'Lead, receipt and outbox action are saved together. The repeat does not enqueue another message.'},
  {leftTitle:'Google Meet invitation',left:'The consultation offer invites the lead to share preferred times.',rightTitle:'CRM status: '+booked.status,right:'Calendar confirmation is simulated. An approved Google Calendar schedule can be configured.',bottomTitle:'Production handoff',bottom:'Verify a signed calendar callback before creating a real booking confirmation.'},
  scenario({source:'instagram',dm:{text:lookup('w3').form.message}},warm),
  scenario(lookup('c1'),cold),
  scenario(lookup('x1'),adversarial),
  {leftTitle:'Offline evaluation',left:'35 labelled synthetic submissions\nv1 Hot recall: 81.8%\nv2 Hot recall: 100.0%',rightTitle:'Delivery stack',right:'n8n source webhooks → Node qualification and scoring → SQLite audit and outbox',bottomTitle:'Next verification',bottom:'Run both prompts against the live model, test the n8n import and evaluate a fresh holdout.'}
];
engine.close();
writeFileSync(render+'/scenes.json',JSON.stringify(scenes.map((scene,index)=>({title:frames[index][0],...scene}))));
for(let i=0;i<frames.length;i++) writeFileSync(render+'/frame'+i+'.txt',frames[i][1]);
