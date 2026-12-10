const {
  app,
  BrowserWindow,
  ipcMain,
  Notification,
  Menu,
  screen,
} = require("electron");
const path = require("path");
const os = require("os");
const fs = require("fs");
const { resolveApiBaseUrl } = require('./server/apiEndpoint');
const { createDocumentSync } = require('./server/documentSync');
const { legacyQueueStatus } = require('./server/legacyQueueSync');
// Packaged desktops synchronize directly with the central API; no local Express process is required.
const requestApiBaseUrl = resolveApiBaseUrl({ packaged: app.isPackaged });
process.env.API_BASE_URL = requestApiBaseUrl;

// A separate local profile keeps caches and pending uploads from other databases isolated.
if (process.env.ULLAL_LOCAL_USER_DATA) {
  fs.mkdirSync(process.env.ULLAL_LOCAL_USER_DATA, { recursive: true });
  app.setPath("userData", process.env.ULLAL_LOCAL_USER_DATA);
}

const { autoUpdater } = require("electron-updater");
const log = require("electron-log");

log.transports.file.level = "info";
const { createAppUpdater } = require("./server/appUpdater");
let win = null;

const appUpdater = createAppUpdater({
  autoUpdater,
  app,
  ipcMain,
  log,
  send: (channel, state) => {
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send(channel, state);
    }
  },
});

const connectDB = require("./server/db");
const { waitForDatabase } = require("./server/dbReady");

const {
  fetchAdmin,
  loginAdmin,
  fetchFamily,
  fetchKariyas,
  fetchMohalla,
  fetchAllFamily,
  fetchAllMember,
  updateAdmin,
} = require("./server/getData");
const mongoose = require("mongoose");
const {
  SyncLocalDataToDatabase,
  AddOrUpdateFamily,
} = require("./server/pushData");

// Connect to MongoDB
connectDB();

// electron Store to Store Token
const ElectronStore = require("electron-store");
const Store = ElectronStore.default || ElectronStore;
const store = new Store(); // ✅ Safe way
const { createRequestOfflineStore } = require('./server/requestOfflineStore');
const { createRequestOfflineService } = require('./server/requestOfflineService');
const { patchReviewedHouseholdCache } = require('./server/reviewedHouseholdCache');
const { createRequestActivityMonitor } = require('./server/requestActivityMonitor');
const { createRequestActivitySocket } = require('./server/requestActivitySocket');
const requestOfflineStore = createRequestOfflineStore({ directory: path.join(app.getPath('userData'), 'request-workflows') });
const requestWorkflows = createRequestOfflineService({
  baseUrl: requestApiBaseUrl,
  store: requestOfflineStore,
  getToken: () => store.get('token'),
  getVerifiedSession: () => store.get('verified_request_session'),
  saveVerifiedSession: value => store.set('verified_request_session', value),
  notify: state => {
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send('request-workflows:state', state);
  },
});
const workflowSender = event => win && !win.isDestroyed() && event.sender === win.webContents;
ipcMain.handle('request-workflows:request', (event,input) => workflowSender(event) ? requestWorkflows.request(input) : {status:403,data:{success:false,message:'Unrecognized app window.'}});
ipcMain.handle('request-workflows:status', event => workflowSender(event) ? requestWorkflows.status() : null);
ipcMain.handle('request-workflows:sync', event => workflowSender(event) ? requestWorkflows.sync() : null);
ipcMain.handle('request-workflows:discard', (event,id) => workflowSender(event) ? requestWorkflows.discard(id) : null);
const sendRequestActivity = (channel, data) => {
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(channel, data);
};
const requestActivityToken = () => win && !win.isDestroyed() ? store.get('token') : null;
const requestActivity = createRequestActivityMonitor({
  baseUrl: requestApiBaseUrl,
  getToken: requestActivityToken,
  publish: state => sendRequestActivity('request-activity:changed', state),
  notify: (count, token) => {
    if (!Notification.isSupported()) return;
    const alert = new Notification({
      title: 'Ullal Updates',
      body: count === 1 ? 'A new Jamaat request is ready for review.' : `${count} new Jamaat requests are ready for review.`,
    });
    alert.on('click', () => {
      if (store.get('token') !== token || !win || win.isDestroyed()) return;
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      sendRequestActivity('request-activity:open-inbox');
    });
    alert.show();
  },
});
const requestActivitySocket = createRequestActivitySocket({ baseUrl: requestApiBaseUrl, getToken: requestActivityToken, monitor: requestActivity });
ipcMain.handle('request-activity:status', event => workflowSender(event) ? requestActivity.getState() : null);

