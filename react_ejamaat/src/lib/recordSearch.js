export function normalizeSearch(value) {
  return String(value ?? "").normalize("NFKC").toLowerCase().trim();
}

export function searchTerms(query) {
  const text = normalizeSearch(query);
  const phone = phoneDigits(text);
  if (phone?.length === 10) return [phone];
  return text.split(/\s+/).filter(Boolean);
}

function phoneDigits(value) {
  const text = normalizeSearch(value);
  if (!/^\+?[\d\s().-]+$/.test(text)) return null;
  const digits = text.replace(/\D/g, "");
  return text.startsWith("+91") && digits.length === 12 ? digits.slice(2) : digits;
}

export function matchesSearchTerms(terms, values) {
  if (!terms.length) return true;
  const fields = values.map(normalizeSearch);
  return terms.every(term => fields.some(field => field.includes(term)));
}

export function householdSearchFields(household, members = []) {
  const { houseOwnerName, fatherOrHusbandName, mobileNumber, houseAddress, form_no, doorNumber } = household ?? {};
  return [houseOwnerName, fatherOrHusbandName, mobileNumber, phoneDigits(mobileNumber), houseAddress, form_no, doorNumber,
    ...(Array.isArray(members) ? members.map(member => member?.fullName) : [])];
}

export const recordKey = record => record?._id ?? record?.familyData?._id;

export function uniqueRecords(records, getKey = recordKey) {
  const seen = new Set();
  return (Array.isArray(records) ? records : []).filter(record => {
    const key = getKey(record);
    if (key == null || key === "") return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const compareLabel = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare;

export function sortRecords(records, column, direction, getKey) {
  if (!column && !getKey) return records;
  return [...records].sort((first, second) => {
    const firstKey = String(getKey?.(first) ?? "");
    const secondKey = String(getKey?.(second) ?? "");
    const byKey = (firstKey > secondKey) - (firstKey < secondKey);
    if (!column) return byKey;
    const left = column.value(first);
    const right = column.value(second);
    const missingLeft = left === undefined || left === null || left === "";
    const missingRight = right === undefined || right === null || right === "";
    if (missingLeft || missingRight) return Number(missingLeft) - Number(missingRight) || byKey;
    const order = typeof left === "number" && typeof right === "number"
      ? left - right
      : compareLabel(String(left), String(right));
    return (direction === "desc" ? -order : order) || byKey;
  });
}
