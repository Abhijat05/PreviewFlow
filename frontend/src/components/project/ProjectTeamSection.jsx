import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Loader2, Shield, Trash2, UserPlus, Users } from "lucide-react";
import api from "../../api.js";
import { SafeTextMorph } from "../ui/text-morph.jsx";
import { getInitials } from "../../lib/formatters.js";

const ROLE_AVATAR_TONES = {
  OWNER: "bg-neutral-900 text-white",
  ADMIN: "bg-indigo-100 text-indigo-800",
  DEVELOPER: "bg-emerald-100 text-emerald-800",
  VIEWER: "bg-neutral-200 text-neutral-700"
};

const ROLE_LABELS = {
  OWNER: "Owner",
  ADMIN: "Admin",
  DEVELOPER: "Developer",
  VIEWER: "Viewer"
};

const ROLE_BADGES = {
  OWNER: "bg-neutral-900 text-white border-neutral-900",
  ADMIN: "bg-indigo-50 text-indigo-700 border-indigo-200",
  DEVELOPER: "bg-emerald-50 text-emerald-700 border-emerald-200",
  VIEWER: "bg-neutral-100 text-neutral-700 border-neutral-200"
};

export default function ProjectTeamSection({
  projectId,
  currentUserRole = "OWNER",
  showToast
}) {
  const [members, setMembers] = useState([]);
  const [resolvedRole, setResolvedRole] = useState(currentUserRole);
  const shouldReduceMotion = useReducedMotion();
  const [loading, setLoading] = useState(true);
  const [identifier, setIdentifier] = useState("");
  const [inviteRole, setInviteRole] = useState("DEVELOPER");
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const showToastRef = useRef(showToast);

  useEffect(() => {
    showToastRef.current = showToast;
  }, [showToast]);

  const loadMembers = useCallback(async () => {
    if (!projectId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await api.get(`/api/projects/${projectId}/members`);
      const data = res.data || {};
      setMembers(Array.isArray(data.members) ? data.members : []);
      if (data.currentUserRole) {
        setResolvedRole(data.currentUserRole);
      }
    } catch (err) {
      showToastRef.current?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to load project team members.",
        "error"
      );
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  const effectiveRole = resolvedRole || currentUserRole;
  const canManage = effectiveRole === "OWNER" || effectiveRole === "ADMIN";
  const isOwner = effectiveRole === "OWNER";

  const handleInvite = async (e) => {
    e.preventDefault();
    const clean = identifier.trim();
    if (!projectId || !clean || !canManage || submitting) return;

    setSubmitting(true);
    try {
      const res = await api.post(`/api/projects/${projectId}/members`, {
        identifier: clean,
        role: inviteRole
      });
      if (res.data?.member) {
        setMembers((prev) => [
          ...prev.filter((m) => m.id !== res.data.member.id),
          res.data.member
        ]);
      }
      setIdentifier("");
      showToast?.(
        res.data?.member?.status === "PENDING"
          ? "Pending invitation saved. Access activates on first GitHub login."
          : "Collaborator added to project.",
        "success"
      );
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to invite collaborator.",
        "error"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRoleChange = async (memberId, nextRole) => {
    if (!projectId || !memberId || busyId) return;
    setBusyId(memberId);
    try {
      const res = await api.patch(`/api/projects/${projectId}/members/${memberId}`, {
        role: nextRole
      });
      if (res.data?.member) {
        setMembers((prev) =>
          prev.map((m) => (m.id === memberId ? { ...m, ...res.data.member } : m))
        );
      }
      showToast?.("Collaborator role updated.", "success");
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to update member role.",
        "error"
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveMember = async (memberId) => {
    if (!projectId || !memberId || busyId) return;
    setBusyId(memberId);
    try {
      await api.delete(`/api/projects/${projectId}/members/${memberId}`);
      setMembers((prev) => prev.filter((m) => m.id !== memberId));
      showToast?.("Collaborator access removed.", "info");
    } catch (err) {
      showToast?.(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to remove collaborator.",
        "error"
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="bg-white border border-neutral-200 rounded-xl shadow-xs overflow-hidden">
      <div className="px-5 py-4 border-b border-neutral-200 bg-neutral-50/60 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 bg-white border border-neutral-200 rounded-lg text-neutral-700">
            <Users className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-neutral-950">
                Team Access &amp; Collaborators
              </h2>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-neutral-200 bg-white text-[11px] font-mono text-neutral-600 tabular-nums">
                <SafeTextMorph numbers>{String(members.length)}</SafeTextMorph>
              </span>
            </div>
            <p className="text-xs text-neutral-500 mt-0.5">
              Invite teammates by GitHub username or email and manage Viewer, Developer, or Admin permissions.
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-medium ${
            ROLE_BADGES[effectiveRole] || ROLE_BADGES.VIEWER
          }`}
        >
          <Shield className="w-3 h-3" />
          Your role: {ROLE_LABELS[effectiveRole] || effectiveRole}
        </span>
      </div>

      <div className="p-5 space-y-5">
        {canManage && (
          <form onSubmit={handleInvite} className="flex flex-col sm:flex-row gap-2.5">
            <input
              aria-label="GitHub username or email"
              type="text"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="@github-username or teammate@company.com"
              className="flex-1 px-3 py-2 text-sm bg-white border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
            />
            <select
              aria-label="Member role"
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-neutral-200 rounded-lg text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/10"
            >
              <option value="VIEWER">Viewer (Read-only)</option>
              <option value="DEVELOPER">Developer (Redeploy &amp; Annotate)</option>
              {isOwner && <option value="ADMIN">Admin (Settings &amp; Team)</option>}
            </select>
            <button
              type="submit"
              disabled={!identifier.trim() || submitting}
              className="px-4 py-2 text-xs font-medium bg-neutral-900 hover:bg-black disabled:opacity-40 text-white rounded-lg inline-flex items-center justify-center gap-1.5 transition-[transform,background-color] duration-150 [transition-timing-function:var(--ease-out)] enabled:active:scale-[0.97] shrink-0"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <UserPlus className="w-3.5 h-3.5" />
              )}
              Invite Member
            </button>
          </form>
        )}

        {loading ? (
          <ul className="divide-y divide-neutral-100 border border-neutral-200 rounded-lg overflow-hidden" aria-busy="true">
            {[1, 2].map((i) => (
              <li key={i} className="px-4 py-3 h-[58px] bg-white flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-neutral-200 animate-pulse shrink-0" />
                  <div className="space-y-1.5">
                    <div className="h-4 w-32 bg-neutral-200 rounded animate-pulse" />
                    <div className="h-3 w-24 bg-neutral-100 rounded animate-pulse" />
                  </div>
                </div>
                <div className="h-7 w-20 bg-neutral-100 rounded-md animate-pulse" />
              </li>
            ))}
          </ul>
        ) : members.length === 0 ? (
          <p className="text-xs text-neutral-500 border border-dashed border-neutral-200 rounded-lg py-6 text-center bg-neutral-50/50">
            No collaborators added yet.
          </p>
        ) : (
          <ul className="divide-y divide-neutral-100 border border-neutral-200 rounded-lg overflow-hidden">
            {members.map((member, idx) => {
              const handle = member.user?.githubUsername?.trim() || member.invitedHandle?.trim();
              const cleanName = member.user?.name?.trim();
              const cleanEmail = member.user?.email?.trim() || member.invitedEmail?.trim();
              const displayPrimary = cleanName || (handle ? `@${handle}` : cleanEmail) || "User";
              const displaySub = handle ? `@${handle}` : cleanEmail || "";
              const initialChar = getInitials(displayPrimary.replace(/^@/, ""), "U");
              const isBusy = busyId === member.id;
              const canModifyRow =
                canManage &&
                !member.isOwner &&
                (isOwner || member.role !== "ADMIN");

              return (
                <motion.li
                  key={member.id}
                  initial={
                    shouldReduceMotion
                      ? { opacity: 0 }
                      : { opacity: 0, transform: "translateY(4px)" }
                  }
                  animate={{ opacity: 1, transform: "translateY(0px)" }}
                  transition={{
                    duration: shouldReduceMotion ? 0.1 : 0.16,
                    delay: shouldReduceMotion ? 0 : Math.min(idx * 0.025, 0.15),
                    ease: [0.23, 1, 0.32, 1]
                  }}
                  className="px-4 py-3 bg-white hover:bg-neutral-50/60 transition-colors flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                    <span
                      aria-hidden="true"
                      className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 ${
                        ROLE_AVATAR_TONES[member.role] || ROLE_AVATAR_TONES.VIEWER
                      }`}
                    >
                      {initialChar}
                    </span>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span
                          title={displayPrimary}
                          className="text-sm font-medium text-neutral-950 truncate max-w-full"
                        >
                          {displayPrimary}
                        </span>
                        {member.status === "PENDING" ? (
                          <span className="px-2 py-0.5 rounded-full border border-amber-200 bg-amber-50 text-amber-800 text-[10px] font-semibold uppercase tracking-wider shrink-0 whitespace-nowrap">
                            Pending
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700 text-[10px] font-semibold uppercase tracking-wider shrink-0 whitespace-nowrap">
                            Active
                          </span>
                        )}
                      </div>
                      {displaySub && displaySub !== displayPrimary && (
                        <p className="text-xs font-mono text-neutral-500 min-w-0 [overflow-wrap:anywhere]">{displaySub}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {canModifyRow ? (
                      <>
                        <select
                          aria-label={`Role for ${member.id}`}
                          value={member.role}
                          disabled={isBusy}
                          onChange={(e) => handleRoleChange(member.id, e.target.value)}
                          className="px-2.5 py-1 text-xs font-medium bg-white border border-neutral-200 rounded-md text-neutral-800 focus:outline-none focus:ring-2 focus:ring-neutral-900/10"
                        >
                          <option value="VIEWER">Viewer</option>
                          <option value="DEVELOPER">Developer</option>
                          {isOwner && <option value="ADMIN">Admin</option>}
                        </select>
                        <button
                          type="button"
                          aria-label={`Remove ${member.id}`}
                          disabled={isBusy}
                          onClick={() => handleRemoveMember(member.id)}
                          className="p-1.5 text-neutral-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors"
                          title="Remove collaborator"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </>
                    ) : (
                      <span
                        className={`px-2.5 py-0.5 rounded-full border text-[11px] font-medium shrink-0 whitespace-nowrap ${
                          ROLE_BADGES[member.role] || ROLE_BADGES.VIEWER
                        }`}
                      >
                        {ROLE_LABELS[member.role] || member.role}
                      </span>
                    )}
                  </div>
                </motion.li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
