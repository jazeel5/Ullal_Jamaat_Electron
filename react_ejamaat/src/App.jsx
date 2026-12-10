import React, { useEffect, useRef, lazy, Suspense } from "react";
import { HashRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { Wifi, WifiOff, X, Loader2 } from "lucide-react";
import { restoreClientSession } from "./lib/clientStartup";
import Login from "./Pages/Login";
import NavBar from "./Screen/Navbar/Navbar";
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

function AppContent() {
  const { pathname } = useLocation();
  const main = useRef(null);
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
    syncFeedback,
    setSyncFeedback,
  } = useGlobalContext();
  const feedback = syncFeedback || (showToast ? { success: isOnline, message: toastMessage } : null);

  useEffect(() => {
    let active = true;
    const checkLogin = async () => {
      try {
        const userLoggedIn = await restoreClientSession(window.ipcRenderer, localStorage);
        if (!active) return;
        setIsLoggedIn(userLoggedIn);
      } catch (error) {
        if (!active) return;
        console.warn("Session restore failed:", error.message);
        setIsLoggedIn(null);
      } finally {
        if (active) setLoading(false);
      }
    };

    checkLogin();
    return () => { active = false; };
  }, [setIsLoggedIn, setLoading]);

  useEffect(() => { main.current?.scrollTo(0, 0); }, [pathname]);

  // A success message clears itself; failures stay until dismissed.
  useEffect(() => {
    if (!syncFeedback?.success) return undefined;
    const timer = setTimeout(() => setSyncFeedback(null), 4000);
    return () => clearTimeout(timer);
  }, [syncFeedback, setSyncFeedback]);

  // Loading Screen
  if (loading) {
    return (
      <div className="h-screen flex flex-col items-center justify-center bg-background">
        <Loader2 className="h-16 w-16 text-primary animate-spin" />
        <p className="mt-4 text-muted-foreground">Loading...</p>
      </div>
    );
  }

  if (!isLoggedIn && pathname !== "/") return <Navigate to="/" replace />;
  if (isLoggedIn && pathname === "/") return <Navigate to="/dashboard" replace />;

  return (
    <div className={pathname === "/" ? "min-h-dvh" : "app-shell"}>
      {pathname !== "/" && <NavBar />}

      <main className="app-main" id="main-content" ref={main}>
      <Suspense fallback={<div role="status" className="flex min-h-48 items-center justify-center gap-3 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" />Opening screen…</div>}>
      <Routes>
        <Route path="/" element={<Login />} />
        <Route path="/mohalla" element={<Mohalla />} />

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
        
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
      </Suspense>
      </main>

      {/* Toast Notification */}
      {feedback && (
        <div className="fixed top-20 left-4 right-4 z-50 sm:left-auto animate-in slide-in-from-top-5">
          <div
            role="status"
            className={`flex items-center gap-3 rounded-lg border p-4 shadow-lg backdrop-blur-sm transition-all ${
              feedback.success
                ? "bg-green-50 border-green-200 text-green-900 dark:bg-green-950 dark:border-green-800 dark:text-green-100"
                : "bg-red-50 border-red-200 text-red-900 dark:bg-red-950 dark:border-red-800 dark:text-red-100"
            }`}
          >
            {/* Icon */}
            {feedback.success ? (
              <Wifi className="h-5 w-5 text-green-600 dark:text-green-400" />
            ) : (
              <WifiOff className="h-5 w-5 text-red-600 dark:text-red-400" />
            )}

            {/* Message */}
            <span className="text-sm font-medium">{feedback.message}</span>

            {/* Retry Button (only when offline) */}
            {!isOnline && !syncFeedback && (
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
              onClick={() => { setShowToast(false); setSyncFeedback(null); }}
              aria-label="Dismiss connection message"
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
