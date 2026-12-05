const test = require("node:test");
const assert = require("node:assert/strict");
const search = import("../react_ejamaat/src/lib/recordSearch.js");
const memberDirectory = import("../react_ejamaat/src/lib/memberDirectory.js");

test("directory searches match all words across approved fields and accept old numeric IDs", async () => {
  const { householdSearchFields, matchesSearchTerms, searchTerms } = await search;
  const values = householdSearchFields({ houseOwnerName: "Farah Ali", doorNumber: 427, mobileNumber: 9900002002, form_no: "QA-A1" }, [{ fullName: "Samira Khan" }]);
  assert.equal(matchesSearchTerms(searchTerms("  sAMIRA   QA-A1  427 "), values), true);
  assert.equal(matchesSearchTerms(searchTerms("Ali 990000"), values), true);
  assert.equal(matchesSearchTerms(searchTerms("Samira absent"), values), false);
  assert.equal(matchesSearchTerms(searchTerms(""), []), true);
  assert.equal(matchesSearchTerms(searchTerms("４２７"), values), true);
});

test("sort uses natural ordering and keeps missing records last in either direction", async () => {
  const { sortRecords } = await search;
  const rows = [{ door: "A10" }, { door: "A2" }, { door: "" }, {}];
  const column = { value: row => row.door };
  assert.deepEqual(sortRecords(rows, column, "asc").map(row => row.door), ["A2", "A10", "", undefined]);
  assert.deepEqual(sortRecords(rows, column, "desc").map(row => row.door), ["A10", "A2", "", undefined]);
  assert.equal(rows[0].door, "A10");
});

test("member filter options and matching share fields for current and old cached profiles", async () => {
  const { filterMembers, memberDirectoryRows, memberFilters, memberFilterOptions } = await memberDirectory;
  const { searchTerms } = await search;
  const member = {
    fullName: "Farah West", gender: "Female", occupation: "Teacher", maritalStatus: "Yes",
    relationToOwner: "Family Head", sayyedOrMalabari: "Malabari", dateOfBirth: "2000-01-01",
    academicEducationLevel: "Graduate", educationSpecialization: "History", religiousEducationLevel: "Madrasa",
    religiousPrinciple: "Recorded", annualIncome: 0, voterId: "YES", voterListName: "no",
    aadhaarCard: "Yes", disablity: "Yes", disablityStatus: "Recorded",
  };
  const legacy = suffix => ({ buffer: { ...Uint8Array.from([16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, suffix]) } });
  member._id = legacy(1);
  const familyData = { _id: "h", doorNumber: 15, mohalla_id: legacy(3), kariya_id: legacy(2), houseOwnership: "Owned",
    rationCard: "APL", electricity: "yes", waterSupply: "Pipeline", washroom: "Private" };
  const rows = memberDirectoryRows(
    [{ member, familyData }, { member: { fullName: "Other" }, familyData: { mohalla_id: "m2" } }, { familyData }],
    [{ _id: "100000000000000000000003", mohallaName: "West" }, { _id: "m2", mohallaName: "East", kariyaDetails: { kariyaName: "Other zone" } }],
    [{ _id: "100000000000000000000002", kariyaName: "Test zone" }],
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].memberId, "100000000000000000000001");
  assert.equal(rows[0].kariya, "Test zone");
  assert.equal(rows[0].mohalla, "West");
  assert.deepEqual(memberFilterOptions(rows, "Test zone").mohalla, [{ value: "West", label: "West" }]);
  for (const definition of memberFilters) {
    const value = definition.value(rows[0]);
    assert.ok(value, definition.label);
    assert.ok(memberFilterOptions(rows)[definition.key].some(option => option.value === value), definition.label);
    assert.deepEqual(filterMembers(rows, [], { [definition.key]: value }), [rows[0]], definition.label);
  }
  assert.deepEqual(filterMembers(rows, searchTerms("  FARAH    15 "), { disability: "Yes", marital: "Married", mohalla: "West" }), [rows[0]]);
  assert.deepEqual(filterMembers(rows, searchTerms("Farah"), { disability: "No" }), []);
  assert.deepEqual(filterMembers(rows, [], { disability: "No" }), []);
});

test("age and income filters handle boundary values and do not treat missing data as zero", async () => {
  const { memberAgeGroup, memberIncomeGroup } = await memberDirectory;
  const now = new Date("2026-12-05T01:00:00Z");
  assert.equal(memberAgeGroup("2020-12-05", now), "6-12");
  assert.equal(memberAgeGroup("2020-12-06", now), "0-5");
  assert.equal(memberAgeGroup("2027-01-01", now), undefined);
  assert.equal(memberAgeGroup("2020-02-31", now), undefined);
  assert.equal(memberAgeGroup("", now), undefined);
  assert.equal(memberIncomeGroup(0), "Below 50k");
  assert.equal(memberIncomeGroup("50000"), "50k - 1L");
  assert.equal(memberIncomeGroup(100000), "50k - 1L");
  assert.equal(memberIncomeGroup(100001), "1L - 3L");
  assert.equal(memberIncomeGroup(500001), "Above 5L");
  assert.equal(memberIncomeGroup(null), undefined);
  assert.equal(memberIncomeGroup(""), undefined);
  assert.equal(memberIncomeGroup(-1), undefined);
});

test("request inbox searches combine applicant, community and door without ignoring status", async () => {
  const { matchesRequestSearch } = await import("../react_ejamaat/src/lib/requestPagination.js");
  const { filterReviewIndex, indexReviewRequests } = await import("../react_ejamaat/src/lib/requestReview.js");
  const request = { houseOwnerName: "Mariam", doorNumber: 452, mohalla_id: { mohallaName: "West" }, status: "Approved" };
  assert.equal(matchesRequestSearch(request, "  West 452  mariam"), true);
  assert.deepEqual(filterReviewIndex(indexReviewRequests([request]), "452 mariam", "Approved"), [request]);
  assert.deepEqual(filterReviewIndex(indexReviewRequests([request]), "452 mariam", "Pending"), []);
});
