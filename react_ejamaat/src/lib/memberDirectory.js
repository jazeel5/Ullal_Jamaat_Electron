import { householdSearchFields, matchesSearchTerms, normalizeSearch, recordKey, uniqueRecords } from "./recordSearch.js";

const memberField = key => row => row.member?.[key];
const familyField = key => row => row.familyData?.[key];
const yesNo = value => ({ yes: "Yes", no: "No" })[normalizeSearch(value)];
export const maritalStatus = value => ({ yes: "Married", no: "Unmarried", married: "Married", unmarried: "Unmarried" })[normalizeSearch(value)] ?? value;

const ageRanges = ["0-5", "6-12", "13-18", "19-25", "26-35", "36-45", "46-55", "56-65", "66-75", "76+"];
const indianDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "numeric", day: "numeric" });
const incomeRanges = ["Below 50k", "50k - 1L", "1L - 3L", "3L - 5L", "Above 5L"];

export function memberAgeGroup(value, today = new Date()) {
  const birth = String(value ?? "").match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T)/);
  if (!birth) return undefined;
  const [, year, month, day] = birth.map(Number);
  const birthday = new Date(Date.UTC(year, month - 1, day));
  if (birthday.getUTCFullYear() !== year || birthday.getUTCMonth() + 1 !== month || birthday.getUTCDate() !== day) return undefined;
  const parts = indianDate.formatToParts(today);
  const date = Object.fromEntries(parts.map(part => [part.type, Number(part.value)]));
  const age = date.year - year - Number(date.month < month || (date.month === month && date.day < day));
  if (age < 0) return undefined;
  const index = [5, 12, 18, 25, 35, 45, 55, 65, 75, Infinity].findIndex(max => age <= max);
  return ageRanges[index];
}

export function memberIncomeGroup(value) {
  if (value == null || String(value).trim() === "") return undefined;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return undefined;
  if (amount < 50000) return incomeRanges[0];
  if (amount <= 100000) return incomeRanges[1];
  if (amount <= 300000) return incomeRanges[2];
  if (amount <= 500000) return incomeRanges[3];
  return incomeRanges[4];
}

export const primaryMemberFilters = [
  { key: "mohalla", label: "Mohalla", value: row => row.mohalla },
  { key: "gender", label: "Gender", value: memberField("gender") },
];

export const memberFilterGroups = [
  { label: "Member details", filters: [
    { key: "kariya", label: "Kariya", value: row => row.kariya },
    { key: "relation", label: "Relation to household head", value: memberField("relationToOwner") },
    { key: "marital", label: "Marital status", value: row => maritalStatus(row.member?.maritalStatus) },
    { key: "age", label: "Age group", value: row => memberAgeGroup(row.member?.dateOfBirth), options: ageRanges },
    { key: "type", label: "Sayyed/Malabari", value: memberField("sayyedOrMalabari") },
  ] },
  { label: "Education & work", filters: [
    { key: "academic", label: "Academic education", value: memberField("academicEducationLevel") },
    { key: "specialization", label: "Specialization", value: memberField("educationSpecialization") },
    { key: "religiousEducation", label: "Religious education", value: memberField("religiousEducationLevel") },
    { key: "principle", label: "Religious principle", value: memberField("religiousPrinciple") },
    { key: "occupation", label: "Occupation", value: memberField("occupation") },
    { key: "income", label: "Annual income", value: row => memberIncomeGroup(row.member?.annualIncome), options: incomeRanges },
  ] },
  { label: "Household & documents", filters: [
    { key: "ownership", label: "House ownership", value: familyField("houseOwnership") },
    { key: "ration", label: "Ration card", value: familyField("rationCard") },
    { key: "water", label: "Water supply", value: familyField("waterSupply") },
    { key: "washroom", label: "Washroom", value: familyField("washroom") },
    { key: "electricity", label: "Electricity", value: row => yesNo(row.familyData?.electricity), options: ["Yes", "No"] },
    { key: "voterId", label: "Voter ID", value: row => yesNo(row.member?.voterId), options: ["Yes", "No"] },
    { key: "voterList", label: "Voter list name", value: row => yesNo(row.member?.voterListName), options: ["Yes", "No"] },
    { key: "aadhaar", label: "Aadhaar card", value: row => yesNo(row.member?.aadhaarCard), options: ["Yes", "No"] },
    { key: "disability", label: "Disability", value: row => yesNo(row.member?.disablity), options: ["Yes", "No"] },
    { key: "disabilityStatus", label: "Disability status", value: memberField("disablityStatus") },
  ] },
];

