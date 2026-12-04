/* Real HTTP + disk + Mongo verification against the disposable local fixture only. */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { MongoClient, ObjectId } = require('../../server/node_modules/mongodb');
const { createRequestOfflineStore } = require('../server/requestOfflineStore');
const { createRequestOfflineService } = require('../server/requestOfflineService');

const baseUrl = 'http://127.0.0.1:5003/api';
const mongoUri = 'mongodb://127.0.0.1:27028/ullal_forms_qa_20261116?replicaSet=ullal_forms_qa';
const directory = path.resolve(__dirname, '../qa/offline-workflows-2026-11-17');
const passed = [];
const check = name => { passed.push(name); console.log(`PASS ${name}`); };

async function run() {
  const health = await (await fetch(`${baseUrl.replace('/api', '')}/__qa/status`)).json();
  assert.equal(health.database, 'ullal_forms_qa_20261116');
  assert.equal(health.host, '127.0.0.1');
  assert.equal(health.providers.outboundSends, 0);
  const connection = await new MongoClient(mongoUri).connect();
  try {
    const db = connection.db();
    const login = await (await fetch(`${baseUrl}/member/login`, { method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone:'9900001001',password:'QaLocalOnly!2026'}) })).json();
    assert.equal(typeof login.token, 'string');
    const token = login.token;
    const api = async (route,method='GET',body) => {
      const response = await fetch(`${baseUrl}${route}`, {method,headers:{'Content-Type':'application/json','auth-token':token},...(body ? {body:JSON.stringify(body)} : {})});
      return {status:response.status,data:await response.json()};
    };
    const template = await db.collection('users').findOne({doorNumber:'QA-SPARE-01'});
    assert.ok(template);
    const fixtures = [];
    async function seed(kind,label) {
      const now = new Date();
      const user = {...template,_id:new ObjectId(),doorNumber:`QA-OFFLINE-${label}-${Date.now()}`,form_no:`QA-OFFLINE-${label}-${Date.now()}`,houseOwnerName:`QA Offline ${label}`,totalYearsOfResidence:0,mobileNumber:'9900002999',members:template.members.map(member=>({...member,_id:new ObjectId(),status:'Active',maritalStatus:'Unmarried'})),createdAt:now,updatedAt:now};
      await db.collection('users').insertOne(user);
      const common = {_id:new ObjectId(),user_id:user._id,doorNumber:user.doorNumber,houseOwnerName:user.houseOwnerName,mohalla_id:user.mohalla_id,status:'Pending',createdAt:now,updatedAt:now};
      let record, collection, list, route, body;
      if(kind==='profile') {
        collection='update_requests';list='/user/update-requests';route='/user/process-update-request/';body={approvedFields:{totalYearsOfResidence:true},editedData:{totalYearsOfResidence:4}};
        record={...common,oldData:{totalYearsOfResidence:0},newData:{totalYearsOfResidence:4}};
      } else if(kind==='aid') {
        collection='marriage_aids';list='/marriage-aid/all-requests';route='/marriage-aid/process/';body={status:'Approved',approvedAmount:12000};
        record={...common,memberId:String(user.members[1]._id),memberName:user.members[1].fullName,applicantName:user.houseOwnerName,contactMobile:user.mobileNumber,spouseName:'QA Fictional Groom',marriageDate:'2027-01-01',requestedAmount:12000,approvedAmount:0};
      } else {
        collection='demise_reports';list='/demise-report/all';route='/demise-report/process/';body={action:'REJECT',rejectionReason:'QA ONLY: please correct the date.'};
        record={...common,form_no:user.form_no,memberId:String(user.members[0]._id),deceasedName:user.members[0].fullName,relationToOwner:user.members[0].relationToOwner,dateOfDeath:'2026-11-16'};
      }
      await db.collection(collection).insertOne(record);
      const fixture={kind,collection,list,route:route+record._id,body,record,user};fixtures.push(fixture);return fixture;
    }
    await fs.mkdir(directory,{recursive:true});
    const cacheDirectory=await fs.mkdtemp(path.join(directory,'integration-cache-'));
    const store=createRequestOfflineStore({directory:cacheDirectory});
    let verified, offline=false, loseNextResponse=false;
    let posts=0;
    const options={baseUrl,store,getToken:()=>token,getVerifiedSession:()=>verified,saveVerifiedSession:value=>{verified=value;},fetchImpl:async(url,input)=>{
      if(offline) throw Error('Simulated disconnected desktop');
      if(input.method==='POST') posts++;
      const result=await fetch(url,input);
      if(input.method==='POST' && loseNextResponse) {loseNextResponse=false;await result.text();throw Error('Accepted response lost during disconnect');}
      return result;
    }};
    let service=createRequestOfflineService(options);
    for(const kind of ['profile','aid','demise']) {
      const f=await seed(kind,kind.toUpperCase());
      assert.equal((await service.request({route:f.list})).status,200);
      offline=true;
      const queued=await service.request({route:f.route,method:'POST',body:f.body});assert.equal(queued.status,202);
      assert.equal((await db.collection(f.collection).findOne({_id:f.record._id})).status,'Pending');
      const cached=await service.request({route:f.list});assert.equal(cached.data.offline.source,'cache');
      service=createRequestOfflineService({...options,store:createRequestOfflineStore({directory:cacheDirectory})});
      // Store methods are stateless and read the durable file on every call.
      assert.equal((await service.status()).pending.length,1);
      offline=false;await service.sync();
      assert.equal((await service.status()).pending.length,0);
      const saved=await db.collection(f.collection).findOne({_id:f.record._id});
      assert.equal(saved.status,kind==='demise'?'Rejected':'Approved');assert.ok(saved.clientDecisionId);assert.ok(saved.reviewFingerprint);
      if(kind==='aid') assert.equal(saved.approvedAmount,12000);
      if(kind==='profile') assert.equal((await db.collection('users').findOne({_id:f.user._id})).totalYearsOfResidence,4);
      check(`${kind}: cached read, durable offline decision, restart, reconnect, server acknowledgement`);
    }
    const lost=await seed('profile','LOST-RESPONSE');await service.request({route:lost.list});loseNextResponse=true;
    assert.equal((await service.request({route:lost.route,method:'POST',body:lost.body})).status,202);
    const accepted=await db.collection(lost.collection).findOne({_id:lost.record._id});assert.equal(accepted.status,'Approved');
    await service.sync();assert.equal((await service.status()).pending.length,0);
    const replayed=await db.collection(lost.collection).findOne({_id:lost.record._id});assert.equal(String(replayed.processedAt),String(accepted.processedAt));assert.equal(replayed.clientDecisionId,accepted.clientDecisionId);
    check('lost response: same decision replayed without reapplying the household mutation');
    const conflict=await seed('profile','OTHER-ADMIN');await service.request({route:conflict.list});offline=true;
    assert.equal((await service.request({route:conflict.route,method:'POST',body:conflict.body})).status,202);
    assert.equal((await api(conflict.route,'POST',{approvedFields:{totalYearsOfResidence:false},editedData:{totalYearsOfResidence:4}})).status,200);
    const before=posts;offline=false;await service.sync();
    assert.equal(posts,before);assert.equal((await service.status()).pending[0].status,'conflict');
    assert.equal((await db.collection(conflict.collection).findOne({_id:conflict.record._id})).status,'Rejected');
    await service.discard((await service.status()).pending[0].id);
    check('other admin: conflict preserved locally and newer decision never overwritten');
    const stale=await seed('profile','CHANGED');await service.request({route:stale.list});offline=true;
    await service.request({route:stale.route,method:'POST',body:stale.body});
    await db.collection(stale.collection).updateOne({_id:stale.record._id},{$set:{updatedAt:new Date(Date.now()+1000),newData:{totalYearsOfResidence:8}}});
    offline=false;await service.sync();assert.equal((await service.status()).pending[0].status,'conflict');
    assert.equal((await db.collection(stale.collection).findOne({_id:stale.record._id})).status,'Pending');
    await service.discard((await service.status()).pending[0].id);
    check('changed pending request: stale offline decision blocked before remote mutation');
    const ui=await seed('profile','UI-PENDING');
    const finalHealth=await (await fetch(`${baseUrl.replace('/api','')}/__qa/status`)).json();assert.equal(finalHealth.providers.outboundSends,0);
    check('no production database or outbound message provider used');
    const report={passed,checks:passed.length,api:baseUrl,database:db.databaseName,providers:finalHealth.providers,uiFixture:{route:ui.route,id:String(ui.record._id),household:ui.user.houseOwnerName},fixtures:fixtures.map(f=>({kind:f.kind,id:String(f.record._id)}))};
    await fs.writeFile(path.join(directory,'integration-results.json'),JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify({checks:passed.length,success:true}));
  } finally {await connection.close();}
}

run().catch(error=>{console.error(error.stack);process.exitCode=1;});
