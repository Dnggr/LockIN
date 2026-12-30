import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from 'firebase/auth'
import { auth } from '../firebase/app'

export const MIN_PASSWORD = 6

/** Network-only. The current password is asked for so that nobody who finds the app open can take the account over. */
export async function changePassword(current: string, next: string): Promise<void> {
  const user = auth.currentUser
  if (!user?.email) throw new Error('No email login')
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current))
  await updatePassword(user, next)
}

export function passwordError(code: string | undefined): string {
  switch (code) {
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'That is not your current password.'
    case 'auth/network-request-failed':
      return 'You are offline. Connect to the internet to change your password.'
    case 'auth/weak-password':
    case 'auth/password-does-not-meet-requirements':
      return 'Choose a stronger password.'
    case 'auth/too-many-requests':
      return 'Too many tries. Wait a few minutes.'
    default:
      return 'Something went wrong. Try again.'
  }
}
