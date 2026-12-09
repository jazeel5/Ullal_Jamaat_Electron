const assert = require('node:assert/strict');
const test = require('node:test');

const edits = import('../react_ejamaat/src/lib/householdEdit.js');
const browser = import('../react_ejamaat/src/lib/browserBootstrap.js');

test('an edited household updates its directory and counts without counting existing members twice', async () => {
  const { buildHouseholdEdit, applyEditedKariya, applyEditedMohalla, findHouseholdDetail } = await edits;
  const { buildBrowserDatasets } = await browser;
  const household = {
    _id: 'family', form_no: 'F-1', kariya_id: 'area', mohalla_id: 'locality', houseAddress: 'Old address',
    houseOwnership: 'Rent', members: [{ _id: 'head', fullName: 'Household head', maritalStatus: 'Single' }],
  };
  const neighbor = { ...household, _id: 'neighbor', form_no: 'F-2', members: [] };
  const kariya = [{ _id: 'area', kariyaName: 'Kariya' }];
  const mohalla = [{ _id: 'locality', kariya_id: 'area', mohallaName: 'Mohalla' }];
  const original = buildBrowserDatasets({ success: true, user: [household, neighbor], kariya, mohalla });
  const saved = {
    ...household, houseAddress: 'New address', houseOwnership: 'Own',
    members: [{ ...household.members[0], maritalStatus: 'Married' }, { _id: 'added', fullName: 'New member' }],
  };
  const edit = buildHouseholdEdit(saved, original.getallfamily[0], original.getmohallas, original.getkariyas);
  const summaries = applyEditedMohalla(original.getmohallas, edit);
  assert.deepEqual(summaries.TotalCount, [{ familyCount: 2, totalMembersCount: 2 }]);
  assert.equal(summaries.mohallaData[0].totalMembersCount, 2);
  assert.deepEqual(summaries.mohallaData[0].familyDetail, [saved, neighbor]);
  assert.deepEqual(summaries.HousesCount, [{ houseOwnership: 'Rent', count: 1 }, { houseOwnership: 'Own', count: 1 }]);
  assert.equal(applyEditedKariya(original.getkariyas, edit)[0].populationCount, 2);
  assert.deepEqual(edit.population.map(row => row.member._id), ['head', 'added']);

  const detail = findHouseholdDetail(edit.family, 'F-1', original.getallfamily[0]);
  assert.equal(detail.familyData.houseAddress, 'New address');
  assert.equal(detail.members[1].fullName, 'New member');
  assert.equal(findHouseholdDetail([], 'F-2', original.getallfamily[0]), null);
  assert.equal(findHouseholdDetail([], 'F-1', original.getallfamily[0]), original.getallfamily[0]);

  const removal = buildHouseholdEdit({ ...saved, members: saved.members.slice(0, 1) }, detail, summaries, applyEditedKariya(original.getkariyas, edit));
  assert.deepEqual(applyEditedMohalla(summaries, removal).TotalCount, [{ familyCount: 2, totalMembersCount: 1 }]);
  assert.deepEqual(removal.population.map(row => row.member._id), ['head']);
});
