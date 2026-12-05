export function normalizeSearch(value) {
  return String(value ?? "").normalize("NFKC").toLowerCase().trim();
}

export function searchTerms(query) {
  return normalizeSearch(query).split(/\s+/).filter(Boolean);
}

export function matchesSearchTerms(terms, values) {
  if (!terms.length) return true;
  const fields = values.map(normalizeSearch);
  return terms.every(term => fields.some(field => field.includes(term)));
}

export function householdSearchFields(household, members = []) {
  const { houseOwnerName, fatherOrHusbandName, mobileNumber, houseAddress, form_no, doorNumber } = household ?? {};
  return [houseOwnerName, fatherOrHusbandName, mobileNumber, houseAddress, form_no, doorNumber,
    ...(Array.isArray(members) ? members.map(member => member?.fullName) : [])];
}

export function sortRecords(records, column, direction) {
  if (!column) return records;
  const compare = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare;
  return [...records].sort((first, second) => {
    const left = column.value(first);
    const right = column.value(second);
    const missingLeft = left === undefined || left === null || left === "";
    const missingRight = right === undefined || right === null || right === "";
    if (missingLeft || missingRight) return Number(missingLeft) - Number(missingRight);
    const order = typeof left === "number" && typeof right === "number"
      ? left - right
      : compare(String(left), String(right));
    return direction === "desc" ? -order : order;
  });
}
