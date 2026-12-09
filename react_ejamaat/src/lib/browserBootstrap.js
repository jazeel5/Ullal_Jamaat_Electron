const idOf = value => value && typeof value === 'object' ? String(value._id ?? value.id ?? '') : String(value ?? '');
const records = value => Array.isArray(value) && value.every(item => item && typeof item === 'object' && !Array.isArray(item));
function countBy(items, field) {
  const values = new Map();
  for (const item of items) {
    const value = item[field] ?? null;
    values.set(value, (values.get(value) || 0) + 1);
  }
  return [...values].map(([value, count]) => ({ [field]: value, count }));
}
function ageRange(member, now) {
  const text = String(member.dateOfBirth || '').slice(0, 10);
  const born = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00Z`) : null;
  if (!born || !Number.isFinite(born.getTime()) || born.toISOString().slice(0, 10) !== text || born > now) return 'Unknown';
  const age = now.getUTCFullYear() - born.getUTCFullYear() - (now.getUTCMonth() < born.getUTCMonth() || (now.getUTCMonth() === born.getUTCMonth() && now.getUTCDate() < born.getUTCDate()) ? 1 : 0);
  return age <= 15 ? '0-15' : age <= 25 ? '16-25' : age <= 60 ? '26-60' : age <= 100 ? '61-100' : '101+';
}
export function demographics(families, now, getAgeRange = ageRange) {
  const members = families.flatMap(family => family.members || []);
  const ages = new Map();
  for (const member of members) {
    const range = getAgeRange(member, now);
    const key = JSON.stringify([member.gender ?? null, range]);
    const item = ages.get(key) || { gender: member.gender ?? null, ageRange: range, count: 0 };
    item.count++;
    ages.set(key, item);
  }
  const education = countBy(members, 'academicEducationLevel');
  return {
    TotalCount: [{ familyCount: families.length, totalMembersCount: members.length }],
    HousesCount: countBy(families, 'houseOwnership'),
    electricityCount: countBy(families, 'electricity'),
    rationCardCounts: countBy(families, 'rationCard'),
    washroomCount: countBy(families, 'washroom'),
    waterSupplyCounts: countBy(families, 'waterSupply'),
    academicEducationCounts: education,
    generalEducationCount: education,
    religiousEducationCounts: countBy(members, 'religiousEducationLevel'),
    maritalStatusCounts: countBy(members, 'maritalStatus'),
    disablityCounts: countBy(members, 'disablity'),
    genderAgeGroupCounts: [...ages.values()],
  };
}

// Adapt the authenticated HTTP preload into the same datasets consumed by the
// existing Electron screens. Every count comes from the returned records.
export function buildBrowserDatasets(preload, now = new Date()) {
  if (preload?.success !== true || !records(preload.user) || !records(preload.kariya) || !records(preload.mohalla)) {
    throw new Error(preload?.message || 'The server returned incomplete household data. Please retry.');
  }
  const kariyas = preload.kariya.map(item => ({ ...item, _id: idOf(item._id) }));
  const mohallas = preload.mohalla.map(item => ({ ...item, _id: idOf(item._id), kariya_id: idOf(item.kariya_id) }));
  const kariyaById = new Map(kariyas.map(item => [item._id, item]));
  const mohallaById = new Map(mohallas.map(item => [item._id, item]));
  const families = preload.user.map(item => ({
    ...item, _id: idOf(item._id), kariya_id: idOf(item.kariya_id), mohalla_id: idOf(item.mohalla_id),
    members: Array.isArray(item.members) ? item.members.filter(member => member && typeof member === 'object').map(member => ({ ...member, ...(member._id ? { _id: idOf(member._id) } : {}) })) : [],
  }));
  const familyData = family => {
    const { members: _members, ...data } = family;
    return data;
  };
  const allfamily = families.map(family => {
    const mohalla = mohallaById.get(family.mohalla_id);
    const kariya = kariyaById.get(mohalla?.kariya_id || family.kariya_id);
    return { _id: family._id, familyData: familyData(family), members: family.members,
      mohallaDetail: mohalla ? [mohalla] : [], kariyaDetail: kariya ? [kariya] : [],
      ...demographics([family], now) };
  });
  const allkariyas = kariyas.map(kariya => {
    const related = families.filter(family => (family.kariya_id || mohallaById.get(family.mohalla_id)?.kariya_id) === kariya._id);
    return { ...kariya, familyCount: related.length, populationCount: related.reduce((count, family) => count + family.members.length, 0) };
  });
  const mohallaData = mohallas.map(mohalla => {
    const related = families.filter(family => family.mohalla_id === mohalla._id);
    return { ...mohalla, kariyaDetails: kariyaById.get(mohalla.kariya_id) || null, familyDetail: related,
      familyCount: related.length, totalMembersCount: related.reduce((count, family) => count + family.members.length, 0), ...demographics(related, now) };
  });
  const population = families.flatMap(family => family.members.map(member => ({
    _id: family._id, member, familyData: { ...familyData(family), mohallaDetail: mohallaById.has(family.mohalla_id) ? [mohallaById.get(family.mohalla_id)] : [] },
  })));
  return { getallfamily: allfamily, getkariyas: allkariyas, getmohallas: { ...demographics(families, now), mohallaData }, getallmember: population };
}

async function readResponse(response, fallback) {
  let data;
  try { data = await response.json(); } catch { throw new Error(fallback); }
  if (!response.ok || data?.success !== true) {
    const error = new Error(data?.message || fallback);
    error.unauthorized = response.status === 401 || response.status === 403;
    throw error;
  }
  return data;
}

export function createBrowserBootstrapLoader(request) {
  let active = null;
  return {
    load(session) {
      if (!session) {
        const error = new Error('Please sign in to load household data.');
        error.unauthorized = true;
        return Promise.reject(error);
      }
      if (active?.session === session) return active.promise;
      const load = { session };
      load.promise = Promise.resolve().then(() => request('/user/preload')).then(response => readResponse(response, 'Could not load household data. Please retry.')).then(buildBrowserDatasets).finally(() => { if (active === load) active = null; });
      active = load;
      return load.promise;
    },
  };
}

export async function loadBrowserAdmin(request) {
  const data = await readResponse(await request('/member/profile'), 'Could not verify your account. Please retry.');
  if (!data.member || typeof data.member !== 'object' || !data.member._id) throw new Error('The server returned an invalid account profile.');
  const admin = { ...data.member };
  for (const key of ['password', 'resetOtp', 'resetOtpExpires']) delete admin[key];
  return admin;
}
