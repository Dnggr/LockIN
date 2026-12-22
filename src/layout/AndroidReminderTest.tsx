import { useState } from 'react'
import { testAndroidReminder } from '../reminders/androidReminders'

export function AndroidReminderTest() {
  const [message, setMessage] = useState('')
  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => void testAndroidReminder().then(setMessage)}
        className="block rounded border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-900"
      >
        Test reminder
      </button>
      <p role="status" className="text-xs text-neutral-500">{message}</p>
    </div>
  )
}
