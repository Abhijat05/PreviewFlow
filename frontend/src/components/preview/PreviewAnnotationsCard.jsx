import React, { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Loader2, MessageSquarePlus, Tag, Trash2 } from "lucide-react";
import api from "../../api.js";
import { SafeTextMorph } from "../ui/text-morph.jsx";
import { formatRelativeTimeSmart } from "../../lib/formatters.js";

const TAG_OPTIONS = [
  { value: "NOTE", label: "Note", cls: "bg-neutral-100 text-neutral-700 border-neutral-200" },
  { value: "VERIFIED", label: "Verified", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  { value: "ISSUE", label: "Issue", cls: "bg-red-50 text-red-700 border-red-200" },
  { value: "ROLLBACK", label: "Rollback", cls: "bg-amber-50 text-amber-700 border-amber-200" }
];

function formatRelativeOrShortDate(value) {
  return formatRelativeTimeSmart(value, "");
}

export default function PreviewAnnotationsCard({
  previewId,
  builds = [],
  initialAnnotations = [],
  showToast
}) {
  const shouldReduceMotion = useReducedMotion();
  const [annotations, setAnnotations] = useState(
    Array.isArray(initialAnnotations) ? initialAnnotations : []
  );
  const [body, setBody] = useState("");
  const [tag, setTag] = useState("NOTE");
  const [selectedBuildId, setSelectedBuildId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState(null);

  useEffect(() => {
    setAnnotations(Array.isArray(initialAnnotations) ? initialAnnotations : []);
  }, [initialAnnotations]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanBody = body.trim();
    if (!previewId || !cleanBody || submitting) return;

    setSubmitting(true);
    try {
      const res = await api.post(`/api/previews/${previewId}/annotations`, {
        body: cleanBody,
        tag,
        buildId: selectedBuildId || null
      });
      if (res.data?.annotation) {
        setAnnotations((prev) => [res.data.annotation, ...prev]);
      }
      setBody("");
      showToast?.("Deployment annotation added.", "success");
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to add deployment annotation.",
        "error"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (annotationId) => {
    if (!previewId || !annotationId || deletingId) return;
    setDeletingId(annotationId);
    try {
      await api.delete(`/api/previews/${previewId}/annotations/${annotationId}`);
      setAnnotations((prev) => prev.filter((item) => item.id !== annotationId));
      showToast?.("Annotation removed.", "info");
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to delete annotation.",
        "error"
      );
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="bg-white border border-neutral-200 rounded-xl shadow-xs overflow-hidden">
      <div className="px-5 py-4 border-b border-neutral-200 bg-neutral-50/60 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="p-2 bg-white border border-neutral-200 rounded-lg text-neutral-700">
            <MessageSquarePlus className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-neutral-950">
                Deployment Annotations
              </h2>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-neutral-200 bg-white text-[11px] font-mono text-neutral-600 tabular-nums">
                <SafeTextMorph numbers disabled={Boolean(shouldReduceMotion)}>
                  {String(annotations.length)}
                </SafeTextMorph>
              </span>
            </div>
            <p className="text-xs text-neutral-500 mt-0.5">
              Record QA verification notes, bug findings, or rollback markers for this preview.
            </p>
          </div>
        </div>
      </div>

      <div className="p-5 space-y-5">
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className="inline-flex flex-wrap items-center gap-0.5 bg-neutral-100 border border-neutral-200 p-0.5 rounded-lg"
              role="group"
              aria-label="Annotation tags"
            >
              {TAG_OPTIONS.map((opt) => {
                const isSelected = tag === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setTag(opt.value)}
                    className={`relative px-2.5 py-1 text-xs font-medium rounded-md transition-[transform,color] duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/20 ${
                      isSelected
                        ? "text-white"
                        : "text-neutral-600 hover:text-neutral-950"
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId="annotation-tag-pill"
                        transition={
                          shouldReduceMotion
                            ? { duration: 0 }
                            : { type: "spring", duration: 0.22, bounce: 0 }
                        }
                        className="absolute inset-0 bg-neutral-900 rounded-md shadow-2xs"
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {Array.isArray(builds) && builds.length > 0 && (
              <select
                aria-label="Target build for annotation"
                value={selectedBuildId}
                onChange={(e) => setSelectedBuildId(e.target.value)}
                className="px-2.5 py-1 text-xs font-mono bg-white border border-neutral-200 rounded-md text-neutral-700 focus:outline-none focus:ring-2 focus:ring-neutral-900/10"
              >
                <option value="">General preview note</option>
                {builds.map((b) => (
                  <option key={b.id} value={b.id}>
                    Build #{b.buildNumber} ({String(b.commitSha || "").slice(0, 7)})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <textarea
              aria-label="Deployment annotation"
              rows={2}
              maxLength={1000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Add deployment notes, smoke-test status, or context..."
              className="flex-1 px-3 py-2 text-sm bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400 resize-none"
            />
            <button
              type="submit"
              disabled={!body.trim() || submitting}
              className="px-4 py-2 text-xs font-medium bg-neutral-900 hover:bg-black disabled:opacity-40 text-white rounded-lg inline-grid place-items-center transition-[transform,background-color] duration-150 enabled:active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/30 shrink-0 self-end sm:self-stretch"
            >
              <span className={`col-start-1 row-start-1 inline-flex items-center gap-1.5 ${submitting ? "invisible" : ""}`}>
                Add Annotation
              </span>
              {submitting && (
                <Loader2 className="w-3.5 h-3.5 animate-spin col-start-1 row-start-1" aria-hidden="true" />
              )}
            </button>
          </div>
        </form>

        {annotations.length === 0 ? (
          <p className="text-xs text-neutral-500 border border-dashed border-neutral-200 rounded-lg py-6 text-center bg-neutral-50/50">
            No deployment annotations yet. Add the first QA or release note above.
          </p>
        ) : (
          <ul className="divide-y divide-neutral-100 border border-neutral-200 rounded-lg overflow-hidden">
            {annotations.map((ann) => {
              const tagMeta = TAG_OPTIONS.find((t) => t.value === ann.tag) || TAG_OPTIONS[0];
              return (
                <motion.li
                  key={ann.id}
                  initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, transform: "translateY(6px)" }}
                  animate={{ opacity: 1, transform: "translateY(0px)" }}
                  transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
                  className="p-3.5 bg-white hover:bg-neutral-50/70 transition-colors duration-150 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border font-medium shrink-0 whitespace-nowrap ${tagMeta.cls}`}
                      >
                        <Tag className="w-2.5 h-2.5 shrink-0" />
                        {tagMeta.label}
                      </span>
                      {ann.buildNumber && (
                        <span className="px-1.5 py-0.5 rounded bg-neutral-100 border border-neutral-200 font-mono text-neutral-700 shrink-0 tabular-nums">
                          Build #{ann.buildNumber}
                        </span>
                      )}
                      <span className="font-medium text-neutral-800">{(ann.authorName || "").trim() || "Owner"}</span>
                      <span className="font-mono text-neutral-400">
                        {formatRelativeOrShortDate(ann.createdAt)}
                      </span>
                    </div>
                    <p className="text-sm text-neutral-800 whitespace-pre-wrap break-words">
                      {ann.body}
                    </p>
                  </div>

                  <button
                    type="button"
                    aria-label={`Delete annotation ${ann.id}`}
                    disabled={deletingId === ann.id}
                    onClick={() => handleDelete(ann.id)}
                    className="p-1.5 text-neutral-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-[transform,color,background-color] duration-150 enabled:active:scale-[0.95] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600/20 shrink-0"
                    title="Delete annotation"
                  >
                    {deletingId === ann.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                </motion.li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
