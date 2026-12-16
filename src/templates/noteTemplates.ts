import { bullets, docString, heading, paragraph, tasks } from '../notes/docBuilder'

/** id null = built-in (in code, not deletable). */
export interface NoteTemplate {
  id: string | null
  name: string
  content: string
  createdAt: number
  deletedAt?: number | null
}

const builtin = (name: string, content: string): NoteTemplate => ({ id: null, name, content, createdAt: 0 })

export const BUILTIN_NOTE_TEMPLATES: NoteTemplate[] = [
  builtin(
    'Meeting notes',
    docString([
      heading(2, 'Attendees'), bullets(['']),
      heading(2, 'Agenda'), bullets(['']),
      heading(2, 'Notes'), paragraph(),
      heading(2, 'Action items'), tasks(['']),
    ]),
  ),
  builtin(
    'Class notes',
    docString([
      heading(2, 'Subject and date'), paragraph(),
      heading(2, 'Key points'), bullets(['']),
      heading(2, 'Questions'), bullets(['']),
      heading(2, 'To review'), tasks(['']),
    ]),
  ),
  builtin(
    'Project plan',
    docString([
      heading(2, 'Goal'), paragraph(),
      heading(2, 'Milestones'), tasks(['']),
      heading(2, 'Resources'), bullets(['']),
      heading(2, 'Risks'), bullets(['']),
      heading(2, 'Next steps'), tasks(['']),
    ]),
  ),
]
