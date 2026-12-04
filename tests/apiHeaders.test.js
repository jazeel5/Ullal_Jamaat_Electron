const {test}=require('node:test');
const assert=require('node:assert/strict');
const api=()=>import('../react_ejamaat/src/lib/apiClient.js');
test('announcement and review requests use the same stored server session',async t=>{
 const previousWindow=globalThis.window,previousFetch=globalThis.fetch;
 t.after(()=>{globalThis.window=previousWindow;globalThis.fetch=previousFetch;});
 globalThis.window={ipcRenderer:{invoke:async channel=>{assert.equal(channel,'get-token');return 'server-session';}}};
 let sent;
 globalThis.fetch=async(url,options)=>{sent={url,options};return {ok:true};};
 const {apiFetch}=await api();
 await apiFetch('http://localhost:5002/api/announcement/get-all?includeExpired=true');
 assert.equal(sent.url,'http://localhost:5002/api/announcement/get-all?includeExpired=true');
 assert.equal(sent.options.headers['auth-token'],'server-session');
 await apiFetch('/marriage-aid/process/test',{method:'POST',body:'{"status":"Approved"}'});
 assert.equal(sent.options.method,'POST');assert.equal(sent.options.body,'{"status":"Approved"}');
 assert.equal(sent.options.headers['auth-token'],'server-session');
});
test('API routing never forwards the session token to an unrelated origin',async()=>{
 const {apiUrl}=await api();assert.throws(()=>apiUrl('https://external.example.test/collect'),/Unexpected API destination/);
});
test('desktop request IPC keeps credentials in main and returns the queued response unchanged',async t=>{
 const previousWindow=globalThis.window,previousFetch=globalThis.fetch;
 t.after(()=>{globalThis.window=previousWindow;globalThis.fetch=previousFetch;});
 let sent;
 const data={success:true,offline:{source:'queue',pending:{id:'decision',status:'queued'}}};
 globalThis.window={requestWorkflows:{request:async input=>{sent=input;return {status:202,data};}},ipcRenderer:{invoke:()=>assert.fail('No renderer token read')}};
 globalThis.fetch=()=>assert.fail('Desktop workflows use IPC');
 const {apiFetch}=await api();
 const response=await apiFetch('/api/marriage-aid/process/request',{method:'POST',body:'{"status":"Approved"}',headers:{'auth-token':'renderer-value'}});
 assert.equal(response.status,202);assert.equal(response.ok,true);assert.deepEqual(await response.json(),data);
 assert.deepEqual(sent,{route:'/marriage-aid/process/request',method:'POST',body:'{"status":"Approved"}'});
});
test('cancelled desktop reads do not start an IPC operation',async t=>{
 const previousWindow=globalThis.window;t.after(()=>{globalThis.window=previousWindow;});
 globalThis.window={requestWorkflows:{request:()=>assert.fail('Cancelled read')}};
 const {apiFetch}=await api();const controller=new AbortController();controller.abort();
 await assert.rejects(apiFetch('/user/update-requests',{signal:controller.signal}),{name:'AbortError'});
});
