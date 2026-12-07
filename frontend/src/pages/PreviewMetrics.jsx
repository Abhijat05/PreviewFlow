import React, { useEffect, useState } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { ChevronRight, Globe } from "lucide-react";
import MonitoringPanel from "../components/MonitoringPanel.jsx";
import api from "../api.js";
import { formatCount } from "../lib/formatters.js";

export default function PreviewMetrics() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [fetchedPreview, setFetchedPreview] = useState(null);

  useEffect(() => {
    if (location.state?.preview || !id) return;
    let active = true;
    api
      .get(`/api/previews/${id}`)
      .then((res) => {
        if (active && res.data?.preview) {
          setFetchedPreview(res.data.preview);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [id, location.state]);

  // Get preview data passed from Dashboard, fetched detail, or safe fallback
  const preview = location.state?.preview || fetchedPreview || { prNumber: null, id, url: "", status: "live" };

  return (
    <div className="min-h-svh bg-[#fafafa] font-sans selection:bg-blue-100 selection:text-blue-900">

      {/* Vercel-style Breadcrumb Header */}
      <div className="bg-white border-b border-gray-200 sticky top-0 z-10 px-6 py-4">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center text-sm min-w-0">
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="text-gray-500 hover:text-black transition-colors font-medium whitespace-nowrap"
            >
              Dashboard
            </button>
            <ChevronRight className="w-4 h-4 mx-1.5 text-gray-300 shrink-0" />
            <span className="text-gray-900 font-medium flex items-center gap-2 tabular-nums whitespace-nowrap min-w-[7ch]">
              PR #{preview.prNumber != null ? formatCount(preview.prNumber) : "—"}
            </span>
            <ChevronRight className="w-4 h-4 mx-1.5 text-gray-300 shrink-0" />
            <span className="text-gray-500">Telemetry</span>
          </div>

          <div className="min-w-[96px] flex justify-end shrink-0">
            {preview.url && (
              <a
                href={preview.url}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-medium text-gray-600 hover:text-black bg-gray-50 hover:bg-gray-100 border border-gray-200 px-3 py-1.5 rounded-md transition-colors duration-150 flex items-center gap-2 shrink-0 whitespace-nowrap"
              >
                <Globe className="w-3.5 h-3.5 shrink-0" /> Visit URL
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="p-6 max-w-6xl mx-auto space-y-6 mt-4">

        {/* Header Section */}
        <div className="mb-8 min-w-0">
          <h1 className="text-3xl font-semibold tracking-tight text-gray-900">Live Telemetry</h1>
          <p className="text-sm text-gray-500 mt-1 font-mono [overflow-wrap:anywhere]">{id}</p>
        </div>

        {/* The Monitoring Panel now handles all the charts, network, and uptime elements */}
        <MonitoringPanel previewId={id} status={preview.status} />

      </div>
    </div>
  );
}