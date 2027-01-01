// A response waiting to become a mock: set by "Mock this response" in Requests, taken by the Mock server screen.
let pending = null;
export const setPendingMock = (p) => { pending = p; dispatchEvent(new CustomEvent('postern:mock-from')); };
export const takePendingMock = () => { const p = pending; pending = null; return p; };

/** "Back to mock" in Requests: the route to show. Kept until the Mocks page takes it, because that page may not be loaded yet. */
let wantedRoute = null;
export function openRouteInMocks(r) { wantedRoute = r; dispatchEvent(new CustomEvent('postern:goto', { detail: 'mock' })); dispatchEvent(new Event('postern:open-route')); }
export function takeWantedRoute() { const r = wantedRoute; wantedRoute = null; return r; }
