import { apiUrl } from "../lib/apiClient";
import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertCircle, Loader2, Lock, Moon, Phone, Sun } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useGlobalContext } from "@/Screen/AuthContext";
import { useTheme } from "@/Screen/ThemeProvider";


export default function Login() {
  const navigate = useNavigate();
  const { theme, toggleTheme } = useTheme();
  const { isOnline, setIsLoggedIn } = useGlobalContext();

  const [data, setData] = useState({
    contact: "",
    password: "",
  });
  const [spinner, setSpinner] = useState(false);
  const [error, setError] = useState({});
  const [generalError, setGeneralError] = useState("");

  const handleChange = (name, value) => {
    setError({});
    setGeneralError("");
    setData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  // Validation function
  const validateInput = () => {
    const newError = {};
    if (!data?.contact) {
      newError.contact = "Contact number is required.";
    } else if (!/^\d{10,}$/.test(data.contact.trim())) {
      newError.contact = "Contact number must be at least 10 digits, numbers only.";
    }
    if (!data?.password) {
      newError.password = "Password is required.";
    }
    return newError;
  };

  // IPC Renderer for Electron
  const ipcRenderer = window.ipcRenderer;

  // Check database and authenticate
  const CheckDataBase = async () => {
    if (ipcRenderer) {
      try {
        const response = await ipcRenderer.invoke("loginAdmin", data);
        if (response.success && response.token) {
          let AuthToken = response?.token;
          // Persist the server session before any profile/data request starts.
          const stored = await ipcRenderer.invoke("store-token", AuthToken);
          if (stored?.success === false) throw new Error(stored.message);
          setIsLoggedIn(AuthToken);

          navigate("/dashboard", { replace: true });
        } else {
          setGeneralError(response?.message || "Incorrect contact or password");
          setSpinner(false);
        }
      } catch {
        setGeneralError("Something went wrong");
        setSpinner(false);
      }
    } else {
      try {
        const res = await fetch(apiUrl('/member/login'), {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone: data.contact, password: data.password }),
        });
        const response = await res.json();
        if (!res.ok || !(response.status === true || response.success === true) || !response.token) {
          setGeneralError(response.message || "Incorrect contact or password");
          return;
        }
        localStorage.setItem("Token", response.token);
        setIsLoggedIn(response.token);
        navigate("/dashboard", { replace: true });
      } catch { setGeneralError("Could not connect to the server. Please try again."); }
      finally { setSpinner(false); }
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setSpinner(true);
    setGeneralError("");

    // Check internet connection
    if (!isOnline) {
      setGeneralError("The server is offline. Reconnect and try again.");
      setSpinner(false);
      return;
    }

    // Validate input
    const validationErrors = validateInput();
    if (Object.keys(validationErrors).length > 0) {
      setError(validationErrors);
      setSpinner(false);
    } else {
      await CheckDataBase();
    }
  };

  return (
    <div className="client-login">
      <section className="client-login-brand">
        <img src="./logo.png" alt="" />
        <div>
          <p className="client-login-name">Ullal Updates</p>
          <p className="client-login-description">Community records, household requests and announcements.</p>
        </div>
      </section>
      <section className="client-login-form">
        <Button variant="outline" size="icon" className="absolute right-4 top-4 rounded-full"
          onClick={toggleTheme} aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"}>
          {theme === "dark" ? <Sun /> : <Moon />}
        </Button>
        <div className="w-full max-w-sm">
          <h1 className="text-3xl font-bold tracking-tight">Sign in</h1>
          <p className="mb-6 mt-2 text-sm text-muted-foreground">Use your committee account to access Ullal Updates.</p>
          <form onSubmit={handleLogin} className="space-y-4" noValidate>
            <div className="space-y-2">
              <Label htmlFor="contact">Contact number</Label>
              <div className="relative">
                <Phone aria-hidden="true" className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input id="contact" type="tel" autoComplete="username" aria-invalid={!!error.contact}
                  aria-describedby={error.contact ? "contact-error" : undefined}
                  className="h-11 pl-10" value={data.contact} onChange={event => handleChange("contact", event.target.value)} />
              </div>
              {error.contact && <p id="contact-error" role="alert" className="text-xs text-destructive">{error.contact}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <Lock aria-hidden="true" className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input id="password" type="password" autoComplete="current-password" aria-invalid={!!error.password}
                  aria-describedby={error.password ? "password-error" : undefined}
                  className="h-11 pl-10" value={data.password} onChange={event => handleChange("password", event.target.value)} />
              </div>
              {error.password && <p id="password-error" role="alert" className="text-xs text-destructive">{error.password}</p>}
            </div>
            {generalError && <p role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" /> {generalError}
            </p>}
            <Button type="submit" className="h-11 w-full" disabled={spinner}>
              {spinner && <Loader2 className="animate-spin" />}{spinner ? "Signing in…" : "Sign in"}
            </Button>
          </form>
          <p className="mt-5 text-sm text-muted-foreground">For account access or password help, contact your Jamaat administrator.</p>
        </div>
      </section>
    </div>
  );
}
