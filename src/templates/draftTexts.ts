export interface EmailDraft { name: string; subject: string; body: string }

const BLANK = /\[([^[\]]{1,40})\]/g

/** Distinct blank names, in order of first appearance. */
export function blanks(text: string): string[] {
  const seen: string[] = []
  for (const m of text.matchAll(BLANK)) if (!seen.includes(m[1])) seen.push(m[1])
  return seen
}

/** Replaces each blank that has a non-empty value; others stay as [Name]. */
export function fill(text: string, values: Record<string, string>): string {
  return text.replace(BLANK, (whole, name: string) => (values[name] ? values[name] : whole))
}

export const EMAIL_DRAFTS: EmailDraft[] = [
  {
    name: 'Internship application',
    subject: 'Internship application: [Position] at [Company]',
    body: `Dear [Hiring manager],

My name is [Your name], and I am a [Year level] student at [School]. I am writing to apply for the [Position] internship at [Company].

I am eager to learn and to contribute where I can. My coursework in [Field] and my experience with [Skill or project] have prepared me for this role. I have attached my resume for your review.

Thank you for your time and consideration. I would be glad to talk about how I can help your team.

Sincerely,
[Your name]
[Phone number]`,
  },
  {
    name: 'Follow-up',
    subject: 'Following up on my [Position] application',
    body: `Dear [Hiring manager],

I hope you are well. I am following up on my application for the [Position] role at [Company], which I sent on [Date].

I remain very interested in the opportunity. If you need anything more from me, such as documents or availability for an interview, please let me know.

Thank you for your time.

Best regards,
[Your name]`,
  },
  {
    name: 'Thank you',
    subject: 'Thank you for the [Position] interview',
    body: `Dear [Interviewer],

Thank you for taking the time to meet with me on [Date] about the [Position] role at [Company]. I enjoyed learning about [Topic discussed] and the team's work.

Our conversation made me even more excited about the chance to join [Company]. Please let me know if I can provide anything else.

With thanks,
[Your name]`,
  },
  {
    name: 'Excuse letter',
    subject: 'Excuse letter for absence on [Date]',
    body: `Dear [Recipient],

I am writing to explain my absence on [Date]. I was unable to attend because of [Reason].

I apologize for any inconvenience. I will catch up on what I missed and will submit [Missed work] as soon as I can. Please let me know if you need any supporting documents.

Respectfully,
[Your name]`,
  },
]
