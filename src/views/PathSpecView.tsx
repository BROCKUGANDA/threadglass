import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Code2,
  FilePlus2,
  Loader2,
  Play,
  PlayCircle,
  Sparkles,
  Terminal,
  Wrench,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  formatPathSpecCliReport,
  parseAndValidatePathSpecYaml,
  serializePathSpecRule,
} from '../engine/pathspec';
import {
  friendlyErrorMessage,
  OutcomeLabel,
  SeverityLabel,
  ShowMoreRows,
} from '../components/ui';
import { Environment, PathSpecRule } from '../engine/types';

export const PathSpecView: React.FC = () => {
  const {
    nodes,
    rules,
    selectedRuleId,
    setSelectedRuleId,
    latestResults,
    executionHistory,
    runPathSpecRule,
    runAllPathSpecRules,
    upsertPathSpecRule,
    createRemediationDraft,
    openAnalystWithPrompt,
    navigate,
    showToast,
  } = useWorkspace();

  const activeRule = useMemo(
    () => rules.find((r) => r.id === selectedRuleId) ?? rules[0],
    [rules, selectedRuleId],
  );

  const [editorMode, setEditorMode] = useState<'yaml' | 'builder'>('yaml');
  const [yamlDraft, setYamlDraft] = useState<string>(activeRule?.yaml ?? '');
  const [showCliModal, setShowCliModal] = useState(false);
  const [savingRule, setSavingRule] = useState(false);
  const [histShow, setHistShow] = useState(8);
  const mountedRef = useRef(true);
  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  // Builder state synchronized when switching to Builder tab
  const [builderForm, setBuilderForm] = useState({
    id: activeRule?.id ?? 'new-pathspec-rule',
    name: activeRule?.name ?? 'New Security Reachability Invariant',
    description: activeRule?.description ?? '',
    identity: activeRule?.subject.identity ?? 'nexus-reporting-agent',
    resource: activeRule?.target.resource ?? 'prod-customer-ledger',
    type: (activeRule?.condition.type ?? 'unreachable') as 'unreachable' | 'reachable',
    maximum_hops: activeRule?.condition.maximum_hops ?? 6,
    environment: (activeRule?.condition.environment ?? 'production') as Environment | 'all',
    require_evidence: activeRule?.verification.require_evidence ?? true,
    include_indirect_access: activeRule?.verification.include_indirect_access ?? true,
    severity: (activeRule?.severity ?? 'critical') as PathSpecRule['severity'],
    version: activeRule?.version ?? 1,
    enabled: activeRule?.enabled ?? true,
  });

  useEffect(() => {
    if (!activeRule) return;
    setYamlDraft(activeRule.yaml);
    setBuilderForm({
      id: activeRule.id,
      name: activeRule.name,
      description: activeRule.description,
      identity: activeRule.subject.identity,
      resource: activeRule.target.resource,
      type: activeRule.condition.type,
      maximum_hops: activeRule.condition.maximum_hops,
      environment: activeRule.condition.environment,
      require_evidence: activeRule.verification.require_evidence,
      include_indirect_access: activeRule.verification.include_indirect_access,
      severity: activeRule.severity,
      version: activeRule.version,
      enabled: activeRule.enabled,
    });
  }, [activeRule]);

  const liveValidation = useMemo(
    () => parseAndValidatePathSpecYaml(yamlDraft),
    [yamlDraft],
  );

  const activeResult = activeRule ? latestResults[activeRule.id] : undefined;

  const cliReport = useMemo(
    () =>
      formatPathSpecCliReport(
        'test',
        rules.map((r) => latestResults[r.id]).filter(Boolean),
      ),
    [rules, latestResults],
  );

  const identities = useMemo(
    () => nodes.filter((n) => n.kind === 'identity'),
    [nodes],
  );
  const resources = useMemo(
    () => nodes.filter((n) => n.kind === 'resource'),
    [nodes],
  );

  const handleBuilderChange = (patch: Partial<typeof builderForm>) => {
    const next = { ...builderForm, ...patch };
    setBuilderForm(next);
    const dumped = serializePathSpecRule({
      id: next.id,
      name: next.name,
      version: next.version,
      description: next.description,
      subject: { identity: next.identity },
      target: { resource: next.resource },
      condition: {
        type: next.type,
        maximum_hops: next.maximum_hops,
        environment: next.environment,
      },
      verification: {
        require_evidence: next.require_evidence,
        include_indirect_access: next.include_indirect_access,
      },
      severity: next.severity,
      enabled: next.enabled,
    });
    setYamlDraft(dumped);
  };

  const loadNewTemplate = () => {
    const templateRule = {
      id: `deny-agent-vault-${Date.now().toString(36).slice(-4)}`,
      name: 'Prevent Growth Agent access to Treasury KMS Vault',
      version: 1,
      description: 'AI campaign agents must remain isolated from production KMS vaults.',
      subject: { identity: 'growth-campaign-agent' },
      target: { resource: 'prod-treasury-vault' },
      condition: {
        type: 'unreachable' as const,
        maximum_hops: 6,
        environment: 'production' as const,
      },
      verification: {
        require_evidence: true,
        include_indirect_access: true,
      },
      severity: 'high' as const,
      enabled: true,
    };
    const tpl = serializePathSpecRule(templateRule);
    setYamlDraft(tpl);
    setBuilderForm({
      id: templateRule.id,
      name: templateRule.name,
      description: templateRule.description,
      identity: templateRule.subject.identity,
      resource: templateRule.target.resource,
      type: templateRule.condition.type,
      maximum_hops: templateRule.condition.maximum_hops,
      environment: templateRule.condition.environment,
      require_evidence: templateRule.verification.require_evidence,
      include_indirect_access: templateRule.verification.include_indirect_access,
      severity: templateRule.severity,
      version: templateRule.version,
      enabled: templateRule.enabled,
    });
    setEditorMode('yaml');
  };

  const switchEditorMode = (mode: 'yaml' | 'builder') => {
    if (mode === 'builder' && liveValidation.valid && liveValidation.rule) {
      const parsed = liveValidation.rule;
      setBuilderForm({
        id: parsed.id,
        name: parsed.name,
        description: parsed.description,
        identity: parsed.subject.identity,
        resource: parsed.target.resource,
        type: parsed.condition.type,
        maximum_hops: parsed.condition.maximum_hops,
        environment: parsed.condition.environment,
        require_evidence: parsed.verification.require_evidence,
        include_indirect_access: parsed.verification.include_indirect_access,
        severity: parsed.severity,
        version: parsed.version,
        enabled: parsed.enabled,
      });
    }
    setEditorMode(mode);
  };

  const handleSaveRule = async (): Promise<void> => {
    if (savingRule || !liveValidation.valid) return;
    setSavingRule(true);
    try {
      await upsertPathSpecRule(yamlDraft);
    } catch (err) {
      showToast('error', friendlyErrorMessage(err, 'PathSpec rule could not be saved.'));
    } finally {
      if (mountedRef.current) setSavingRule(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Suite Summary Bar */}
      <div className="rounded-xl border border-[#293638] bg-[#11191B] p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-6 text-xs">
          <div>
            <span className="text-[#A3B1AC]">Total Rules: </span>
            <span className="font-mono text-[#E9E7DF] font-semibold">
              {cliReport.summary.total}
            </span>
          </div>
          <div>
            <span className="text-[#A3B1AC]">Passed: </span>
            <span className="font-mono text-[#BCE4D3] font-semibold">
              {cliReport.summary.passed}
            </span>
          </div>
          <div>
            <span className="text-[#A3B1AC]">Failed: </span>
            <span className="font-mono text-[#F07167] font-semibold">
              {cliReport.summary.failed}
            </span>
          </div>
          <div>
            <span className="text-[#A3B1AC]">Inconclusive: </span>
            <span className="font-mono text-[#E8BF73] font-semibold">
              {cliReport.summary.inconclusive}
            </span>
          </div>
          <div>
            <span className="text-[#A3B1AC]">CLI Exit Code: </span>
            <span className="font-mono text-[#E99A65] font-semibold">
              {cliReport.exitCode}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadNewTemplate}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] hover:border-[#86C7CF]"
          >
            <FilePlus2 className="w-3.5 h-3.5 text-[#86C7CF]" />
            New Rule
          </button>
          <button
            type="button"
            onClick={() => setShowCliModal((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] hover:border-[#E99A65]"
          >
            <Terminal className="w-3.5 h-3.5 text-[#E99A65]" />
            CI JSON Output
          </button>
          <button
            type="button"
            onClick={runAllPathSpecRules}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold hover:bg-[#e58a4d]"
          >
            <PlayCircle className="w-3.5 h-3.5" />
            Run All Suite
          </button>
        </div>
      </div>

      {showCliModal && (
        <div className="rounded-xl border border-[#E99A65]/60 bg-[#0B1012] p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-[#E99A65]">
              $ threadglass test --format json (exit code: {cliReport.exitCode})
            </span>
            <button
              type="button"
              onClick={() => setShowCliModal(false)}
              className="text-xs text-[#A3B1AC] hover:text-[#E9E7DF]"
            >
              Close
            </button>
          </div>
          <pre className="max-h-60 overflow-auto rounded border border-[#293638] bg-[#11191B] p-3 text-[11px] font-mono text-[#BCE4D3]">
            {JSON.stringify(cliReport, null, 2)}
          </pre>
        </div>
      )}

      <div className="grid xl:grid-cols-12 gap-4">
        {/* Rule Library */}
        <div className="xl:col-span-4 rounded-xl border border-[#293638] bg-[#11191B] p-4 space-y-3">
          <h2 className="text-sm font-display font-semibold text-[#E9E7DF]">
            PathSpec Rule Library ({rules.length})
          </h2>
          <div className="space-y-2 max-h-[560px] overflow-y-auto">
            {rules.map((rule) => {
              const res = latestResults[rule.id];
              const isSelected = activeRule?.id === rule.id;
              return (
                <button
                  key={rule.id}
                  type="button"
                  onClick={() => setSelectedRuleId(rule.id)}
                  className={`w-full text-left rounded-lg border p-3 transition-colors space-y-1.5 ${
                    isSelected
                      ? 'border-[#E99A65] bg-[#182326]'
                      : 'border-[#293638] bg-[#0B1012] hover:border-[#86C7CF]/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <OutcomeLabel outcome={res?.outcome ?? 'PENDING'} />
                    <SeverityLabel severity={rule.severity} />
                  </div>
                  <div className="text-xs font-medium text-[#E9E7DF]">
                    {rule.name}
                  </div>
                  <div className="text-[11px] font-mono text-[#A3B1AC] truncate">
                    {rule.subject.identity} → {rule.target.resource}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Editor & Execution Inspector */}
        <div className="xl:col-span-8 space-y-4">
          <div className="rounded-xl border border-[#293638] bg-[#11191B] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#293638] pb-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditorMode('yaml')}
                  className={`px-3 py-1.5 rounded text-xs font-medium ${
                    editorMode === 'yaml'
                      ? 'bg-[#182326] text-[#E99A65] border border-[#E99A65]/50'
                      : 'text-[#A3B1AC] border border-[#293638]'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5 inline mr-1.5" />
                  YAML Policy Editor
                </button>
                <button
                  type="button"
                  onClick={() => switchEditorMode('builder')}
                  className={`px-3 py-1.5 rounded text-xs font-medium ${
                    editorMode === 'builder'
                      ? 'bg-[#182326] text-[#E99A65] border border-[#E99A65]/50'
                      : 'text-[#A3B1AC] border border-[#293638]'
                  }`}
                >
                  Structured Builder
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleSaveRule()}
                  disabled={!liveValidation.valid || savingRule}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold hover:bg-[#e58a4d] disabled:opacity-40"
                >
                  {savingRule ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Saving Rule…
                    </>
                  ) : (
                    'Save & Evaluate'
                  )}
                </button>
                {activeRule && (
                  <button
                    type="button"
                    disabled={!activeRule.enabled}
                    title={!activeRule.enabled ? 'Enable this rule in the Structured Builder before running it' : undefined}
                    onClick={() => runPathSpecRule(activeRule.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] hover:border-[#86C7CF] disabled:opacity-40"
                  >
                    <Play className="w-3.5 h-3.5 text-[#BCE4D3]" />
                    Re-run Rule
                  </button>
                )}
              </div>
            </div>

            {editorMode === 'yaml' ? (
              <div className="space-y-2">
                <textarea
                  value={yamlDraft}
                  onChange={(e) => setYamlDraft(e.target.value)}
                  rows={14}
                  spellCheck={false}
                  aria-label="PathSpec YAML editor"
                  className="w-full rounded-lg border border-[#293638] bg-[#0B1012] p-3 font-mono text-xs text-[#E9E7DF] focus:outline-none focus:border-[#E99A65] leading-relaxed"
                />
                {!liveValidation.valid ? (
                  <div className="rounded border border-[#F07167]/60 bg-[#0B1012] p-2.5 text-xs font-mono text-[#F07167]">
                    Fix these PathSpec YAML issues: {liveValidation.errors.join(' · ')}
                  </div>
                ) : (
                  <div className="text-xs font-mono text-[#BCE4D3] inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    YAML syntax & PathSpec v1 schema valid
                  </div>
                )}
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-[#A3B1AC]">Rule ID</span>
                  <input
                    type="text"
                    value={builderForm.id}
                    onChange={(e) => handleBuilderChange({ id: e.target.value })}
                    className="w-full px-2.5 py-2 rounded border border-[#293638] bg-[#0B1012] font-mono text-[#E9E7DF]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#A3B1AC]">Rule Name</span>
                  <input
                    type="text"
                    value={builderForm.name}
                    onChange={(e) => handleBuilderChange({ name: e.target.value })}
                    className="w-full px-2.5 py-2 rounded border border-[#293638] bg-[#0B1012] text-[#E9E7DF]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#A3B1AC]">Subject Identity</span>
                  <select
                    value={builderForm.identity}
                    onChange={(e) =>
                      handleBuilderChange({ identity: e.target.value })
                    }
                    className="w-full px-2.5 py-2 rounded border border-[#293638] bg-[#0B1012] text-[#E9E7DF]"
                  >
                    {identities.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.displayName} ({i.id})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[#A3B1AC]">Target Resource</span>
                  <select
                    value={builderForm.resource}
                    onChange={(e) =>
                      handleBuilderChange({ resource: e.target.value })
                    }
                    className="w-full px-2.5 py-2 rounded border border-[#293638] bg-[#0B1012] text-[#E9E7DF]"
                  >
                    {resources.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.displayName} ({r.id})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[#A3B1AC]">Assertion Condition</span>
                  <select
                    value={builderForm.type}
                    onChange={(e) =>
                      handleBuilderChange({
                        type: e.target.value as 'unreachable' | 'reachable',
                      })
                    }
                    className="w-full px-2.5 py-2 rounded border border-[#293638] bg-[#0B1012] text-[#E9E7DF]"
                  >
                    <option value="unreachable">unreachable (Deny Reachability)</option>
                    <option value="reachable">reachable (Preserve Legitimate Access)</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[#A3B1AC]">Maximum Hops</span>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={builderForm.maximum_hops}
                    onChange={(e) =>
                      handleBuilderChange({
                        maximum_hops: Math.min(12, Math.max(1, Number(e.target.value) || 1)),
                      })
                    }
                    className="w-full px-2.5 py-2 rounded border border-[#293638] bg-[#0B1012] font-mono text-[#E9E7DF]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#A3B1AC]">Environment Scope</span>
                  <select
                    value={builderForm.environment}
                    onChange={(e) =>
                      handleBuilderChange({
                        environment: e.target.value as Environment | 'all',
                      })
                    }
                    className="w-full px-2.5 py-2 rounded border border-[#293638] bg-[#0B1012] text-[#E9E7DF]"
                  >
                    <option value="production">Production</option>
                    <option value="staging">Staging</option>
                    <option value="development">Development</option>
                    <option value="all">All Environments</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[#A3B1AC]">Severity</span>
                  <select
                    value={builderForm.severity}
                    onChange={(e) =>
                      handleBuilderChange({
                        severity: e.target.value as PathSpecRule['severity'],
                      })
                    }
                    className="w-full px-2.5 py-2 rounded border border-[#293638] bg-[#0B1012] text-[#E9E7DF]"
                  >
                    <option value="critical">Critical</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 pt-1">
                  <input
                    type="checkbox"
                    checked={builderForm.require_evidence}
                    onChange={(e) =>
                      handleBuilderChange({ require_evidence: e.target.checked })
                    }
                  />
                  <span className="text-[#E9E7DF]">Require source evidence (else INCONCLUSIVE)</span>
                </label>
                <label className="flex items-center gap-2 pt-1">
                  <input
                    type="checkbox"
                    checked={builderForm.include_indirect_access}
                    onChange={(e) =>
                      handleBuilderChange({ include_indirect_access: e.target.checked })
                    }
                  />
                  <span className="text-[#E9E7DF]">Include indirect multi-hop access</span>
                </label>
                <label className="flex items-center gap-2 pt-1">
                  <input
                    type="checkbox"
                    checked={builderForm.enabled}
                    onChange={(e) => handleBuilderChange({ enabled: e.target.checked })}
                  />
                  <span className="text-[#E9E7DF]">Rule enabled in suite runs</span>
                </label>
              </div>
            )}
          </div>

          {/* Latest Evaluation Result */}
          {activeResult && (
            <div className="rounded-xl border border-[#293638] bg-[#11191B] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#293638] pb-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-3">
                    <OutcomeLabel outcome={activeResult.outcome} />
                    <span className="text-xs font-mono text-[#A3B1AC]">
                      {activeResult.durationMs}ms · v{activeResult.version}
                    </span>
                  </div>
                  <p className="text-xs text-[#E9E7DF]">{activeResult.reason}</p>
                </div>

                <div className="flex items-center gap-2">
                  {activeResult.candidateBreakEdgeIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!activeRule) return;
                        const edgeId = activeResult.candidateBreakEdgeIds[0];
                        void createRemediationDraft({
                          title: `Fix ${edgeId} for ${activeRule.name}`,
                          findingId: `pathspec-${activeRule.id}`,
                          ruleId: activeRule.id,
                          targetEdgeId: edgeId,
                          proposedAction: 'remove_edge',
                          proposedPermission: 'Restrict or revoke prohibited transitive edge',
                          businessJustification: `PathSpec invariant "${activeRule.name}" evaluated ${activeResult.outcome}: ${activeResult.reason}`,
                        }).then((res) => {
                          if (res.ok) navigate('remediation');
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#E99A65] text-[#0B1012] text-xs font-semibold"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      Draft Fix for {activeResult.candidateBreakEdgeIds[0]}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      openAnalystWithPrompt(
                        `Explain why PathSpec rule "${activeResult.ruleName}" evaluated as ${activeResult.outcome} and recommend the safest remediation edge.`,
                        activeRule?.subject.identity,
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#293638] bg-[#0B1012] text-xs text-[#86C7CF]"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Explain Verdict
                  </button>
                </div>
              </div>

              {activeResult.pathsFound.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-medium text-[#A3B1AC]">
                    Discovered Paths ({activeResult.pathsFound.length})
                  </div>
                  {activeResult.pathsFound.map((p) => (
                    <div
                      key={p.id}
                      className="rounded border border-[#293638] bg-[#0B1012] p-2.5 text-xs font-mono text-[#E9E7DF] space-y-1"
                    >
                      <div>{p.nodeIds.join(' → ')}</div>
                      <div className="text-[11px] text-[#A3B1AC]">
                        Edges: {p.edgeIds.join(', ')} · Evidence:{' '}
                        {p.evidenceIds.join(', ') || 'none'}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2 pt-2 border-t border-[#293638]">
                <div className="text-xs font-medium text-[#A3B1AC]">
                  Recent Execution History
                </div>
                <div className="max-h-36 overflow-y-auto divide-y divide-[#293638]/60 text-xs">
                  {executionHistory.slice(0, histShow).map((ex) => (
                    <div
                      key={ex.executionId}
                      className="py-1.5 flex items-center justify-between gap-3"
                    >
                      <span className="font-mono text-[#E9E7DF] truncate">
                        {ex.ruleId}
                      </span>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-[11px] font-mono text-[#A3B1AC]">
                          {ex.pathsFound.length} path(s)
                        </span>
                        <OutcomeLabel outcome={ex.outcome} />
                      </div>
                    </div>
                  ))}
                </div>
                <ShowMoreRows
                  total={executionHistory.length}
                  shown={histShow}
                  onClick={() => setHistShow((prev) => Math.min(executionHistory.length, prev + 10))}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
