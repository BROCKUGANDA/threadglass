import React, { useEffect, useRef, useState } from 'react';
import { friendlyErrorMessage } from './ui';
import { useFocusTrap } from './FocusTrap';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Send,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { NORTHSTAR_WORKSPACE } from '../engine/seed';
import { getPlanEntitlements } from '../engine/plans';
import { csrfTokenHeader } from '../lib/csrf';
import { notifyAuthExpired } from '../lib/authClient';

interface AnalystOutput {
  summary: string;
  confirmedEvidence: Array<{
    evidenceId: string;
    claim: string;
    sourceSystem: string;
  }>;
  inferredLinks: string[];
  hypotheses: string[];
  missingInformation: string[];
  recommendedActions: Array<{
    title: string;
    targetEdgeId: string;
    rationale: string;
    preservesLegitimateAccess: boolean;
  }>;
  draftPathSpecYaml?: string;
}

/** Defensive normalization: a malformed 2xx payload must never crash the drawer. */
function normalizeAnalystOutput(raw: unknown): AnalystOutput | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const asArray = <T,>(input: unknown): T[] => (Array.isArray(input) ? (input as T[]) : []);
  const evidence = asArray<Record<string, unknown>>(value.confirmedEvidence)
    .filter((item) => item && typeof item === 'object')
    .map((item) => ({
      evidenceId: String(item.evidenceId ?? 'unknown'),
      claim: String(item.claim ?? ''),
      sourceSystem: String(item.sourceSystem ?? 'THREADGLASS'),
    }));
  const actions = asArray<Record<string, unknown>>(value.recommendedActions)
    .filter((item) => item && typeof item === 'object' && typeof item.title === 'string')
    .map((item) => ({
      title: String(item.title),
      targetEdgeId: String(item.targetEdgeId ?? ''),
      rationale: String(item.rationale ?? ''),
      preservesLegitimateAccess: item.preservesLegitimateAccess !== false,
    }));
  return {
    summary: typeof value.summary === 'string' ? value.summary : 'The analyst returned an unstructured response.',
    confirmedEvidence: evidence,
    inferredLinks: asArray<unknown>(value.inferredLinks).map(String),
    hypotheses: asArray<unknown>(value.hypotheses).map(String),
    missingInformation: asArray<unknown>(value.missingInformation).map(String),
    recommendedActions: actions,
    draftPathSpecYaml:
      typeof value.draftPathSpecYaml === 'string' ? value.draftPathSpecYaml : undefined,
  };
}

function friendlyStatusCode(status: number, serverError?: unknown): string {
  if (serverError) {
    return friendlyErrorMessage(String(serverError), 'AI Security Analyst request failed.');
  }
  switch (status) {
    case 401:
      return 'Sign-in is required to query the AI Security Analyst for private workspaces.';
    case 403:
      return 'You do not have permission to query the AI Security Analyst.';
    case 404:
      return 'The AI Security Analyst endpoint is unavailable.';
    case 429:
      return 'Rate limit exceeded for AI Security Analyst. Please wait 60 seconds before trying again.';
    case 500:
      return 'AI Security Analyst server error. The request could not be completed.';
    case 503:
      return 'The AI Security Analyst service is unavailable. Check server configuration and try again.';
    default:
      return 'The AI Security Analyst request could not complete. Please try again.';
  }
}

const SUGGESTED_PROMPTS = [
  'Why can Maya Chen reach Production Customer Records, and which edge breaks the chain safely?',
  'Which AI agents or MCP servers currently violate PathSpec reachability invariants?',
  'Summarize unowned identities and expired credentials with active production grants.',
];

