// A request prepared in another screen (for example from a mock route) waits here until the Requests screen opens it as a tab.
let pending = null;
export const setPendingReq = (r) => { pending = r; dispatchEvent(new CustomEvent('postern:request-from')); };
export const takePendingReq = () => { const r = pending; pending = null; return r; };
