import React, { useState } from "react";
import { motion } from "framer-motion";
import { Check, Zap, Crown, ArrowRight, Minus } from "lucide-react";
import { useNavigate } from "react-router-dom";
import Navbar from "../components/Navbar.jsx";
import Footer from "../components/Footer.jsx";
import { SafeTextMorph } from "../components/ui/text-morph.jsx";
import { API_BASE_URL } from "../api.js";
import { useAuth } from "../context/AuthContext.jsx";

export default function Pricing() {
  const [billingCycle, setBillingCycle] = useState("monthly");
  const navigate = useNavigate();
  const { token } = useAuth();
  const isLoggedIn = !!token;

  const handlePlanAction = (plan) => {
    if (plan === "Enterprise") {
      window.location.href = "mailto:sales@previewflow.app?subject=PreviewFlow Enterprise Plan";
      return;
    }
    if (isLoggedIn) {
      navigate("/dashboard");
    } else {
      window.location.href = `${API_BASE_URL}/auth/github`;
    }
  };

  return (
    <div className="min-h-svh bg-white text-neutral-900 font-sans selection:bg-neutral-900 selection:text-white relative overflow-x-clip">
      <Navbar />

      <main className="w-full relative z-10">
        {/* --- HERO & PRICING CONTAINER --- */}
        <div className="relative pt-32 pb-24 px-6">
          <div className="absolute inset-0 -z-10 h-full w-full bg-white bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:24px_24px] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)]" />

          {/* Hero Text */}
          <div className="text-center max-w-4xl mx-auto mb-16">
            <h1 className="text-4xl sm:text-5xl md:text-7xl font-bold tracking-tighter text-neutral-950 mb-6 mx-auto leading-[1.05]">
              Pricing tied to active projects and build slots
            </h1>
            <p className="text-lg text-neutral-600 mb-9 max-w-2xl mx-auto leading-relaxed">
              Start on the Free plan with 1 active project and 1 concurrent build.
              Upgrade when your team needs parallel PR environments and longer log retention.
            </p>

            {/* Animated Billing Toggle */}
            <div className="flex flex-col items-center gap-3">
              <div className="bg-neutral-100 p-1 rounded-full relative inline-flex flex-wrap justify-center max-w-full items-center border border-neutral-200/70">
                <button
                  type="button"
                  onClick={() => setBillingCycle("monthly")}
                  className="relative z-10 px-4 sm:px-6 py-2 text-sm font-semibold rounded-full transition-colors duration-200 whitespace-nowrap"
                >
                  <span
                    className={
                      billingCycle === "monthly"
                        ? "text-neutral-950"
                        : "text-neutral-500 hover:text-neutral-900"
                    }
                  >
                    Monthly
                  </span>
                  {billingCycle === "monthly" && (
                    <motion.div
                      layoutId="pill"
                      className="absolute inset-0 bg-white rounded-full shadow-sm z-[-1]"
                      transition={{ type: "spring", duration: 0.24, bounce: 0 }}
                    />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setBillingCycle("yearly")}
                  className="relative z-10 px-4 sm:px-6 py-2 text-sm font-semibold rounded-full transition-colors duration-200 flex items-center gap-2 whitespace-nowrap"
                >
                  <span
                    className={
                      billingCycle === "yearly"
                        ? "text-neutral-950"
                        : "text-neutral-500 hover:text-neutral-900"
                    }
                  >
                    Yearly
                  </span>
                  <span className="text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-bold uppercase tracking-wide whitespace-nowrap">
                    Save 20%
                  </span>
                  {billingCycle === "yearly" && (
                    <motion.div
                      layoutId="pill"
                      className="absolute inset-0 bg-white rounded-full shadow-sm z-[-1]"
                      transition={{ type: "spring", duration: 0.24, bounce: 0 }}
                    />
                  )}
                </button>
              </div>
              <SafeTextMorph className="text-xs font-medium text-neutral-500 tabular-nums">
                {billingCycle === "monthly"
                  ? "Billed monthly · Cancel anytime"
                  : "Billed annually · 20% discount applied"}
              </SafeTextMorph>
            </div>
          </div>

          {/* Pricing Cards */}
          <div className="max-w-7xl mx-auto">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 items-stretch">
              <PricingCard
                title="Free"
                price={0}
                period="/mo"
                description="For side projects and evaluating PR previews."
                features={[
                  "1 Active Project",
                  "1 Concurrent Build",
                  "7-day Log Retention",
                  "GitHub PR Bot Comments",
                ]}
                cta={isLoggedIn ? "Open Dashboard" : "Start on Free"}
                onAction={() => handlePlanAction("Free")}
                delay={0}
              />
              <PricingCard
                title="Hobby"
                price={billingCycle === "monthly" ? 15 : 12}
                period={billingCycle === "monthly" ? "/mo" : "/mo, billed yearly"}
                description="For solo developers shipping weekly."
                features={[
                  "2 Active Projects",
                  "1 Concurrent Build",
                  "30-day Log Retention",
                  "Custom Domains",
                ]}
                cta={isLoggedIn ? "Switch in Dashboard" : "Choose Hobby"}
                onAction={() => handlePlanAction("Hobby")}
                delay={0.05}
              />
              <PricingCard
                title="Pro"
                price={billingCycle === "monthly" ? 49 : 39}
                period={billingCycle === "monthly" ? "/mo" : "/mo, billed yearly"}
                description="For engineering teams reviewing PRs daily."
                features={[
                  "Unlimited Projects",
                  "3 Concurrent Builds",
                  "Live Socket.IO Logs",
                  "90-day Log Retention",
                  "Health Probes & Auto-Restart",
                ]}
                cta={isLoggedIn ? "Upgrade in Dashboard" : "Choose Pro"}
                highlight
                ctaStyle="black"
                icon={<Zap size={18} className="text-white fill-current" />}
                onAction={() => handlePlanAction("Pro")}
                delay={0.1}
              />
              <PricingCard
                title="Enterprise"
                price="Custom"
                isCustomPrice
                description="For teams with custom runner and SLA needs."
                features={[
                  "Unlimited Projects",
                  "10+ Concurrent Builds",
                  "SSO & SAML",
                  "Dedicated Support",
                  "Custom SLA",
                ]}
                cta="Talk to Sales"
                icon={<Crown size={18} className="text-neutral-900" />}
                onAction={() => handlePlanAction("Enterprise")}
                delay={0.15}
              />
            </div>
          </div>
        </div>

        {/* --- COMPARISON TABLE --- */}
        <section className="py-24 bg-white border-t border-neutral-100">
          <div className="max-w-5xl mx-auto px-6">
            <h2 className="text-3xl font-bold mb-14 text-center tracking-tight text-neutral-950">
              Plan Limits & Capabilities
            </h2>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] table-fixed text-left border-collapse">
                <thead>
                  <tr className="border-b border-neutral-200">
                    <th className="pb-5 px-3 sm:px-6 text-xs font-bold text-neutral-500 uppercase tracking-wider w-1/3">
                      Capability
                    </th>
                    <th className="pb-5 px-3 sm:px-6 text-sm font-bold text-neutral-900 text-center w-1/6">
                      Free
                    </th>
                    <th className="pb-5 px-3 sm:px-6 text-sm font-bold text-neutral-900 text-center w-1/6">
                      Hobby
                    </th>
                    <th className="pb-5 px-3 sm:px-6 text-sm font-bold text-blue-600 text-center w-1/6">
                      Pro
                    </th>
                    <th className="pb-5 px-3 sm:px-6 text-sm font-bold text-neutral-900 text-center w-1/6">
                      Enterprise
                    </th>
                  </tr>
                </thead>
                <tbody className="text-sm">
                  <TableRow label="Concurrent Builds" free="1" hobby="1" pro="3" ent="10+" />
                  <TableRow label="Active Projects" free="1" hobby="2" pro="Unlimited" ent="Unlimited" />
                  <TableRow label="Live Logs (Socket.IO)" free={false} hobby={false} pro={true} ent={true} />
                  <TableRow label="Log Retention" free="7 Days" hobby="30 Days" pro="90 Days" ent="Unlimited" />
                  <TableRow label="Custom Domains" free={false} hobby={true} pro={true} ent={true} />
                  <TableRow label="SSO / SAML" free={false} hobby={false} pro={false} ent={true} />
                  <TableRow label="Uptime SLA" free={false} hobby={false} pro={false} ent="99.99%" />
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* --- FAQ --- */}
        <section className="bg-neutral-50 py-24 px-6 border-t border-neutral-200">
          <div className="max-w-5xl mx-auto">
            <h2 className="text-3xl font-bold mb-12 text-center tracking-tight text-neutral-950">
              Frequently Asked Questions
            </h2>
            <div className="grid md:grid-cols-2 gap-6">
              <FAQItem
                q="Can I switch plans later?"
                a="Yes. You can upgrade or downgrade from your dashboard settings at any time."
              />
              <FAQItem
                q="What happens if I downgrade?"
                a="If you exceed the active project limit on your new plan, you will be prompted to archive extra projects before switching."
              />
              <FAQItem
                q="Do you offer open source discounts?"
                a="Yes. Email us a link to your active open-source repository and we will provision a Pro plan for your maintainers."
              />
              <FAQItem
                q="How are concurrent builds counted?"
                a="Concurrent builds are the number of PR containers building at the same time. Additional commits queue until a slot frees up."
              />
              <FAQItem
                q="Can I cancel at any time?"
                a="Yes. Cancel from your billing settings and keep access through the end of the current billing period."
              />
              <FAQItem
                q="Is there a Pro refund window?"
                a="Yes. Every Pro upgrade includes a 14-day refund window if the plan does not fit your workflow."
              />
            </div>
          </div>
        </section>

        {/* --- CTA SECTION --- */}
        <section className="w-full bg-neutral-950 py-20 px-6 relative overflow-hidden text-center">
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[600px] h-[280px] bg-white/10 rounded-full blur-[100px] pointer-events-none" />
          <div className="max-w-3xl mx-auto relative z-10">
            <h2 className="text-3xl md:text-4xl font-bold text-white mb-6 tracking-tighter">
              Start previewing pull requests today
            </h2>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5">
              <button
                type="button"
                onClick={() => handlePlanAction("Free")}
                className="px-7 py-3.5 bg-white text-neutral-950 rounded-full font-semibold text-sm hover:bg-neutral-200 transition-[transform,background-color] duration-150 active:scale-[0.97]"
              >
                {isLoggedIn ? "Open Dashboard" : "Start on Free"}
              </button>
              <button
                type="button"
                onClick={() => handlePlanAction("Enterprise")}
                className="px-7 py-3.5 bg-transparent border border-white/25 text-white rounded-full font-semibold text-sm hover:bg-white/10 transition-[transform,background-color] duration-150 active:scale-[0.97]"
              >
                Talk to Sales
              </button>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}

