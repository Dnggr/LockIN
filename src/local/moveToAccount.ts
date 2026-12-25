import { deleteApp } from 'firebase/app'
import { collectData } from '../account/exportData'
import type { RestoreResult } from '../account/importTypes'
import { restoreBackup } from '../account/restoreBackup'
import { LOCAL_UID } from '../firebase/mode'
import type { RepoCtx } from '../sync/collectionSync'
import { currentLocalDb, openLocalDb } from './localDb'
import { forgetLocalData } from './session'
import { withLocalDbAlone } from './tidy'

/**
 * Adds what was written on this device without an account to the logged-in one, the way a backup is
 * restored: nothing in the account changes, and a second run only finishes the first. The local copy
 * goes only once everything arrived. Null when another window is still using the local data.
 */
export async function moveToAccount(ctx: RepoCtx, onProgress?: (done: number, total: number) => void): Promise<RestoreResult | null> {
  let result: RestoreResult | null = null
  await withLocalDbAlone(async () => {
    const { app, db } = openLocalDb(currentLocalDb())
    try {
      const data = await collectData({ db, uid: LOCAL_UID, run: () => {} })
      result = await restoreBackup(ctx, data, onProgress)
    } finally {
      await deleteApp(app)
    }
    if (result.failed === 0) await forgetLocalData()
  })
  return result
}
