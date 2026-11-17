import React from "react";
import { useNavigate } from "react-router-dom";

export default function Logo() {
  const navigate = useNavigate();

  const handleNavigate = async (route) => {
    if (route === "logout") {
      await window.ipcRenderer?.invoke("clear-token");
      navigate("/");
    } else {
      navigate(`/${route}`);
    }
  };

  return (
    <button type="button" aria-label="Ullal Updates dashboard" onClick={() => handleNavigate("dashboard")} className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-secondary/50 p-1.5 focus-visible:outline-2 focus-visible:outline-ring">
      <img
        src="./logo.png"
        alt="Ullal Updates"
        className="h-full w-full object-contain"
      />
    </button>
  );
}
