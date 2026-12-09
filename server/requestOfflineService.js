const { createHash, randomUUID } = require('node:crypto');

const decisions = [
  [/^\/user\/process-update-request\/([a-f\d]{24})$/i, '/user/update-requests', 'requests', 'updateRequest'],
  [/^\/marriage-aid\/process\/([a-f\d]{24})$/i, '/marriage-aid/all-requests', 'requests', 'aidRequest'],
  [/^\/demise-report\/process\/([a-f\d]{24})$/i, '/demise-report/all', 'reports', 'report'],
];
const digest = value => createHash('sha256').update(String(value)).digest('hex');
const errorResult = (status, message, code) => ({ status, data: { success: false, message, ...(code ? { code } : {}) } });
const clean = value => {
  if (Array.isArray(value)) return value.map(clean);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !/^(password|passwordHash|resetOtp|resetOtpExpires|token|auth-token|authorization|accessToken|refreshToken|jwtSecret|secret|otp)$/i.test(key)).map(([key,item]) => [key,clean(item)]));
};
function relativeRoute(input, baseUrl) {
  if (typeof input !== 'string' || input.length > 2000) throw new Error('Invalid API route.');
  const base = new URL(baseUrl);
  const url = /^https?:\/\//i.test(input) ? new URL(input) : new URL(`${base.pathname.replace(/\/$/,'')}/${input.replace(/^\/?api\//,'').replace(/^\//,'')}`,base.origin);
  if (url.origin !== base.origin || url.username || url.password || url.hash || !url.pathname.startsWith(`${base.pathname.replace(/\/$/,'')}/`)) throw new Error('Unexpected API destination.');
  return `${url.pathname.slice(base.pathname.replace(/\/$/,'').length)}${url.search}`;
}
const metaEntry = entry => ({ id:entry.id,route:entry.route,resourceId:entry.route.split('/').at(-1),status:entry.status,message:entry.error || '',createdAt:entry.createdAt,...(entry.errorCode ? {code:entry.errorCode} : {}) });
const reviewErrorCode = data => ['HOUSEHOLD_REVIEW_OUTDATED', 'DUPLICATE_MARRIAGE_REGISTRATION'].includes(data?.code) ? {errorCode:data.code} : {};

