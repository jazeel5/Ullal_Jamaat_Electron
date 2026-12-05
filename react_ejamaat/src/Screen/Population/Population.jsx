import { useDeferredValue, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Eye, House, Image as ImageIcon, SlidersHorizontal, Users, X } from "lucide-react";
import { useGlobalContext } from "../AuthContext";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DirectoryHeader, DirectoryRecords, DirectorySelect, RecordSearch } from "@/components/Directory";
import DocumentPreviewDialog from "@/components/DocumentPreviewDialog";
import { normalizeSearch, searchTerms } from "@/lib/recordSearch";
import { filterMembers, maritalStatus, memberDirectoryRows, memberFilterGroups, memberFilterOptions, memberFilters, primaryMemberFilters } from "@/lib/memberDirectory";

// Member Detail Modal Component
function MemberDetailModal({
  member,
  familyData,
  isOpen,
  onClose,
  onViewFamily,
  onShowImage,
  preview,
  closePreview,
}) {
  if (!member) return null;

  const getAvailabilityStatus = (status) => {
    const statusMap = { Yes: "Available", No: "Not Available" };
    return statusMap[status] || status;
  };

  // Check if ration card is available
  const hasRationCardDoc = familyData?.rationCardDoc;
  const hasAadhaarCardDoc = member?.aadhaarCardDoc;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="flex max-h-[85dvh] w-[95vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="shrink-0 border-b p-4 pr-14 sm:p-6 sm:pr-14">
          <DialogTitle className="text-lg font-bold">Member Details</DialogTitle>
          <DialogDescription>Household, member and document information.</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 space-y-6 overflow-y-auto p-4 sm:p-6">
          {/* Member Header */}
          <div className="border-b pb-4">
            <h3 className="text-lg font-semibold mb-2">{member?.fullName}</h3>
            <p className="text-sm text-muted-foreground">
              Relation to Family: {member?.relationToOwner}
            </p>
          </div>

          {/* Member Information Grid */}
          <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
            <div>
              <p className="text-xs text-muted-foreground">Date of Birth</p>
              <p className="text-sm font-medium">
                {member?.dateOfBirth || "-"}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Gender</p>
              <p className="text-sm font-medium">{member?.gender || "-"}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Sayyed/Malabari</p>
              <p className="text-sm font-medium">
                {member?.sayyedOrMalabari || "-"}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Marital Status</p>
              <p className="text-sm font-medium">
                {maritalStatus(member?.maritalStatus) || "—"}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">General Education</p>
              <p className="text-sm font-medium">
                {member?.academicEducationLevel || "-"}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                Education Specialization
              </p>
              <p className="text-sm font-medium">
                {member?.educationSpecialization || "-"}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                Religious Education
              </p>
              <p className="text-sm font-medium">
                {member?.religiousEducationLevel || "-"}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                Religious Principle
              </p>
              <p className="text-sm font-medium">
                {member?.religiousPrinciple || "-"}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Occupation</p>
              <p className="text-sm font-medium">{member?.occupation || "-"}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Annual Income</p>
              <p className="text-sm font-medium">
                {member?.annualIncome == null || member.annualIncome === "" ? "—" : `₹${member.annualIncome.toLocaleString("en-IN")}`}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Voter ID</p>
              <Badge variant="outline" className="text-xs">
                {getAvailabilityStatus(member?.voterId)}
              </Badge>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Voter List Name</p>
              <Badge variant="outline" className="text-xs">
                {getAvailabilityStatus(member?.voterListName)}
              </Badge>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Aadhaar Card</p>
              <Badge variant="outline" className="text-xs">
                {getAvailabilityStatus(member?.aadhaarCard)}
              </Badge>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Disability</p>
              <Badge variant="outline" className="text-xs">
                {normalizeSearch(member?.disablity) === "yes" ? "Yes" : normalizeSearch(member?.disablity) === "no" ? "No" : "—"}
              </Badge>
            </div>
            {normalizeSearch(member?.disablity) === "yes" && (
              <div>
                <p className="text-xs text-muted-foreground">
                  Disability Status
                </p>
                <p className="text-sm font-medium">
                  {member?.disablityStatus || "-"}
                </p>
              </div>
            )}
          </div>

          {/* Family Information */}
          {familyData && (
            <>
              <div className="border-t pt-4">
                <h4 className="font-semibold mb-3">Family Information</h4>
                <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
                  <div>
                    <p className="text-xs text-muted-foreground">Form Number</p>
                    <p className="text-sm font-medium">
                      {familyData?.form_no || "-"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Door Number</p>
                    <p className="text-sm font-medium">
                      {familyData?.doorNumber || "-"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">House Owner</p>
                    <p className="text-sm font-medium">
                      {familyData?.houseOwnerName || "-"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">
                      Mobile Number
                    </p>
                    <Badge variant="secondary" className="text-xs font-mono">
                      {familyData?.mobileNumber || "-"}
                    </Badge>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">
                      House Address
                    </p>
                    <p className="break-words text-sm font-medium">
                      {familyData?.houseAddress || "-"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">
                      House Ownership
                    </p>
                    <Badge variant="secondary" className="text-xs">
                      {familyData?.houseOwnership || "-"}
                    </Badge>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">
                      Ration Card
                    </p>
                    <Badge variant="secondary" className="text-xs">
                      {familyData?.rationCard || "-"}
                    </Badge>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">
                      Water Supply
                    </p>
                    <p className="text-sm font-medium">
                      {familyData?.waterSupply || "-"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">
                      Electricity
                    </p>
                    <Badge variant="secondary" className="text-xs">
                      {getAvailabilityStatus(familyData?.electricity)}
                    </Badge>
                  </div>
                </div>
              </div>

              {/* Documents Section */}
              <div className="border-t pt-4">
                <h4 className="font-semibold mb-3">Documents</h4>
                <div className="space-y-3">
                  {/* Ration Card Document */}
                  {hasRationCardDoc && (
                    <div className="flex items-center justify-between p-3 bg-blue-50 dark:bg-blue-950/20 rounded-lg border border-blue-200 dark:border-blue-900/30">
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-blue-100 dark:bg-blue-900/40 rounded">
                          <ImageIcon className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                        </div>
                        <div>
                          <p className="text-sm font-medium text-blue-900 dark:text-blue-100">
                            Ration Card
                          </p>
                          <p className="text-xs text-blue-700 dark:text-blue-400">
                            {familyData?.rationCard}
                          </p>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          onShowImage(
                            hasRationCardDoc,
                            `Ration Card - ${familyData?.rationCard}`
                          )
                        }
                        className="gap-2"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        View
                      </Button>
                    </div>
                  )}

                  {/* Aadhaar Card Document */}
                  {hasAadhaarCardDoc && (
                    <div className="flex items-center justify-between p-3 bg-orange-50 dark:bg-orange-950/20 rounded-lg border border-orange-200 dark:border-orange-900/30">
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-orange-100 dark:bg-orange-900/40 rounded">
                          <ImageIcon className="h-4 w-4 text-orange-600 dark:text-orange-400" />
                        </div>
                        <div>
                          <p className="text-sm font-medium text-orange-900 dark:text-orange-100">
                            Aadhaar Card
                          </p>
                          <p className="text-xs text-orange-700 dark:text-orange-400">
                            ID Document
                          </p>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          onShowImage(hasAadhaarCardDoc, "Aadhaar Card")
                        }
                        className="gap-2"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        View
                      </Button>
                    </div>
                  )}

                  {/* No Documents Message */}
                  {(!hasRationCardDoc && !hasAadhaarCardDoc) && (
                    <p className="text-sm text-muted-foreground text-center py-4">
                      No documents available
                    </p>
                  )}
                </div>
              </div>

              {/* Action Button */}
              <Button
                onClick={() =>
                  onViewFamily(familyData?._id || familyData?.family_id)
                }
                className="w-full"
              >
                View Complete Family Details
              </Button>
            </>
          )}
        </div>
        <DocumentPreviewDialog preview={preview} onClose={closePreview} />
      </DialogContent>
    </Dialog>
  );
}

const columns = [
  { key: "name", label: "Name", value: row => row.member.fullName, primary: true },
  { key: "gender", label: "Gender", value: row => row.member.gender },
  { key: "marital", label: "Marital status", value: row => maritalStatus(row.member.maritalStatus) },
  { key: "type", label: "Type", value: row => row.member.sayyedOrMalabari },
  { key: "income", label: "Annual income", value: row => row.member.annualIncome,
    render: row => row.member.annualIncome == null || row.member.annualIncome === "" ? "—" : `₹${row.member.annualIncome.toLocaleString("en-IN")}` },
  { key: "mohalla", label: "Mohalla", value: row => row.mohalla },
  { key: "door", label: "Door no.", value: row => row.familyData?.doorNumber },
  { key: "address", label: "Address", value: row => row.familyData?.houseAddress, wide: true },
];
const memberRowKey = row => row.rowKey;

export default function Population() {
  const navigate = useNavigate();
  const location = useLocation();
  const { population, allmohalla, allkariyas, syncing } = useGlobalContext();
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [selections, setSelections] = useState({});
  const [showFilters, setShowFilters] = useState(false);
  const [selectedMember, setSelectedMember] = useState(null);
  const [preview, setPreview] = useState(null);
  const mohallas = allmohalla?.mohallaData;
  const rows = useMemo(() => memberDirectoryRows(population, mohallas, allkariyas), [population, mohallas, allkariyas]);
  const options = useMemo(() => memberFilterOptions(rows, selections.kariya), [rows, selections.kariya]);
  const records = useMemo(() => filterMembers(rows, searchTerms(deferredSearch), selections), [rows, deferredSearch, selections]);
  const familyCount = useMemo(() => new Set(rows.map(row => row.familyData?._id).filter(Boolean)).size, [rows]);
  const active = memberFilters.filter(filter => selections[filter.key]);
  const clear = () => { setSearch(""); setSelections({}); };

  const changeFilter = (key, value) => {
    setSelections(previous => {
      const next = { ...previous, [key]: value };
      if (key === "kariya" && value && previous.mohalla && !rows.some(row =>
        normalizeSearch(row.kariya) === normalizeSearch(value) && normalizeSearch(row.mohalla) === normalizeSearch(previous.mohalla))) {
        next.mohalla = "";
      }
      return next;
    });
  };

  const filterControl = filter => (
    <DirectorySelect key={filter.key} label={filter.label}
      allLabel={filter.key === "mohalla" ? "All mohallas" : filter.key === "gender" ? "All genders" : "Any"}
      value={selections[filter.key] || ""} options={options[filter.key]}
      onChange={value => changeFilter(filter.key, value)} />
  );

  return (
    <div className="records-page">
      <DirectoryHeader title="Member directory" description="Find members by name, household or community."
        stats={[
          { label: "Members", value: rows.length, icon: Users },
          { label: "Families", value: familyCount, icon: House },
        ]} />
      <DirectoryRecords label="Members" columns={columns} records={records} total={rows.length}
        getKey={memberRowKey}
        pending={!population && syncing} filterKey={JSON.stringify([deferredSearch, selections])}
        onClear={search || active.length ? clear : undefined}
        toolbar={<>
          <RecordSearch label="Search members" placeholder="Name, occupation, door or phone" value={search} onChange={setSearch} />
          {primaryMemberFilters.map(filterControl)}
          <Button variant={showFilters ? "secondary" : "outline"} aria-expanded={showFilters} aria-controls="member-filters"
            onClick={() => setShowFilters(value => !value)}><SlidersHorizontal /> More filters</Button>
          {(search || active.length > 0) && <Button variant="ghost" onClick={clear}>Clear filters</Button>}
        </>}
        filterPanel={<>
          {showFilters && <div id="member-filters" className="member-filter-panel">
            {memberFilterGroups.map(group => <fieldset key={group.label}>
              <legend>{group.label}</legend>
              <div className="member-filter-grid">
                {group.filters.map(filter => <label key={filter.key}>
                  <span>{filter.label}</span>
                  {filterControl(filter)}
                </label>)}
              </div>
            </fieldset>)}
          </div>}
          {active.length > 0 && <div className="flex flex-wrap gap-2" aria-label="Active filters">
            {active.map(filter => <Button key={filter.key} size="sm" variant="secondary"
              aria-label={`Remove ${filter.label} filter`} onClick={() => changeFilter(filter.key, "")}>
              {filter.label}: {selections[filter.key]} <X />
            </Button>)}
          </div>}
        </>}
        actions={row => <Button variant="outline" size="sm" onClick={() => setSelectedMember(row)}><Eye /> View</Button>}
      />
      <MemberDetailModal member={selectedMember?.member} familyData={selectedMember?.familyData}
        isOpen={!!selectedMember} onClose={open => { if (!open) setSelectedMember(null); }}
        onViewFamily={familyId => {
          if (familyId) navigate(`/singlefamily/${familyId}`, { state: { returnTo: location.pathname } });
        }}
        onShowImage={(url, title) => setPreview({ url, title })}
        preview={preview} closePreview={() => setPreview(null)} />
    </div>
  );
}