// const isDev = require("electron-is-dev");
const isDev = !app.isPackaged;

// Initialize reloader ONLY in dev mode and only ONCE
if (isDev && process.env.ULLAL_DISABLE_RELOADER !== "1") {
  try {
    require("electron-reloader")(module, {
      ignore: ["node_modules", "src"],
    });
    console.log("Electron reloader initialized");
  } catch (err) {
    console.log("Electron reloader failed:", err.message);
  }
}

function createWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;

  win = new BrowserWindow({
    width,
    height,
    title: "Ullal Updates",
    icon: path.join(__dirname, "public", "logo_square.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: false,
      enableRemoteModule: false,
      sandbox: false,
    },
  });

  if (isDev) {
    win.loadURL("http://localhost:5173");
  } else {
    win.loadFile(path.join(__dirname, "react_ejamaat/dist/index.html"));
    // Disable Ctrl+R reload
    win.webContents.on("before-input-event", (event, input) => {
      if (input.key.toLowerCase() === "r" && (input.control || input.meta)) {
        event.preventDefault();
      }
    });
  }

  win.webContents.once("did-finish-load", () => {
    if (!isDev && process.platform !== "darwin") appUpdater.checkForUpdates({ manual: false });
  });
}

function createApplicationMenu() {
  const template = [
    ...(process.platform === "darwin" ? [{ role: "appMenu" }] : [{ role: "fileMenu" }]),
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        ...(isDev ? [{ role: "reload" }, { role: "toggleDevTools" }, { type: "separator" }] : []),
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Window",
      submenu: [
        { role: "minimize" },
        { role: "zoom" },
        { type: "separator" },
        {
          label: "Check for Updates…",
          click: () => {
            if (!win || win.isDestroyed()) createWindow();
            if (win.isMinimized()) win.restore();
            win.show();
            win.focus();
            appUpdater.openUpdates();
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// 🟢 App Ready
app.whenReady().then(() => {
  if (process.platform === 'win32') {
    const { appUserModelId, build } = require('./package.json');
    const windowsAppId = appUserModelId ?? build?.appId;
    if (windowsAppId) app.setAppUserModelId(windowsAppId);
  }
  if (process.platform === "darwin") app.dock?.setIcon(path.join(__dirname, "public", "logo_mac.png"));
  createWindow();
  createApplicationMenu();
  const retryOfflineDecisions = async () => {
    const state = await requestWorkflows.status();
    if (state.online === false || state.pending.some(item => item.status === 'queued')) await requestWorkflows.sync();
  };
  retryOfflineDecisions().catch(() => {});
  const workflowRetryTimer = setInterval(() => retryOfflineDecisions().catch(() => {}), 30000);
  workflowRetryTimer.unref();
  requestActivitySocket.update();
  const activityTimer = setInterval(requestActivitySocket.update, 5000);
  activityTimer.unref();
  app.once('before-quit', () => {
    clearInterval(workflowRetryTimer);
    clearInterval(activityTimer);
    requestActivitySocket.stop();
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

ipcMain.handle("dbconnection", async () => {
  const connection = mongoose.connection;
  // Return immediately if already connected
  if (connection.readyState === 1) {
    return { success: true, message: "MongoDB is already connected" };
  }
  // Use async/await to wait for the connection event
  try {
    await waitForDatabase(connection);

    return { success: true, message: "MongoDB is connected" };
  } catch (err) {
    return {
      success: false,
      message: "Error connecting to MongoDB",
      error: err.message,
    };
  }
});

ipcMain.handle("loginAdmin", async (event, data) => {
  try {
    // Pass the data to the loginAdmin function
    const logindata = await loginAdmin(data); // Assuming data contains contact and password
    return logindata; // Return the result to renderer process
  } catch (error) {
    console.error("Error loading data:", error);
    throw error; // Propagate the error to the renderer process
  }
});

ipcMain.handle("getAdmin", async (event, token) => {
  try {
    if (mongoose.connection.readyState === 1) {
      let adminData = await fetchAdmin(token);
      if (adminData?.success && adminData?.admin) {
        store.set("cached_admin", adminData.admin);
      }
      return adminData;
    } else {
      const cachedAdmin = store.get("cached_admin");
      if (cachedAdmin) {
        return { success: true, admin: cachedAdmin, fromCache: true };
      }
      return { success: false, message: "Offline: No cached admin profile" };
    }
  } catch (error) {
    const cachedAdmin = store.get("cached_admin");
    if (cachedAdmin) {
      return { success: true, admin: cachedAdmin, fromCache: true };
    }
    console.error("Error loading admin:", error);
    return { success: false, message: error.message };
  }
});

ipcMain.handle("updateAdmin", async (event, { id, data }) => {
  try {
    const adminId = id || store.get("cached_admin")?._id;
    if (mongoose.connection.readyState === 1) {
      const result = await updateAdmin(adminId, data);
      if (result.success && result.admin) {
        store.set("cached_admin", result.admin);
      }
      return result;
    } else {
      // Offline mode: update electron-store and queue for sync
      const currentAdmin = store.get("cached_admin") || {};
      const updatedAdmin = {
        ...currentAdmin,
        name: data.name || currentAdmin.name,
        email: data.email || currentAdmin.email,
        phone: data.phone || data.contactNumber || currentAdmin.phone,
      };
      if (data.password) {
        const bcrypt = require("bcryptjs");
        const hashedPassword = await bcrypt.hash(data.password, 10);
        updatedAdmin.password = hashedPassword;
      }
      store.set("cached_admin", updatedAdmin);

      const pendingPath = path.join(app.getPath("userData"), "pending-admin-update.json");
      fs.writeFileSync(
        pendingPath,
        JSON.stringify({ id: adminId, data, updatedAt: new Date() }, null, 2),
        "utf-8"
      );

      return {
        success: true,
        message: data.password
          ? "Password updated locally (offline). Will sync when online."
          : "Profile updated locally (offline). Will sync when online.",
        admin: updatedAdmin,
        offline: true,
      };
    }
  } catch (error) {
    console.error("Error updating admin:", error);
    return { success: false, message: error.message };
  }
});
ipcMain.handle("getfamily", async () => {
  try {
    let familyData = await fetchFamily();
    return familyData;
  } catch (error) {
    console.error("Error loading data:", error);
    throw error;
  }
});
ipcMain.handle("getkariyas", async () => {
  try {
    let allkariya = await fetchKariyas();
    return allkariya;
  } catch (error) {
    console.error("Error loading data:", error);
    throw error;
  }
});

ipcMain.handle("getmohallas", async () => {
  try {
    let allmohalla = await fetchMohalla();
    return allmohalla;
  } catch (error) {
    console.error("Error loading data:", error);
    throw error;
  }
});

ipcMain.handle("getallfamily", async () => {
  try {
    let allfamily = await fetchAllFamily();
    return allfamily;
  } catch (error) {
    console.error("Error loading data:", error);
    throw error;
  }
});
ipcMain.handle("getallmember", async () => {
  try {
    let allmember = await fetchAllMember();
    return allmember;
  } catch (error) {
    console.error("Error loading data:", error);
    throw error;
  }
});

ipcMain.handle("addorupdatefamily", async (event, userData) => {
  try {
    const response = await AddOrUpdateFamily(userData);
    // BSON ObjectIds must become strings before they cross the IPC bridge.
    return response.success ? JSON.parse(JSON.stringify(response)) : response;
  } catch (error) {
    console.error("Error loading data:", error);
    throw error;
  }
});

ipcMain.on("sendNotification", (event, data) => {
  // console.log("Hello world");
  // new Notification({ title: "Notification", body: "Hellooo" }).show();
});

const validFileNames = [
  "familyDetail",
  "kariyaDetail",
  "mohallaDetail",
  "Population",
];
const cacheWrites = new Map();
function writeDirectoryCache(filename, write) {
  const previous = cacheWrites.get(filename) || Promise.resolve();
  const operation = previous.catch(() => {}).then(write);
  cacheWrites.set(filename, operation);
  return operation.finally(() => {
    if (cacheWrites.get(filename) === operation) cacheWrites.delete(filename);
  });
}

ipcMain.handle('cache-edited-household', async (event, edit) => {
  const { householdId, household, family, population, mohallaId, mohallaTotals, mohallaChanges, kariyaId, kariyaChanges } = edit ?? {};
  if (!workflowSender(event) || !store.get('token') || typeof householdId !== 'string' || !mongoose.isValidObjectId(householdId)
      || household?._id !== householdId || family?.length !== 1 || family[0]?._id !== householdId
      || !Array.isArray(population) || population.some(row => row?._id !== householdId)) {
    throw new Error('A valid signed-in household edit is required.');
  }
  const patches = [
    ['familyDetail', { rows: family }],
    ['Population', { rows: population }],
    ['mohallaDetail', { edit: { kind: 'mohalla', id: mohallaId, totals: mohallaTotals, changes: mohallaChanges, household } }],
  ];
  if (kariyaChanges) patches.push(['kariyaDetail', { edit: { kind: 'kariya', id: kariyaId, changes: kariyaChanges } }]);
  const saved = await Promise.allSettled(patches.map(([name, patch]) => {
    const filename = path.join(app.getPath('userData'), `${name}.json`);
    return writeDirectoryCache(filename, () => patchReviewedHouseholdCache({ filename, householdId, ...patch }));
  }));
  if (saved.some(result => result.status === 'rejected')) throw new Error('The household directory cache could not be updated.');
});

ipcMain.handle('refresh-reviewed-household', async (event, householdId) => {
  const token = store.get('token');
  if (!workflowSender(event) || !token || typeof householdId !== 'string' || !mongoose.isValidObjectId(householdId)) {
    throw new Error('A valid signed-in household review is required.');
  }
  const objectId = new mongoose.Types.ObjectId(householdId);
  const [family, population] = await Promise.all([fetchAllFamily(objectId), fetchAllMember(objectId)]);
  if (!family.success || !population.success || !family.allFamily?.length || store.get('token') !== token) {
    throw new Error('The reviewed household could not be refreshed.');
  }
  const changes = [['familyDetail', family.allFamily], ['Population', population.allpopulation]];
  const saved = await Promise.allSettled(changes.map(([name, rows]) => {
    const filename = path.join(app.getPath('userData'), `${name}.json`);
    return writeDirectoryCache(filename, () => patchReviewedHouseholdCache({ filename, householdId, rows }));
  }));
  return { family: family.allFamily, population: population.allpopulation, cached: saved.every(result => result.status === 'fulfilled') };
});

function showNotification(title, body) {
  new Notification({ title, body }).show();
}

const syncDocuments = createDocumentSync({
  directory: path.join(app.getPath("userData"), "JamaatDoc"),
  notify: ({ saved, failed }) => showNotification("Document sync", failed
    ? `${saved} downloaded. ${failed} could not be downloaded and will be retried.`
    : `${saved} ${saved === 1 ? "document" : "documents"} available offline.`),
});

function handleFamilyDetail(parsedData) {
  if (!parsedData || !Array.isArray(parsedData) || parsedData.length === 0) {
    console.error("❌ No valid data provided to handleFamilyDetail");
    return;
  }

  // Collect all docs in one array
  const allDocs = [];

  parsedData.forEach((family) => {
    const aadhaarDocs = (family.members ?? [])
      .map((member) => member?.aadhaarCardDoc)
      .filter((url) => typeof url === "string" && url.trim().length > 0);

    aadhaarDocs.forEach((url) => allDocs.push({ type: "Aadhaar Card", url }));

    const rationCardDoc = family.familyData?.rationCardDoc;
    if (
      rationCardDoc &&
      typeof rationCardDoc === "string" &&
      rationCardDoc.trim().length > 0
    ) {
      allDocs.push({ type: "Ration Card", url: rationCardDoc });
    }
  });
  // console.log("All collected docs:", allDocs);
  // Next step: download these docs to desktop/JamaatDoc folder
  syncDocuments(allDocs.map(doc => doc.url)).catch(() => {
    showNotification("Document sync", "Could not save documents for offline use.");
  });
}

ipcMain.on("check-file-exists-sync", (event, fullPath) => {
  try {
    event.returnValue = fs.existsSync(fullPath);
  } catch {
    event.returnValue = false;
  }
});

ipcMain.handle("get-app-folder", () => {
  // Build path to Desktop/JamaatDoc folder dynamically
  // const desktopPath = path.join(os.homedir(), "Desktop", "JamaatDoc");
  // return desktopPath; // return string to renderer
  // const appPath = path.join(os.homedir(), "Desktop", "JamaatDoc");
  // return appPath; // return string to renderer

  const appPath = path.join(app.getPath("userData"), "JamaatDoc");
  return appPath;
});

ipcMain.handle("get-json", async (event, { fileName }) => {
  try {
    // Check if the provided fileName is valid
    if (!validFileNames.includes(fileName)) {
      throw new Error(`Invalid file name requested: ${fileName}`);
    }
    const filePath = path.join(app.getPath("userData"), `${fileName}.json`);
    await cacheWrites.get(filePath)?.catch(() => {});
    // const filePath = path.join(app.getPath("desktop"), `${fileName}.json`);
    // Check if the file exists
    if (fs.existsSync(filePath)) {
      const fileData = fs.readFileSync(filePath, "utf-8");
      let parsedData = await JSON.parse(fileData);
      if (fileName === "familyDetail") {
        handleFamilyDetail(parsedData); // ⬅️ Call the internal logic directly
      }
      return { success: true, parsedData }; // Return the JSON data if the file exists
    } else {
      return { success: false, message: `File not found: ${fileName}.json` }; // Return the JSON data if the file exists
    }
  } catch (err) {
    console.error("Error reading JSON file:", err);
    throw err; // Return error to the renderer
  }
});

ipcMain.handle("save-json", async (event, { fileName, data }) => {
  try {
    // const filePath = path.join(app.getPath("desktop"), `${fileName}.json`);
    const filePath = path.join(app.getPath("userData"), `${fileName}.json`);

    await writeDirectoryCache(filePath, () => fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8"));
    return filePath; // Return the file path to the renderer
  } catch (err) {
    console.error("Error saving JSON:", err);
    throw err; // Rethrow error to be handled by the renderer
  }
});

ipcMain.handle("check-local-file", async (event, fileNames) => {
  try {
    // Loop through the file names and check if each file exists
    const result = fileNames.map((fileName) => {
      // const filePath = path.join(app.getPath("desktop"), fileName);
      const filePath = path.join(app.getPath("userData"), fileName);

      return {
        fileName,
        filePath,
        exists: fs.existsSync(filePath),
      };
    });

    // Return the result
    return {
      success: true,
      files: result,
    };
  } catch (error) {
    console.error("Error checking local file existence:", error);
    return {
      success: false,
      message: error.message,
    };
  }
});

ipcMain.handle("local-save-json", async (event, { fileName, data }) => {
  try {
    // Create a new ObjectId if _id doesn't exist
    let createNewId = new mongoose.Types.ObjectId();
    let createNewIdString = createNewId.toString();

    // Add _id only if not present
    if (typeof data === "object" && !Array.isArray(data)) {
      data._id = data._id || createNewIdString;
    }

    if (!Array.isArray(data)) {
      data = [data]; // wrap in array
    }

    // const filePath = path.join(app.getPath("desktop"), `${fileName}.json`);
    const filePath = path.join(app.getPath("userData"), `${fileName}.json`);
    let existingData = [];

    if (fs.existsSync(filePath)) {
      const fileContent = fs.readFileSync(filePath, "utf-8");
      existingData = JSON.parse(fileContent);
    }

    if (fileName === "local-insert") {
      const queuedById = new Map(existingData.map(item => [item._id, item]));
      for (const item of data) {
        const queued = queuedById.get(item._id);
        if (!queued) continue;
        if (Object.hasOwn(queued, "_legacyExpectedUpdatedAt")) {
          item._legacyExpectedUpdatedAt = queued._legacyExpectedUpdatedAt;
        } else {
          delete item._legacyExpectedUpdatedAt;
        }
      }
    }

    // Remove existing items with the same _id
    const newIds = data.map((item) => item._id);
    existingData = existingData.filter((item) => !newIds.includes(item._id));

    // Add the new data
    const updatedData = [...existingData, ...data];

    // Save to file
    fs.writeFileSync(filePath, JSON.stringify(updatedData, null, 2), "utf-8");

    return { success: true, updatedData, filePath };
  } catch (err) {
    console.error("Error saving JSON:", err);
    throw err;
  }
});

ipcMain.handle("legacy-sync-status", () => legacyQueueStatus(app.getPath("userData")));

ipcMain.handle("sync-local-data", async (event) => {
  try {
    const uploadRes = await SyncLocalDataToDatabase();
    return {
      success: uploadRes?.success === true,
      message: uploadRes?.message || "Queued data could not be synchronized. Please retry.",
      result: uploadRes,
    };
  } catch (error) {
    console.error("Error syncing local data:", error);
    return { success: false, message: error.message }; // Return the error message
  }
});

ipcMain.handle("get-data", async () => {
  const filePath = path.join(app.getPath("userData"), "data.json");
  try {
    if (fs.existsSync(filePath)) {
      const data = fs.readFileSync(filePath, "utf-8");
      return JSON.parse(data);
    } else {
      console.log("No data file found.");
      return null;
    }
  } catch (error) {
    console.error("Error loading data:", error);
    throw error;
  }
});

ipcMain.handle(
  "save-local-image",
  async (event, { originalPath, newFileName }) => {
    try {
      if (!originalPath) {
        throw new Error("Original path is missing");
      }

      const destFolder = path.join(__dirname, "Local_Image");
      if (!fs.existsSync(destFolder)) {
        fs.mkdirSync(destFolder);
      }

      const destPath = path.join(destFolder, newFileName);
      fs.copyFileSync(originalPath, destPath);

      return { success: true, savedPath: destPath };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }
);

ipcMain.handle("save-file-buffer", async (event, { fileName, buffer }) => {
  try {
    // const desktopDir = path.join(os.homedir(), "Desktop");
    // const destFolder = path.join(desktopDir, "Local_Images");
    const userDataPath = app.getPath("userData");
    const destFolder = path.join(userDataPath, "Local_Images");

    if (!fs.existsSync(destFolder)) {
      fs.mkdirSync(destFolder, { recursive: true });
    }

    const destPath = path.join(destFolder, fileName);

    // Convert ArrayBuffer to Buffer for Node.js write
    const nodeBuffer = Buffer.from(buffer);

    fs.writeFileSync(destPath, nodeBuffer);

    return { success: true, savedPath: destPath };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Save token
ipcMain.handle("store-token", (event, token) => {
  store.set("token", token);
  requestActivitySocket.update();
  return true;
});

// Get token
ipcMain.handle("get-token", () => {
  return store.get("token");
});
// Clear token
ipcMain.handle("clear-token", () => {
  store.delete("token");
  store.delete("cached_admin");
  requestActivitySocket.update();
  return true;
});

// Add these handlers after your existing ipcMain handlers

// Function to delete all data files (JSON files only)
ipcMain.handle("delete-all-data", async () => {
  try {
    const userDataPath = app.getPath("userData");
    const dataFiles = [
      "familyDetail.json",
      "kariyaDetail.json",
      "mohallaDetail.json",
      "Population.json",
      "local-insert.json",
      "data.json",
    ];

    const deletedFiles = [];
    const errors = [];

    for (const fileName of dataFiles) {
      const filePath = path.join(userDataPath, fileName);
      try {
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
          deletedFiles.push(fileName);
          // console.log(`✅ Deleted: ${fileName}`);
        }
      } catch (err) {
        errors.push({ fileName, error: err.message });
        console.error(`❌ Error deleting ${fileName}:`, err.message);
      }
    }

    // Also clear electron-store token
    try {
      store.clear();
      console.log("✅ Cleared electron-store");
    } catch (err) {
      console.error("❌ Error clearing store:", err);
    }

    return {
      success: errors.length === 0,
      deletedFiles,
      errors,
      message:
        errors.length === 0
          ? "All data files deleted successfully"
          : "Some files could not be deleted",
    };
  } catch (error) {
    console.error("Error deleting data files:", error);
    return {
      success: false,
      error: error.message,
      message: "Failed to delete data files",
    };
  }
});

// Function to delete all images (JamaatDoc and Local_Images folders)
ipcMain.handle("delete-all-images", async () => {
  try {
    const userDataPath = app.getPath("userData");
    const imageFolders = [
      { name: "JamaatDoc", path: path.join(userDataPath, "JamaatDoc") },
      { name: "Local_Images", path: path.join(userDataPath, "Local_Images") },
    ];

    const deletedFolders = [];
    const errors = [];
    let totalFilesDeleted = 0;

    for (const folder of imageFolders) {
      try {
        if (fs.existsSync(folder.path)) {
          // Count files before deletion
          const files = fs.readdirSync(folder.path);
          const fileCount = files.length;

          // Delete all files inside the folder but keep the folder
          files.forEach((file) => {
            const filePath = path.join(folder.path, file);
            const stat = fs.statSync(filePath);

            if (stat.isDirectory()) {
              // Recursively delete subdirectories
              fs.rmSync(filePath, { recursive: true, force: true });
            } else {
              // Delete individual files
              fs.unlinkSync(filePath);
            }
          });

          totalFilesDeleted += fileCount;
          deletedFolders.push({
            folder: folder.name,
            filesDeleted: fileCount,
          });
          // console.log(`✅ Deleted ${fileCount} files from ${folder.name}`);
        } else {
          // console.log(`⚠️ Folder not found: ${folder.name}`);
        }
      } catch (err) {
        errors.push({ folder: folder.name, error: err.message });
        console.error(
          `❌ Error deleting images from ${folder.name}:`,
          err.message
        );
      }
    }

    showNotification(
      "Images Deleted",
      `Deleted ${totalFilesDeleted} files from image folders`
    );

    return {
      success: errors.length === 0,
      deletedFolders,
      totalFilesDeleted,
      errors,
      message:
        errors.length === 0
          ? `Successfully deleted ${totalFilesDeleted} image files`
          : "Some image files could not be deleted",
    };
  } catch (error) {
    console.error("Error deleting image files:", error);
    return {
      success: false,
      error: error.message,
      message: "Failed to delete image files",
    };
  }
});

// Optional: Combined function to delete everything (data + images)
ipcMain.handle("delete-all-app-data", async () => {
  try {
    const dataResult = await ipcMain.emit("delete-all-data");
    const imagesResult = await ipcMain.emit("delete-all-images");

    return {
      success: true,
      dataResult,
      imagesResult,
      message: "All application data and images deleted successfully",
    };
  } catch (error) {
    console.error("Error deleting all app data:", error);
    return {
      success: false,
      error: error.message,
      message: "Failed to delete application data",
    };
  }
});

// Function to get storage statistics
ipcMain.handle("get-storage-stats", async () => {
  try {
    const userDataPath = app.getPath("userData");

    const stats = {
      dataFiles: [],
      imageFolders: [],
      totalSize: 0,
    };

    // Check data files
    const dataFiles = [
      "familyDetail.json",
      "kariyaDetail.json",
      "mohallaDetail.json",
      "Population.json",
      "local-insert.json",
    ];

    for (const fileName of dataFiles) {
      const filePath = path.join(userDataPath, fileName);
      if (fs.existsSync(filePath)) {
        const stat = fs.statSync(filePath);
        stats.dataFiles.push({
          name: fileName,
          size: stat.size,
          sizeKB: (stat.size / 1024).toFixed(2),
          sizeMB: (stat.size / (1024 * 1024)).toFixed(2),
        });
        stats.totalSize += stat.size;
      }
    }

    // Check image folders
    const folders = ["JamaatDoc", "Local_Images"];
    for (const folderName of folders) {
      const folderPath = path.join(userDataPath, folderName);
      if (fs.existsSync(folderPath)) {
        let folderSize = 0;
        let fileCount = 0;

        const calculateFolderSize = (dirPath) => {
          const files = fs.readdirSync(dirPath);
          files.forEach((file) => {
            const filePath = path.join(dirPath, file);
            const stat = fs.statSync(filePath);
            if (stat.isDirectory()) {
              calculateFolderSize(filePath);
            } else {
              folderSize += stat.size;
              fileCount++;
            }
          });
        };

        calculateFolderSize(folderPath);
        stats.imageFolders.push({
          name: folderName,
          fileCount,
          size: folderSize,
          sizeKB: (folderSize / 1024).toFixed(2),
          sizeMB: (folderSize / (1024 * 1024)).toFixed(2),
        });
        stats.totalSize += folderSize;
      }
    }

    stats.totalSizeKB = (stats.totalSize / 1024).toFixed(2);
    stats.totalSizeMB = (stats.totalSize / (1024 * 1024)).toFixed(2);

    return { success: true, stats };
  } catch (error) {
    console.error("Error getting storage stats:", error);
    return { success: false, error: error.message };
  }
});
