import React, { useEffect } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, X } from "lucide-react";

export default function Toast({ message, type = "info", onClose }) {
  useEffect(() => {
    const timer = setTimeout(onClose, 4000);
    return () => clearTimeout(timer);
  }, [onClose]);

  const styles = {
    error: "bg-red-50 border-red-200 text-red-800",
    warning: "bg-amber-50 border-amber-200 text-amber-800",
    success: "bg-emerald-50 border-emerald-200 text-emerald-800",
    info: "bg-blue-50 border-blue-200 text-blue-800",
  };

  const icons = {
    error: <AlertCircle size={18} className="shrink-0" />,
    warning: <AlertTriangle size={18} className="shrink-0" />,
    success: <CheckCircle2 size={18} className="shrink-0" />,
    info: <AlertCircle size={18} className="shrink-0" />,
  };

  return (
    <div className="fixed bottom-[calc(1.5rem+env(safe-area-inset-bottom,0px))] left-[max(1rem,env(safe-area-inset-left,0px))] right-[max(1rem,env(safe-area-inset-right,0px))] sm:left-auto sm:right-6 z-50 max-w-md sm:w-auto pointer-events-none pf-toast-enter">
      <div className={`pointer-events-auto flex items-start sm:items-center gap-3 px-4 py-3 rounded-lg shadow-lg border ${styles[type] || styles.warning}`}>
        {icons[type] || icons.warning}
        <span className="min-w-0 flex-1 text-sm font-medium [overflow-wrap:anywhere]">{message}</span>
        <button
          type="button"
          onClick={onClose}
          className="ml-1 shrink-0 hover:bg-black/5 p-1 rounded-full transition-colors"
          aria-label="Close notification"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}
