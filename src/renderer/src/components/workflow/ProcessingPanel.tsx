import { useTranslation } from 'react-i18next';
import ArrowRight from 'lucide-react/dist/esm/icons/arrow-right.js';
import CircleCheck from 'lucide-react/dist/esm/icons/circle-check.js';
import Circle from 'lucide-react/dist/esm/icons/circle.js';
import LoaderCircle from 'lucide-react/dist/esm/icons/loader-circle.js';
import type { ActiveJob } from '../../state/useJobRunner';
import { JobBar } from './JobBar';

export function ProcessingPanel({
  job,
  combined,
  polish,
  sourceLanguage,
  targetLanguage,
  captionCount,
  onCancel
}: {
  job: ActiveJob;
  combined: boolean;
  polish: boolean;
  sourceLanguage: string;
  targetLanguage: string;
  captionCount: number;
  onCancel(): void;
}) {
  const { t } = useTranslation();
  const translating = combined || job.kind === 'translate';
  const language = (code: string) => t('captions.languages.' + code, { defaultValue: code });
  const stages = [
    ...(combined || job.kind === 'transcribe' ? ['extracting_audio', 'transcribing'] : []),
    ...(translating ? ['translating', ...(polish || job.stage === 'polishing' ? ['polishing'] : [])] : [])
  ];
  const current =
    job.kind === 'translate'
      ? job.stage === 'polishing'
        ? 'polishing'
        : 'translating'
      : !job.stage || job.stage === 'extracting_audio'
        ? 'extracting_audio'
        : 'transcribing';
  return (
    <div className="processing-panel">
      <h2>{t('studio.processing')}</h2>
      <div className="process-languages">
        {language(sourceLanguage)}
        {translating && (
          <>
            <ArrowRight size={16} />
            {language(targetLanguage)}
          </>
        )}
      </div>
      {stages.map((stage, index) => {
        const done = index < stages.indexOf(current);
        const Icon = done ? CircleCheck : current === stage ? LoaderCircle : Circle;
        return (
          <div key={stage} className={'process-step ' + (done ? 'done' : current === stage ? 'running' : '')}>
            <Icon size={19} />
            {current === stage ? (
              <JobBar job={job} result={null} onCancel={onCancel} onDismiss={() => undefined} />
            ) : (
              t('captions.stages.' + stage)
            )}
            {done && (
              <span className="muted">
                {stage === 'transcribing' ? t('captions.count', { count: captionCount }) : t('captions.result.done')}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