function createRequestOfflineService({ baseUrl, store, getToken, getVerifiedSession, saveVerifiedSession, fetchImpl = globalThis.fetch, notify = () => {}, timeoutMs = 8000, writeTimeoutMs = 60000, uuid = randomUUID } = {}) {
  let online = null, syncing = false, syncPromise, lastError = '', sessionPromise;
  const inFlight = new Map();
  const writing = new Set();
  const current = async () => {
    const token = await getToken();
    if (!token) throw Object.assign(new Error('Sign in to access Jamaat requests.'),{status:401});
    return {token,tokenDigest:digest(token)};
  };
  async function network(route,method,body,session) {
    const controller = new AbortController();
    const timer=setTimeout(()=>controller.abort(),method==='GET'?timeoutMs:writeTimeoutMs);
    try {
      const response=await fetchImpl(`${baseUrl}${route}`,{method,headers:{'Content-Type':'application/json','auth-token':session.token},signal:controller.signal,redirect:'error',...(body===undefined?{}:{body:JSON.stringify(body)})});
      let data;
      try { data=await response.json(); } catch { throw new Error('The API returned an invalid response.'); }
      online=true;lastError='';
      return {status:response.status,data:clean(data)};
    } catch (error) {
      online=false;
      throw Object.assign(error,{networkUnavailable:true});
    } finally {clearTimeout(timer);}
  }
  async function session() {
    const active=await current();
    const verified=await getVerifiedSession();
    if(verified?.tokenDigest===active.tokenDigest && verified.baseUrl===baseUrl && verified.accountId) return {...active,scope:{accountId:String(verified.accountId),baseUrl}};
    if(!sessionPromise) sessionPromise=(async()=>{
      const response=await network('/member/profile','GET',undefined,active);
      if(response.status!==200 || response.data?.success!==true || !response.data.member?._id) throw Object.assign(new Error(response.data?.message || 'Sign in again to verify the account.'),{status:response.status===403?403:401});
      const account=response.data.member;
      if(account.role==='family' || account.is_active===false) throw Object.assign(new Error('Committee access is required.'),{status:403});
      if((await current()).tokenDigest!==active.tokenDigest) throw Object.assign(new Error('The signed-in account changed.'),{status:401});
      await saveVerifiedSession({tokenDigest:active.tokenDigest,baseUrl,accountId:String(account._id)});
      return {...active,scope:{accountId:String(account._id),baseUrl}};
    })().finally(()=>{sessionPromise=null;});
    return sessionPromise;
  }
  async function stillCurrent(active) {try{return(await current()).tokenDigest===active.tokenDigest;}catch{return false;}}
  async function pending(scope) {return (await store.list(scope)).map(metaEntry);}
  async function cachedRead(scope,route) {try{return await store.cacheGet(scope,route);}catch(error){if(error.code==='OFFLINE_ROUTE_UNSUPPORTED') return null;throw error;}}
  async function metadata(active,source,cachedAt) {return {source,...(cachedAt?{cachedAt}:{}),pending:await pending(active.scope)};}
  async function changed(details = {}) {try{notify({...await status(),...details});}catch{notify({online,syncing,lastError,pending:[],...details});}}
  async function status() {
    let entries=[];
    try {const active=await current();const verified=await getVerifiedSession();if(verified?.tokenDigest===active.tokenDigest && verified.baseUrl===baseUrl) entries=await pending({accountId:verified.accountId,baseUrl});}catch{}
    return {baseUrl,online,syncing,lastError,pending:entries};
  }
  async function listRecord(active,definition,resourceId,fromCache) {
    let payload;
    if(fromCache) payload=(await cachedRead(active.scope,definition[1]))?.payload;
    else {
      const response=await network(definition[1],'GET',undefined,active);
      if(response.status!==200 || response.data?.success!==true) throw Object.assign(new Error(response.data?.message || 'Could not check the latest request.'),{status:response.status});
      payload=response.data;
      await store.cacheSet(active.scope,definition[1],payload);
    }
    return payload?.[definition[2]]?.find(record=>String(record._id)===resourceId);
  }
  async function perform(input) {
    let active, route, method, body, intent;
    try {
      route=relativeRoute(input.route,baseUrl);method=String(input.method||'GET').toUpperCase();
      if(!['GET','POST','PUT','PATCH','DELETE'].includes(method)) return errorResult(400,'Unsupported API method.');
      body=typeof input.body==='string'?JSON.parse(input.body):input.body;
      if(body!==undefined && (!body || typeof body!=='object' || Array.isArray(body))) return errorResult(400,'Send a JSON object.');
      active=await session();
      const definition=method==='POST' && decisions.find(([pattern])=>pattern.test(route));
      if(definition) {
        const queued=(await store.list(active.scope)).find(entry=>entry.route===route);
        if(queued) return errorResult(409,'A decision for this request is already awaiting sync. Check Offline changes.', 'OFFLINE_DECISION_EXISTS');
        const id=route.split('/').at(-1);
        const cached=await listRecord(active,definition,id,true);
        if(!cached || cached.status!=='Pending' || !cached.updatedAt) return errorResult(409,'Refresh and open the pending request before making a decision.','OFFLINE_BASELINE_REQUIRED');
        body={...body,clientDecisionId:uuid(),expectedUpdatedAt:new Date(cached.updatedAt).toISOString()};
        // Persist first, before any remote write, so a crash/timeout retains this exact operation.
        intent=await store.enqueue(active.scope,{method,route,body,guard:{expectedStatus:'Pending',expectedUpdatedAt:body.expectedUpdatedAt}});
        writing.add(intent.id);
      }
      if(method==='GET' && online===false && input.forceNetwork !== true) {
        const cached=await cachedRead(active.scope,route);
        if(cached) return {status:200,data:{...cached.payload,offline:await metadata(active,'cache',cached.cachedAt)}};
      }
      let response;
      const previouslyOnline = online;
      try { response=await network(route,method,body,active); }
      catch(error) {
        online=false;lastError=`Cannot reach ${new URL(baseUrl).host}. Saved data is available below.`;
        if(!await stillCurrent(active)) return errorResult(401,'The signed-in account changed.');
        if(method==='GET') {
          if (previouslyOnline !== false) await changed({ connectionOnly: true });
          const cached=await cachedRead(active.scope,route);
          if(cached) return {status:200,data:{...cached.payload,offline:await metadata(active,'cache',cached.cachedAt)}};
          return errorResult(503,`No saved data is available yet. Connect to the configured API at ${baseUrl} and refresh once.`, 'OFFLINE_CACHE_MISS');
        }
        if(definition) {
          await changed();
          return {status:202,data:{success:true,message:'Decision saved on this desktop. Awaiting server synchronization.',offline:{source:'queue',pending:metaEntry(intent)}}};
        }
        return errorResult(503,'The server is unavailable. Reconnect before publishing or saving this change. Your draft has been kept.','OFFLINE_WRITE_UNAVAILABLE');
      }
      if(!await stillCurrent(active)) return errorResult(401,'The signed-in account changed.');
      if(method==='GET' && response.status>=500) {
        const cached=await cachedRead(active.scope,route);
        if(cached) return {status:200,data:{...cached.payload,offline:await metadata(active,'cache',cached.cachedAt)}};
      }
      if([401,403].includes(response.status)) {
        if(intent) await store.update(active.scope,intent.id,{status:'failed',error:'Sign in again and review this saved decision before syncing.'});
        await store.clearCache(active.scope);
        await changed();
        return response;
      }
      if(intent) {
        if(response.status>=200 && response.status<300 && response.data?.success===true) {
          const [, inbox, list, resultKey] = definition;
          const record = response.data[resultKey];
          if (record?.status && record.status !== 'Pending' && String(record._id) === route.split('/').at(-1)) {
            await store.completeDecision(active.scope, intent.id, inbox, list, record);
          } else {
            await store.remove(active.scope,intent.id);
            try {await listRecord(active,definition,route.split('/').at(-1),false);}catch{}
          }
        } else if(response.status>=500) {
          await changed();
          return {status:202,data:{success:true,message:'The server has not confirmed this decision. It is saved for retry.',offline:{source:'queue',pending:metaEntry(intent)}}};
        } else await store.update(active.scope,intent.id,{status:[404,409].includes(response.status)?'conflict':'failed',error:response.data?.message || 'This decision needs review.',...reviewErrorCode(response.data)});
        await changed();
      }
      if(method==='GET' && response.status===200 && response.data?.success===true) {
        try {
          const saved = await store.cacheSet(active.scope,route,response.data);
          response.data = saved.payload;
        } catch(error){if(error.code!=='OFFLINE_ROUTE_UNSUPPORTED') lastError='Live data loaded, but it could not be saved offline. Check available disk space.';}
      }
      if (method === 'GET' && previouslyOnline === false && online === true) await changed({ connectionOnly: true });
      if(response.data && typeof response.data==='object') response.data.offline=await metadata(active,'network');
      return response;
    } catch(error) {
      if(error.code==='OFFLINE_DECISION_CONFLICT') return errorResult(409,error.message,error.code);
      if(error.networkUnavailable) return errorResult(503,`Connect to ${baseUrl} and sign in once before using saved requests.`, 'OFFLINE_SESSION_UNVERIFIED');
      return errorResult(error.status||500,error.status?error.message:'Could not access the desktop request cache. Your queued changes have been kept.');
    } finally {if(intent) writing.delete(intent.id);}
  }
  async function request(input) {
    // Identical concurrent reads/taps share a request; each decision gets one durable ID.
    const key=JSON.stringify([await getToken(),input.route,input.method||'GET',input.body,input.forceNetwork === true]);
    if(inFlight.has(key)) return inFlight.get(key);
    const operation=perform(input).finally(()=>inFlight.delete(key));inFlight.set(key,operation);return operation;
  }
  async function runSync() {
    let active;
    try {active=await session();} catch(error){lastError=error.message;return status();}
    syncing=true;lastError='';await changed();
    try {
      for(const entry of await store.list(active.scope)) {
        if(entry.status!=='queued' || writing.has(entry.id)) continue;
        if(!await stillCurrent(active)) break;
        const definition=decisions.find(([pattern])=>pattern.test(entry.route));
        if(!definition) continue;
        let response;
        try {
          const latest=await listRecord(active,definition,entry.route.split('/').at(-1),false);
          if(!latest) {await store.update(active.scope,entry.id,{status:'conflict',error:'This request is no longer available.'});continue;}
          if(latest.status!=='Pending' && latest.clientDecisionId!==entry.body.clientDecisionId) {await store.update(active.scope,entry.id,{status:'conflict',error:'Another administrator already reviewed this request. Your saved decision was not applied.'});continue;}
          if(latest.status==='Pending' && new Date(latest.updatedAt).toISOString()!==entry.body.expectedUpdatedAt) {await store.update(active.scope,entry.id,{status:'conflict',error:'The request changed after it was saved offline. Review the latest details.'});continue;}
          // A terminal record may be our accepted-but-timed-out decision. Server checks the stable decision ID.
          response=await network(entry.route,entry.method,entry.body,active);
        } catch(error) {
          if([401,403].includes(error.status)) {lastError='Sign in again to synchronize saved changes.';await store.clearCache(active.scope);}
          else {online=false;lastError='Connection unavailable. Unsynced changes remain safely saved.';}
          break;
        }
        if(!await stillCurrent(active)) break;
        if(response.status>=200 && response.status<300 && response.data?.success===true) await store.remove(active.scope,entry.id);
        else if([401,403].includes(response.status)) {lastError='Sign in again to synchronize saved changes.';await store.clearCache(active.scope);break;}
        else if(response.status===409 || response.status===404) await store.update(active.scope,entry.id,{status:'conflict',error:response.data?.message || 'This request changed on the server. Review it again.',...reviewErrorCode(response.data)});
        else if(response.status>=500) {lastError='The server could not apply the change. It remains queued for retry.';break;}
        else await store.update(active.scope,entry.id,{status:'failed',error:response.data?.message || 'This saved change needs review.'});
      }
      const replayError = lastError;
      // Refresh every inbox after replay so cache/history shows the actual server decision.
      if(await stillCurrent(active)) for(const route of new Set(decisions.map(([,inbox]) => inbox))) {
        try {
          const result=await network(route,'GET',undefined,active);
          if([401,403].includes(result.status)) {lastError='Sign in again to synchronize saved changes.';await store.clearCache(active.scope);break;}
          if(result.status===200 && result.data?.success===true) await store.cacheSet(active.scope,route,result.data);
          else { lastError = 'The server could not refresh requests. Saved results are still available.'; break; }
        }catch{
          lastError = 'Could not reach the server. Saved changes are still on this desktop.';
          break;
        }
      }
      lastError ||= replayError;
    } finally {syncing=false;await changed();}
    return status();
  }
  function sync() {if(!syncPromise) syncPromise=runSync().finally(()=>{syncPromise=null;});return syncPromise;}
  async function discard(id) {
    if(syncing || writing.has(id)) return errorResult(409,'Wait for synchronization to finish.');
    const active=await session();await store.remove(active.scope,id);await changed();return {status:200,data:{success:true}};
  }
  return {request,sync,status,discard};
}
module.exports={createRequestOfflineService,relativeRoute};
