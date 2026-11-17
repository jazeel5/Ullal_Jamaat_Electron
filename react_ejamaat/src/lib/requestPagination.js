/** Keep filtered request pages valid after refreshes, decisions, and page-size changes. */
export function paginateItems(items, requestedPage = 1, requestedSize = 10) {
  const records = Array.isArray(items) ? items : [];
  const size = Number(requestedSize);
  const pageSize = Number.isInteger(size) && size > 0 ? Math.min(size, 50) : 10;
  const totalPages = Math.max(1, Math.ceil(records.length / pageSize));
  const number = Number(requestedPage);
  const page = Number.isInteger(number) ? Math.min(totalPages, Math.max(1, number)) : 1;
  const offset = (page - 1) * pageSize;
  return {
    items: records.slice(offset, offset + pageSize), page, pageSize, totalPages,
    totalItems: records.length,
    startItem: records.length ? offset + 1 : 0,
    endItem: Math.min(offset + pageSize, records.length),
  };
}

export function requestSearchValues(record) {
  const values = ['houseOwnerName', 'applicantName', 'memberName', 'spouseName', 'deceasedName', 'doorNumber', 'form_no', 'contactMobile'];
  return values.map(key => String(record?.[key] ?? '').toLocaleLowerCase());
}

export function matchesRequestSearch(record, query = '') {
  const term = String(query).trim().toLocaleLowerCase();
  if (!term) return true;
  return requestSearchValues(record).some(value => value.includes(term));
}
