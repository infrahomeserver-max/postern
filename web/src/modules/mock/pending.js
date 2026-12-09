// A response waiting to become a mock: set by "Mock this response" in Requests, taken by the Mock server screen.
let pending = null;
export const setPendingMock = (p) => { pending = p; dispatchEvent(new CustomEvent('postern:mock-from')); };
export const takePendingMock = () => { const p = pending; pending = null; return p; };
