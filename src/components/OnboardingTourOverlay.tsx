import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Compass,
  Play,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { useFocusTrap } from './FocusTrap';
import { GUIDED_TOUR_STAGES } from '../engine/onboarding';

export const OnboardingTourOverlay: React.FC = () => {
  const {
    guidedTourActive,
    guidedTourStage,
    setGuidedTourStage,
    stopGuidedTour,
    navigate,
  } = useWorkspace();

  if (!guidedTourActive) return null;

  const current =
    GUIDED_TOUR_STAGES.find((s) => s.stage === guidedTourStage) ??
    GUIDED_TOUR_STAGES[0];
  const isFirst = current.stage <= 1;
  const isLast = current.stage >= GUIDED_TOUR_STAGES.length;
  const tourTrapRef = useFocusTrap(guidedTourActive, false);

  return (
    <aside
      aria-label={`Guided tour stage ${current.stage} of ${GUIDED_TOUR_STAGES.length} — ${current.title}`}
      className="fixed bottom-4 right-4 z-40 w-[min(390px,calc(100vw-2rem))] rounded-2xl border border-[#22D3EE]/45 bg-[#0A1216] p-4 shadow-[0_16px_48px_rgba(0,0,0,0.65)]"
    >
      <div ref={tourTrapRef} className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.12em] text-[#22D3EE]">
            <Compass className="w-3.5 h-3.5" />
            <span>
              Guided Tour · Stage {current.stage} of {GUIDED_TOUR_STAGES.length}
            </span>
          </div>
          <h4 className="text-sm font-display font-semibold text-[#E9E7DF] mt-0.5">
            {current.title}
          </h4>
        </div>
        <button
          type="button"
          onClick={stopGuidedTour}
          aria-label="Close guided tour"
          className="p-1 rounded-md text-[#A3B1AC] hover:text-[#E9E7DF] hover:bg-[#182326]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Stage Progress Bar */}
      <div className="h-1.5 rounded-full bg-[#182326] overflow-hidden">
        <div
          className="h-full bg-[#22D3EE] transition-transform duration-300 origin-left"
          style={{
            transform: `scaleX(${current.stage / GUIDED_TOUR_STAGES.length})`,
          }}
        />
      </div>

      <div className="space-y-1">
        <div className="text-xs font-medium text-[#E9E7DF]">{current.headline}</div>
        <p className="text-xs text-[#A3B1AC] leading-relaxed">
          {current.description}
        </p>
      </div>

      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#293638]">
        <button
          type="button"
          onClick={() => navigate('onboarding')}
          className="text-[11px] font-mono text-[#86C7CF] hover:underline whitespace-nowrap"
        >
          Checklist Hub
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isFirst}
            onClick={() => setGuidedTourStage(current.stage - 1)}
            aria-label={
              isFirst
                ? 'Previous tour stage — you are already on the first stage'
                : 'Previous tour stage'
            }
            title={isFirst ? 'You are already on the first stage' : 'Previous tour stage'}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] disabled:opacity-35 whitespace-nowrap"
          >
            <ArrowLeft className="w-3 h-3" /> Prev
          </button>

          {isLast ? (
            <button
              type="button"
              onClick={stopGuidedTour}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-[#34D399] text-[#061014] text-xs font-semibold hover:bg-[#6ee7b7] whitespace-nowrap"
            >
              <Play className="w-3 h-3" /> Finish Tour
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setGuidedTourStage(current.stage + 1)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-[#22D3EE] text-[#061014] text-xs font-semibold hover:bg-[#67e8f9] whitespace-nowrap"
            >
              Next <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>
      </div>
    </aside>
  );
};
