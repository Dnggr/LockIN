import { isOnline } from './index'

/** Empty means empty only once the server has answered, or the device is offline with its cache loaded. */
export const settled = (s: { loaded: boolean; serverSynced: boolean }) => s.loaded && (s.serverSynced || !isOnline())
