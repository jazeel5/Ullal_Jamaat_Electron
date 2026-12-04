const { test } = require('node:test');
const assert = require('node:assert/strict');
const helpers = () => import('../react_ejamaat/src/lib/announcementReview.js');

test('audience summaries never label kariya-only or mohalla-only notices as the entire Jamaat', async () => {
  const { announcementAudienceLabel } = await helpers();
  assert.equal(announcementAudienceLabel({targetKariyas:[],targetMohallas:[]}),'Entire Jamaat');
  assert.equal(announcementAudienceLabel({targetKariyas:['kariya'],targetMohallas:[]}),'1 kariya');
  assert.equal(announcementAudienceLabel({targetMohallas:['one','two']}),'2 mohallas');
  assert.equal(announcementAudienceLabel({targetKariyas:[{_id:'k'}],targetMohallas:[{_id:'m'}]}),'1 kariya · 1 mohalla');
});
test('an unconfirmed queued notice never produces publication or deletion success',async()=>{
  const {announcementQueuedWriteError}=await helpers();
  const queued={success:true,offline:{source:'queue'}};
  assert.match(announcementQueuedWriteError(queued),/draft is kept open; it has not been published/);
  assert.match(announcementQueuedWriteError(queued,'delete'),/notice has not been removed/);
  assert.equal(announcementQueuedWriteError({success:true,announcement:{_id:'notice'}}),'');
  assert.equal(announcementQueuedWriteError({success:true,offline:{source:'network'}}),'');
});
test('expiry and event dates remain active through their full Jamaat day', async () => {
  const { announcementIsExpired } = await helpers();
  const notice={expireDate:'2026-11-16T00:00:00Z'};
  assert.equal(announcementIsExpired(notice,new Date('2026-11-16T18:29:59Z')),false);
  assert.equal(announcementIsExpired(notice,new Date('2026-11-16T18:30:00Z')),true);
  assert.equal(announcementIsExpired({eventDate:'2026-11-16'},new Date('2026-11-16T04:00:00Z')),false);
  assert.equal(announcementIsExpired({},new Date('2026-11-16')),false);
});
test('published-date filters include both endpoints in the Jamaat timezone', async () => {
  const { matchesAnnouncementDates } = await helpers();
  const notice={createdAt:'2026-11-16T18:35:00Z'};
  assert.equal(matchesAnnouncementDates(notice,'2026-11-17','2026-11-17'),true);
  assert.equal(matchesAnnouncementDates(notice,'','2026-11-16'),false);
  assert.equal(matchesAnnouncementDates({},'2026-11-17',''),false);
  assert.equal(matchesAnnouncementDates({},'',''),true);
});
test('all composer steps are validated before a final submission', async () => {
  const { announcementDraftError,announcementDateKey } = await helpers();
  const draft={title:'Test notice',description:'Test details',eventDate:'2026-11-20',expireDate:'2026-11-21'};
  assert.equal(announcementDraftError(draft),'');
  assert.match(announcementDraftError({...draft,title:' '}),/title/);
  assert.match(announcementDraftError({...draft,expireDate:'2026-11-19'}),/on or after/);
  assert.equal(announcementDateKey('2026-02-30'),null);
});
