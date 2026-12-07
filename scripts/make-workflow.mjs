import { writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const nodes = [];
const connections = {};
function node(name, type, typeVersion, position, parameters, extra={}) {
  nodes.push({ id:randomUUID(), name, type:'n8n-nodes-base.'+type, typeVersion, position, parameters, ...extra });
  return name;
}
function wire(from,to) {
  connections[from] = { main:[[{node:to,type:'main',index:0}]] };
}

for (const [label,source,y] of [['Instagram','instagram',0],['Website','website',240]]) {
  const trigger = node(label+' intake','webhook',2,[0,y],{ httpMethod:'POST',path:'prewise-'+source,responseMode:'responseNode',options:{} },{ webhookId:randomUUID() });
  const tag = node('Set '+label+' source','code',2,[240,y],{ jsCode:"return $input.all().map(item => ({json:{...item.json.body,source:'"+source+"'}}));" });
  wire(trigger,tag);
  wire(tag,'Qualification and CRM');
}
const request = node('Qualification and CRM','httpRequest',4.2,[490,120], {
  method:'POST',url:'http://127.0.0.1:8787/api/leads',sendBody:true,specifyBody:'json',jsonBody:'={{ JSON.stringify($json) }}',
  options:{timeout:27000,response:{response:{fullResponse:true,neverError:true,responseFormat:'json'}}}
});
const respond = node('Return score and disposition','respondToWebhook',1.4,[730,120],{
  respondWith:'json',responseBody:'={{ $json.body }}',options:{responseCode:'={{ $json.statusCode }}'}
});
wire(request,respond);
writeFileSync('n8n/prewise-intake.json',JSON.stringify({
  id:'prewiseLeadIntake',name:'Prewise Lead Intake',nodes,connections,active:false,settings:{executionOrder:'v1',saveDataErrorExecution:'none',saveDataSuccessExecution:'none',saveManualExecutions:false},
  pinData:{}
},null,2)+'\n');

