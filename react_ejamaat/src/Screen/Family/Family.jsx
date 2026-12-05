import { useDeferredValue, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Eye, Home, Pencil, Plus, Users } from "lucide-react";
import { useGlobalContext } from "../AuthContext";
import { Button } from "@/components/ui/button";
import { DirectoryHeader, DirectoryRecords, DirectorySelect, RecordSearch } from "@/components/Directory";
import { householdSearchFields, matchesSearchTerms, searchTerms, uniqueRecords } from "@/lib/recordSearch";

const columns = [
  { key: "owner", label: "Household head", value: row => row.familyData?.houseOwnerName, primary: true },
  { key: "door", label: "Door no.", value: row => row.familyData?.doorNumber },
  { key: "form", label: "Form no.", value: row => row.familyData?.form_no },
  { key: "careOf", label: "Care of", value: row => row.familyData?.fatherOrHusbandName },
  { key: "phone", label: "Phone", noWrap: true, value: row => row.familyData?.mobileNumber },
  { key: "mohalla", label: "Mohalla", value: row => row.mohallaDetail?.[0]?.mohallaName },
  { key: "members", label: "Members", value: row => row.members?.length ?? 0 },
  { key: "address", label: "Address", value: row => row.familyData?.houseAddress, wide: true },
];

export default function Family() {
  const navigate = useNavigate();
  const location = useLocation();
  const { allfamily, allmohalla, syncing } = useGlobalContext();
  const [search, setSearch] = useState("");
  const [mohallaId, setMohallaId] = useState("");
  const [ownership, setOwnership] = useState("");
  const deferredSearch = useDeferredValue(search);
  const households = useMemo(() => uniqueRecords(allfamily), [allfamily]);
  const mohallas = useMemo(() => uniqueRecords(allmohalla?.mohallaData), [allmohalla]);
  const mohallaOptions = useMemo(() => (mohallas ?? []).map(row => ({ value: String(row._id), label: row.mohallaName })), [mohallas]);
  const ownershipOptions = useMemo(() => [...new Set(households.map(row => row.familyData?.houseOwnership).filter(Boolean))]
    .sort().map(value => ({ value, label: value })), [households]);
  const records = useMemo(() => {
    const terms = searchTerms(deferredSearch);
    return households.filter(row => {
      const household = row.familyData;
      const locationId = String(household?.mohalla_id ?? row.mohallaDetail?.[0]?._id ?? "");
      return (!mohallaId || locationId === mohallaId) && (!ownership || household?.houseOwnership === ownership)
        && matchesSearchTerms(terms, [...householdSearchFields(household, row.members), row.mohallaDetail?.[0]?.mohallaName]);
    });
  }, [households, deferredSearch, mohallaId, ownership]);
  const memberCount = useMemo(() => households.reduce((count, row) => count + (row.members?.length ?? 0), 0), [households]);
  const clear = () => { setSearch(""); setMohallaId(""); setOwnership(""); };

  return (
    <div className="records-page">
      <DirectoryHeader title="Family directory" description="Find and manage household records across your mohallas."
        stats={[{ label: "Families", value: households.length, icon: Home }, { label: "Members", value: memberCount, icon: Users }]}>
        <Button onClick={() => navigate("/addfamily")}><Plus /> Add Family</Button>
      </DirectoryHeader>
      <DirectoryRecords label="Families" columns={columns} records={records} total={households.length}
        pending={!allfamily && syncing} filterKey={JSON.stringify([deferredSearch, mohallaId, ownership])}
        onClear={search || mohallaId || ownership ? clear : undefined}
        toolbar={<>
          <RecordSearch label="Search families" placeholder="Name, door, form or phone" value={search} onChange={setSearch} />
          <DirectorySelect label="Mohalla" allLabel="All mohallas" value={mohallaId} onChange={setMohallaId} options={mohallaOptions} />
          <DirectorySelect label="House ownership" allLabel="All ownership types" value={ownership} onChange={setOwnership} options={ownershipOptions} />
          {(search || mohallaId || ownership) && <Button variant="ghost" onClick={clear}>Clear filters</Button>}
        </>}
        actions={row => <>
          <Button variant="outline" size="sm" onClick={() => navigate(`/singlefamily/${row._id}`, { state: { returnTo: location.pathname } })}><Eye /> View</Button>
          <Button variant="ghost" size="icon" aria-label={`Edit ${row.familyData?.houseOwnerName || "family"}`}
            onClick={() => navigate(`/addfamily/${row._id}`)}><Pencil /></Button>
        </>}
      />
    </div>
  );
}
