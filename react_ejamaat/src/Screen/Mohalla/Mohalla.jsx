import { useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowUpRight, Building2, Home, Users } from "lucide-react";
import { useGlobalContext } from "../AuthContext";
import { Button } from "@/components/ui/button";
import { DirectoryHeader, DirectoryRecords, DirectorySelect, RecordSearch } from "@/components/Directory";
import { matchesSearchTerms, searchTerms, uniqueRecords } from "@/lib/recordSearch";

const columns = [
  { key: "mohalla", label: "Mohalla", value: row => row.mohallaName, primary: true },
  { key: "kariya", label: "Kariya", value: row => row.kariyaDetails?.kariyaName },
  { key: "families", label: "Families", value: row => row.familyCount ?? 0 },
  { key: "members", label: "Members", value: row => row.totalMembersCount ?? 0 },
];

export default function Mohalla() {
  const location = useLocation();
  const navigate = useNavigate();
  const { allkariyas, allmohalla, syncing } = useGlobalContext();
  const [search, setSearch] = useState("");
  const [kariya, setKariya] = useState(location.state?.kariya ?? "");
  const mohallas = useMemo(() => uniqueRecords(allmohalla?.mohallaData), [allmohalla]);
  const kariyaOptions = (allkariyas ?? []).map(row => ({ value: row.kariyaName, label: row.kariyaName }));
  const records = useMemo(() => {
    const terms = searchTerms(search);
    return (mohallas ?? []).filter(row => {
      const name = row.kariyaDetails?.kariyaName;
      return (!kariya || name === kariya) && matchesSearchTerms(terms, [row.mohallaName, name]);
    });
  }, [mohallas, search, kariya]);
  const stats = useMemo(() => (mohallas ?? []).reduce((summary, row) => ({
    families: summary.families + (row.familyCount || 0),
    members: summary.members + (row.totalMembersCount || 0),
  }), { families: 0, members: 0 }), [mohallas]);
  const clear = () => { setSearch(""); setKariya(""); };
  return (
    <div className="records-page">
      <DirectoryHeader title="Kariya & Mohallas" description="Browse mohallas by kariya and open their household records."
        stats={[
          { label: "Mohallas", value: mohallas?.length ?? 0, icon: Building2 },
          { label: "Families", value: stats.families, icon: Home },
          { label: "Members", value: stats.members, icon: Users },
        ]} />
      <DirectoryRecords label="Mohallas" columns={columns} records={records} total={mohallas?.length ?? 0}
        pending={!allmohalla && syncing} filterKey={JSON.stringify([search, kariya])}
        onClear={search || kariya ? clear : undefined}
        toolbar={<>
          <RecordSearch label="Search mohallas" placeholder="Mohalla or kariya name" value={search} onChange={setSearch} />
          <DirectorySelect label="Kariya" allLabel="All kariyas" value={kariya} onChange={setKariya} options={kariyaOptions} />
          {(search || kariya) && <Button variant="ghost" onClick={clear}>Clear filters</Button>}
        </>}
        actions={row => <Button variant="outline" size="sm"
          onClick={() => navigate(`/singlemohalla/${row._id}`)}>View households <ArrowUpRight /></Button>}
      />
    </div>
  );
}
