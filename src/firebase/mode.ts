/** Where this device keeps its data: in a Firebase account, or only here with no account. */
export type Mode = 'cloud' | 'local'

export const MODE_KEY = 'lockin.mode'
/** The owner of everything written without an account: the same paths as an account, under a fixed id. */
export const LOCAL_UID = 'local'

// The data layer is also tested in Node, which has no localStorage.
const mode: Mode = typeof localStorage !== 'undefined' && localStorage.getItem(MODE_KEY) === 'local' ? 'local' : 'cloud'

/** Fixed when the page loads: another tab switching must not change a running session half way. */
export const isLocalMode = (): boolean => mode === 'local'