// --- SUBCOMPONENTS ---

function PricingCard({
  title,
  price,
  period,
  description,
  features,
  cta,
  ctaStyle,
  highlight,
  icon,
  isCustomPrice,
  onAction,
  delay,
}) {
  return (
    <motion.div
      initial={{ opacity: 0, transform: "translateY(10px)" }}
      animate={{ opacity: 1, transform: "translateY(0px)" }}
      transition={{ duration: 0.24, delay: Math.min(delay || 0, 0.12), ease: [0.23, 1, 0.32, 1] }}
      className={`p-7 rounded-2xl flex flex-col h-full transition-[border-color,box-shadow] duration-200 relative group ${
        highlight
          ? "bg-white ring-2 ring-blue-600 shadow-xl z-10 lg:scale-[1.03]"
          : "bg-white border border-neutral-200 hover:border-neutral-300 hover:shadow-md"
      }`}
    >
      {highlight && (
        <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-blue-600 text-white text-[10px] font-bold px-3 py-1 rounded-full uppercase tracking-wider shadow-sm whitespace-nowrap">
          Most Popular
        </div>
      )}

      <div className="mb-6">
        <div className="flex items-center gap-2 mb-2.5">
          {icon && (
            <div
              className={`p-1.5 rounded-md ${
                highlight
                  ? "bg-blue-600 text-white"
                  : "bg-neutral-100 text-neutral-700"
              }`}
            >
              {icon}
            </div>
          )}
          <h3 className="text-xl font-bold text-neutral-950 tracking-tight">
            {title}
          </h3>
        </div>
        <p className="text-sm text-neutral-600 leading-relaxed min-h-[40px]">
          {description}
        </p>
      </div>

      <div className="mb-7 flex items-baseline">
        {isCustomPrice ? (
          <span className="text-4xl font-bold text-neutral-950 tracking-tighter">
            {price}
          </span>
        ) : (
          <div className="flex items-baseline tracking-tighter">
            <span className="text-2xl font-bold text-neutral-500 mr-0.5">$</span>
            <SafeTextMorph
              numbers
              className="text-5xl font-bold text-neutral-950 tabular-nums"
            >
              {String(price)}
            </SafeTextMorph>
          </div>
        )}
        {period && (
          <SafeTextMorph className="text-neutral-500 text-xs font-medium ml-1.5 whitespace-nowrap">
            {period}
          </SafeTextMorph>
        )}
      </div>

      <div className="flex-1 mb-7">
        <ul className="space-y-3.5">
          {features.map((feat, i) => (
            <li
              key={i}
              className="flex items-start gap-2.5 text-sm text-neutral-700 font-medium"
            >
              <Check
                size={16}
                className={`mt-0.5 shrink-0 ${
                  highlight ? "text-blue-600" : "text-neutral-400"
                }`}
              />
              <span className="leading-snug">{feat}</span>
            </li>
          ))}
        </ul>
      </div>

      <button
        type="button"
        onClick={onAction}
        className={`w-full px-5 py-3 rounded-full font-semibold text-sm transition-[transform,background-color,border-color,box-shadow] duration-150 [transition-timing-function:var(--ease-out)] flex items-center justify-center gap-2 ${
          ctaStyle === "black"
            ? "bg-neutral-950 text-white hover:bg-neutral-800 shadow-md active:scale-[0.97]"
            : "bg-white text-neutral-950 border border-neutral-200 hover:border-neutral-950 shadow-xs active:scale-[0.97]"
        }`}
      >
        <span>{cta}</span>
        {highlight && <ArrowRight size={14} />}
      </button>
    </motion.div>
  );
}

