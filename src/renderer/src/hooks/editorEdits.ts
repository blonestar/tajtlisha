import { validateProjectDocument } from '../../../shared/project-schema';
import type { ToolRequest } from '../../../shared/types/mcp';
import type { ProjectDocument } from '../../../shared/types/project';
import { createProjectState, MIN_TRIM_MS, projectReducer } from '../state/project-reducer';

type EditRequest = Extract<ToolRequest, { name: 'edit_project' | 'replace_captions' }>;

/** Run the same edits as the table on a private snapshot. Commit only the validated final document. */
export function editedProject(project: ProjectDocument, command: EditRequest): ProjectDocument {
  let state = createProjectState(project);
  const duration = project.source!.durationMs;
  if (command.name === 'replace_captions') {
    const captions = command.args.captions.map(({ startMs, endMs, original, translation }) => ({
      id: crypto.randomUUID(), startMs, endMs, original, translation: translation ?? '',
      ...(translation ? { translatedFrom: original } : {})
    }));
    state = projectReducer(state, { type: 'captions/replaceAll', captions, sourceLanguage: command.args.sourceLanguage });
    delete state.project.transcription;
    if (captions.some(row => row.translation)) state.project.translationLanguage = project.targetLanguage;
  } else {
    for (const action of command.args.edits) {
      if ('id' in action && !state.project.captions.some(row => row.id === action.id)) throw new Error('Unknown caption ID');
      if (action.type === 'trim/set' && (action.endMs > duration || action.endMs - action.startMs < MIN_TRIM_MS)) {
        throw new Error('Invalid trim range');
      }
      const next = projectReducer(state, action);
      if (next === state && ['caption/insert', 'caption/mergeWithNext', 'caption/split'].includes(action.type)) {
        throw new Error('Cannot apply ' + action.type);
      }
      state = next;
    }
    // Explicitly replacing every translation also establishes its language after a target change.
    const translated = new Set(command.args.edits.flatMap(action =>
      action.type === 'caption/update' && action.patch.translation !== undefined ? [action.id] : []
    ));
    if (translated.size && state.project.captions.every(row => !row.translation || translated.has(row.id))) {
      state = projectReducer(state, { type: 'captions/applyTranslations', targetLanguage: state.project.targetLanguage,
        translations: state.project.captions.filter(row => translated.has(row.id)).map(row => ({ id: row.id, text: row.translation })) });
    }
  }
  if (state.project.captions.some(row => row.endMs <= row.startMs || row.endMs > duration)) {
    throw new Error('Caption times must be increasing within the video');
  }
  return validateProjectDocument(state.project);
}