export const memberFilters = [...primaryMemberFilters, ...memberFilterGroups.flatMap(group => group.filters)];

// Older Electron caches hold Mongo ObjectIds as a cloned 12-byte buffer.
function cachedId(value) {
  if (typeof value === "string") return value;
  const bytes = value?.buffer;
  if (!bytes) return undefined;
  const values = Array.from({ length: 12 }, (_, index) => bytes[index]);
  if (!values.every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255)) return undefined;
  return values.map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export function memberDirectoryRows(population, mohallas, kariyas) {
  const mohallaById = new Map((mohallas ?? []).map(row => [String(row._id), row]));
  const kariyaById = new Map((kariyas ?? []).map(row => [String(row._id), row.kariyaName]));
  const occurrences = new Map();
  const rows = (population ?? []).flatMap(row => {
    const family = row.familyData;
    const mohalla = mohallaById.get(cachedId(family?.mohalla_id ?? family?.mohallaDetail?.[0]?._id));
    const members = Array.isArray(row.member) ? row.member : [row.member];
    return members.filter(Boolean).map(member => {
      const memberId = cachedId(member._id);
      const householdId = cachedId(family?._id ?? recordKey(row));
      // Some older households share one stored member ID across different people.
      const key = JSON.stringify([householdId, memberId, normalizeSearch(member.fullName),
        member.dateOfBirth, normalizeSearch(member.gender), normalizeSearch(member.relationToOwner)]);
      const stableIdentity = householdId && memberId ? key : null;
      const occurrence = occurrences.get(key) ?? 0;
      occurrences.set(key, occurrence + 1);
      return {
        ...row, member, memberId, rowKey: stableIdentity ?? `${key}:${occurrence}`,
        mohalla: family?.mohallaDetail?.[0]?.mohallaName || mohalla?.mohallaName,
        kariya: family?.kariyaDetail?.[0]?.kariyaName || mohalla?.kariyaDetails?.kariyaName
          || kariyaById.get(cachedId(family?.kariya_id ?? family?.mohallaDetail?.[0]?.kariya_id)),
      };
    });
  });
  return uniqueRecords(rows, row => row.rowKey);
}

export function memberFilterOptions(records, selectedKariya) {
  return Object.fromEntries(memberFilters.map(filter => {
    const source = filter.key === "mohalla" && selectedKariya
      ? records.filter(row => normalizeSearch(row.kariya) === normalizeSearch(selectedKariya))
      : records;
    const values = filter.options ?? source.map(filter.value).filter(Boolean).map(value => String(value).trim()).sort();
    const options = new Map();
    for (const value of values) {
      const key = normalizeSearch(value);
      if (key && !options.has(key)) options.set(key, { value: String(value), label: value });
    }
    return [filter.key, [...options.values()]];
  }));
}

export function filterMembers(records, terms, selections) {
  const active = memberFilters.filter(filter => selections[filter.key])
    .map(filter => [filter.value, normalizeSearch(selections[filter.key])]);
  return records.filter(row => active.every(([field, selected]) => normalizeSearch(field(row)) === selected)
    && matchesSearchTerms(terms, [
      row.member?.fullName, row.member?.gender, row.member?.occupation, row.member?.relationToOwner,
      row.mohalla, row.kariya, ...householdSearchFields(row.familyData),
    ]));
}
