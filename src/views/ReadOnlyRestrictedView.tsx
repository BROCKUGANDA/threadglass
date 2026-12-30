import React, { useMemo } from 'react';
import { Eye, Lock, Network, Shield } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { PostureGauge, MetricCard } from '../components/ui';
import { computeWorkspacePosture } from '../engine/posture';
import { roleCapabilities, ROLE_LABEL, CAPABILITY_META } from '../engine/rbac';

/**
 * Read-only restricted home for the observer tenant role: capability-filtered
 * navigation elsewhere in the shell, this view surfaces posture read-only and
 * hides every write action behind a lock badge.
 */
export const ReadOnlyRestrictedView: React.FC = () => {
  const {
    nodes,
    edges,
    findings,
    rules,
    latestResults,
    integrations,
    navigate,
    activeOperator,
  } = useWorkspace();

  const posture = useMemo(
    () =>
      computeWorkspacePosture({
        findings,
        rules,
        latestResults,
        nodes,
        edges,
        integrations,
      }),
    [findings, rules, latestResults, nodes, edges, integrations],
  );

  const caps = roleCapabilities(activeOperator.role);

  return (
    <div className="space-y-6 min-w-0">
      <div className="rounded-2xl border border-[#293638] bg-[#11191B] p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-md border border-[#86C7CF]/40 bg-[#06090D] px-2.5 py-1 text-[10px] font-mono uppercase tracking-[0.14em] text-[#86C7CF]">
              <Lock className="w-3 h-3" />
              Read-Only Restricted Session
            </div>
            <h2 className="text-xl sm:text-2xl font-display font-semibold text-[#E9E7DF]">
              {ROLE_LABEL[activeOperator.role as keyof typeof ROLE_LABEL] ?? 'Observer'} Overview
            </h2>
            <p className="text-xs text-[#A3B1AC] leading-relaxed">
              This workspace is rendered read-only for your role. Browse graphs, telemetry and
              findings; every write action is locked. Ask a workspace owner or CISO to invite you
              with a remediation-capable role when you need to act.
            </p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {caps.map((cap, index) => (
                <span
                  key={cap}
                  style={{ animationDelay: `${index * 60}ms` }}
                  className="tg-nav-in inline-flex items-center gap-1 rounded-full border border-[#22D3EE]/35 bg-[#0B1012] px-2 py-0.5 text-[10px] font-mono text-[#22D3EE]"
                >
                  <Shield className="w-2.5 h-2.5" />
                  {CAPABILITY_META[cap].label}
                </span>
              ))}
            </div>
          </div>
          <div className="shrink-0 flex items-center gap-4">
            <PostureGauge score={posture.score} grade={posture.grade} label="Posture" compact />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <MetricCard label="Identities" value={nodes.filter((n) => n.kind === 'identity').length} sublabel="graph nodes" accent="mist" />
        <MetricCard label="Resources" value={nodes.filter((n) => n.kind === 'resource').length} sublabel="graph nodes" accent="mint" />
        <MetricCard label="Edges" value={edges.length} sublabel="trust paths" accent="copper" />
        <MetricCard label="Findings" value={findings.length} sublabel="open exposure" accent="coral" />
      </div>

      <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-display font-semibold text-[#E9E7DF]">
          <Network className="w-4 h-4 text-[#86C7CF]" />
          <span>Browse-only destinations</span>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {(
            [
              ['overview', 'Command Overview'],
              ['thread-map', 'Thread Map'],
              ['exposure-paths', 'Exposure Paths'],
              ['findings', 'Findings'],
              ['telemetry-3d', '3D Telemetry Hub'],
              ['identities', 'Identity Universe'],
            ] as const
          ).map(([page, label], index) => (
            <button
              key={page}
              type="button"
              onClick={() => navigate(page)}
              style={{ animationDelay: `${index * 50}ms` }}
              className="tg-nav-in flex items-center gap-2 rounded-lg border border-[#293638] bg-[#0B1012] px-3 py-2.5 text-xs text-[#E9E7DF] hover:border-[#86C7CF] hover:bg-[#182326] transition-colors"
            >
              <Eye className="w-3.5 h-3.5 text-[#86C7CF]" />
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
