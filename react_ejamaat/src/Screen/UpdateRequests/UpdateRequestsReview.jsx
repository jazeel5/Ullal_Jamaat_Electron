import { RecordSearch } from "@/components/Directory";
import MarriageAidDetails, { MarriageAidApprovalSummary } from '../MarriageAid/MarriageAidDetails';
import DocumentPreviewDialog from '../../components/DocumentPreviewDialog';
import { fetchMarriageAidRequests, submitAidDecision } from '../../lib/marriageAidReview';
import RequestPagination from './RequestPagination';
import OfflineWorkflowNotice, { OfflineWorkflowBadge } from './OfflineWorkflowNotice';
import { addQueuedWorkflow, canChangeWorkflowRecord, isDuplicateMarriageReview, isOutdatedHouseholdReview, isQueuedResponse, needsWorkflowReview, recordWorkflow, workflowEvent } from '../../lib/offlineWorkflow';
import { paginateItems } from '../../lib/requestPagination';
import { canReviewRequest, changedRequestFields, filterReviewIndex, indexReviewRequests, indexUpdateRequests, profileDecisionLabel, profileReviewDraft, profileReviewFields, requestMemberName, requestSpouses, requestsForReviewTab } from '../../lib/requestReview';
import { applyReviewRecord, fetchProfileRequests, loadReviewInbox, readReviewResponse, refreshReviewConflict, submitDemiseDecision, submitProfileDecision } from '../../lib/requestLifecycle';
import { apiFetch as fetch } from "../../lib/apiClient";
import { useInboxActivity } from '../../lib/useRequestActivity';
import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useGlobalContext } from "../AuthContext";
import {
  Check,
  X,
  RefreshCw,
  User,
  Home,
  Phone,
  FileText,
  MapPin,
  Clock,
  Eye,
  CheckCircle,
  AlertCircle,
  Layers,
  Edit3,
  Image as ImageIcon,
  Users,
  ChevronDown,
  ChevronUp,
  Coins,
  Heart,
  Calendar,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";

const fieldLabels = {
  form_no: "Form Number",
  houseOwnerName: "House Owner Name",
  relationType: "Relation Type",
  fatherOrHusbandName: "Father / Husband Name",
  mobileNumber: "Registered Mobile Number",
  doorNumber: "Door Number",
  houseAddress: "House Address",
  houseOwnership: "House Ownership Type",
  totalYearsOfResidence: "Total Years of Residence",
  agreementExpDate: "Agreement Expiry Date",
  rationCard: "Ration Card Category",
  rationCardDoc: "Ration Card Photo / Document",
  waterSupply: "Water Supply Facility",
  electricity: "Electricity Available",
  washroom: "Washroom Facility",
  gender: "Gender",
  dateOfBirth: "Date of Birth",
  maritalStatus: "Marital Status",
  academicEducationLevel: "Academic Education",
  qualification: "Qualification / Specialization",
  members: "Family Members",
};

const memberPropLabels = {
  fullName: "Full Name",
  relationToOwner: "Relation to Family Head",
  gender: "Gender",
  dateOfBirth: "Date of Birth",
  maritalStatus: "Marital Status",
  academicEducationLevel: "Academic Education",
  educationSpecialization: "Education Specialization",
  religiousEducationLevel: "Religious Education",
  occupation: "Job / Occupation",
  annualIncome: "Annual Income",
  sayyedOrMalabari: "Sayyed or Malabari",
  religiousPrinciple: "Religious Principle",
  voterId: "Voter ID Card",
  voterListName: "Voter List Registered",
  aadhaarCard: "Aadhaar Card Registered",
  aadhaarCardDoc: "Aadhaar Card Photo / Document",
  disablity: "Specially Abled / Disability",
  disablityStatus: "Disability Description",
  status: "Member Status",
  dateOfDeath: "Date of Death",
  deathCertificateDoc: "Death Certificate Document",
  spouseDetails: "Spouse & Marriage Registration Details",
};

const memberChangeLabels = {
  added: 'Add family member',
  updated: 'Update family member',
  removed: 'Remove family member',
  marriage: 'Marriage registration',
  demise: 'Demise update',
};

const comparisonKey = (comparison, details) => comparison.index ?? `removed-${details.comparisons.indexOf(comparison)}`;

function spouseDetailFields(spouse, dateLabel) {
  return [
    ['Spouse name', spouse.fullName],
    ['Marriage date', spouse.marriageDate && dateLabel(spouse.marriageDate)],
    ['Gender', spouse.gender],
    ['Spouse date of birth', spouse.dateOfBirth && dateLabel(spouse.dateOfBirth)],
    ['Mobile number', spouse.mobileNumber],
    ['Occupation', spouse.occupation],
    ['Academic education', spouse.academicEducationLevel],
    ['ID document type', spouse.idDocType],
  ].filter(([, value]) => value);
}

function RequestOverview({ details, onViewMember, dateLabel }) {
  if (!details || (!details.fields.length && !details.members.length)) return null;
  const { fields, members } = details;
  return (
    <section aria-labelledby="requested-changes" className="space-y-3 rounded-xl border bg-muted/20 p-4">
      <h2 id="requested-changes" className="text-sm font-semibold">Requested changes</h2>
      {members.length > 0 && (
        <ul className="space-y-2 text-sm">
          {members.slice(0, 5).map((member, index) => (
            <li key={index}>
              <button type="button" className="max-w-full break-words text-left font-medium text-primary underline-offset-4 hover:underline focus-visible:underline" onClick={() => onViewMember(member)}>
                {memberChangeLabels[member.type]} · {requestMemberName(member)}
              </button>
              {member.spouses.length > 0 && (
                <ul className="break-words text-xs text-muted-foreground">
                  {member.spouses.map((spouse, spouseIndex) => (
                    <li key={spouseIndex}>
                      {[spouse.fullName && `Spouse ${spouse.fullName}`, spouse.marriageDate && `Marriage date ${dateLabel(spouse.marriageDate)}`].filter(Boolean).join(' · ')}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
          {members.length > 5 && <li className="text-muted-foreground">{members.length - 5} more in Family members</li>}
        </ul>
      )}
      {fields.length > 0 && <p className="break-words text-sm text-muted-foreground">{fields.map(field => fieldLabels[field]).join(' · ')}</p>}
    </section>
  );
}

export default function UpdateRequestsReview() {
  const globalContext = useGlobalContext();
  const refreshReviewedHousehold = globalContext?.refreshReviewedHousehold;
  const discardRequestWorkflow = globalContext?.discardRequestWorkflow;

  // Active Tab State: PROFILE_UPDATES | MARRIAGE_REGISTRATION | MARRIAGE_AID | DEATH_CERTIFICATE
  const [activeTab, setActiveTab] = useState("PROFILE_UPDATES");

  // Raw Requests Data
  const [updateRequests, setUpdateRequests] = useState([]);
  const [marriageAidRequests, setMarriageAidRequests] = useState([]);
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [offlineMetadata, setOfflineMetadata] = useState({});
  const selectedModule = activeTab === 'MARRIAGE_AID' ? 'Assistance' : 'Updates';
  const selectedPrefix = activeTab === 'MARRIAGE_AID' ? '/marriage-aid/' : '/user/';
  const [reviewConflict, setReviewConflict] = useState(null);
  const selectedWorkflow = recordWorkflow(selectedRequest, offlineMetadata[selectedModule], selectedPrefix);
  const conflict = selectedRequest?._id === reviewConflict?.requestId ? reviewConflict : selectedWorkflow;
  const duplicateReview = selectedRequest?.status === 'Pending' && isDuplicateMarriageReview(conflict);
  const outdatedReview = selectedRequest?.status === 'Pending' && isOutdatedHouseholdReview(conflict);
  const mustRejectReview = duplicateReview || outdatedReview;
  const resolveReview = mustRejectReview || needsWorkflowReview(selectedWorkflow);
  const canReview = canReviewRequest(selectedRequest) && !selectedWorkflow && !mustRejectReview;
  const selectedChangedFields = useMemo(() => new Set(changedRequestFields(selectedRequest)), [selectedRequest]);
  const [detailOpen, setDetailOpen] = useState(false);
  const [demiseReview, setDemiseReview] = useState(null);
  const [demiseRejectionReason, setDemiseRejectionReason] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [demisePage, setDemisePage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [reviewSection, setReviewSection] = useState('household');
  const [fieldPage, setFieldPage] = useState(1);
  const [memberPage, setMemberPage] = useState(1);
  const [memberFieldPage, setMemberFieldPage] = useState(1);
  const [showUnchanged, setShowUnchanged] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [inboxResults, setInboxResults] = useState({});
  const [refreshing, setRefreshing] = useState(false);
  const [householdRefreshWarning, setHouseholdRefreshWarning] = useState('');
  const [processing, setProcessing] = useState(false);
  
  // State for per-field decisions: { fieldName: true (approved) / false (rejected) }
  const [approvedFields, setApprovedFields] = useState({});

  // State for Admin-edited values before applying: { fieldName: newValue }
  const [editedData, setEditedData] = useState({});
  
  // Image viewer modal state
  const [previewImage, setPreviewImage] = useState(null);
  const [previewTitle, setPreviewTitle] = useState("Document Preview");

  // Track expanded member cards
  const [expandedMembers, setExpandedMembers] = useState({});

  // Marriage Aid Approval / Rejection Modal States
  const [aidApproveDialogOpen, setAidApproveDialogOpen] = useState(false);
  const [aidDecisionError, setAidDecisionError] = useState("");
  const aidDecisionInFlight = useRef(false);
  const fetchRevision = useRef(0);
  const listRevisions = useRef({ Updates: 0, Assistance: 0, Demise: 0 });
  const householdRefresh = useRef(Promise.resolve());
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const [loadError, setLoadError] = useState("");
  const [historyWarning, setHistoryWarning] = useState('');
  const [aidRejectDialogOpen, setAidRejectDialogOpen] = useState(false);
  const [rejectionReasonInput, setRejectionReasonInput] = useState("");

  // Demise Reports Separate Table State
  const [demiseReports, setDemiseReports] = useState([]);
  const showingDemise = activeTab === 'DEATH_CERTIFICATE';
  const loading = inboxResults[selectedModule] === undefined && (!showingDemise || inboxResults.Demise === undefined);
  const inboxError = [inboxResults[selectedModule], showingDemise && inboxResults.Demise].filter(Boolean).join(' ');

  const fetchAllSubmissions = useCallback(async ({ background = false, live = !background, modules } = {}) => {
    const revision = background ? null : ++fetchRevision.current;
    if (!background) {
      setRefreshing(true);
      setLoadError('');
    }
    let historyNotice = '';
    const metadata = {};
    const read = route => fetch(route, live ? { cache: 'reload' } : undefined);
    const loadList = async (route, key) => {
      const response = await read(route);
      const data = await readReviewResponse(response, 'Could not load requests. Please retry.');
      if (!Array.isArray(data[key])) throw new Error('The server returned an incomplete request list. Please retry.');
      metadata.Demise = data.offline || null;
      return data[key];
    };
    const allLoaders = {
      Updates: () => fetchProfileRequests(read, warning => { historyNotice = warning; }, value => { metadata.Updates = value; }),
      Assistance: () => fetchMarriageAidRequests(read, value => { metadata.Assistance = value; }),
      Demise: () => loadList('/demise-report/all', 'reports'),
    };
    const loaders = modules ? Object.fromEntries(Object.entries(allLoaders).filter(([module]) => modules.includes(module))) : allLoaders;
    const revisions = Object.fromEntries(Object.keys(loaders).map(module => [module, ++listRevisions.current[module]]));
    await loadReviewInbox(loaders, (module, { records, error }) => {
      if (listRevisions.current[module] !== revisions[module]) return;
      setInboxResults(previous => ({ ...previous, [module]: error ? error.message || 'Could not load requests. Please retry.' : '' }));
      if (error) return;
      setOfflineMetadata(previous => ({ ...previous, [module]: metadata[module] }));
      if (module === 'Demise') {
        setDemiseReports(records);
        setDemiseReview(previous => previous && records.find(item => item._id === previous._id) || null);
        return;
      }
      const assistance = module === 'Assistance';
      if (assistance) setMarriageAidRequests(records);
      else {
        setUpdateRequests(records);
        setHistoryWarning(historyNotice);
      }
      const tab = activeTabRef.current;
      if ((tab === 'MARRIAGE_AID') === assistance) {
        const activeList = assistance ? records : requestsForReviewTab(tab, records);
        setSelectedRequest(previous => previous && activeList.find(item => item._id === previous._id) || null);
      }
    });
    if (fetchRevision.current === revision) setRefreshing(false);
  }, []);
  const reloadChangedSubmissions = useCallback(modules => fetchAllSubmissions({ background: true, live: true, modules }), [fetchAllSubmissions]);
  useInboxActivity(reloadChangedSubmissions, aidDecisionInFlight, processing);

  useEffect(() => {
    const revision = fetchRevision;
    const lists = listRevisions.current;
    const onSyncChange = event => {
      if (!aidDecisionInFlight.current && !event.detail?.syncing) fetchAllSubmissions({ background: true });
    };
    const onOnline = () => { if (!aidDecisionInFlight.current) fetchAllSubmissions({ background: true, live: true }); };
    fetchAllSubmissions();
    window.addEventListener(workflowEvent, onSyncChange);
    window.addEventListener('online', onOnline);
    return () => {
      revision.current++;
      for (const module of Object.keys(lists)) lists[module]++;
      window.removeEventListener(workflowEvent, onSyncChange);
      window.removeEventListener('online', onOnline);
    };
  }, [fetchAllSubmissions]);

  const startDecision = module => {
    // Discard reads started before this decision so a pending snapshot cannot replace it.
    listRevisions.current[module]++;
    aidDecisionInFlight.current = true;
    setProcessing(true);
    setSuccessMessage('');
  };

  const applyConfirmedDecision = (module, result, record, updateList) => {
    if (result.offline) {
      setOfflineMetadata(previous => ({ ...previous, [module]: result.offline }));
    }
    if (record?._id) updateList(previous => applyReviewRecord(previous, record));
    else fetchAllSubmissions({ background: true });
  };

  const refreshHouseholdDirectory = id => {
    if (!refreshReviewedHousehold) return;
    householdRefresh.current = householdRefresh.current
      .then(() => refreshReviewedHousehold(id))
      .then(() => setHouseholdRefreshWarning(''))
      .catch(() => setHouseholdRefreshWarning('The decision was saved. Use Sync to refresh the household directory.'));
  };

  const handleProcessDemiseReport = async (reportId, action) => {
    if (aidDecisionInFlight.current || !canChangeWorkflowRecord(demiseReview,offlineMetadata.Demise,'/demise-report/')) return;
    startDecision('Demise'); setReviewError('');
    try {
      const result = await submitDemiseDecision(reportId, action, demiseRejectionReason, fetch);
      setDemiseReview(null);
      if (isQueuedResponse(result)) {
        setOfflineMetadata(previous => ({...previous,Demise:addQueuedWorkflow(previous.Demise,result,{resourceId:reportId,route:`/demise-report/process/${reportId}`})}));
        setSuccessMessage('Demise report decision saved on this desktop. Awaiting sync; the household record has not changed.');
        return;
      }
      applyConfirmedDecision('Demise', result, result.report, setDemiseReports);
      setSuccessMessage(action === 'APPROVE' ? 'Demise report approved.' : 'Demise report rejected.');
      if (action === 'APPROVE') refreshHouseholdDirectory(result.report?.user_id || demiseReview?.user_id);
    } catch (error) {
      if (await refreshReviewConflict(error, fetchAllSubmissions)) {
        setDemiseReview(null); setLoadError(error.message);
      } else setReviewError(error.message || 'Could not connect. Please retry.');
    }
    finally { aidDecisionInFlight.current = false; setProcessing(false); }
  };

  const updateIndex = useMemo(() => indexUpdateRequests(updateRequests), [updateRequests]);
  const updateDetails = useMemo(() => new Map(Object.values(updateIndex).flat().map(entry => [entry.request._id, entry])), [updateIndex]);
  const selectedDetails = updateDetails.get(selectedRequest?._id);
  const visibleMembers = (showUnchanged ? selectedDetails?.comparisons : selectedDetails?.members) || [];
  const aidIndex = useMemo(() => indexReviewRequests(marriageAidRequests), [marriageAidRequests]);
  const demiseIndex = useMemo(() => indexReviewRequests(demiseReports), [demiseReports]);

  const handleTabChange = newTab => {
    if (processing) return;
    activeTabRef.current = newTab;
    setActiveTab(newTab); setPage(1); setDemisePage(1); setSearch(''); setStatusFilter('ALL');
    setDetailOpen(false); setSelectedRequest(null); setAidDecisionError(''); setReviewError('');
  };

  const selectRequest = request => {
    if (processing) return;
    setSelectedRequest(request); setDetailOpen(true); setReviewError('');
    const draft = profileReviewDraft(request);
    setApprovedFields(draft.approvedFields); setEditedData(draft.editedData); setExpandedMembers({});
    const details = updateDetails.get(request._id);
    setReviewSection(details?.members.length && (activeTab === 'MARRIAGE_REGISTRATION' || !details.fields.length) ? 'members' : 'household');
    setFieldPage(1); setMemberPage(1); setMemberFieldPage(1); setShowUnchanged(false);
  };

  const viewMemberChange = member => {
    setReviewSection('members');
    setMemberPage(visibleMembers.indexOf(member) + 1);
    setMemberFieldPage(1);
    setExpandedMembers(previous => ({ ...previous, [comparisonKey(member, selectedDetails)]: true }));
  };

  const requestSummary = request => {
    const details = updateDetails.get(request._id);
    if (!details) return '';
    const labels = details.members.map(member => `${memberChangeLabels[member.type]} · ${requestMemberName(member)}`)
      .concat(details.fields.map(field => fieldLabels[field]));
    return labels.length > 1 ? `${labels[0]} · +${labels.length - 1} more` : labels[0];
  };

  const toggleFieldApproval = (field, isApproved) => {
    if (!canReview) return;
    setApprovedFields((prev) => ({
      ...prev,
      [field]: isApproved,
    }));
  };

  const handleEditChange = (field, value) => {
    if (!canReview) return;
    setEditedData((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  const handleMemberPropChange = (memberIndex, propName, value) => {
    if (!canReview) return;
    setEditedData((prev) => {
      const currentMembers = Array.isArray(prev.members)
        ? [...prev.members]
        : Array.isArray(selectedRequest?.newData?.members)
        ? [...selectedRequest.newData.members]
        : [];

      if (!currentMembers[memberIndex]) {
        currentMembers[memberIndex] = {};
      }

      currentMembers[memberIndex] = {
        ...currentMembers[memberIndex],
        [propName]: value,
      };

      return {
        ...prev,
        members: currentMembers,
      };
    });
  };

  const toggleMemberExpand = (index) => {
    setExpandedMembers((prev) => ({
      ...prev,
      [index]: prev[index] === false,
    }));
  };

  const handleSaveDecisions = async (rejectConflict = false) => {
    if (aidDecisionInFlight.current || (rejectConflict ? !mustRejectReview : !canReview)) return;
    startDecision('Updates'); setReviewError('');
    try {
      if (rejectConflict && selectedWorkflow?.id) {
        await discardRequestWorkflow(selectedWorkflow.id);
        setReviewConflict({ requestId: selectedRequest._id, code: conflict.code, message: conflict.message });
      }
      const decisions = rejectConflict
        ? Object.fromEntries(profileReviewFields(selectedRequest).map(field => [field, false]))
        : approvedFields;
      const result = await submitProfileDecision(selectedRequest, decisions, rejectConflict ? selectedRequest.newData : editedData, fetch);
      setReviewConflict(null);
      if (isQueuedResponse(result)) {
        setOfflineMetadata(previous => ({...previous,Updates:addQueuedWorkflow(previous.Updates,result,{resourceId:selectedRequest._id,route:`/user/process-update-request/${selectedRequest._id}`})}));
        setDetailOpen(false);
        setSuccessMessage(outdatedReview ? 'Rejection saved on this desktop. Sync it before asking the household to resubmit.' : rejectConflict ? 'Rejection saved on this desktop and awaiting sync.' : 'Your decisions are saved on this desktop and are awaiting sync.');
        return;
      }
      setDetailOpen(false);
      applyConfirmedDecision('Updates', result, result.updateRequest, setUpdateRequests);
      setSuccessMessage(result.updateRequest?.status === 'Rejected'
        ? outdatedReview ? 'Request rejected. Ask the household to submit the change again.' : 'Request rejected.'
        : 'Request processed. Approved changes have been saved.');
      if (Object.values(decisions).some(Boolean)) refreshHouseholdDirectory(result.user?._id || result.updateRequest?.user_id || selectedRequest.user_id);
    } catch (error) {
      if (error.offline) setOfflineMetadata(previous => ({ ...previous, Updates: error.offline }));
      if (isOutdatedHouseholdReview(error) || isDuplicateMarriageReview(error)) {
        setReviewConflict({ requestId: selectedRequest._id, code: error.code, message: error.message });
      } else {
        await refreshReviewConflict(error, () => fetchAllSubmissions({ background: true }));
        setReviewError(error.message || 'Could not connect. Please retry.');
      }
    }
    finally { aidDecisionInFlight.current = false; setProcessing(false); }
  };

  const clearSavedDecision = async () => {
    if (aidDecisionInFlight.current || !selectedWorkflow?.id) return;
    aidDecisionInFlight.current = true; setProcessing(true); setReviewError('');
    try {
      await discardRequestWorkflow(selectedWorkflow.id);
      await fetchAllSubmissions();
    } catch (error) {
      setReviewError(error.message);
    } finally {
      aidDecisionInFlight.current = false; setProcessing(false);
    }
  };

  const requestAction = request => {
    const workflow = recordWorkflow(request, offlineMetadata[selectedModule], selectedPrefix);
    if (needsWorkflowReview(workflow) || (request.status === 'Pending' && request._id === reviewConflict?.requestId)) return 'Resolve';
    return canReviewRequest(request) && !workflow ? 'Review' : 'View';
  };

  // Both review screens use the same payload and server-error handling.
  const processAidDecision = async status => {
    if (aidDecisionInFlight.current || !canReview) return;
    startDecision('Assistance'); setAidDecisionError('');
    try {
      const result = await submitAidDecision(selectedRequest, status, rejectionReasonInput);
      if (isQueuedResponse(result)) {
        setOfflineMetadata(previous => ({...previous,Assistance:addQueuedWorkflow(previous.Assistance,result,{resourceId:selectedRequest._id,route:`/marriage-aid/process/${selectedRequest._id}`})}));
        setAidApproveDialogOpen(false); setAidRejectDialogOpen(false); setDetailOpen(false);
        setSuccessMessage('Marriage assistance decision saved on this desktop. Awaiting sync; the application status has not changed.');
        return;
      }
      applyConfirmedDecision('Assistance', result, result.aidRequest, setMarriageAidRequests);
      setAidApproveDialogOpen(false); setAidRejectDialogOpen(false); setDetailOpen(false); setSuccessMessage('Marriage assistance request processed.');
    } catch (error) {
      if (await refreshReviewConflict(error, fetchAllSubmissions)) {
        setAidApproveDialogOpen(false); setAidRejectDialogOpen(false); setReviewError(error.message);
      } else setAidDecisionError(error.message);
    } finally {
      aidDecisionInFlight.current = false; setProcessing(false);
    }
  };
  const handleApproveAidSubmit = () => processAidDecision('Approved');
  const handleRejectAidSubmit = () => processAidDecision('Rejected');

  // Document Viewer Modal Helper
  const openImageModal = (imageUrl, title = "Document Preview") => {
    if (!imageUrl) return;
    setPreviewImage(imageUrl);
    setPreviewTitle(title);
  };

  // Render individual field value with image preview
  const renderFieldValue = (field, val, isEditable = false, onChange = null) => {
    isEditable = isEditable && canReview;
    const blank = val === null || val === undefined || val === "";
    // An editable value keeps its input when cleared, so it can be retyped.
    if (blank && !(isEditable && onChange)) {
      return <span className="text-muted-foreground italic text-xs">N/A / Blank</span>;
    }

    const isImage = typeof val === "string" && (
      field.toLowerCase().includes("doc") ||
      field.toLowerCase().includes("photo") ||
      (field.toLowerCase().includes("card") && (val.startsWith("http") || val.startsWith("data:image") || val.startsWith("file://") || val.startsWith("/uploads"))) ||
      val.startsWith("data:image") ||
      val.startsWith("http")
    );

    if (isImage) {
      return (
        <div className="space-y-2">
          <div className="flex items-center gap-3 bg-background/80 p-2 rounded-lg border">
            <div className="relative group">
              <img
                src={val}
                alt={field}
                className="w-20 h-16 object-cover rounded-md border shadow-sm cursor-pointer hover:scale-105 transition-transform"
                onClick={() => openImageModal(val, fieldLabels[field] || field)}
              />
              <div
                className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center rounded-md cursor-pointer transition-opacity"
                onClick={() => openImageModal(val, fieldLabels[field] || field)}
              >
                <Eye className="w-5 h-5 text-white" />
              </div>
            </div>
            <div className="flex-1 space-y-1">
              <p className="text-xs font-semibold text-foreground flex items-center gap-1">
                <ImageIcon className="w-3.5 h-3.5 text-primary" />
                {fieldLabels[field] || field}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs gap-1.5"
                onClick={() => openImageModal(val, fieldLabels[field] || field)}
              >
                <Eye className="w-3.5 h-3.5" /> Preview Document
              </Button>
            </div>
          </div>
          {isEditable && onChange && (
            <div className="pt-1">
              <label className="text-[10px] text-muted-foreground font-semibold">Admin Edit Image Path:</label>
              <Input
                type="text"
                className="h-8 text-xs mt-0.5"
                value={val}
                onChange={(e) => onChange(e.target.value)}
              />
            </div>
          )}
        </div>
      );
    }

    if (isEditable && onChange) {
      return (
        <div className="space-y-1">
          <Input
            type="text"
            className="h-9 text-sm font-semibold border-emerald-300 dark:border-emerald-700 bg-background"
            value={val ?? ''}
            placeholder="N/A / Blank"
            onChange={(e) => onChange(e.target.value)}
          />
          <span className="text-[10px] text-primary flex items-center gap-1 font-medium">
            <Edit3 className="w-3 h-3" /> Editable by Admin
          </span>
        </div>
      );
    }

    return <span className="font-semibold text-foreground text-sm">{String(val)}</span>;
  };

  const renderFamilyMembersDetailed = () => {
    if (!visibleMembers.length) {
      return <p className="text-sm text-muted-foreground">No individual member details changed.</p>;
    }
    const memberPages = paginateItems(visibleMembers, memberPage, 1);
    const memberPropKeys = Object.keys(memberPropLabels);

    return (
      <div className="space-y-4 pt-2">
        {memberPages.totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3">
            <p className="text-sm text-muted-foreground">Member {memberPages.page} of {memberPages.totalItems}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" disabled={memberPages.page === 1} onClick={() => { setMemberPage(memberPages.page - 1); setMemberFieldPage(1); }}>Previous member</Button>
              <Button type="button" size="sm" variant="outline" disabled={memberPages.page === memberPages.totalPages} onClick={() => { setMemberPage(memberPages.page + 1); setMemberFieldPage(1); }}>Next member</Button>
            </div>
          </div>
        )}
        {memberPages.items.map(comparison => {
          const { index: mIdx, previous, member, type } = comparison;
          const oldM = previous || {};
          const newM = editedData.members?.[mIdx] || member || {};
          const canEditMember = canReview && Boolean(member);
          const memberKey = comparisonKey(comparison, selectedDetails);
          const isExpanded = expandedMembers[memberKey] !== false;
          const spouseDetails = showUnchanged ? requestSpouses(newM) : comparison.spouses;
          const propertyPages = paginateItems(memberPropKeys.filter(key =>
            (showUnchanged || JSON.stringify(oldM[key]) !== JSON.stringify(newM[key])) &&
            !(key === 'spouseDetails' && requestSpouses(newM).length > 0)
          ), memberFieldPage, 6);

          const memberName = newM.fullName || requestMemberName(comparison);
          const relation = newM.relationToOwner || oldM.relationToOwner || "Member";

          return (
            <Card key={memberKey} className="border shadow-sm overflow-hidden">
              {/* Member Card Header */}
              <div
                className="flex items-center justify-between gap-2 p-3.5 bg-muted/50 border-b"
              >
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h5 className="break-words font-bold text-sm text-foreground">
                      {memberName}
                      </h5>
                      <Badge variant="outline" className="text-[10px] font-semibold uppercase">
                        {relation}
                      </Badge>
                      {memberChangeLabels[type] && (
                        <Badge variant="secondary">{type === 'added' ? 'New member' : memberChangeLabels[type]}</Badge>
                      )}
                    </div>
                    {(newM.gender || oldM.gender || newM.dateOfBirth || oldM.dateOfBirth) && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {[newM.gender || oldM.gender, (newM.dateOfBirth || oldM.dateOfBirth) && `Born ${dateLabel(newM.dateOfBirth || oldM.dateOfBirth)}`].filter(Boolean).join(' · ')}
                      </p>
                    )}
                </div>
                <div className="shrink-0">
                  <Button type="button" aria-label={`${isExpanded ? 'Hide' : 'Show'} details for ${memberName}`} aria-expanded={isExpanded} onClick={() => toggleMemberExpand(memberKey)} variant="ghost" size="sm" className="h-8 w-8 p-0">
                    {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </Button>
                </div>
              </div>

              {/* Member Form Fields */}
              {isExpanded && (
                <CardContent className="p-4 space-y-3 bg-card">
                  {/* Marriage Registration & Spouse Verification Card */}
                  {spouseDetails.length > 0 && (
                    <div className="p-4 rounded-xl border border-primary/20 bg-primary/5 space-y-3 mb-4">
                      <div className="flex items-center justify-between border-b border-teal-200 dark:border-teal-800 pb-2">
                        <h6 className="font-bold text-sm text-primary flex items-center gap-2">
                          {showUnchanged ? 'Spouse details' : 'Submitted spouse details'}
                        </h6>
                      </div>

                      {spouseDetails.map((spouse, sIdx) => (
                        <div key={sIdx} className="space-y-3 bg-background/80 p-3.5 rounded-lg border border-teal-200 dark:border-teal-900">
                          <dl className="grid grid-cols-2 gap-3 break-words text-sm sm:grid-cols-4">
                            {spouseDetailFields(spouse, dateLabel).map(([label, value]) => (
                              <div key={label} className="min-w-0">
                                <dt className="text-xs text-muted-foreground">{label}</dt>
                                <dd className="font-semibold">{value}</dd>
                              </div>
                            ))}
                          </dl>

                          {spouse.houseAddress ? (
                            <div className="text-xs">
                              <span className="text-muted-foreground block text-[10px] uppercase font-bold">Spouse House Address</span>
                              <span className="font-medium text-foreground">{spouse.houseAddress}</span>
                            </div>
                          ) : null}

                          {(spouse.marriageCertificateDocUrl || spouse.idDocUrl) && <div className="pt-2 border-t flex flex-wrap gap-3">
                            {spouse.marriageCertificateDocUrl ? (
                              <div className="flex-1 min-w-[200px] p-2 bg-muted/40 rounded-lg border flex items-center justify-between">
                                <div>
                                  <span className="text-[10px] font-bold uppercase text-muted-foreground block">📜 Marriage Verification Document</span>
                                  <span className="text-xs font-semibold">Nikah Nama / Invitation / Certificate</span>
                                </div>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-7 text-xs gap-1.5 bg-primary text-primary-foreground hover:bg-teal-700 border-none"
                                  onClick={() => openImageModal(spouse.marriageCertificateDocUrl, `Marriage Verification Document - ${spouse.fullName}`)}
                                >
                                  <Eye className="w-3.5 h-3.5" /> Preview Document
                                </Button>
                              </div>
                            ) : null}

                            {spouse.idDocUrl ? (
                              <div className="flex-1 min-w-[200px] p-2 bg-muted/40 rounded-lg border flex items-center justify-between">
                                <div>
                                  <span className="text-[10px] font-bold uppercase text-muted-foreground block">🆔 Spouse ID ({spouse.idDocType || "ID Card"})</span>
                                  <span className="text-xs font-semibold">Identity Document</span>
                                </div>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-7 text-xs gap-1.5 bg-primary text-white hover:bg-primary/90 border-none"
                                  onClick={() => openImageModal(spouse.idDocUrl, `Spouse ID (${spouse.idDocType || 'ID Card'}) - ${spouse.fullName}`)}
                                >
                                  <Eye className="w-3.5 h-3.5" /> Preview ID Card
                                </Button>
                              </div>
                            ) : null}
                          </div>}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Death Certificate Verification Banner if member is marked deceased */}
                  {(newM.status === "Deceased" || newM.deathCertificateDoc || newM.dateOfDeath || newM.noticeExpireDate) && (
                    <div className="p-4 rounded-xl border border-red-300 dark:border-red-900 bg-red-500/10 space-y-3 mb-4">
                      <div className="flex items-center justify-between border-b border-red-200 dark:border-red-800 pb-2">
                        <h6 className="font-bold text-sm text-red-700 dark:text-red-300 flex items-center gap-2">
                          🕊️ Deceased Member Record & Notice Information
                        </h6>
                        <Badge variant="destructive" className="text-[10px] font-bold">
                          Status: Deceased
                        </Badge>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <div>
                          <span className="text-muted-foreground block text-[10px] uppercase font-bold">Date of Death</span>
                          <span className="font-bold text-red-600 dark:text-red-400 text-sm">{newM.dateOfDeath || "N/A"}</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground block text-[10px] uppercase font-bold">Notice Expire Date</span>
                          <span className="font-bold text-amber-600 dark:text-amber-400 text-sm">{newM.noticeExpireDate || selectedRequest?.newData?.deathNotificationInfo?.noticeExpireDate || "N/A"}</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground block text-[10px] uppercase font-bold">Cause / Notes</span>
                          <span className="font-semibold text-foreground text-xs">{newM.causeOfDeath || selectedRequest?.newData?.deathNotificationInfo?.causeOrNotes || "N/A"}</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground block text-[10px] uppercase font-bold">Death Certificate</span>
                          {newM.deathCertificateDoc ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 text-xs gap-1.5 bg-red-600 text-white hover:bg-red-700 border-none mt-1"
                              onClick={() => openImageModal(newM.deathCertificateDoc, `Death Certificate - ${memberName}`)}
                            >
                              <Eye className="w-3.5 h-3.5" /> Preview Document
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground italic">No Document Attached (Optional)</span>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="hidden grid-cols-12 gap-3 text-xs font-medium uppercase text-muted-foreground pb-2 border-b md:grid">
                    <div className="col-span-4">Member Field Name</div>
                    <div className="col-span-4 text-amber-700 dark:text-amber-400">Current (Old) Value</div>
                    <div className="col-span-4 text-primary">Requested / Admin Edited Value</div>
                  </div>

                  {propertyPages.items.map((propKey) => {
                    const propLabel = memberPropLabels[propKey];
                    const oldPropVal = oldM[propKey];
                    const newPropVal = newM[propKey];
                    const isPropChanged = JSON.stringify(oldPropVal) !== JSON.stringify(newPropVal);
                    const isAadhaarDoc = propKey === "aadhaarCardDoc";
                    const isDeathDoc = propKey === "deathCertificateDoc";

                    return (
                      <div
                        key={propKey}
                        className={`grid grid-cols-1 gap-3 items-center p-3 rounded-lg transition-colors md:grid-cols-12 ${
                          isPropChanged ? "bg-amber-500/10 border border-amber-300/40 dark:border-amber-800/40" : "bg-muted/20"
                        }`}
                      >
                        <div className="md:col-span-4 font-semibold text-xs flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                          <span>{propLabel}</span>
                          {isPropChanged && (
                            <Badge variant="secondary" className="text-[9px] bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                              Modified
                            </Badge>
                          )}
                        </div>

                        <div className="md:col-span-4 text-xs bg-muted/40 p-2 rounded border border-border/50">
                          {(isAadhaarDoc || isDeathDoc) && oldPropVal ? (
                            <div className="flex items-center gap-2">
                              <img
                                src={oldPropVal}
                                alt="Document"
                                className="w-12 h-10 object-cover rounded border cursor-pointer hover:scale-105 transition-transform"
                                onClick={() => openImageModal(oldPropVal, `${memberName}'s Old Document`)}
                              />
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-6 text-[10px] gap-1 px-2"
                                onClick={() => openImageModal(oldPropVal, `${memberName}'s Old Document`)}
                              >
                                <Eye className="w-3 h-3" /> View
                              </Button>
                            </div>
                          ) : (
                            <span className="font-medium text-foreground">{oldPropVal !== undefined && oldPropVal !== "" ? String(oldPropVal) : "N/A"}</span>
                          )}
                        </div>

                        <div className="md:col-span-4 text-xs bg-primary/5 p-2 rounded border border-primary/20">
                          {(isAadhaarDoc || isDeathDoc) ? (
                            <div className="space-y-1.5">
                              {newPropVal ? (
                                <div className="flex items-center gap-2">
                                  <img
                                    src={newPropVal}
                                    alt="Document"
                                    className="w-12 h-10 object-cover rounded border cursor-pointer hover:scale-105 transition-transform"
                                    onClick={() => openImageModal(newPropVal, `${memberName}'s Document`)}
                                  />
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-6 text-[10px] gap-1 px-2"
                                    onClick={() => openImageModal(newPropVal, `${memberName}'s Document`)}
                                  >
                                    <Eye className="w-3 h-3" /> View Photo
                                  </Button>
                                </div>
                              ) : (
                                <span className="text-muted-foreground italic text-xs">No Document</span>
                              )}
                              {canEditMember && <Input
                                type="text"
                                className="h-7 text-[11px] font-mono mt-1"
                                placeholder="Edit Image Path/URL..."
                                value={newPropVal || ""}
                                onChange={(e) => handleMemberPropChange(mIdx, propKey, e.target.value)}
                              />}
                            </div>
                          ) : !canEditMember ? renderFieldValue(propKey, newPropVal) : (
                            propKey === 'gender' ? <select aria-label={`${memberName} gender`} value={newPropVal || ''} onChange={event => handleMemberPropChange(mIdx,propKey,event.target.value)} className="h-9 w-full rounded-lg border bg-background px-2 text-sm"><option value="">Choose gender</option><option value="Male">Male</option><option value="Female">Female</option></select> : <Input
                              type={propKey === 'dateOfBirth' || propKey === 'dateOfDeath' ? 'date' : propKey === 'annualIncome' ? 'number' : 'text'}
                              aria-label={`${memberName} ${propLabel}`}
                              className="h-9 border-primary/20 bg-background text-sm"
                              value={newPropVal !== undefined ? newPropVal : ''}
                              onChange={(event) => handleMemberPropChange(mIdx,propKey,event.target.value)}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {propertyPages.totalPages > 1 && <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3"><p className="text-xs text-muted-foreground">Details {propertyPages.startItem}–{propertyPages.endItem} of {propertyPages.totalItems}</p><div className="flex gap-2"><Button type="button" size="sm" variant="outline" disabled={propertyPages.page === 1} onClick={() => setMemberFieldPage(propertyPages.page - 1)}>Previous details</Button><Button type="button" size="sm" variant="outline" disabled={propertyPages.page === propertyPages.totalPages} onClick={() => setMemberFieldPage(propertyPages.page + 1)}>Next details</Button></div></div>}
                </CardContent>
              )}
            </Card>
          );
        })}
      </div>
    );
  };

  const currentTabList = activeTab === 'MARRIAGE_AID' ? aidIndex : updateIndex[activeTab];
  const currentTabIds = useMemo(() => new Set(currentTabList.map(item => String(item.request._id))), [currentTabList]);
  const filteredRequests = useMemo(() => filterReviewIndex(currentTabList,search,statusFilter), [currentTabList,search,statusFilter]);
  const filteredDemise = useMemo(() => filterReviewIndex(demiseIndex,search,statusFilter), [demiseIndex,search,statusFilter]);
  const pagination = paginateItems(filteredRequests,page,pageSize);
  const demisePagination = paginateItems(filteredDemise,demisePage,pageSize);
  const tabs = [
    ['PROFILE_UPDATES','Profile updates',updateIndex.PROFILE_UPDATES.length,Edit3],
    ['MARRIAGE_REGISTRATION','Marriage registrations',updateIndex.MARRIAGE_REGISTRATION.length,Heart],
    ['MARRIAGE_AID','Marriage aid',aidIndex.length,Coins],
    ['DEATH_CERTIFICATE','Demise reports',demiseIndex.length + updateIndex.DEATH_CERTIFICATE.length,User],
  ];
  const dateLabel = value => value && !Number.isNaN(new Date(value).getTime()) ? new Date(value).toLocaleDateString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric', ...(/^\d{4}-\d{2}-\d{2}$/.test(value) ? { timeZone: 'UTC' } : {}),
  }) : 'Not recorded';

  return (
    <div className="app-page space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-5"><div className="space-y-2"><h1 className="flex items-center gap-3 text-2xl font-semibold tracking-tight"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Layers className="h-5 w-5" /></span>Requests & verification</h1><p className="max-w-2xl text-sm text-muted-foreground">Review household changes and service applications, one request at a time.</p></div><Button variant="outline" onClick={() => fetchAllSubmissions()} disabled={loading || refreshing || processing}><RefreshCw className={`mr-2 h-4 w-4 ${loading || refreshing ? 'animate-spin' : ''}`} />Refresh</Button></header>
    {(loadError || inboxError) && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"><p>{loadError || inboxError}</p><Button variant="outline" size="sm" disabled={refreshing || processing} onClick={() => fetchAllSubmissions()}>Retry</Button></div>}
    {householdRefreshWarning && <p role="status" className="text-sm text-muted-foreground">{householdRefreshWarning}</p>}
    {historyWarning && <p role="status" className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm text-muted-foreground">{historyWarning}</p>}
    <OfflineWorkflowNotice metadata={offlineMetadata[selectedModule]} prefix={selectedPrefix} recordIds={currentTabIds} />
    {activeTab === 'DEATH_CERTIFICATE' && <OfflineWorkflowNotice metadata={offlineMetadata.Demise} prefix="/demise-report/" />}
    {successMessage && <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm"><p>{successMessage}</p><Button variant="ghost" size="sm" aria-label="Dismiss confirmation" onClick={() => setSuccessMessage('')}><X className="h-4 w-4" /></Button></div>}
    <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2 xl:grid-cols-4" aria-label="Request categories">{tabs.map(([key,label,count,Icon]) => <button type="button" key={key} disabled={processing} aria-pressed={activeTab === key} onClick={() => handleTabChange(key)} className={`flex min-h-14 items-center gap-2 rounded-xl border p-2.5 text-left sm:p-4 transition-colors ${activeTab === key ? 'border-primary bg-primary/10' : 'bg-card hover:bg-muted/40'}`}>{React.createElement(Icon,{className:'h-5 w-5 shrink-0 text-primary'})}<span className="min-w-0 flex-1 text-sm font-medium">{label}</span><span className="rounded-full bg-muted px-2 py-1 text-xs tabular-nums">{count}</span></button>)}</div>
    <Card className="review-inbox gap-0 overflow-hidden py-0"><div className="directory-toolbar p-4 sm:p-5"><RecordSearch label="Search requests" placeholder="Name, household, door or form"
      value={search} onChange={value => { setSearch(value); setPage(1); setDemisePage(1); }} /><select aria-label="Request status" value={statusFilter} onChange={event => { setStatusFilter(event.target.value); setPage(1); setDemisePage(1); }} className="directory-select">{['ALL','Pending','Approved','Partially Approved','Rejected','Processed'].map(status => <option key={status} value={status}>{status === 'ALL' ? 'All statuses' : status}</option>)}</select>{search || statusFilter !== 'ALL' ? <Button variant="ghost" onClick={() => { setSearch(''); setStatusFilter('ALL'); setPage(1); setDemisePage(1); }}>Clear filters</Button> : null}</div>
      {loading ? <div role="status" className="flex items-center justify-center gap-3 border-t py-16 text-sm text-muted-foreground"><RefreshCw className="h-5 w-5 animate-spin" />Loading requests…</div> : <>
        {activeTab === 'DEATH_CERTIFICATE' && <section className="border-t" aria-label="Demise reports"><div className="flex items-center justify-between gap-3 px-5 py-4"><h2 className="text-sm font-semibold">Reported demises</h2><Badge variant="outline">{demisePagination.totalItems}</Badge></div>{demisePagination.totalItems ? <div className="review-table-wrap"><table className="review-table" role="table" aria-label="Demise reports"><thead role="rowgroup" className="border-y bg-muted/40 text-xs text-muted-foreground"><tr role="row"><th role="columnheader" scope="col" className="px-5 py-3 font-medium">Deceased member</th><th role="columnheader" scope="col" className="px-5 py-3 font-medium">Household</th><th role="columnheader" scope="col" className="px-5 py-3 font-medium">Date of death</th><th role="columnheader" scope="col" className="px-5 py-3 font-medium">Status</th><th role="columnheader" scope="col" className="px-5 py-3 text-right font-medium">Action</th></tr></thead><tbody role="rowgroup" className="divide-y">{demisePagination.items.map(report => <tr role="row" key={report._id} className="hover:bg-primary/5"><td role="cell" data-primary="" className="px-5 py-4 font-semibold">{report.deceasedName}<p className="mt-1 text-xs font-normal text-muted-foreground">{report.relationToOwner}</p></td><td role="cell" data-field="Household" className="px-5 py-4">{report.houseOwnerName}<p className="mt-1 text-xs text-muted-foreground">Door {report.doorNumber || '—'}</p></td><td role="cell" data-field="Date of death" className="px-5 py-4 text-muted-foreground">{dateLabel(report.dateOfDeath)}</td><td role="cell" data-field="Status" className="px-5 py-4"><Badge variant="outline">{report.status}</Badge><OfflineWorkflowBadge record={report} metadata={offlineMetadata.Demise} prefix="/demise-report/" /></td><td role="cell" data-actions="" className="px-5 py-4 text-right"><Button size="sm" variant="outline" disabled={processing} onClick={() => { setDemiseReview(report); setDemiseRejectionReason(''); setReviewError(''); }}>Review</Button></td></tr>)}</tbody></table></div> : <p className="px-5 py-8 text-center text-sm text-muted-foreground">{inboxResults.Demise === undefined ? 'Loading demise reports…' : inboxResults.Demise ? 'Demise reports unavailable.' : 'No matching demise reports.'}</p>}<RequestPagination pagination={demisePagination} disabled={processing} onPageChange={setDemisePage} onPageSizeChange={size => { setPageSize(size); setPage(1); setDemisePage(1); }} /></section>}
        {(activeTab !== 'DEATH_CERTIFICATE' || currentTabList.length > 0) && <section className="border-t" aria-label="Submitted requests">{activeTab === 'DEATH_CERTIFICATE' && <h2 className="px-5 py-4 text-sm font-semibold">Certificate update requests</h2>}{pagination.totalItems ? <div className="review-table-wrap"><table className="review-table" role="table" aria-label="Submitted requests"><thead role="rowgroup" className="border-b bg-muted/40 text-xs text-muted-foreground"><tr role="row"><th role="columnheader" scope="col" className="px-5 py-3 font-medium">Household / applicant</th><th role="columnheader" scope="col" className="px-5 py-3 font-medium">Door number</th><th role="columnheader" scope="col" className="px-5 py-3 font-medium">Submitted</th><th role="columnheader" scope="col" className="px-5 py-3 font-medium">Status</th><th role="columnheader" scope="col" className="px-5 py-3 text-right font-medium">Action</th></tr></thead><tbody role="rowgroup" className="divide-y">{pagination.items.map(request => <tr role="row" key={request._id} className="hover:bg-primary/5"><td role="cell" data-primary="" className="max-w-72 px-5 py-4"><p className="break-words font-semibold">{activeTab === 'MARRIAGE_AID' ? request.memberName : request.houseOwnerName || 'Household member'}</p><p className="mt-1 text-xs text-muted-foreground">{activeTab === 'MARRIAGE_AID' ? `Groom: ${request.spouseName || '—'}` : typeof request.mohalla_id === 'object' ? request.mohalla_id?.mohallaName : ''}</p>{activeTab !== 'MARRIAGE_AID' && <p className="mt-1 break-words text-sm font-medium text-foreground">{requestSummary(request)}</p>}</td><td role="cell" data-field="Door number" className="px-5 py-4">{request.doorNumber || '—'}</td><td role="cell" data-field="Submitted" className="px-5 py-4 text-muted-foreground">{dateLabel(request.createdAt)}</td><td role="cell" data-field="Status" className="px-5 py-4"><Badge variant="outline">{request.status || 'Pending'}</Badge><OfflineWorkflowBadge record={request} metadata={offlineMetadata[selectedModule]} prefix={selectedPrefix} /></td><td role="cell" data-actions="" className="px-5 py-4 text-right"><Button size="sm" variant="outline" disabled={processing} onClick={() => selectRequest(request)}>{requestAction(request)}</Button></td></tr>)}</tbody></table></div> : <div className="space-y-2 px-5 py-12 text-center"><CheckCircle className="mx-auto mb-3 h-8 w-8 text-primary/50" /><h2 className="text-base font-semibold">{inboxResults[selectedModule] ? 'Requests unavailable' : search || statusFilter !== 'ALL' ? 'No matching requests' : 'You’re all caught up'}</h2><p className="text-sm text-muted-foreground">{inboxResults[selectedModule] ? 'Retry to load the latest requests.' : search || statusFilter !== 'ALL' ? 'Change or clear the filters to see other requests.' : 'New household submissions will appear here.'}</p></div>}<RequestPagination pagination={pagination} disabled={processing} onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1); setDemisePage(1); }} /></section>}
      </>}
    </Card>
    <Dialog open={detailOpen && !!selectedRequest} onOpenChange={open => { if (!processing) setDetailOpen(open); }}><DialogContent className="flex max-h-[90dvh] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl"><DialogHeader className="shrink-0 border-b px-5 py-5 pr-12 sm:px-6"><DialogTitle>{tabs.find(item => item[0] === activeTab)?.[1] || 'Review request'}</DialogTitle><DialogDescription>{resolveReview ? 'Review the issue with this request and choose how to proceed.' : canReview ? 'Review the requested changes before applying your decision.' : 'View submitted details and documents.'}</DialogDescription></DialogHeader><div className="min-h-0 space-y-5 overflow-y-auto p-4 sm:p-6">
      {resolveReview && (
        <section aria-labelledby="request-resolution-title" className="space-y-3 rounded-xl border border-primary/25 bg-primary/5 p-4">
          <h2 id="request-resolution-title" className="text-sm font-semibold">{duplicateReview ? 'Duplicate marriage registration' : outdatedReview ? 'Household details have changed' : 'Saved decision needs attention'}</h2>
          <p className="text-sm text-muted-foreground">{duplicateReview
            ? 'A marriage registration already exists for this member. Reject this duplicate to keep the existing registration.'
            : outdatedReview
            ? 'The household record changed after this request was submitted. Reject this request and ask the household to send a new one.'
            : selectedWorkflow?.message || 'Check the current request and clear the saved decision before continuing.'}</p>
          {(mustRejectReview || selectedWorkflow?.id) && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button size="sm" variant="outline" disabled={processing}>{mustRejectReview ? 'Reject request' : 'Clear saved decision'}</Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{mustRejectReview ? 'Reject this request?' : 'Clear the saved decision?'}</AlertDialogTitle>
                  <AlertDialogDescription>{duplicateReview
                    ? 'This closes the duplicate request and keeps the existing marriage registration.'
                    : outdatedReview
                    ? 'This closes the request as rejected and keeps the current household details. Ask the household to send a new request.'
                    : 'This removes the decision saved on this desktop. You can review the request again if it is still pending.'}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={() => mustRejectReview ? handleSaveDecisions(true) : clearSavedDecision()}>
                    {mustRejectReview ? 'Reject request' : 'Clear decision'}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </section>
      )}
      {detailOpen && selectedRequest && <>
              {/* IF ACTIVE TAB IS MARRIAGE FINANCIAL AID */}
              {activeTab === "MARRIAGE_AID" ? (
                <>
                  <MarriageAidDetails request={selectedRequest} onPreview={openImageModal} />

                  {canReview && (
                    <div className="pt-4 border-t flex items-center justify-end gap-4 bg-card p-4 rounded-xl shadow-md">
                      <Button
                        size="lg"
                        variant="destructive"
                        className="font-bold px-6 bg-red-600 hover:bg-red-700 text-white"
                        onClick={() => {
                          setRejectionReasonInput("");
                          setAidDecisionError("");
                          setAidRejectDialogOpen(true);
                        }}
                        disabled={processing}
                      >
                        <X className="mr-2 h-5 w-5" /> Reject Application
                      </Button>
                      <Button
                        size="lg"
                        className="bg-primary hover:bg-primary/90 text-primary-foreground font-bold px-8"
                        onClick={() => {
                          setAidDecisionError("");
                          setAidApproveDialogOpen(true);
                        }}
                        disabled={processing}
                      >
                        <Check className="mr-2 h-5 w-5" /> Approve Financial Aid
                      </Button>
                    </div>
                  )}
                </>
              ) : (
                /* IF ACTIVE TAB IS PROFILE UPDATES, MARRIAGE REGISTRATION, OR DEATH CERTIFICATES */
                <>
                  <Card className="gap-0 border-primary/20 bg-primary/5 py-0">
                    <CardHeader className="p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <CardTitle className="flex items-start gap-2 text-base font-semibold">
                            <Home className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                            <span className="break-words">{selectedRequest.houseOwnerName}</span>
                          </CardTitle>
                          <CardDescription className="mt-1 break-words text-xs">
                            Door #{selectedRequest.doorNumber} •{" "}
                            {typeof selectedRequest.mohalla_id === "object"
                              ? selectedRequest.mohalla_id?.mohallaName
                              : "Mohalla"}{" "}
                            • Submitted {dateLabel(selectedRequest.createdAt)}
                          </CardDescription>
                        </div>
                        <div className="shrink-0"><Badge className="text-[10px]" variant={canReview ? 'default' : 'outline'}>{canReview ? 'Pending verification' : selectedRequest.status}</Badge><OfflineWorkflowBadge record={selectedRequest} metadata={offlineMetadata[selectedModule]} prefix={selectedPrefix} /></div>
                      </div>
                    </CardHeader>
                  </Card>

                  <RequestOverview details={selectedDetails} onViewMember={viewMemberChange} dateLabel={dateLabel} />

                  <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
                    <div className="flex flex-wrap gap-2"><Button type="button" size="sm" variant={reviewSection === 'household' ? 'default' : 'outline'} onClick={() => setReviewSection('household')}>Household changes</Button><Button type="button" size="sm" variant={reviewSection === 'members' ? 'default' : 'outline'} onClick={() => setReviewSection('members')}>Family members</Button></div>
                    <label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={showUnchanged} onChange={event => { setShowUnchanged(event.target.checked); setFieldPage(1); setMemberPage(1); setMemberFieldPage(1); }} />Show unchanged details</label>
                  </div>
                  {/* Side-by-Side Table Header */}
                  {reviewSection === 'household' && <div className="hidden grid-cols-12 gap-4 bg-muted/60 md:grid p-3 rounded-lg font-bold text-sm text-muted-foreground uppercase tracking-wider">
                    <div className="col-span-3">Field Name</div>
                    <div className="col-span-3 text-amber-700 dark:text-amber-400">Current (Old) Data</div>
                    <div className="col-span-4 text-primary">Requested (New) Data</div>
                    <div className="col-span-2 text-center">{canReview ? 'Action' : 'Decision'}</div>
                  </div>}

                  {/* Fields Rows */}
                  <div className="space-y-3">
                    {(() => {
                      const allFields = profileReviewFields(selectedRequest);
                      const fields = (showUnchanged ? allFields : allFields.filter(field => selectedChangedFields.has(field))).filter(field => reviewSection === 'members' ? field === 'members' : field !== 'members');
                      const fieldPagination = paginateItems(fields,fieldPage,5);
                      if (!fields.length) return <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No {reviewSection === 'members' ? 'family member' : 'household'} changes in this request.</p>;
                      return <>{fieldPagination.items.map((field) => {
                        const label = fieldLabels[field] || field;
                        const oldVal = selectedRequest.oldData ? selectedRequest.oldData[field] : null;
                        const newVal = editedData[field] !== undefined ? editedData[field] : selectedRequest.newData[field];
                        
                        const isChanged = selectedChangedFields.has(field);
                        const isApproved = approvedFields[field] === true;
                        const isRejected = approvedFields[field] === false;

                        if (field === "members") {
                          return (
                            <Card
                              key={field}
                              className={`border transition-colors ${
                                isChanged ? "border-amber-300 dark:border-amber-800/60" : "opacity-80"
                              }`}
                            >
                              <CardContent className="p-4 space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b">
                                  <div className="flex items-center gap-2">
                                    <Users className="w-5 h-5 text-primary" />
                                    <span className="font-bold text-base">{label}</span>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-2">
                                    {canReview && isChanged ? (
                                      <>
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant={isApproved ? "default" : "outline"}
                                          className={`h-9 px-4 font-bold gap-1 rounded-lg transition-all ${
                                            isApproved
                                              ? "bg-primary hover:bg-primary/90 text-primary-foreground shadow"
                                              : "text-muted-foreground hover:text-emerald-600 hover:border-emerald-600"
                                          }`}
                                          onClick={() => toggleFieldApproval(field, true)}
                                        >
                                          <Check className="h-4 w-4" /> Approve Members
                                        </Button>
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant={isRejected ? "destructive" : "outline"}
                                          className={`h-9 px-4 font-bold gap-1 rounded-lg transition-all ${
                                            isRejected
                                              ? "bg-red-600 hover:bg-red-700 text-white shadow"
                                              : "text-muted-foreground hover:text-red-600 hover:border-red-600"
                                          }`}
                                          onClick={() => toggleFieldApproval(field, false)}
                                        >
                                          <X className="h-4 w-4" /> Reject Members
                                        </Button>
                                      </>
                                    ) : (
                                      <Badge variant="outline" className="text-xs">
                                        {isChanged ? profileDecisionLabel(selectedRequest, field) : 'Unchanged'}
                                      </Badge>
                                    )}
                                  </div>
                                </div>

                                {renderFamilyMembersDetailed()}
                              </CardContent>
                            </Card>
                          );
                        }

                        return (
                          <Card
                            key={field}
                            className={`gap-0 border py-0 transition-colors ${
                              isChanged ? "border-amber-300 dark:border-amber-800/60" : "opacity-80"
                            }`}
                          >
                            <CardContent className="grid grid-cols-2 gap-3 p-4 md:grid-cols-12 md:items-center">
                              <div className="col-span-2 flex min-w-0 items-center gap-2 text-sm font-semibold md:col-span-3">
                                <FileText className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                                <span>{label}</span>
                                {isChanged && (
                                  <Badge variant="secondary" className="text-[9px] bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                                    Changed
                                  </Badge>
                                )}
                              </div>

                              <div className="md:col-span-3 text-sm bg-muted/40 p-2.5 rounded-md border border-border/50">
                                <p className="mb-1 text-[10px] font-medium uppercase text-muted-foreground md:hidden">Previous</p>
                                {renderFieldValue(field, oldVal)}
                              </div>

                              <div className="md:col-span-4 text-sm bg-primary/5 p-2.5 rounded-md border border-primary/20">
                                <p className="mb-1 text-[10px] font-medium uppercase text-muted-foreground md:hidden">Requested</p>
                                {renderFieldValue(
                                  field,
                                  newVal,
                                  !field.toLowerCase().includes("doc") && !field.toLowerCase().includes("photo"),
                                  (val) => handleEditChange(field, val)
                                )}
                              </div>

                              <div className="col-span-2 flex items-center justify-end gap-2 md:justify-center">
                                {canReview && isChanged ? (
                                  <>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant={isApproved ? "default" : "outline"}
                                      className={`h-9 w-9 p-0 rounded-full transition-all ${
                                        isApproved
                                          ? "bg-primary hover:bg-primary/90 text-primary-foreground shadow-md scale-110"
                                          : "text-muted-foreground hover:text-emerald-600 hover:border-emerald-600"
                                      }`}
                                      title="Approve field change"
                                      onClick={() => toggleFieldApproval(field, true)}
                                    >
                                      <Check className="h-5 w-5 stroke-[3]" />
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant={isRejected ? "destructive" : "outline"}
                                      className={`h-9 w-9 p-0 rounded-full transition-all ${
                                        isRejected
                                          ? "bg-red-600 hover:bg-red-700 text-white shadow-md scale-110"
                                          : "text-muted-foreground hover:text-red-600 hover:border-red-600"
                                      }`}
                                      title="Reject field change"
                                      onClick={() => toggleFieldApproval(field, false)}
                                    >
                                      <X className="h-5 w-5 stroke-[3]" />
                                    </Button>
                                  </>
                                ) : (
                                  <Badge variant="outline" className="text-[11px] text-muted-foreground">
                                    {isChanged ? profileDecisionLabel(selectedRequest, field) : 'Unchanged'}
                                  </Badge>
                                )}
                              </div>
                            </CardContent>
                          </Card>
                        );
                      })}{reviewSection === 'household' && fieldPagination.totalPages > 1 ? <div className="flex items-center justify-between gap-3 border-t pt-4"><p className="text-xs text-muted-foreground">Changes {fieldPagination.startItem}–{fieldPagination.endItem} of {fields.length}</p><div className="flex gap-2"><Button type="button" size="sm" variant="outline" disabled={fieldPagination.page === 1} onClick={() => setFieldPage(fieldPagination.page - 1)}>Previous changes</Button><Button type="button" size="sm" variant="outline" disabled={fieldPagination.page === fieldPagination.totalPages} onClick={() => setFieldPage(fieldPagination.page + 1)}>Next changes</Button></div></div> : null}</>;
                    })()}
                  </div>

                </>
              )}
      </>}
    </div>
    <DialogFooter className="shrink-0 flex-wrap border-t bg-muted/20 p-4 sm:px-6">
      {reviewError && <p role="alert" className="w-full text-sm text-destructive">{reviewError}</p>}
      {activeTab !== 'MARRIAGE_AID' && <p className="mr-auto self-center text-xs text-muted-foreground">{canReview ? <>{Object.values(approvedFields).filter(Boolean).length} approved · {Object.values(approvedFields).filter(value => value === false).length} rejected</> : <>{selectedRequest?.status}{!resolveReview && ' · Read only'}{selectedRequest?.processedAt ? ` · Reviewed ${dateLabel(selectedRequest.processedAt)}` : ''}</>}</p>}
      <Button variant="outline" disabled={processing} onClick={() => setDetailOpen(false)}>Close</Button>
      {activeTab !== 'MARRIAGE_AID' && canReview && <Button disabled={processing || !Object.keys(approvedFields).length} onClick={() => handleSaveDecisions()}>{processing ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}Apply decisions</Button>}
    </DialogFooter></DialogContent></Dialog>
    <Dialog open={!!demiseReview} onOpenChange={open => { if (!open && !processing) setDemiseReview(null); }}><DialogContent className="sm:max-w-2xl"><DialogHeader><DialogTitle>Review demise report</DialogTitle><DialogDescription>Household notification and supporting certificate.</DialogDescription><OfflineWorkflowBadge record={demiseReview} metadata={offlineMetadata.Demise} prefix="/demise-report/" /></DialogHeader>{demiseReview && <div className="space-y-5"><dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">{[['Deceased member',demiseReview.deceasedName],['Household',demiseReview.houseOwnerName],['Door number',demiseReview.doorNumber],['Date of death',dateLabel(demiseReview.dateOfDeath)],['Relation',demiseReview.relationToOwner],['Status',demiseReview.status]].map(([label,value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 break-words text-sm font-medium">{value || 'Not provided'}</dd></div>)}</dl>{demiseReview.causeOrNotes && <div className="rounded-xl border bg-muted/20 p-4"><h3 className="mb-2 text-xs text-muted-foreground">Notes</h3><p className="whitespace-pre-wrap break-words text-sm">{demiseReview.causeOrNotes}</p></div>}{demiseReview.deathCertificateDoc ? <Button variant="outline" onClick={() => openImageModal(demiseReview.deathCertificateDoc,'Death certificate')}><Eye className="mr-2 h-4 w-4" />View certificate</Button> : <p className="text-sm text-muted-foreground">No optional certificate attached.</p>}{demiseReview.status === 'Pending' && canChangeWorkflowRecord(demiseReview,offlineMetadata.Demise,'/demise-report/') && <div className="space-y-2"><label htmlFor="demise-rejection-note" className="text-sm font-medium">Rejection note <span className="font-normal text-muted-foreground">(optional)</span></label><textarea id="demise-rejection-note" value={demiseRejectionReason} onChange={event => setDemiseRejectionReason(event.target.value)} maxLength={2000} disabled={processing} placeholder="Explain any correction the household needs to make" className="min-h-20 w-full rounded-lg border bg-background p-3 text-sm" /><p className="text-xs text-muted-foreground">Sent to the household if you reject this report. {demiseRejectionReason.length}/2,000</p></div>}{reviewError && <p role="alert" className="text-sm text-destructive">{reviewError}</p>}</div>}<DialogFooter><Button variant="outline" disabled={processing} onClick={() => setDemiseReview(null)}>Close</Button>{demiseReview?.status === 'Pending' && canChangeWorkflowRecord(demiseReview,offlineMetadata.Demise,'/demise-report/') && <><Button variant="outline" disabled={processing} onClick={() => handleProcessDemiseReport(demiseReview._id,'REJECT')}>Reject</Button><Button disabled={processing} onClick={() => handleProcessDemiseReport(demiseReview._id,'APPROVE')}>{processing && <RefreshCw className="mr-2 h-4 w-4 animate-spin" />}Approve report</Button></>}</DialogFooter></DialogContent></Dialog>

      <DocumentPreviewDialog preview={previewImage ? { url: previewImage, title: previewTitle } : null} onClose={() => setPreviewImage(null)} />

      {/* Marriage Aid Approve Modal */}
      <Dialog open={aidApproveDialogOpen && canReview} onOpenChange={open => { if (!processing) setAidApproveDialogOpen(open); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-emerald-600">
              <CheckCircle className="h-5 w-5" /> Approve Marriage Financial Aid
            </DialogTitle>
          </DialogHeader>
          <MarriageAidApprovalSummary request={selectedRequest} />
          {aidDecisionError ? <p role="alert" className="text-sm text-destructive">{aidDecisionError}</p> : null}
          <DialogFooter>
            <Button variant="outline" disabled={processing} onClick={() => setAidApproveDialogOpen(false)}>Cancel</Button>
            <Button className="bg-primary hover:bg-primary/90 text-primary-foreground font-bold" onClick={handleApproveAidSubmit} disabled={processing}>
              {processing ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />} Confirm Approval
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Marriage Aid Reject Modal */}
      <Dialog open={aidRejectDialogOpen && canReview} onOpenChange={open => { if (!processing) setAidRejectDialogOpen(open); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-600">
              <AlertCircle className="h-5 w-5" /> Reject Financial Aid Application
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="text-sm text-muted-foreground">
              Please enter the reason for rejecting <span className="font-bold text-foreground">{selectedRequest?.memberName}</span>'s application. This reason will be shown to the user in their mobile app:
            </p>
            <div>
              <label className="text-xs font-bold uppercase text-muted-foreground block mb-1">Rejection Reason *</label>
              <textarea
                value={rejectionReasonInput}
                onChange={(e) => setRejectionReasonInput(e.target.value)}
                placeholder="e.g. Supporting documents insufficient / Income threshold exceeded"
                rows={4}
                className="flex min-h-[90px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
            </div>
          </div>
          {aidDecisionError ? <p role="alert" className="text-sm text-destructive">{aidDecisionError}</p> : null}
          <DialogFooter>
            <Button variant="outline" disabled={processing} onClick={() => setAidRejectDialogOpen(false)}>Cancel</Button>
            <Button variant="destructive" className="font-bold" onClick={handleRejectAidSubmit} disabled={processing}>
              {processing ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : <X className="mr-2 h-4 w-4" />} Confirm Rejection
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
