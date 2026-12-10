const { test } = require('node:test');
const assert = require('node:assert/strict');
const helpers = () => import('../react_ejamaat/src/lib/requestPagination.js');

test('pagination limits records and never invents a first result for empty filters', async () => {
  const { paginateItems } = await helpers();
  const rows = Array.from({length:23}, (_, id) => ({id}));
  assert.deepEqual(paginateItems(rows, 2, 10).items.map(row => row.id), [10,11,12,13,14,15,16,17,18,19]);
  assert.deepEqual(paginateItems([], 9, 10), {items:[],page:1,pageSize:10,totalPages:1,totalItems:0,startItem:0,endItem:0});
});
test('a refreshed list clamps stale pages after a request has been processed', async () => {
  const { paginateItems } = await helpers();
  const result = paginateItems(Array.from({length:10}, (_, id) => id), 2, 10);
  assert.equal(result.page, 1); assert.equal(result.items.length, 10);
  assert.equal(result.startItem, 1); assert.equal(result.endItem, 10);
  assert.equal(paginateItems([1], -2, 0).page, 1);
  assert.equal(paginateItems([1], NaN, 500).pageSize, 50);
});
test('search finds household, bride, groom and form identifiers without serializing private documents', async () => {
  const { matchesRequestSearch } = await helpers();
  const row = {houseOwnerName:'Test Family',memberName:'Test Bride',spouseName:'Test Groom',doorNumber:'A-20',form_no:'QA-100',applicantAadhaarDoc:'private-document'};
  for (const query of [' family ', 'bride', 'GROOM', 'a-20', 'qa-100']) assert.equal(matchesRequestSearch(row, query), true);
  assert.equal(matchesRequestSearch(row,'private-document'),false);
  assert.equal(matchesRequestSearch({user_id:{form_no:'TST002'}},'tst002'),true);
  assert.equal(matchesRequestSearch(null,'test'),false);
});
