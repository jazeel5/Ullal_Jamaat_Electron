import { useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Eye, Home, Users } from "lucide-react";
import { useGlobalContext } from "../AuthContext";
import { Button } from "@/components/ui/button";
import { DirectoryHeader, DirectoryRecords, RecordSearch } from "@/components/Directory";
import { householdSearchFields, matchesSearchTerms, searchTerms, uniqueRecords } from "@/lib/recordSearch";

const columns = [
  { key: "owner", label: "Household head", value: row => row.houseOwnerName, primary: true },
  { key: "form", label: "Form no.", value: row => row.form_no },
  { key: "door", label: "Door no.", value: row => row.doorNumber },
  { key: "careOf", label: "Care of", value: row => row.fatherOrHusbandName },
  { key: "phone", label: "Phone", noWrap: true, value: row => row.mobileNumber },
  { key: "members", label: "Members", value: row => row.members?.length ?? 0 },
  { key: "address", label: "Address", value: row => row.houseAddress, wide: true },
];

export default function SingleMohalla() {
  const { mohalla_id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { allmohalla, allfamily, syncing } = useGlobalContext();
  const [search, setSearch] = useState("");
  const mohalla = allmohalla?.mohallaData?.find(row => String(row._id) === mohalla_id);
  const households = useMemo(() => Array.isArray(allfamily)
    ? uniqueRecords(allfamily).filter(row => String(row.familyData?.mohalla_id) === mohalla_id)
      .map(row => ({ ...row.familyData, _id: row._id, members: row.members }))
    : uniqueRecords(mohalla?.familyDetail), [allfamily, mohalla, mohalla_id]);
  const records = useMemo(() => {
    const terms = searchTerms(search);
    return (households ?? []).filter(row => matchesSearchTerms(terms, householdSearchFields(row, row.members)));
  }, [households, search]);

  return (
    <div className="records-page">
      <div>
        <Button asChild variant="ghost" size="sm"><Link to="/mohalla"><ArrowLeft /> All mohallas</Link></Button>
      </div>
      {!mohalla ? (
        <p role="status" className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
          {syncing ? "Loading mohalla…" : "Mohalla record unavailable. Return to the directory or sync to refresh the records."}
        </p>
      ) : <>
        <DirectoryHeader title={mohalla.mohallaName} description={mohalla.kariyaDetails?.kariyaName || "Mohalla household directory"}
          stats={[
            { label: "Families", value: households?.length ?? 0, icon: Home },
            { label: "Members", value: mohalla.totalMembersCount ?? 0, icon: Users },
          ]} />
        <DirectoryRecords label="Families" columns={columns} records={records} total={households?.length ?? 0}
          filterKey={search} onClear={search ? () => setSearch("") : undefined}
          toolbar={<RecordSearch label="Search households" placeholder="Name, door, form or phone" value={search} onChange={setSearch} />}
          actions={row => <Button variant="outline" size="sm"
            onClick={() => navigate(`/singlefamily/${row._id}`, { state: { returnTo: location.pathname } })}><Eye /> View</Button>}
        />
      </>}
    </div>
  );
}
