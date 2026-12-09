import { loadStartupData, refreshRequiredData, withStartupTimeout } from "../lib/clientStartup";
import { refreshDesktopDataset, createDataRefreshSignal, runPendingRefresh } from "../lib/startupRefresh";
import { apiFetch } from "../lib/apiClient";
import { createBrowserBootstrapLoader, loadBrowserAdmin } from "../lib/browserBootstrap";
import { clearClientSession } from "../lib/clientSession";
import { replaceCachedHouseholdRows } from "../lib/clientHouseholdForm";
import { applyEditedKariya, applyEditedMohalla, buildHouseholdEdit, findHouseholdDetail } from "../lib/householdEdit";
import { useRequestActivity } from '../lib/useRequestActivity';
import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

// Create the context
export const AuthContext = createContext();
// Create a provider component
export const AuthProvider = ({ children }) => {
  //Main State
  const [allfamily, setAllFamily] = useState(null);
  const [allkariyas, setAllKariyas] = useState(null);
  const [allmohalla, setAllMohalla] = useState(null);
  const [population, setPopulation] = useState(null);
  const [admin, setAdmin] = useState(null);
  const [loading, setLoading] = useState(true); // Loading state to track login check
  const [isLoggedIn, setIsLoggedIn] = useState(false); // State to track login status
  const requestCounts = useRequestActivity(isLoggedIn);
  const [isLoading, setIsLoading] = useState(true); // Track loading state

  const [folderPath, setfolderPath] = useState("");
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [toastMessage, setShowToastMessage] = useState("");
  const [showToast, setShowToast] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState(null);
  const [legacyQueue, setLegacyQueue] = useState(null);
  const [manualSyncing, setManualSyncing] = useState(false);
  const manualSync = useRef(null);
  const refreshLegacyQueue = () => window.ipcRenderer?.invoke("legacy-sync-status").then(setLegacyQueue);
  const [workflowState,setWorkflowState] = useState({pending:[],syncing:false,online:null});
  const syncRequestWorkflows = async () => {
    if(!window.requestWorkflows) return;
    const state=await window.requestWorkflows.sync();
    if(state) setWorkflowState(state);
    return state;
  };
  const discardRequestWorkflow = async id => {
    const response=await window.requestWorkflows.discard(id);
    if(response.status!==200) throw new Error(response.data?.message || 'Could not remove the saved decision.');
    const state=await window.requestWorkflows.status();
    if(state) setWorkflowState(state);
  };
  useEffect(() => {
    if(!window.requestWorkflows) return undefined;
    let active=true;
    const accept = state => {
      if(!active || !state) return;
      setWorkflowState(state);
      if (!state.connectionOnly) window.dispatchEvent(new CustomEvent('offline-data-changed', { detail: state }));
    };
    window.requestWorkflows.status().then(accept).catch(()=>{});
    const remove=window.requestWorkflows.onState(accept);
    const reconnect=()=>{window.requestWorkflows.sync().then(accept).catch(()=>{});};
    window.addEventListener('online',reconnect);
    return ()=>{active=false;remove();window.removeEventListener('online',reconnect);};
  },[isLoggedIn]);
  useEffect(() => {
    if (!isLoggedIn || !window.ipcRenderer) return undefined;
    const refresh = () => { refreshLegacyQueue()?.catch(() => {}); };
    refresh();
    window.addEventListener("legacy-queue-changed", refresh);
    return () => window.removeEventListener("legacy-queue-changed", refresh);
  }, [isLoggedIn]);
  const browserLoader = useRef(null);
  const directoryRevision = useRef(0);
  const directorySnapshot = useRef(null);
  directorySnapshot.current = { allfamily, allmohalla, allkariyas };
  const profileRevision = useRef(0);
  if (!browserLoader.current) browserLoader.current = createBrowserBootstrapLoader(apiFetch);
  const clearBrowserSession = token => {
    if (localStorage.getItem("Token") !== token) return;
    directoryRevision.current++;
    localStorage.removeItem("Token");
    localStorage.removeItem("admin");
    setAdmin(null);
    setAllFamily(null);
    setAllKariyas(null);
    setAllMohalla(null);
    setPopulation(null);
    setIsLoggedIn(false);
  };

  const logout = async () => clearClientSession({
    storage: localStorage,
    ipcRenderer: window.ipcRenderer,
    clearState: () => {
      profileRevision.current++;
      directoryRevision.current++;
      browserLoader.current = createBrowserBootstrapLoader(apiFetch);
      setAdmin(null);
      setAllFamily(null);
      setAllKariyas(null);
      setAllMohalla(null);
      setPopulation(null);
      setIsLoggedIn(false);
      setSyncing(false);
      setWorkflowState({pending:[],syncing:false,online:null});
      setLegacyQueue(null);
      setSyncFeedback(null);
      setShowToast(false);
    },
  });

  useEffect(() => {
    let toastTimer;
    function updateOnlineStatus() {
      const online = navigator.onLine;
      setIsOnline(online);
      clearTimeout(toastTimer);

      if (!online) {
        // Show offline toast immediately
        setShowToastMessage("No Internet Connection");
        setShowToast(true);
      } else {
        // Show connected toast, then hide after 2 seconds
        setShowToastMessage("Network restored. Checking for saved changes…");
        setShowToast(true);

        toastTimer = setTimeout(() => {
          setShowToast(false);
        }, 2000);
      }
    }

    window.addEventListener("online", updateOnlineStatus);
    window.addEventListener("offline", updateOnlineStatus);

    return () => {
      clearTimeout(toastTimer);
      window.removeEventListener("online", updateOnlineStatus);
      window.removeEventListener("offline", updateOnlineStatus);
    };
  }, []);
  const loadAdminDetail = async () => {
    if (window.ipcRenderer) {
      try {
        // Get desktop folder path dynamically here
        const appFolder = await window.ipcRenderer.invoke("get-app-folder");
        if (appFolder) setfolderPath(appFolder);
        const token = await window.ipcRenderer.invoke("get-token");
        const response = await window.ipcRenderer.invoke("getAdmin", token);
        if (response?.unauthorized) {
          await window.ipcRenderer.invoke("clear-token");
          localStorage.removeItem("Token"); localStorage.removeItem("admin");
          setAdmin(null); setIsLoggedIn(false); return;
        }
        let adminDetail = response?.admin;
        if (adminDetail) {
          localStorage.setItem("admin", JSON.stringify(adminDetail));
          setAdmin(adminDetail);
        } else {
          const stored = localStorage.getItem("admin");
          if (stored) {
            try { setAdmin(JSON.parse(stored)); } catch (e) {}
          }
        }
      } catch (error) {
        console.error("Error invoking get-data:", error);
        const stored = localStorage.getItem("admin");
        if (stored) {
          try { setAdmin(JSON.parse(stored)); } catch (e) {}
        }
      }
    } else {
      const token = localStorage.getItem("Token");
      const revision = ++profileRevision.current;
      if (!token) { clearBrowserSession(token); return; }
      try {
        const profile = await withStartupTimeout(() => loadBrowserAdmin(apiFetch), 15000);
        if (profileRevision.current !== revision || localStorage.getItem("Token") !== token) return;
        localStorage.setItem("admin", JSON.stringify(profile));
        setAdmin(profile);
      } catch (error) {
        if (profileRevision.current !== revision || localStorage.getItem("Token") !== token) return;
        setAdmin(null);
        if (error.unauthorized) clearBrowserSession(token);
        setShowToastMessage(error.message || "Could not verify your account. Please retry.");
        setShowToast(true);
      }
    }
  };

  const saveToFile = async (fileName, data) => {
    if (!window.ipcRenderer) return;
    try {
      const savedRes = await window.ipcRenderer.invoke("save-json", {
        fileName,
        data,
      });
    } catch (err) {
      console.error("Error saving JSON:", err);
    }
  };
  const [isLoadingFamily, setIsLoadingFamily] = useState(true);
  const [isLoadingKariyas, setIsLoadingKariyas] = useState(true);
  const [isLoadingMohalla, setIsLoadingMohalla] = useState(true);
  const [isLoadingPopulation, setIsLoadingPopulation] = useState(true);
  const [syncing, setSyncing] = useState(true);
  const [newDataRevision,setNewDataRevision] = useState(0);
  const dataRefreshSignal = useRef(null);
  if (!dataRefreshSignal.current) dataRefreshSignal.current=createDataRefreshSignal(setNewDataRevision);
  const setAddedNew = change => dataRefreshSignal.current.mark(change);
  const [isFileExist, setIsFileExist] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [dbConnected, setDbConnected] = useState(false);
  const [retry, setRetry] = useState(0);

  const checkDBConnection = async () => {
    if (!window.ipcRenderer) return { success: true, message: "Browser mode" };
    try {
      const connectionStatus = await withStartupTimeout(() => window.ipcRenderer.invoke("dbconnection"));
      return connectionStatus;
    } catch (error) {
      console.error("Error checking connection:", error);
      return { success: false, message: "Error occurred" };
    }
  };
  useEffect(() => {
    let active = true;
    let retryTimer;
    const fetchConnectionStatus = async () => {
      const connectionResponse = await checkDBConnection();
      if (!active) return;
      const connected = connectionResponse?.success ?? false;
      setDbConnected(connected);
      if (!connected && navigator.onLine) retryTimer = setTimeout(fetchConnectionStatus, 5000);
    };
    fetchConnectionStatus();
    return () => { active = false; clearTimeout(retryTimer); };
  }, [retry, isOnline]);

  useEffect(() => {
    loadAdminDetail();
    setIsLoading(false);
  }, [isLoggedIn, dbConnected]);

  const [mohallaDetail, setMohallaDetail] = useState(allmohalla || {});

  // Generic function to load data
  const loadData = async (
    key,
    apiMethod,
    setState,
    setLoadingState,
    fromLocal = true
  ) => {
    const revision = directoryRevision.current;
    const commit = data => { if (directoryRevision.current === revision) setState(data); };
    if (typeof setLoadingState === "function") setLoadingState(true);
    try {
      let data = null;
      if (!window.ipcRenderer) {
        const token = localStorage.getItem("Token");
        try {
          const datasets = await withStartupTimeout(() => browserLoader.current.load(token), 60000);
          if (localStorage.getItem("Token") !== token) return;
          if (!Object.hasOwn(datasets, apiMethod)) throw new Error("This dataset is unavailable in the browser.");
          data = datasets[apiMethod];
        } catch (error) {
          if (localStorage.getItem("Token") !== token) return;
          if (error.unauthorized) clearBrowserSession(token);
          setShowToastMessage(error.message || "Could not load household data. Please retry.");
          setShowToast(true);
          throw error;
        }
      } else if (!isFileExist && fromLocal) {
        data=await loadStoredData(key);
      } else {
        await refreshDesktopDataset(apiMethod,
          method => withStartupTimeout(() => window.ipcRenderer.invoke(method),60000),
          commit,
          value => { if (directoryRevision.current === revision) return saveToFile(key,value); },
        );
        return;
      }
      commit(data);
    } catch (error) {
      console.error(`Error loading ${key}:`, error);
      throw error;
    } finally {
      if (typeof setLoadingState === "function") setLoadingState(false);
    }
  };

  const SyncData = async (fromhomepage) => {
    if (!isOnline) {
      setSyncing(false);
      return false;
    }
    if (!window.ipcRenderer) {
      setSyncing(true);
      try {
        await loadFreshData();
        return true;
      } catch (error) {
        setShowToastMessage(error.message || 'Could not refresh records. Please retry.');
        setShowToast(true);
        return false;
      } finally {
        setSyncing(false);
      }
    }

    try {
      if (fromhomepage) {
        setSyncing(true);
        try {
          await loadFreshData();
          return true;
        } catch (error) {
          console.error("Error loading fresh data:", error);
          setShowToastMessage(error.message || 'Could not refresh records. Please retry.');
          setShowToast(true);
          return false;
        } finally {
          setSyncing(false);
        }
      }

      const uploadRes = await window.ipcRenderer.invoke("sync-local-data");
      window.dispatchEvent(new Event("legacy-queue-changed"));
      if (uploadRes?.success) {
        await loadFreshData();
        return true;
      }
      setShowToastMessage(uploadRes?.message || 'Some local changes are still queued. Please retry.');
      setShowToast(true);
      return false;
    } catch (error) {
      console.error("Error during sync:", error);
      setShowToastMessage(error.message || 'Synchronization failed. Your local changes have been kept.');
      setShowToast(true);
      return false;
    } finally {
      setSyncing(false);
    }
  };

  const loadFreshData = async () => {
    const keys = [
      { key: "familyDetail", apiMethod: "getallfamily", setter: setAllFamily },
      { key: "kariyaDetail", apiMethod: "getkariyas", setter: setAllKariyas },
      { key: "mohallaDetail", apiMethod: "getmohallas", setter: setAllMohalla },
      { key: "Population", apiMethod: "getallmember", setter: setPopulation },
    ];
    await refreshRequiredData(keys, ({ key, apiMethod, setter }) =>
      loadData(key, apiMethod, setter, () => {}, false)
    );
  };

  const commitHouseholdEdit = (saved, queued = false) => {
    const { allfamily, allmohalla, allkariyas } = directorySnapshot.current;
    const previous = findHouseholdDetail(allfamily, saved._id);
    const edit = buildHouseholdEdit(saved, previous, allmohalla, allkariyas, Boolean(window.ipcRenderer));
    directoryRevision.current++;
    setAllFamily(rows => replaceCachedHouseholdRows(rows, edit.householdId, edit.family));
    setPopulation(rows => replaceCachedHouseholdRows(rows, edit.householdId, edit.population));
    setAllMohalla(dataset => applyEditedMohalla(dataset, edit));
    setAllKariyas(dataset => applyEditedKariya(dataset, edit));
    setShowToastMessage(queued ? 'Household saved on this desktop. It will sync when connected.' : 'Household updated.');
    setShowToast(true);

    if (!window.ipcRenderer) {
      browserLoader.current = createBrowserBootstrapLoader(apiFetch);
      return;
    }
    const token = localStorage.getItem('Token');
    window.ipcRenderer.invoke('cache-edited-household', edit).catch(error => {
      console.error('Could not update the offline household directory:', error);
      if (localStorage.getItem('Token') !== token) return;
      setShowToastMessage(queued
        ? 'Household saved and queued. The offline directory could not be updated.'
        : 'Household updated. The offline directory could not be updated.');
      setShowToast(true);
    });
  };

  const refreshReviewedHousehold = async id => {
    if (!window.ipcRenderer) return loadFreshData();
    const householdId = String(id?._id ?? id ?? '');
    const result = await window.ipcRenderer.invoke('refresh-reviewed-household', householdId);
    setAllFamily(rows => replaceCachedHouseholdRows(rows, householdId, result.family));
    setPopulation(rows => replaceCachedHouseholdRows(rows, householdId, result.population));
    if (!result.cached) throw new Error('The household directory cache could not be refreshed.');
  };

  const syncAll = () => {
    if (manualSync.current) return manualSync.current;
    setManualSyncing(true);
    setSyncFeedback(null);
    manualSync.current = Promise.resolve().then(async () => {
      try {
        if (!navigator.onLine) throw new Error("This desktop is offline. Saved changes will stay queued.");
        const upload = window.ipcRenderer && await window.ipcRenderer.invoke("sync-local-data");
        const requests = await syncRequestWorkflows();
        if (upload && !upload.success) throw new Error(upload.message || "Some household changes remain queued.");
        await loadFreshData();
        if (requests?.lastError || requests?.online === false || requests?.pending?.length) {
          throw new Error(requests.lastError || "Some saved request decisions still need attention.");
        }
        const result = { success: true, message: "Records refreshed. No changes are waiting to sync." };
        setSyncFeedback(result);
        return result;
      } catch (error) {
        const result = { success: false, message: error.message || "Could not finish synchronizing. Please retry." };
        setSyncFeedback(result);
        return result;
      } finally {
        window.dispatchEvent(new Event("legacy-queue-changed"));
        manualSync.current = null;
        setManualSyncing(false);
      }
    });
    return manualSync.current;
  };

  const checkLocalFiles = async (fileNames) => {
    if (!window.ipcRenderer) return [];
    try {
      const response = await window.ipcRenderer.invoke("check-local-file", fileNames);
      if (response?.success) {
        const files = response.files.map((file) => ({
          fileName: file.fileName,
          exists: file.exists,
          filePath: file.filePath,
        }));
        return files;
      }
      return [];
    } catch (error) {
      console.error("Error checking files:", error);
      return [];
    }
  };

  // Function to load one file locally or from server if missing locally
  const loadFile = async (fileName, apiEndpoint, setData, setLoading) => {
    const revision = directoryRevision.current;
    setLoading?.(true);
    try {
      const files = await checkLocalFiles([fileName + ".json"]);
      const fileExists = files.some(file => file.fileName === fileName + ".json" && file.exists);
      if (fileExists) {
        const localData = await loadStoredData(fileName);
        if (directoryRevision.current === revision) setData(localData);
      } else {
        await loadData(fileName, apiEndpoint, setData, setLoading);
      }
    } finally {
      setLoading?.(false);
    }
  };
  // Load all files locally without network calls (for offline)
  const loadAllLocalData = async () => {
    if (!window.ipcRenderer) {
      // Browser caches are not scoped to a verified household/committee session.
      setAllFamily(null); setAllKariyas(null); setAllMohalla(null); setPopulation(null);
      setShowToastMessage("Reconnect to load your current Jamaat records.");
      setShowToast(true);
      return;
    }
    const revision = directoryRevision.current;
    const [localFamilyDetail, localKariyaDetail, localMohallaDetail, localPopulation] = await Promise.all([
      loadStoredData("familyDetail"), loadStoredData("kariyaDetail"), loadStoredData("mohallaDetail"), loadStoredData("Population"),
    ]);
    if (directoryRevision.current !== revision) return;
    setAllFamily(localFamilyDetail);
    setAllKariyas(localKariyaDetail);
    setAllMohalla(localMohallaDetail);
    setPopulation(localPopulation);
  };
  useEffect(() => {
    const initializeSync = async () => {
      try {
      if (isOnline && dbConnected && isLoggedIn) {
        const signal=dataRefreshSignal.current.snapshot();
        const legacy = await window.ipcRenderer?.invoke("legacy-sync-status");
        const handled=await runPendingRefresh({
          hasQueuedChanges:Boolean(legacy?.households || legacy?.adminPending || legacy?.error),
          signal,
          syncQueued:() => SyncData(),
          refresh:() => loadFreshData(),
          acknowledge:revision => dataRefreshSignal.current.acknowledge(revision),
          setSyncing,
        });
        if (handled) return;
        {
          const requiredFiles = [
            {
              fileName: "familyDetail",
              api: "getallfamily",
              setter: setAllFamily,
              loadingSetter: setIsLoadingFamily,
            },
            {
              fileName: "kariyaDetail",
              api: "getkariyas",
              setter: setAllKariyas,
              loadingSetter: setIsLoadingKariyas,
            },
            {
              fileName: "mohallaDetail",
              api: "getmohallas",
              setter: setAllMohalla,
              loadingSetter: setIsLoadingMohalla,
            },
            {
              fileName: "Population",
              api: "getallmember",
              setter: setPopulation,
              loadingSetter: setIsLoadingPopulation,
            },
          ];

          const files = await checkLocalFiles(
            requiredFiles.map((f) => f.fileName + ".json")
          );

          // If any required file exists locally, load individually with fallback to server
          if (files.some((file) => file.exists)) {
            await loadStartupData(requiredFiles, f =>
              loadFile(f.fileName, f.api, f.setter, f.loadingSetter)
            );
            // Refresh cached desktop data so new mobile submissions appear.
            setSyncing(true);
            await loadFreshData();
          } else {
            setSyncing(true);
            console.log("Files missing locally, fetching fresh data...");
            await loadFreshData();
            setSyncing(false);
          }
        }
      } else {
        if (isLoggedIn) {
          // Offline or DB disconnected → load all from local storage directly
          console.log("Offline or DB disconnected, loading from local only...");
          await loadAllLocalData();
        }
      }
      } catch (error) {
        console.warn("Startup data load failed:", error.message);
      } finally {
        setSyncing(false);
      }
    };
    initializeSync();
  }, [isOnline, dbConnected, isFileExist, newDataRevision, retry, isLoggedIn]);

  useEffect(() => {
    // Handle the syncing state based on file existence
    if (!isFileExist) {
      setSyncing(false); // No sync needed if files don't exist
    }
  }, [isFileExist]);

  // Function to load data from local storage
  const loadStoredData = async (fileName) => {
    if (!window.ipcRenderer) {
      const local = localStorage.getItem(fileName);
      try { return local ? JSON.parse(local) : null; } catch (e) { return null; }
    }
    try {
      const storedData = await window.ipcRenderer.invoke("get-json", { fileName });
      let ResStatus = storedData?.success;
      let ResData = storedData?.parsedData;
      if (ResStatus) {
        return ResData || null;
      } else {
        return null;
      }
    } catch (error) {
      console.error("Error loading JSON:", error);
      return null;
    }
  };

  const handleRetry = () => {
    setRetry((prev) => prev + 1);
  };

  const deleteAllData = async () => {
    if (!window.ipcRenderer) {
      setAllFamily(null);
      setAllKariyas(null);
      setAllMohalla(null);
      setPopulation(null);
      setAdmin(null);
      setIsLoggedIn(false);
      localStorage.clear();
      return { success: true };
    }
    try {
      const result = await window.ipcRenderer.invoke("delete-all-data");
      if (result.success) {
        setAllFamily(null);
        setAllKariyas(null);
        setAllMohalla(null);
        setPopulation(null);
        setAdmin(null);
        setIsLoggedIn(false);
        localStorage.clear();
        setShowToastMessage("All data deleted successfully");
        setShowToast(true);
      }
      return result;
    } catch (error) {
      console.error("Error deleting all data:", error);
      setShowToastMessage("Error deleting data");
      setShowToast(true);
      return { success: false, error: error.message };
    }
  };

  const deleteAllImages = async () => {
    if (!window.ipcRenderer) return { success: true };
    try {
      const result = await window.ipcRenderer.invoke("delete-all-images");
      if (result.success) {
        setShowToastMessage(`Deleted ${result.totalFilesDeleted} image files`);
        setShowToast(true);
      }
      return result;
    } catch (error) {
      console.error("Error deleting images:", error);
      setShowToastMessage("Error deleting images");
      setShowToast(true);
      return { success: false, error: error.message };
    }
  };

  const getStorageStats = async () => {
    if (!window.ipcRenderer) return { success: true, stats: { totalSize: 0, dataFiles: [], imageFolders: [] } };
    try {
      const result = await window.ipcRenderer.invoke("get-storage-stats");
      return result;
    } catch (error) {
      console.error("Error getting storage stats:", error);
      return { success: false, error: error.message };
    }
  };

  return (
    <AuthContext.Provider
      value={{
        isOnline,
        admin,
        setAdmin,
        loading,
        setLoading,
        isLoggedIn,
        setIsLoggedIn,
        // Main State
        allfamily,
        setAllFamily,
        allkariyas,
        allmohalla,
        setAllMohalla,
        population,
        setPopulation,
        mohallaDetail,
        setMohallaDetail,
        isLoading,
        syncing,
        setAddedNew,
        folderPath,
        getSanitizedLocalFilePathSync,
        // TableStyles,
        handleRetry,
        showToast,
        setShowToast,
        toastMessage,
        SyncData,
        loadFreshData,
        commitHouseholdEdit,
        refreshReviewedHousehold,
        workflowState,
        requestCounts,
        legacyQueue,
        manualSyncing,
        syncAll,
        syncFeedback,
        setSyncFeedback,
        syncRequestWorkflows,
        discardRequestWorkflow,
        logout,
        deleteAllData,
        deleteAllImages,
        getStorageStats,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
export const useGlobalContext = () => useContext(AuthContext);

export const getSanitizedLocalFilePathSync = (url, localFolder) => {
  try {
    if (!url) return null;
    if (!window.ipcRenderer) return url;

    // Check if already a local path (starts with "/Users" or "C:\\" or similar)
    if (
      url.startsWith("/") ||
      url.startsWith("C:\\") ||
      url.startsWith("file://")
    ) {
      const localPath = url.startsWith("file://")
        ? url.replace("file://", "")
        : url;

      const exists = window.ipcRenderer.sendSync(
        "check-file-exists-sync",
        localPath
      );

      return exists ? `file://${localPath}` : null;
    }

    // Cloudinary-style URL handling
    if (!localFolder) return url;

    const relativePath = new URL(url).pathname.split("/upload/")[1];
    if (!relativePath) return url;

    const sanitizedFileName = relativePath.replace(/\//g, "_");
    const fullLocalPath = `${localFolder}/${sanitizedFileName}`;

    const fileExists = window.ipcRenderer.sendSync(
      "check-file-exists-sync",
      fullLocalPath
    );

    return fileExists ? `file://${fullLocalPath}` : url;
  } catch (err) {
    console.error("Invalid path or URL:", err);
    return null;
  }
};
