const {test}=require('node:test');
const assert=require('node:assert/strict');
const bootstrap=()=>import('../react_ejamaat/src/lib/browserBootstrap.js');
const response=(data,status=200)=>({ok:status>=200&&status<300,status,json:async()=>data});
const fixture=()=>({success:true,kariya:[{_id:'k',kariyaName:'Test Kariya'}],mohalla:[{_id:'m',mohallaName:'Test Mohalla',kariya_id:'k'}],user:[
 {_id:'f1',houseOwnerName:'Test household',mohalla_id:'m',kariya_id:'k',rationCard:'APL',houseOwnership:'Owned',electricity:'Yes',washroom:'Private',waterSupply:'Pipeline',members:[{_id:'a',fullName:'Adult',gender:'Female',dateOfBirth:'2000-11-16',academicEducationLevel:'Degree',religiousEducationLevel:'Madrasa',maritalStatus:'Unmarried',disablity:'No'},{_id:'b',fullName:'Child',gender:'Male',dateOfBirth:'2016-11-16',academicEducationLevel:'Primary',maritalStatus:'Unmarried',disablity:'No'}]},
 {_id:'f2',houseOwnerName:'Empty household',mohalla_id:'m',kariya_id:'k',rationCard:'BPL',houseOwnership:'Rented',members:[]},
]});
test('HTTP preload creates the actual Electron-compatible household, area, population and chart shapes without changing records',async()=>{
 const {buildBrowserDatasets}=await bootstrap();const data=fixture();const before=JSON.stringify(data);
 const datasets=buildBrowserDatasets(data,new Date('2026-11-16T12:00:00Z'));
 assert.equal(JSON.stringify(data),before);
 assert.equal(datasets.getallfamily.length,2);
 assert.equal(datasets.getallfamily[0].familyData._id,'f1');
 assert.equal(datasets.getallfamily[0].familyData.members,undefined);
 assert.equal(datasets.getallfamily[0].members[0].fullName,'Adult');
 assert.equal(datasets.getallfamily[0].mohallaDetail[0].mohallaName,'Test Mohalla');
 assert.equal(datasets.getallfamily[0].kariyaDetail[0].kariyaName,'Test Kariya');
 assert.deepEqual(datasets.getkariyas[0],{_id:'k',kariyaName:'Test Kariya',familyCount:2,populationCount:2});
 assert.equal(datasets.getallmember.length,2);
 assert.equal(datasets.getallmember[0].familyData._id,'f1');
 assert.equal(datasets.getallmember[0].familyData.members,undefined);
 const all=datasets.getmohallas;
 assert.deepEqual(all.TotalCount,[{familyCount:2,totalMembersCount:2}]);
 assert.equal(all.mohallaData[0].familyDetail.length,2);
 assert.equal(all.mohallaData[0].totalMembersCount,2);
 assert.equal(all.mohallaData[0].kariyaDetails.kariyaName,'Test Kariya');
 assert.deepEqual(all.rationCardCounts,[{rationCard:'APL',count:1},{rationCard:'BPL',count:1}]);
 assert.deepEqual(all.genderAgeGroupCounts,[{gender:'Female',ageRange:'26-60',count:1},{gender:'Male',ageRange:'0-15',count:1}]);
 assert.equal(all.generalEducationCount.find(item=>item.academicEducationLevel==='Degree').count,1);
 assert.equal(Object.hasOwn(all,'income'),false);assert.equal(Object.hasOwn(all,'balance'),false);
});
test('families with unknown areas and missing DOB remain visible and are never counted as a child',async()=>{
 const {buildBrowserDatasets}=await bootstrap();const data=fixture();data.user=[{_id:'orphan',members:[{fullName:'Unknown DOB',gender:'Female'}]}];
 const result=buildBrowserDatasets(data,new Date('2026-11-16T12:00:00Z'));
 assert.equal(result.getallfamily.length,1);assert.equal(result.getallmember.length,1);
 assert.equal(result.getallfamily[0].mohallaDetail.length,0);
 assert.deepEqual(result.getmohallas.genderAgeGroupCounts,[{gender:'Female',ageRange:'Unknown',count:1}]);
});
test('valid empty data clears the lists; malformed or failed preload is an error instead of invented empty counts',async()=>{
 const {buildBrowserDatasets}=await bootstrap();assert.equal(buildBrowserDatasets({success:true,user:[],kariya:[],mohalla:[]}).getallfamily.length,0);
 for(const data of [{success:false},{success:true,user:null,kariya:[],mohalla:[]},{success:true,user:[null],kariya:[],mohalla:[]}])assert.throws(()=>buildBrowserDatasets(data),/data|retry/);
});
test('concurrent datasets share one authenticated preload per batch and a later sync reads fresh data',async()=>{
 const {createBrowserBootstrapLoader}=await bootstrap();let calls=0;
 const loader=createBrowserBootstrapLoader(async route=>{calls++;assert.equal(route,'/user/preload');await new Promise(resolve=>setImmediate(resolve));return response(fixture());});
 const results=await Promise.all(Array.from({length:4},()=>loader.load('fixture-session')));
 assert.equal(calls,1);assert.equal(results[0],results[3]);
 await loader.load('fixture-session');assert.equal(calls,2);
});
test('changed sessions never share preload promises and failed requests can be retried',async()=>{
 const {createBrowserBootstrapLoader}=await bootstrap();let calls=0;
 const loader=createBrowserBootstrapLoader(async()=>{calls++;return response(fixture());});
 await Promise.all([loader.load('session-a'),loader.load('session-b')]);assert.equal(calls,2);
 let failed=true;const retry=createBrowserBootstrapLoader(async()=>{if(failed)throw Error('Offline');return response(fixture());});
 await assert.rejects(retry.load('session'),/Offline/);failed=false;assert.equal((await retry.load('session')).getallfamily.length,2);
});
test('absent and rejected sessions produce explicit authorization errors',async()=>{
 const {createBrowserBootstrapLoader,loadBrowserAdmin}=await bootstrap();
 await assert.rejects(createBrowserBootstrapLoader(()=>assert.fail('No request expected')).load(null),error=>error.unauthorized===true);
 for(const status of [401,403]){
  const request=async()=>response({success:false,message:'Sign in again'},status);
  await assert.rejects(createBrowserBootstrapLoader(request).load('expired'),error=>error.unauthorized===true);
  await assert.rejects(loadBrowserAdmin(request),error=>error.unauthorized===true);
 }
});
test('browser identity comes from the protected profile endpoint and excludes credential fields',async()=>{
 const {loadBrowserAdmin}=await bootstrap();
 const profile=await loadBrowserAdmin(async route=>{assert.equal(route,'/member/profile');return response({success:true,member:{_id:'staff',name:'Test admin',role:'super_admin',password:'fixture-hash',resetOtp:'fixture-code',resetOtpExpires:1}});});
 assert.deepEqual(profile,{_id:'staff',name:'Test admin',role:'super_admin'});
});
