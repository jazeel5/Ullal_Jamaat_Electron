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
