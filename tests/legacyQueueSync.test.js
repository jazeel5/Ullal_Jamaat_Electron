const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createLegacyQueueSync}=require('../server/legacyQueueSync');

function fixture(t,overrides={}) {
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'ullal-household-queue-'));
  t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  const images=path.join(directory,'Local_Images');fs.mkdirSync(images);
  const proof=path.join(images,'aadhaar.png');fs.writeFileSync(proof,'fictional document');
  const queue=path.join(directory,'local-insert.json');
  const admin=path.join(directory,'pending-admin-update.json');
  const write=rows=>fs.writeFileSync(queue,JSON.stringify(rows));
  const read=()=>JSON.parse(fs.readFileSync(queue,'utf8'));
  let nextId=0;
  const options={userDataDir:directory,cleanupDirectories:[images],makeId:()=>String(++nextId).padStart(24,'0'),upload:async()=>({secure_url:'https://fixture.invalid/proof.png'}),saveRecord:async()=>({success:true}),updateAdmin:async()=>({success:true}),...overrides};
  return {directory,proof,queue,admin,write,read,options,sync:createLegacyQueueSync(options)};
}

test('a rejected household save keeps its identified draft and local files; restart retries without reuploading',async t=>{
  let accepted=false,uploads=0;const saved=[];
  const f=fixture(t,{upload:async()=>{uploads++;return {secure_url:'https://fixture.invalid/proof.png'};},saveRecord:async row=>{saved.push(row);return {success:accepted};}});
  f.write([{houseOwnerName:'Fictional household',members:[{fullName:'Fictional member',aadhaarCardDoc:f.proof}]}]);
  assert.equal((await f.sync()).success,false);
  const pending=f.read()[0];assert.ok(pending._id);assert.ok(pending.members[0]._id);assert.equal(uploads,1);assert.equal(fs.existsSync(f.proof),true);
  accepted=true;const restarted=createLegacyQueueSync(f.options);
  assert.equal((await restarted()).success,true);assert.deepEqual(f.read(),[]);assert.equal(uploads,1);assert.equal(saved[0]._id,saved[1]._id);assert.equal(fs.existsSync(f.proof),false);
});

test('document upload failures never delete or send an incomplete household',async t=>{
  let saves=0;const f=fixture(t,{upload:async()=>{throw Error('Offline');},saveRecord:async()=>{saves++;return {success:true};}});
  f.write([{members:[{aadhaarCardDoc:f.proof}]}]);
  assert.equal((await f.sync()).success,false);assert.equal(saves,0);assert.equal(f.read().length,1);assert.equal(fs.existsSync(f.proof),true);
});

test('partial sync removes only acknowledged households and preserves failed ones',async t=>{
  const f=fixture(t,{saveRecord:async row=>({success:row.houseOwnerName==='Accepted'})});
  f.write([{houseOwnerName:'Accepted',members:[]},{houseOwnerName:'Retry',members:[]}]);
  const result=await f.sync();assert.equal(result.success,false);assert.equal(result.saved,1);assert.equal(result.pending,1);assert.equal(f.read()[0].houseOwnerName,'Retry');
});

test('a newer household edit during upload remains queued after server acknowledgement',async t=>{
  let f;f=fixture(t,{saveRecord:async()=>{const rows=f.read();rows[0].houseOwnerName='Newer edit';f.write(rows);return {success:true};}});
  f.write([{houseOwnerName:'Initial edit',members:[]}]);
  const result=await f.sync();assert.equal(result.success,false);assert.match(result.message,/edited while synchronizing/);assert.equal(f.read()[0].houseOwnerName,'Newer edit');
});

test('administrator edits require explicit acknowledgement before removing the draft',async t=>{
  let accepted=false;const f=fixture(t,{updateAdmin:async()=>({success:accepted})});f.write([]);
  fs.writeFileSync(f.admin,JSON.stringify({id:'admin',data:{name:'Fictional name'}}));
  assert.equal((await f.sync()).success,false);assert.equal(fs.existsSync(f.admin),true);
  accepted=true;assert.equal((await f.sync()).success,true);assert.equal(fs.existsSync(f.admin),false);
});
test('an administrator edit made during synchronization is not deleted by an older acknowledgement',async t=>{
 let f;f=fixture(t,{updateAdmin:async()=>{fs.writeFileSync(f.admin,JSON.stringify({id:'admin',data:{name:'Newer edit'}}));return {success:true};}});f.write([]);
 fs.writeFileSync(f.admin,JSON.stringify({id:'admin',data:{name:'Initial edit'}}));
 assert.equal((await f.sync()).success,false);assert.equal(JSON.parse(fs.readFileSync(f.admin,'utf8')).data.name,'Newer edit');
});

test('simultaneous sync clicks share a single upload operation',async t=>{
  let saves=0;const f=fixture(t,{saveRecord:async()=>{saves++;return {success:true};}});f.write([{members:[]}]);
  await Promise.all([f.sync(),f.sync(),f.sync()]);assert.equal(saves,1);assert.deepEqual(f.read(),[]);
});

test('corrupt queue contents are preserved and never overwritten with an empty array',async t=>{
  const f=fixture(t);fs.writeFileSync(f.queue,'[broken');assert.equal((await f.sync()).success,false);assert.equal(fs.readFileSync(f.queue,'utf8'),'[broken');
});
