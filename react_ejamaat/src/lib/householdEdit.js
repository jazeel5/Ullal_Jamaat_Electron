import { demographics } from './browserBootstrap.js';
import { householdPopulationRows, replaceCachedHouseholdRows } from './clientHouseholdForm.js';

const countFields = {
  HousesCount: ['houseOwnership'],
  electricityCount: ['electricity'],
  rationCardCounts: ['rationCard'],
  washroomCount: ['washroom'],
  waterSupplyCounts: ['waterSupply'],
  academicEducationCounts: ['academicEducationLevel'],
  generalEducationCount: ['academicEducationLevel'],
  religiousEducationCounts: ['religiousEducationLevel'],
  maritalStatusCounts: ['maritalStatus'],
  disablityCounts: ['disablity'],
  genderAgeGroupCounts: ['gender', 'ageRange'],
};

function desktopAgeRange(member, now) {
  // Match Mongo's $dateDiff in years and the directory's missing-date bucket.
  const date = member.dateOfBirth ? new Date(member.dateOfBirth) : null;
  const age = date && Number.isFinite(date.getTime()) ? now.getUTCFullYear() - date.getUTCFullYear() : 0;
  if (age <= 15) return '0-15';
  if (age <= 25) return '16-25';
  if (age <= 60) return '26-60';
  return age <= 100 ? '61-100' : '101+';
}

function updateCounts(summary, before, after) {
  const changes = {};
  for (const [field, keys] of Object.entries(countFields)) {
    if (!Array.isArray(summary?.[field])) continue;
    const keyOf = entry => JSON.stringify(keys.map(key => entry[key] ?? null));
    const difference = new Map();
    for (const [counts, sign] of [[before[field], -1], [after[field], 1]]) {
      for (const entry of counts) {
        const key = keyOf(entry);
        difference.set(key, { ...entry, count: (difference.get(key)?.count ?? 0) + sign * entry.count });
      }
    }
    if ([...difference.values()].every(entry => entry.count === 0)) continue;
    const counts = new Map(summary[field].map(entry => [keyOf(entry), entry]));
    for (const [key, entry] of difference) {
      if (!entry.count) continue;
      const original = counts.get(key);
      const count = (original?.count ?? 0) + entry.count;
      if (count > 0) counts.set(key, { ...(original ?? entry), count });
      else counts.delete(key);
    }
    changes[field] = [...counts.values()];
  }
  return changes;
}

export function buildHouseholdEdit(saved, previous, mohallas, kariyas, desktop = false, now = new Date()) {
  const { members = [], _legacyExpectedUpdatedAt: _expected, ...details } = saved;
  const familyData = { ...previous?.familyData, ...details };
  const householdId = String(familyData._id);
  const mohallaId = String(familyData.mohalla_id ?? '');
  const kariyaId = String(familyData.kariya_id ?? previous?.kariyaDetail?.[0]?._id ?? '');
  const mohalla = mohallas?.mohallaData?.find(row => String(row._id) === mohallaId);
  const kariya = kariyas?.find(row => String(row._id) === kariyaId);
  const household = { ...familyData, members };
  const before = demographics([{ ...previous?.familyData, members: previous?.members ?? [] }], now, desktop ? desktopAgeRange : undefined);
  const after = demographics([household], now, desktop ? desktopAgeRange : undefined);
  const memberChange = after.TotalCount[0].totalMembersCount - before.TotalCount[0].totalMembersCount;
  const mohallaDetail = previous?.mohallaDetail?.length ? previous.mohallaDetail : mohalla ? [{ _id: mohallaId, mohallaName: mohalla.mohallaName }] : [];
  const kariyaDetail = previous?.kariyaDetail?.length ? previous.kariyaDetail : kariya ? [{ _id: kariyaId, kariyaName: kariya.kariyaName }] : [];
  const family = [{ ...previous, ...after, _id: householdId, familyData, members, mohallaDetail, kariyaDetail }];
  const population = householdPopulationRows({ ...familyData, mohallaDetail }, members);
  const mohallaTotals = updateCounts(mohallas, before, after);
  if (memberChange && mohallas?.TotalCount?.[0]) {
    const [total, ...other] = mohallas.TotalCount;
    mohallaTotals.TotalCount = [{ ...total, totalMembersCount: (total.totalMembersCount ?? 0) + memberChange }, ...other];
  }
  const mohallaChanges = updateCounts(mohalla, before, after);
  if (memberChange && mohalla) mohallaChanges.totalMembersCount = (mohalla.totalMembersCount ?? 0) + memberChange;
  const kariyaChanges = memberChange && kariya ? { populationCount: (kariya.populationCount ?? 0) + memberChange } : null;
  return { householdId, household, family, population, mohallaId, mohallaTotals, mohallaChanges, kariyaId, kariyaChanges };
}

export function applyEditedMohalla(dataset, edit) {
  if (!dataset?.mohallaData) return dataset;
  return {
    ...dataset,
    ...edit.mohallaTotals,
    mohallaData: dataset.mohallaData.map(row => String(row._id) !== edit.mohallaId ? row : {
      ...row,
      ...edit.mohallaChanges,
      ...(Array.isArray(row.familyDetail) ? {
        familyDetail: replaceCachedHouseholdRows(row.familyDetail, edit.householdId, [edit.household]),
      } : {}),
    }),
  };
}

export function applyEditedKariya(dataset, edit) {
  if (!edit.kariyaChanges || !Array.isArray(dataset)) return dataset;
  return dataset.map(row => String(row._id) === edit.kariyaId ? { ...row, ...edit.kariyaChanges } : row);
}

export function findHouseholdDetail(records, routeId, snapshot) {
  if (!routeId) return null;
  const matches = row => [row?._id, row?.familyData?._id, row?.familyData?.form_no, row?.form_no]
    .some(id => id != null && String(id) === String(routeId));
  return (Array.isArray(records) ? records.find(matches) : null) ?? (matches(snapshot) ? snapshot : null);
}
