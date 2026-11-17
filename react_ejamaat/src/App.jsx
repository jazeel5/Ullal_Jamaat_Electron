import React, { useEffect, lazy, Suspense } from "react";
import { HashRouter, Routes, Route, useLocation, useNavigate } from "react-router-dom";
import { Wifi, WifiOff, X, Loader2 } from "lucide-react";
import { restoreClientSession } from "./lib/clientStartup";
import Login from "./Pages/Login";
import NavBar from "./Screen/Navbar/Navbar";
// import Dashboard from "./Screen/Home/Dashboard";
// import Family from "./Screen/Home/Family";
// import SingleMohalla from "./Screen/Mohalla/SingleMohalla";
// import SingleFamily from "./Screen/Family/SingleFamily";
// import Population from "./Screen/Population/Population";
// import ControlFamily from "./Screen/Family/ControleFamily";
import { useGlobalContext } from "./Screen/AuthContext";
import { Button } from "@/components/ui/button";
import { AppUpdatesProvider } from "./components/AppUpdates";

const Mohalla = lazy(() => import("./Screen/Mohalla/Mohalla"));
const SingleMohalla = lazy(() => import("./Screen/Mohalla/SingleMohalla"));
const SingleFamily = lazy(() => import("./Screen/Family/SingleFamily"));
const Family = lazy(() => import("./Screen/Family/Family"));
const ControlFamily = lazy(() => import("./Screen/Family/ControlFamily"));
const Population = lazy(() => import("./Screen/Population/Population"));
const Dashboard = lazy(() => import("./Screen/Dashboard/Dashboard"));
const UpdateRequestsReview = lazy(() => import("./Screen/UpdateRequests/UpdateRequestsReview"));
const Announcement = lazy(() => import("./Screen/Announcement/Announcement"));
const MarriageAidReview = lazy(() => import("./Screen/MarriageAid/MarriageAidReview"));

// Create a separate component that uses useLocation
function AppContent() {
  const location = useLocation(); // Now it's inside Router context
  const navigate = useNavigate();
  const {
    loading,
    isLoggedIn,
    setLoading,
    setIsLoggedIn,
    isOnline,
    handleRetry,
    showToast,
    toastMessage,
    setShowToast,
  } = useGlobalContext();

  const ipcRenderer = window.ipcRenderer;

  useEffect(() => {
    let active = true;
    const checkLogin = async () => {
      try {
        const userLoggedIn = await restoreClientSession(ipcRenderer, localStorage);
        if (!active) return;
        setIsLoggedIn(userLoggedIn);
        if (!userLoggedIn) navigate("/");
        else if (location.pathname === "/") navigate("/mohalla");
      } catch (error) {
        if (!active) return;
        console.warn("Session restore failed:", error.message);
        setIsLoggedIn(null);
        navigate("/");
      } finally {
        if (active) setLoading(false);
      }
    };

    checkLogin();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!loading && !isLoggedIn && location.pathname !== "/") navigate("/");
  }, [loading, isLoggedIn, location.pathname, navigate]);

  // Loading Screen
  if (loading) {
    return (
      <div className="h-screen flex flex-col items-center justify-center bg-background">
        <Loader2 className="h-16 w-16 text-primary animate-spin" />
        <p className="mt-4 text-muted-foreground">Loading...</p>
      </div>
    );
  }

  return (
    <div className={location.pathname === "/" ? "min-h-dvh" : "app-shell"}>
      {/* Show Navbar for all routes except Login */}
      {location.pathname !== "/" && <NavBar />}

      <main className="app-main" id="main-content">
      <Suspense fallback={<div role="status" className="flex min-h-48 items-center justify-center gap-3 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" />Opening screen…</div>}>
      <Routes>
        <Route path="/" element={<Login />} />
        <Route path="/mohalla" element={<Mohalla />} />

        {/* Commented Routes - Uncomment when ready */}
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/family" element={<Family />} />
        <Route path="/addfamily" element={<ControlFamily />} />
        <Route path="/addfamily/:family_id" element={<ControlFamily />} />
        <Route path="/singlemohalla/:mohalla_id" element={<SingleMohalla />} />
        <Route path="/singlefamily/:family_id" element={<SingleFamily />} />
        <Route path="/population" element={<Population />} />
        <Route path="/update-requests" element={<UpdateRequestsReview />} />
        <Route path="/announcements" element={<Announcement />} />
        <Route path="/marriage-aid-requests" element={<MarriageAidReview />} />
        
        {/* 404 Route */}
        {/* <Route path="*" element={<NotFound />} /> */}
      </Routes>
      </Suspense>
      </main>

      {/* Toast Notification */}
      {showToast && (
        <div className="fixed bottom-4 right-4 z-50 animate-in slide-in-from-bottom-5">
          <div
            className={`flex items-center gap-3 rounded-lg border p-4 shadow-lg backdrop-blur-sm transition-all ${
              isOnline
                ? "bg-green-50 border-green-200 text-green-900 dark:bg-green-950 dark:border-green-800 dark:text-green-100"
                : "bg-red-50 border-red-200 text-red-900 dark:bg-red-950 dark:border-red-800 dark:text-red-100"
            }`}
          >
            {/* Icon */}
            {isOnline ? (
              <Wifi className="h-5 w-5 text-green-600 dark:text-green-400" />
            ) : (
              <WifiOff className="h-5 w-5 text-red-600 dark:text-red-400" />
            )}

            {/* Message */}
            <span className="text-sm font-medium">{toastMessage}</span>

            {/* Retry Button (only when offline) */}
            {!isOnline && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleRetry}
                className="h-7 text-xs"
              >
                Retry
              </Button>
            )}

            {/* Close Button */}
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setShowToast(false)}
              className="h-7 w-7 ml-2"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function App() {
  return (
    <HashRouter>
      <AppUpdatesProvider>
        <AppContent />
      </AppUpdatesProvider>
    </HashRouter>
  );
}

export default App;
