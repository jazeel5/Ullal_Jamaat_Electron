const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createAuthApi}=require('../server/authApi');
const response=(data,status=200)=>({ok:status>=200&&status<300,status,json:async()=>data});
test('desktop login uses the server-issued token and maps contact to phone',async()=>{
 let request;
 const api=createAuthApi({baseUrl:'http://localhost:5002/api/',fetchImpl:async(url,options)=>{request={url,options};return response({status:true,token:'server-session'});}});
 const result=await api.login({contact:'9999999999',password:'test-password'});
 assert.equal(result.token,'server-session');assert.equal(result.success,true);
 assert.equal(request.url,'http://localhost:5002/api/member/login');
 assert.deepEqual(JSON.parse(request.options.body),{phone:'9999999999',password:'test-password'});
});
test('a rejected password never becomes a desktop session, including HTTP 200 rejection',async()=>{
 const api=createAuthApi({fetchImpl:async()=>response({status:false,message:'Invalid phone or password.'})});
 const result=await api.login({contact:'9999999999',password:'wrong'});
 assert.equal(result.success,false);assert.equal(result.token,undefined);
});
test('network failure does not authenticate and preserves a useful error',async()=>{
 const api=createAuthApi({fetchImpl:async()=>{throw Error('Network unavailable');}});
 const result=await api.login({contact:'9999999999',password:'test'});
 assert.equal(result.success,false);assert.match(result.message,/connect/);
});
test('profile validates the same server token and strips authentication secrets',async()=>{
 const api=createAuthApi({fetchImpl:async(url,options)=>{assert.match(url,/member\/profile$/);assert.equal(options.headers['auth-token'],'server-session');return response({success:true,member:{_id:'test-account',name:'Test',password:'hash',resetOtp:'otp',resetOtpExpires:123}});}});
 assert.deepEqual(await api.profile('server-session'),{success:true,admin:{_id:'test-account',name:'Test'}});
});
test('expired or legacy tokens require login instead of returning another administrator',async()=>{
 const api=createAuthApi({fetchImpl:async()=>response({success:false,message:'Sign in again'},401)});
 const result=await api.profile('old-desktop-session');assert.equal(result.unauthorized,true);assert.equal(result.admin,undefined);
});
test('an absent session does not query the server or substitute an account',async()=>{
 const api=createAuthApi({fetchImpl:()=>assert.fail('Unexpected request')});
 assert.equal((await api.profile(null)).unauthorized,true);
});