export const AiAnalystPanel: React.FC = () => {
  const {
    analystOpen,
    setAnalystOpen,
    analystPrompt,
    setAnalystPrompt,
    analystFocusNodeId,
    activeTenant,
    mitigatedEdgeIds,
    user,
    createRemediationDraft,
    upsertPathSpecRule,
    navigate,
  } = useWorkspace();

  const [queryInput, setQueryInput] = useState(SUGGESTED_PROMPTS[0]);
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [result, setResult] = useState<{
    model: string;
    analysis: AnalystOutput;
  } | null>(null);
  const [draftBusy, setDraftBusy] = useState(false);
  const [ruleBusy, setRuleBusy] = useState(false);

  const controllerRef = useRef<AbortController | null>(null);
  const analystTrapRef = useFocusTrap(analystOpen, true);
  const analystOpenRef = useRef(analystOpen);
  useEffect(() => {
    analystOpenRef.current = analystOpen;
  }, [analystOpen]);
  const mountedRef = useRef(true);
  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  useEffect(() => {
    if (analystPrompt) {
      setQueryInput(analystPrompt);
    }
  }, [analystPrompt]);

  useEffect(() => {
    if (!analystOpen) {
      controllerRef.current?.abort();
    }
    return () => {
      controllerRef.current?.abort();
    };
  }, [analystOpen]);

  if (!analystOpen) return null;

  const planEntitlements = getPlanEntitlements((activeTenant as any).effectivePlan ?? activeTenant.plan);
  const analystAvailable = planEntitlements.aiAnalyst && activeTenant.aiEnabled;

  const submitQuery = async (textOverride?: string) => {
    const finalQuery = (textOverride ?? queryInput).trim();
    if (!finalQuery || loading) return;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    // The analyst can legitimately take a while, but never hang forever.
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 90_000);
    setLoading(true);
    setErrorText(null);
    setResult(null);
    try {
      if (!mountedRef.current) return;
      // The server analyst is grounded on the synthetic demonstration graph.
      // Client-only workspaces (local-* / wiz-*) are not cloud tenants, so
      // query them under the explicitly allowed demo tenant instead of asking
      // the server to trust an arbitrary tenant-id prefix.
      const isClientOnlyTenant =
        activeTenant.id.startsWith('local-') || activeTenant.id.startsWith('wiz-');
      const analystTenantId =
        activeTenant.id === NORTHSTAR_WORKSPACE.id || isClientOnlyTenant
          ? 'northstar-demo'
          : activeTenant.id;
      const resp = await fetch('/api/v1/ai/analyst', {
        signal: controller.signal,
        credentials: 'same-origin',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...csrfTokenHeader('POST', undefined),
        },
        body: JSON.stringify({
          tenantId: analystTenantId,
          query: finalQuery,
          focusNodeId: analystFocusNodeId ?? undefined,
          mitigatedEdgeIds,
        }),
      });
      if (!analystOpenRef.current) return;
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        if (resp.status === 401) notifyAuthExpired();
        setErrorText(friendlyStatusCode(resp.status, (data as { error?: unknown }).error));
        setResult(null);
      } else {
        const analysis = normalizeAnalystOutput((data as { analysis?: unknown }).analysis);
        if (!analysis) {
          setErrorText('The analyst response was incomplete. Please try the question again.');
          setResult(null);
        } else {
          setResult({
            model: (data as { model?: string }).model ?? 'ai-analyst',
            analysis,
          });
        }
      }
    } catch (err) {
      if ((err as { name?: string }).name === 'AbortError') {
        // User closed the panel or a newer query superseded this one.
        if (timedOut && analystOpenRef.current) {
          setErrorText('The analyst request timed out. Try a narrower question or retry.');
        }
        return;
      }
      setErrorText(friendlyErrorMessage(err, 'Unable to reach AI Security Analyst endpoint.'));
    } finally {
      window.clearTimeout(timeoutId);
      if (controllerRef.current === controller) controllerRef.current = null;
      if (mountedRef.current) setLoading(false);
    }
  };

  const handleCreateDraft = async (act: AnalystOutput['recommendedActions'][number]) => {
    if (draftBusy) return;
    setDraftBusy(true);
    try {
      const res = await createRemediationDraft({
        title: act.title,
        findingId: 'ai-analyst-recommendation',
        targetEdgeId: act.targetEdgeId,
        proposedAction: 'remove_edge',
        proposedPermission: 'Restrict or revoke transitive edge',
        businessJustification: act.rationale,
      });
      if (!res.ok || !analystOpenRef.current) return;
      setAnalystOpen(false);
      navigate('remediation');
    } finally {
      if (mountedRef.current) setDraftBusy(false);
    }
  };

  const handleLoadRule = async (yamlText: string) => {
    if (ruleBusy) return;
    setRuleBusy(true);
    try {
      const res = await upsertPathSpecRule(yamlText);
      if (!res.ok || !analystOpenRef.current) return;
      setAnalystOpen(false);
      navigate('pathspec');
    } finally {
      if (mountedRef.current) setRuleBusy(false);
    }
  };

  return (
    <div
      ref={analystTrapRef}
      className="fixed inset-0 z-50 flex justify-end bg-black/60"
      role="dialog"
      aria-modal="true"
      aria-label="AI Security Analyst"
    >
      <div className="w-full max-w-2xl h-full bg-[#11191B] border-l border-[#293638] flex flex-col">
        <div className="flex items-start justify-between gap-4 p-5 border-b border-[#293638]">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[#E99A65]">
              <Sparkles className="w-3.5 h-3.5" />
              Evidence-Grounded AI Security Analyst
            </div>
            <h2 className="mt-1 text-base font-display font-semibold text-[#E9E7DF]">
              {activeTenant.name} · Read-Only Graph Tool Reasoning
            </h2>
          </div>
              <button
                type="button"
                onClick={() => setAnalystOpen(false)}
                disabled={draftBusy || ruleBusy}
                aria-label="Close AI Security Analyst"
                className="p-2 rounded-md border border-[#293638] text-[#A3B1AC] hover:text-[#E9E7DF] disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Prompt Box */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitQuery();
            }}
            className="space-y-2.5"
          >
            <textarea
              value={queryInput}
              onChange={(e) => {
                setQueryInput(e.target.value);
                setAnalystPrompt(e.target.value);
              }}
              rows={3}
              aria-label="Ask AI Security Analyst"
              placeholder="Ask about attack paths, AI agent blast radius, or safest remediation..."
              className="w-full rounded-lg border border-[#293638] bg-[#0B1012] p-3 text-xs text-[#E9E7DF] focus:outline-none focus:border-[#E99A65]"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] text-[#A3B1AC]">
                Queries deterministic graph & PathSpec tools · Never modifies live systems
              </div>
              <button
                type="submit"
                disabled={loading || !analystAvailable}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold hover:bg-[#e58a4d] disabled:opacity-45"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Analyzing Graph…
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    Analyze with Gemini
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Suggested Prompts */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#A3B1AC]">
              Quick Investigation Prompts
            </div>
            <div className="space-y-1.5">
              {SUGGESTED_PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  disabled={loading || !analystAvailable}
                  onClick={() => {
                    setQueryInput(p);
                    submitQuery(p);
                  }}
                  className="w-full text-left rounded border border-[#293638] bg-[#0B1012] px-3 py-2 text-xs text-[#E9E7DF] hover:border-[#86C7CF]/60 disabled:opacity-45 transition-colors"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          {!analystAvailable && (
            <div className="rounded-lg border border-[#E8BF73]/60 bg-[#0B1012] p-3 text-xs text-[#E8BF73]">
              {!planEntitlements.aiAnalyst
                ? `AI Security Analyst requires the Professional or Enterprise plan. This workspace is on ${planEntitlements.label}.`
                : 'AI Security Analyst is disabled by workspace administrator policy in Administration settings.'}
            </div>
          )}

          {errorText && (
            <div
              className="rounded-lg border border-[#F07167]/60 bg-[#0B1012] p-4 space-y-1.5"
              data-testid="ai-analyst-error"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[#F07167]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                AI Analysis Unavailable
              </div>
              <p className="text-xs text-[#E9E7DF] leading-relaxed">{errorText}</p>
            </div>
          )}

          {loading && !result && !errorText && (
            <div className="space-y-4 border-t border-[#293638] pt-4 animate-pulse">
              <div className="h-4 w-1/3 rounded bg-[#182326]" />
              <div className="h-20 rounded bg-[#182326]" />
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="h-24 rounded bg-[#182326]" />
                <div className="h-24 rounded bg-[#182326]" />
              </div>
              <div className="h-16 rounded bg-[#182326]" />
            </div>
          )}

          {result && (
            <div className="space-y-4 border-t border-[#293638] pt-4">
              <div className="flex items-center justify-between text-[11px] font-mono text-[#A3B1AC]">
                <span>Model: {result.model}</span>
                <span className="text-[#BCE4D3]">Tool-Grounded Structured Output</span>
              </div>

              <div className="rounded-lg border border-[#293638] bg-[#0B1012] p-4 space-y-1.5">
                <div className="text-xs font-mono uppercase text-[#E99A65]">
                  Executive Summary
                </div>
                <p className="text-xs text-[#E9E7DF] leading-relaxed">
                  {result.analysis.summary}
                </p>
              </div>

              {/* Confirmed Evidence */}
              <div className="space-y-2">
                <div className="text-xs font-mono uppercase text-[#BCE4D3]">
                  Confirmed Evidence ({(result.analysis.confirmedEvidence ?? []).length})
                </div>
                <div className="space-y-1.5">
                  {(result.analysis.confirmedEvidence ?? []).map((ev, idx) => (
                    <div
                      key={idx}
                      className="rounded border border-[#293638] bg-[#0B1012] p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between font-mono text-[11px] text-[#86C7CF]">
                        <span>{ev.evidenceId}</span>
                        <span>{ev.sourceSystem}</span>
                      </div>
                      <p className="text-[#E9E7DF]">{ev.claim}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Inferred Links & Missing Information */}
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="rounded border border-[#293638] bg-[#0B1012] p-3 space-y-1.5">
                  <div className="text-[11px] font-mono uppercase text-[#E99A65]">
                    Inferred Relationships
                  </div>
                  <ul className="space-y-1 text-xs text-[#A3B1AC]">
                    {(result.analysis.inferredLinks ?? []).length > 0 ? (
                      (result.analysis.inferredLinks ?? []).map((item, i) => (
                        <li key={i}>· {item}</li>
                      ))
                    ) : (
                      <li>· None reported</li>
                    )}
                  </ul>
                </div>

                <div className="rounded border border-[#293638] bg-[#0B1012] p-3 space-y-1.5">
                  <div className="text-[11px] font-mono uppercase text-[#E8BF73]">
                    Missing Information / Gaps
                  </div>
                  <ul className="space-y-1 text-xs text-[#A3B1AC]">
                    {(result.analysis.missingInformation ?? []).length > 0 ? (
                      (result.analysis.missingInformation ?? []).map((item, i) => (
                        <li key={i}>· {item}</li>
                      ))
                    ) : (
                      <li>· No coverage gaps flagged for queried path</li>
                    )}
                  </ul>
                </div>
              </div>

              {/* Recommended Actions */}
              {(result.analysis.recommendedActions ?? []).length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-mono uppercase text-[#E99A65]">
                    Recommended Least-Privilege Remediations
                  </div>
                  {(result.analysis.recommendedActions ?? []).map((act, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-[#293638] bg-[#0B1012] p-3.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-xs font-semibold text-[#E9E7DF]">
                            {act.title}
                          </div>
                          <div className="text-[11px] font-mono text-[#86C7CF]">
                            Target Edge: {act.targetEdgeId}
                          </div>
                        </div>
                        {act.preservesLegitimateAccess && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#BCE4D3] shrink-0">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Preserves Ops
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#A3B1AC]">{act.rationale}</p>
                      <button
                        type="button"
                        disabled={draftBusy}
                        onClick={() => handleCreateDraft(act)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#182326] border border-[#E99A65]/50 text-xs font-medium text-[#E99A65] hover:bg-[#E99A65] hover:text-[#0B1012] disabled:opacity-45 transition-colors"
                      >
                        <Wrench className="w-3.5 h-3.5" />
                        Create Draft Remediation Plan
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {result.analysis.draftPathSpecYaml && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono uppercase text-[#86C7CF]">
                      Draft PathSpec Rule
                    </span>
                    <button
                      type="button"
                      disabled={ruleBusy}
                      onClick={() => handleLoadRule(result.analysis.draftPathSpecYaml!)}
                      className="text-xs text-[#E99A65] hover:underline disabled:opacity-45"
                    >
                      Load into PathSpec Studio
                    </button>
                  </div>
                  <pre className="rounded border border-[#293638] bg-[#0B1012] p-3 text-[11px] font-mono text-[#E9E7DF] overflow-x-auto">
                    {result.analysis.draftPathSpecYaml}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