function TableRow({ label, free, hobby, pro, ent }) {
  const renderCell = (value) => {
    if (value === true) return <Check size={18} className="text-neutral-900 mx-auto" />;
    if (value === false) return <Minus size={18} className="text-neutral-300 mx-auto" />;
    return <span className="text-neutral-900 font-medium">{value}</span>;
  };

  return (
    <tr className="border-b border-neutral-100 hover:bg-neutral-50/70 transition-colors">
      <td className="py-4 px-3 sm:px-6 font-medium text-neutral-700">{label}</td>
      <td className="py-4 px-3 sm:px-6 text-center">{renderCell(free)}</td>
      <td className="py-4 px-3 sm:px-6 text-center">{renderCell(hobby)}</td>
      <td className="py-4 px-3 sm:px-6 text-center">{renderCell(pro)}</td>
      <td className="py-4 px-3 sm:px-6 text-center">{renderCell(ent)}</td>
    </tr>
  );
}

function FAQItem({ q, a }) {
  return (
    <div className="bg-white p-6 rounded-xl border border-neutral-200 hover:border-neutral-300 transition-colors">
      <h3 className="font-bold text-neutral-950 mb-2 flex items-start gap-2 tracking-tight">
        {q}
      </h3>
      <p className="text-sm text-neutral-600 leading-relaxed">{a}</p>
    </div>
  );
}
