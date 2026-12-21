import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { McpDiagnostics } from '../../../../shared/types/ipc';
import { mcpAgentPrompt, mcpExample } from '../../i18n/strings/mcp';
import type { ActiveJob } from '../../state/useJobRunner';

export function McpSection({ job }: { job?: ActiveJob | null }) {
  const { t, i18n } = useTranslation();
  const [data, setData] = useState<McpDiagnostics>();
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    const editor = window.tajtlisha.editor;
    const unsubscribe = editor.onDiagnostics(setData);
    void editor.diagnostics().then(snapshot => setData(current => current ?? snapshot))
      .catch(() => setFeedback(t('mcp.unavailable')));
    return unsubscribe;
  }, [t]);

  if (!data) return <p>{feedback || t('shell.loading')}</p>;
  const { connections, lastConnected, calls } = data;
  const config = JSON.stringify({ mcpServers: { tajtlisha: { command: 'tajtlisha', args: ['--mcp-stdio'] } } }, null, 2);
  const check = 'get_state';
  const prompt = mcpAgentPrompt + '\n' + config;
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback(t('mcp.copied'));
    } catch {
      setFeedback(t('mcp.manual'));
    }
  }

  const pending = calls.find(call => call.status === 'pending');
  const activity = job
    ? job.stage ? t(`captions.stages.${job.stage}`) : t(`captions.jobs.${job.kind}`)
    : pending?.name ?? t(connections ? 'mcp.idle' : 'mcp.offline');

  return (
    <div className="mcp-section">
      <p>{t('mcp.intro', { protocol: 'Model Context Protocol' })}</p>
      <div className="mcp-example">
        <div className="mcp-line">
          <strong>{t('mcp.example')}</strong>
          <button className="btn btn-sm" onClick={() => copy(mcpExample)}>{t('mcp.copyExample')}</button>
        </div>
        <blockquote lang="en">{mcpExample}</blockquote>
      </div>
      <h3 className="settings-subheading">{t('mcp.setup')}</h3>
      <ol>
        <li>{t('mcp.guide', { transport: 'stdio' })}</li>
        <li>{t('mcp.check', { check })}</li>
        <li>{t('mcp.use')}</li>
      </ol>
      <button className="btn btn-primary" onClick={() => copy(prompt)}>{t('mcp.copy')}</button>
      <span role="status">{feedback}</span>
      <p className="settings-row-hint">{t('mcp.keys')}</p>
      <details className="mcp-guide">
        <summary>{t('mcp.show')}</summary>
        <pre lang="en">{prompt}</pre>
        <p className="settings-row-hint">{t('mcp.manualSetup', { command: 'tajtlisha' })}</p>
        <button className="btn" onClick={() => copy(config)}>{t('mcp.config')}</button>
      </details>
      <h3 className="settings-subheading">{t('mcp.activity')}</h3>
      <div className="mcp-line">
        <strong className="mcp-activity" data-active={!!(job || pending)} role="status">
          {activity}{job?.progress !== undefined && ` · ${Math.round(job.progress * 100)}%`}
        </strong>
        <span>{t('mcp.active')} · {connections}</span>
      </div>
      <p className="settings-row-hint">
        {t('mcp.last')} · {lastConnected ? new Date(lastConnected).toLocaleString(i18n.language) : t('mcp.never')}
      </p>
      <h3 className="settings-subheading">{t('mcp.log')}</h3>
      <p className="settings-row-hint">{t('mcp.scope')}</p>
      {!calls.length && <p>{t('mcp.empty')}</p>}
      {calls.map(({ name, task, at, status }, index) => (
        <div className="mcp-call" key={index}>
          <time>{new Date(at).toLocaleTimeString(i18n.language)}</time>
          <code>{name}{task && ` · ${task}`}</code>
          <span>{t(`mcp.${status}`)}</span>
        </div>
      ))}
    </div>
  );
}
